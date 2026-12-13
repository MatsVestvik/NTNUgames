"""
Controller Hub - Wireless mobile steering wheel bridge for Kartkamp 3D.
Links phones to a player's active Party Lounge / Kartkamp room session via
short pairing codes (QR / manual) or direct roomCode + player selection.
"""

from __future__ import annotations

import random
import socket
import threading
import time
import uuid
from typing import Any, Dict, List, Optional, Tuple

PAIR_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
CONNECTED_TTL_SECONDS = 12.0
STALE_ENTRY_SECONDS = 3600.0


def detect_lan_ip() -> Optional[str]:
    """Best-effort detection of the server's LAN IPv4 address for phone pairing URLs."""
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.settimeout(0.2)
        try:
            sock.connect(("8.8.8.8", 80))
            ip = sock.getsockname()[0]
            if ip and not ip.startswith("127."):
                return ip
        finally:
            sock.close()
    except OSError:
        pass
    try:
        hostname = socket.gethostname()
        for info in socket.getaddrinfo(hostname, None, socket.AF_INET):
            ip = info[4][0]
            if ip and not ip.startswith("127."):
                return ip
    except OSError:
        pass
    return None


def resolve_player_context(room_code: str, player_id: str) -> Optional[Dict[str, Any]]:
    """Look up player & live race status across both Kartkamp and Party Lounge rooms."""
    code = (room_code or "").strip().upper()
    pid = (player_id or "").strip()
    if not code or not pid:
        return None

    # 1. Check active Kartkamp room first
    try:
        from games.kartkamp.api import _rooms as kk_rooms, _rooms_lock as kk_lock
        with kk_lock:
            k_room = kk_rooms.get(code)
            if k_room:
                with k_room.lock:
                    p = k_room.players.get(pid)
                    if p and not p.get("left"):
                        return {
                            "location": k_room.status,  # lobby | countdown | racing | finished
                            "status": k_room.status,
                            "roomCode": code,
                            "playerId": pid,
                            "playerName": p.get("name", "Spiller"),
                            "color": p.get("color", "#ef4444"),
                            "rank": int(p.get("rank", 1)),
                            "totalRacers": max(1, len([x for x in k_room.players.values() if not x.get("left")])),
                            "lap": int(p.get("lap", 1)),
                            "totalLaps": int(k_room.laps),
                            "speedKmh": int(p.get("speedKmh", 0)),
                            "item": p.get("item"),
                            "itemCharges": int(p.get("itemCharges", 0)),
                            "itemRolling": bool(p.get("itemRollUntil", 0.0) > time.time()),
                            "driftTier": int(p.get("driftTier", 0)),
                            "hitSeq": int(p.get("hitSeq", 0)),
                            "boostSeq": int(p.get("boostSeq", 0)),
                            "pickupSeq": int(p.get("pickupSeq", 0)),
                            "trackId": k_room.track_id,
                            "ccClass": k_room.cc_class,
                        }
    except Exception:
        pass

    # 2. Check Party Lounge room
    try:
        from games.party.api import _rooms as party_rooms, _rooms_lock as party_lock
        with party_lock:
            p_room = party_rooms.get(code)
            if p_room:
                with p_room.lock:
                    p = p_room.players.get(pid)
                    if p:
                        return {
                            "location": "party" if not p_room.current_game else f"party:{p_room.current_game}",
                            "status": "lobby",
                            "roomCode": code,
                            "playerId": pid,
                            "playerName": p.get("name", "Spiller"),
                            "color": p.get("color", "#ef4444"),
                            "rank": 1,
                            "totalRacers": max(1, len(p_room.players)),
                            "lap": 1,
                            "totalLaps": 3,
                            "speedKmh": 0,
                            "item": None,
                            "itemCharges": 0,
                            "itemRolling": False,
                            "driftTier": 0,
                            "hitSeq": 0,
                            "boostSeq": 0,
                            "pickupSeq": 0,
                            "trackId": "gloshaugen",
                            "ccClass": "150cc",
                        }
    except Exception:
        pass

    return None


def list_room_players(room_code: str) -> List[Dict[str, Any]]:
    """Return human players currently in the given Kartkamp or Party Lounge room."""
    code = (room_code or "").strip().upper()
    if not code:
        return []

    found: Dict[str, Dict[str, Any]] = {}
    try:
        from games.party.api import _rooms as party_rooms, _rooms_lock as party_lock
        with party_lock:
            p_room = party_rooms.get(code)
            if p_room:
                with p_room.lock:
                    for pid, p in p_room.players.items():
                        if p.get("connected", True):
                            found[pid] = {
                                "id": pid,
                                "name": p.get("name", "Spiller"),
                                "color": p.get("color", "#ef4444"),
                                "isHost": (pid == p_room.host_id),
                                "phoneConnected": KartControllerHub.is_connected(code, pid),
                            }
    except Exception:
        pass

    try:
        from games.kartkamp.api import _rooms as kk_rooms, _rooms_lock as kk_lock
        with kk_lock:
            k_room = kk_rooms.get(code)
            if k_room:
                with k_room.lock:
                    for pid, p in k_room.players.items():
                        if not p.get("isBot") and not p.get("left"):
                            found[pid] = {
                                "id": pid,
                                "name": p.get("name", "Spiller"),
                                "color": p.get("color", "#ef4444"),
                                "isHost": bool(p.get("isHost")),
                                "phoneConnected": KartControllerHub.is_connected(code, pid),
                            }
    except Exception:
        pass

    return sorted(found.values(), key=lambda x: (0 if x.get("isHost") else 1, x["name"].lower()))


class KartControllerHub:
    _lock = threading.RLock()
    _by_key: Dict[Tuple[str, str], Dict[str, Any]] = {}
    _pair_codes: Dict[str, Tuple[str, str]] = {}
    _tokens: Dict[str, Tuple[str, str]] = {}

    @classmethod
    def _clean_stale(cls, now: float) -> None:
        stale_keys = [
            k for k, entry in cls._by_key.items()
            if now - max(entry.get("createdAt", 0.0), entry.get("lastInputAt", 0.0)) > STALE_ENTRY_SECONDS
        ]
        for k in stale_keys:
            ent = cls._by_key.pop(k, None)
            if ent:
                cls._pair_codes.pop(ent.get("pairCode", ""), None)
                cls._tokens.pop(ent.get("token", ""), None)

    @classmethod
    def _new_pair_code(cls) -> str:
        for _ in range(40):
            cand = "".join(random.choices(PAIR_ALPHABET, k=4))
            if cand not in cls._pair_codes:
                return cand
        return "".join(random.choices(PAIR_ALPHABET, k=5))

    @classmethod
    def _default_input(cls, session_id: str = "") -> Dict[str, Any]:
        return {
            "seq": 0,
            "sessionId": session_id,
            "steer": 0.0,
            "throttle": 0.0,
            "brake": 0.0,
            "drift": False,
            "itemSeq": 0,
            "lookBack": False,
            "steerMode": "gyro",
        }

    @classmethod
    def _default_hud(cls) -> Dict[str, Any]:
        return {
            "rank": 1,
            "totalRacers": 1,
            "lap": 1,
            "totalLaps": 3,
            "speedKmh": 0,
            "item": None,
            "itemCharges": 0,
            "itemRolling": False,
            "driftTier": 0,
            "hitSeq": 0,
            "boostSeq": 0,
            "pickupSeq": 0,
            "status": "lobby",
        }

    @classmethod
    def _merged_hud(cls, ent: Dict[str, Any], ctx: Dict[str, Any]) -> Dict[str, Any]:
        hud = dict(ctx)
        cached = ent.get("hud") or {}
        for k in ("rank", "totalRacers", "lap", "totalLaps", "speedKmh", "item", "itemCharges", "itemRolling", "driftTier", "status"):
            if hud.get(k) is None and k in cached:
                hud[k] = cached[k]
        for seq_k in ("hitSeq", "boostSeq", "pickupSeq"):
            hud[seq_k] = max(int(ctx.get(seq_k, 0) or 0), int(cached.get(seq_k, 0) or 0))
        return hud

    @classmethod
    def create_pair(cls, room_code: str, player_id: str, player_name: str = "") -> Dict[str, Any]:
        code = (room_code or "").strip().upper()
        pid = (player_id or "").strip()
        now = time.time()
        with cls._lock:
            cls._clean_stale(now)
            key = (code, pid)
            ent = cls._by_key.get(key)
            if ent and ent.get("pairCode"):
                if player_name:
                    ent["playerName"] = player_name[:20]
            else:
                pair_code = cls._new_pair_code()
                ent = {
                    "roomCode": code,
                    "playerId": pid,
                    "playerName": (player_name or "Spiller")[:20],
                    "pairCode": pair_code,
                    "token": "",
                    "sessionId": "",
                    "createdAt": now,
                    "pairedAt": 0.0,
                    "lastInputAt": 0.0,
                    "input": cls._default_input(),
                    "hud": cls._default_hud(),
                }
                cls._by_key[key] = ent
                cls._pair_codes[pair_code] = key

            connected = cls._is_entry_connected(ent, now)
            return {
                "ok": True,
                "pairCode": ent["pairCode"],
                "lanIp": detect_lan_ip(),
                "connected": connected,
                "roomCode": code,
                "playerId": pid,
                "playerName": ent["playerName"],
            }

    @classmethod
    def pair_device(
        cls,
        pair_code: Optional[str] = None,
        room_code: Optional[str] = None,
        player_id: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        now = time.time()
        pcode = (pair_code or "").strip().upper()
        rcode = (room_code or "").strip().upper()
        pid = (player_id or "").strip()

        with cls._lock:
            cls._clean_stale(now)
            key: Optional[Tuple[str, str]] = None
            if pcode:
                key = cls._pair_codes.get(pcode)
                if not key:
                    return None
                rcode, pid = key
            elif rcode and pid:
                ctx = resolve_player_context(rcode, pid)
                if not ctx:
                    return None
                if (rcode, pid) not in cls._by_key:
                    cls.create_pair(rcode, pid, ctx.get("playerName", "Spiller"))
                key = (rcode, pid)
            else:
                return None

            ent = cls._by_key.get(key)
            if not ent:
                return None

            ctx = resolve_player_context(rcode, pid)
            if not ctx:
                return None

            if ent.get("token"):
                cls._tokens.pop(ent["token"], None)
            token = uuid.uuid4().hex
            session_id = uuid.uuid4().hex[:10]
            ent["token"] = token
            ent["sessionId"] = session_id
            ent["playerName"] = ctx.get("playerName", ent["playerName"])
            ent["pairedAt"] = now
            ent["lastInputAt"] = now
            ent["input"] = cls._default_input(session_id)
            cls._tokens[token] = key

            return {
                "ok": True,
                "controllerToken": token,
                "sessionId": session_id,
                "pairCode": ent["pairCode"],
                "roomCode": rcode,
                "playerId": pid,
                "playerName": ent["playerName"],
                "hud": cls._merged_hud(ent, ctx),
            }

    @classmethod
    def submit_input(cls, token: str, payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        tok = (token or "").strip()
        if not tok:
            return None
        now = time.time()
        with cls._lock:
            key = cls._tokens.get(tok)
            if not key:
                return None
            ent = cls._by_key.get(key)
            if not ent or ent.get("token") != tok:
                return None

            def _clamp(v: Any, lo: float, hi: float, fallback: float = 0.0) -> float:
                try:
                    num = float(v)
                except (TypeError, ValueError):
                    return fallback
                if num != num:
                    return fallback
                return max(lo, min(hi, num))

            seq = int(payload.get("seq", ent["input"]["seq"]) or 0)
            if seq >= ent["input"]["seq"]:
                mode_raw = str(payload.get("steerMode", ent["input"].get("steerMode", "gyro")) or "gyro").strip().lower()
                steer_mode = mode_raw if mode_raw in ("gyro", "touch") else "gyro"
                ent["input"]["seq"] = seq
                ent["input"]["sessionId"] = ent["sessionId"]
                ent["input"]["steer"] = _clamp(payload.get("steer", 0.0), -1.0, 1.0)
                ent["input"]["throttle"] = _clamp(payload.get("throttle", 0.0), 0.0, 1.0)
                ent["input"]["brake"] = _clamp(payload.get("brake", 0.0), 0.0, 1.0)
                ent["input"]["drift"] = bool(payload.get("drift", False))
                ent["input"]["itemSeq"] = max(
                    ent["input"]["itemSeq"],
                    int(payload.get("itemSeq", ent["input"]["itemSeq"]) or 0),
                )
                ent["input"]["lookBack"] = bool(payload.get("lookBack", False))
                ent["input"]["steerMode"] = steer_mode
            ent["lastInputAt"] = now

            rcode, pid = key
            ctx = resolve_player_context(rcode, pid)
            if not ctx:
                return {"ok": False, "disconnected": True, "error": "Rommet ble avsluttet."}

            return {
                "ok": True,
                "roomCode": rcode,
                "playerId": pid,
                "playerName": ctx.get("playerName", ent["playerName"]),
                "hud": cls._merged_hud(ent, ctx),
            }

    @classmethod
    def update_hud(cls, room_code: str, player_id: str, hud_patch: Dict[str, Any]) -> None:
        if not isinstance(hud_patch, dict):
            return
        key = ((room_code or "").strip().upper(), (player_id or "").strip())
        with cls._lock:
            ent = cls._by_key.get(key)
            if not ent:
                return
            hud = ent["hud"]
            for int_key, lo in (("rank", 1), ("totalRacers", 1), ("lap", 1), ("totalLaps", 1), ("speedKmh", 0), ("itemCharges", 0), ("driftTier", 0)):
                if int_key in hud_patch:
                    try:
                        hud[int_key] = max(lo, int(hud_patch[int_key]))
                    except (TypeError, ValueError):
                        pass
            if "item" in hud_patch:
                hud["item"] = hud_patch["item"]
            if "itemRolling" in hud_patch:
                hud["itemRolling"] = bool(hud_patch["itemRolling"])
            if "status" in hud_patch:
                hud["status"] = str(hud_patch["status"])
            for seq_key in ("hitSeq", "boostSeq", "pickupSeq"):
                if seq_key in hud_patch:
                    try:
                        val = int(hud_patch[seq_key])
                        if val > hud.get(seq_key, 0):
                            hud[seq_key] = val
                    except (TypeError, ValueError):
                        pass

    @classmethod
    def _is_entry_connected(cls, ent: Optional[Dict[str, Any]], now: float) -> bool:
        if not ent or not ent.get("token"):
            return False
        return (now - float(ent.get("lastInputAt", 0.0))) <= CONNECTED_TTL_SECONDS

    @classmethod
    def is_connected(cls, room_code: str, player_id: Optional[str]) -> bool:
        if not room_code or not player_id:
            return False
        key = (room_code.strip().upper(), player_id.strip())
        now = time.time()
        with cls._lock:
            return cls._is_entry_connected(cls._by_key.get(key), now)

    @classmethod
    def poll_for_host(cls, room_code: str, player_id: str) -> Dict[str, Any]:
        key = ((room_code or "").strip().upper(), (player_id or "").strip())
        now = time.time()
        with cls._lock:
            ent = cls._by_key.get(key)
            connected = cls._is_entry_connected(ent, now)
            if not ent or not connected:
                return {
                    "ok": True,
                    "connected": False,
                    "input": None,
                }
            return {
                "ok": True,
                "connected": True,
                "sessionId": ent["sessionId"],
                "input": dict(ent["input"]),
            }

    @classmethod
    def disconnect(
        cls,
        room_code: Optional[str] = None,
        player_id: Optional[str] = None,
        token: Optional[str] = None,
    ) -> bool:
        tok = (token or "").strip()
        rcode = (room_code or "").strip().upper()
        pid = (player_id or "").strip()
        with cls._lock:
            key: Optional[Tuple[str, str]] = None
            if tok:
                key = cls._tokens.pop(tok, None)
            elif rcode and pid:
                key = (rcode, pid)
            if not key:
                return False
            ent = cls._by_key.get(key)
            if not ent:
                return False
            if ent.get("token"):
                cls._tokens.pop(ent["token"], None)
            ent["token"] = ""
            ent["sessionId"] = ""
            ent["lastInputAt"] = 0.0
            return True

