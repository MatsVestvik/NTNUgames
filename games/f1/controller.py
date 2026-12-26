"""
Unified Party Mobile Controller Hub.
Links phones once to a player's Party Lounge room (or standalone F1 / Turbosladd /
Stridsvogn room) via short pairing code / QR, automatically follows the active
game as the host switches between Pause Lounge, F1, Turbosladd, and Stridsvogn.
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


def _bump_party_room(room_code: str) -> None:
    """Safely bump the PartyRoom version so lobby clients immediately reflect phone connect/disconnect."""
    code = (room_code or "").strip().upper()
    if not code:
        return
    try:
        from games.party.api import _rooms as party_rooms, _rooms_lock as party_lock
        with party_lock:
            p_room = party_rooms.get(code)
        if p_room:
            with p_room.lock:
                p_room.bump()
    except Exception:
        pass


def _resolve_f1_ctx(code: str, pid: str) -> Optional[Dict[str, Any]]:
    try:
        from games.f1.api import _rooms as kk_rooms, _rooms_lock as kk_lock
        with kk_lock:
            k_room = kk_rooms.get(code)
            if not k_room:
                return None
            with k_room.lock:
                p = k_room.players.get(pid)
                if not p or p.get("left"):
                    return None
                return {
                    "activeGame": "f1",
                    "gameTitle": "F1",
                    "location": k_room.status,
                    "status": k_room.status,
                    "roomCode": code,
                    "playerId": pid,
                    "playerName": p.get("name", "Spiller"),
                    "color": p.get("color", "#e10600"),
                    "isHost": bool(p.get("isHost")),
                    "rank": int(p.get("rank", 1)),
                    "totalRacers": max(1, len([x for x in k_room.players.values() if not x.get("left")])),
                    "lap": int(p.get("lap", 1)),
                    "totalLaps": int(k_room.laps),
                    "speedKmh": int(p.get("speedKmh", 0)),
                    "hitSeq": int(p.get("hitSeq", 0)),
                    "boostSeq": int(p.get("boostSeq", 0)),
                    "pickupSeq": int(p.get("pickupSeq", 0)),
                    "trackId": k_room.track_id,
                    "ccClass": k_room.cc_class,
                }
    except Exception:
        return None


def _resolve_turbosladd_ctx(code: str, pid: str) -> Optional[Dict[str, Any]]:
    try:
        from games.turbosladd.api import _rooms as ts_rooms, _rooms_lock as ts_lock
        with ts_lock:
            t_room = ts_rooms.get(code)
            if not t_room:
                return None
            with t_room.lock:
                p = t_room.players.get(pid)
                if not p or p.get("left"):
                    return None
                active = [x for x in t_room.players.values() if not x.get("left")]
                ranked = sorted(
                    active,
                    key=lambda r: (
                        0 if r.get("finished") else 1,
                        float(r.get("finishTime") or 99999.0) if r.get("finished") else 99999.0,
                        -int(r.get("lap", 1)),
                        -int(r.get("checkpoint", 0)),
                    ),
                )
                rank = next((i + 1 for i, r in enumerate(ranked) if r.get("id") == pid), 1)
                return {
                    "activeGame": "turbosladd",
                    "gameTitle": "Turbosladd",
                    "location": t_room.status,
                    "status": t_room.status,
                    "roomCode": code,
                    "playerId": pid,
                    "playerName": p.get("name", "Sjåfør"),
                    "color": p.get("color", "#f97316"),
                    "isHost": bool(p.get("isHost")),
                    "rank": rank,
                    "totalRacers": max(1, len(active)),
                    "lap": int(p.get("lap", 1)),
                    "totalLaps": int(t_room.laps),
                    "speedKmh": int(round(abs(float(p.get("speed", 0.0))) * 0.48)),
                    "isDrifting": bool(p.get("isDrifting", False)),
                    "driftCharge": max(0, min(100, int(p.get("driftCharge", 0)))),
                    "trackId": t_room.track_id,
                }
    except Exception:
        return None


def _resolve_kuleregn_ctx(code: str, pid: str) -> Optional[Dict[str, Any]]:
    try:
        from games.kuleregn.api import _rooms as kr_rooms, _rooms_lock as kr_lock
        with kr_lock:
            k_room = kr_rooms.get(code)
            if not k_room:
                return None
            with k_room.lock:
                p = k_room.players.get(pid)
                if not p or p.get("left"):
                    return None
                hp = max(0, int(p.get("health", 100)))
                max_hp = max(1, int(p.get("maxHealth", 100)))
                return {
                    "activeGame": "kuleregn",
                    "gameTitle": "Stridsvogn",
                    "location": k_room.status,
                    "status": k_room.status,
                    "roomCode": code,
                    "playerId": pid,
                    "playerName": p.get("name", "Soldat"),
                    "color": p.get("color", "#f59e0b"),
                    "isHost": bool(p.get("isHost")),
                    "health": hp,
                    "maxHealth": max_hp,
                    "shield": max(0, int(p.get("shield", 0))),
                    "maxShield": max(0, int(p.get("maxShield", 0))),
                    "kills": int(p.get("kills", 0)),
                    "deaths": int(p.get("deaths", 0)),
                    "score": int(p.get("score", 0)),
                    "tank": str(p.get("tank", "medium")),
                    "isDead": hp <= 0,
                }
    except Exception:
        return None


def _resolve_bowling_ctx(code: str, pid: str) -> Optional[Dict[str, Any]]:
    try:
        from games.bowling.api import _rooms as bw_rooms, _rooms_lock as bw_lock
        with bw_lock:
            b_room = bw_rooms.get(code)
            if not b_room:
                return None
            with b_room.lock:
                p = b_room.players.get(pid)
                if not p or p.get("left"):
                    return None
                turn_pid = b_room.current_player_id()
                turn_p = b_room.players.get(turn_pid or "") or {}
                is_my_turn = bool(b_room.status == "playing" and turn_pid == pid)
                frame_num = min(b_room.total_frames, int(p.get("currentFrame", 0)) + 1)
                roll_num = int(p.get("currentRoll", 0)) + 1
                prompt = f"DIN TUR! Frame {frame_num} • Kast {roll_num}" if is_my_turn else f"Venter på {turn_p.get('name', 'spiller')}…"
                return {
                    "activeGame": "bowling",
                    "gameTitle": "Bowling",
                    "location": b_room.status,
                    "status": b_room.status,
                    "roomCode": code,
                    "playerId": pid,
                    "playerName": p.get("name", "Bowler"),
                    "color": p.get("color", "#0ea5e9"),
                    "isHost": bool(p.get("isHost")),
                    "bowlingFrame": frame_num,
                    "bowlingRoll": roll_num,
                    "bowlingTotalFrames": int(b_room.total_frames),
                    "bowlingScore": int(p.get("totalScore", 0)),
                    "isMyTurn": is_my_turn,
                    "turnPlayerName": turn_p.get("name", ""),
                    "sportPrompt": prompt,
                }
    except Exception:
        return None


def _resolve_tennis_ctx(code: str, pid: str) -> Optional[Dict[str, Any]]:
    try:
        from games.tennis.api import _rooms as tn_rooms, _rooms_lock as tn_lock
        with tn_lock:
            t_room = tn_rooms.get(code)
            if not t_room:
                return None
            with t_room.lock:
                p = t_room.players.get(pid)
                if not p or p.get("left"):
                    return None
                team = str(p.get("team", "A"))
                sc = t_room.scoreboard or {}
                can_serve = bool(sc.get("awaitingServe") and sc.get("serverPlayerId") == pid)
                pts_txt = f"{sc.get('pointLabelA', '0')} – {sc.get('pointLabelB', '0')}"
                prompt = "SERV! Sving for å serve!" if can_serve else (sc.get("banner") or "Klar til å svinge!")
                return {
                    "activeGame": "tennis",
                    "gameTitle": "Tennis",
                    "location": t_room.status,
                    "status": t_room.status,
                    "roomCode": code,
                    "playerId": pid,
                    "playerName": p.get("name", "Spiller"),
                    "color": p.get("color", "#10b981"),
                    "isHost": bool(p.get("isHost")),
                    "tennisGamesA": int(sc.get("gamesA", 0)),
                    "tennisGamesB": int(sc.get("gamesB", 0)),
                    "tennisPoints": pts_txt,
                    "tennisTeam": team,
                    "canServe": can_serve,
                    "sportPrompt": prompt,
                }
    except Exception:
        return None


def resolve_player_context(room_code: str, player_id: str) -> Optional[Dict[str, Any]]:
    """Look up player & live active game across Party Lounge, F1, Turbosladd, Stridsvogn, Bowling, and Tennis."""
    code = (room_code or "").strip().upper()
    pid = (player_id or "").strip()
    if not code or not pid:
        return None

    # 1. Check Party Lounge room first so controller strictly follows the host's active game
    party_base: Optional[Dict[str, Any]] = None
    party_game: Optional[str] = None
    party_registry: Dict[str, Any] = {}
    try:
        from games.party.api import _rooms as party_rooms, _rooms_lock as party_lock, PARTY_REGISTRY
        party_registry = PARTY_REGISTRY
        with party_lock:
            p_room = party_rooms.get(code)
            if p_room:
                with p_room.lock:
                    p = p_room.players.get(pid)
                    if p:
                        party_game = p_room.current_game
                        party_base = {
                            "roomCode": code,
                            "playerId": pid,
                            "playerName": p.get("name", "Spiller"),
                            "color": p.get("color", "#f59e0b"),
                            "avatar": p.get("avatar", ""),
                            "isHost": bool(pid == p_room.host_id),
                            "playerCount": max(1, len(p_room.players)),
                        }
    except Exception:
        pass

    if party_base is not None:
        if party_game == "f1":
            ctx = _resolve_f1_ctx(code, pid)
            if ctx:
                return ctx
            return {
                **party_base,
                "activeGame": "f1",
                "gameTitle": "F1",
                "location": "party:f1",
                "status": "lobby",
                "rank": 1,
                "totalRacers": party_base["playerCount"],
                "lap": 1,
                "totalLaps": 3,
                "speedKmh": 0,
            }
        if party_game == "turbosladd":
            ctx = _resolve_turbosladd_ctx(code, pid)
            if ctx:
                return ctx
            return {
                **party_base,
                "activeGame": "turbosladd",
                "gameTitle": "Turbosladd",
                "location": "party:turbosladd",
                "status": "lobby",
                "rank": 1,
                "totalRacers": party_base["playerCount"],
                "lap": 1,
                "totalLaps": 3,
                "speedKmh": 0,
                "isDrifting": False,
                "driftCharge": 0,
            }
        if party_game == "kuleregn":
            ctx = _resolve_kuleregn_ctx(code, pid)
            if ctx:
                return ctx
            return {
                **party_base,
                "activeGame": "kuleregn",
                "gameTitle": "Stridsvogn",
                "location": "party:kuleregn",
                "status": "lobby",
                "health": 100,
                "maxHealth": 100,
                "shield": 0,
                "maxShield": 0,
                "kills": 0,
                "deaths": 0,
                "tank": "medium",
                "isDead": False,
            }
        if party_game == "bowling":
            ctx = _resolve_bowling_ctx(code, pid)
            if ctx:
                return ctx
            return {
                **party_base,
                "activeGame": "bowling",
                "gameTitle": "Bowling",
                "location": "party:bowling",
                "status": "lobby",
                "bowlingFrame": 1,
                "bowlingRoll": 1,
                "bowlingTotalFrames": 5,
                "bowlingScore": 0,
                "isMyTurn": False,
                "turnPlayerName": "",
                "sportPrompt": "Venter på start…",
            }
        if party_game == "tennis":
            ctx = _resolve_tennis_ctx(code, pid)
            if ctx:
                return ctx
            return {
                **party_base,
                "activeGame": "tennis",
                "gameTitle": "Tennis",
                "location": "party:tennis",
                "status": "lobby",
                "tennisGamesA": 0,
                "tennisGamesB": 0,
                "tennisPoints": "0 – 0",
                "tennisTeam": "A",
                "canServe": False,
                "sportPrompt": "Venter på start…",
            }
        if party_game is None:
            return {
                **party_base,
                "activeGame": "lounge",
                "gameTitle": "Pause Lounge",
                "location": "party",
                "status": "lobby",
            }
        reg = party_registry.get(party_game) or {}
        return {
            **party_base,
            "activeGame": "other",
            "gameTitle": str(reg.get("name") or party_game),
            "location": f"party:{party_game}",
            "status": "playing",
        }

    # 2. Standalone fallback (not inside a Party Lounge room)
    for resolver in (
        _resolve_f1_ctx,
        _resolve_turbosladd_ctx,
        _resolve_kuleregn_ctx,
        _resolve_bowling_ctx,
        _resolve_tennis_ctx,
    ):
        ctx = resolver(code, pid)
        if ctx:
            return ctx
    return None


def list_room_players(room_code: str) -> List[Dict[str, Any]]:
    """Return human players currently in the given Party Lounge, F1, Turbosladd, or Stridsvogn room."""
    code = (room_code or "").strip().upper()
    if not code:
        return []

    found: Dict[str, Dict[str, Any]] = {}

    def _collect(module_path: str, skip_bots: bool = False) -> None:
        try:
            mod = __import__(module_path, fromlist=["_rooms", "_rooms_lock"])
            rooms = getattr(mod, "_rooms", {})
            lock = getattr(mod, "_rooms_lock", None)
            if lock:
                lock.acquire()
            try:
                room = rooms.get(code)
            finally:
                if lock:
                    lock.release()
            if not room:
                return
            with room.lock:
                for pid, p in room.players.items():
                    if skip_bots and p.get("isBot"):
                        continue
                    if p.get("left"):
                        continue
                    found[pid] = {
                        "id": pid,
                        "name": p.get("name", "Spiller"),
                        "color": p.get("color", "#f59e0b"),
                        "avatar": p.get("avatar", ""),
                        "isHost": bool(p.get("isHost") or p.get("is_host") or pid == getattr(room, "host_id", None)),
                        "phoneConnected": KartControllerHub.is_connected(code, pid),
                    }
        except Exception:
            pass

    _collect("games.party.api")
    _collect("games.f1.api", skip_bots=True)
    _collect("games.turbosladd.api")
    _collect("games.kuleregn.api", skip_bots=True)
    _collect("games.bowling.api")
    _collect("games.tennis.api", skip_bots=True)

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
            # Racing (F1 & Turbosladd)
            "steer": 0.0,
            "throttle": 0.0,
            "brake": 0.0,
            "drift": False,
            "itemSeq": 0,
            "lookBack": False,
            "steerMode": "gyro",
            # Stridsvogn (Twin-stick Tank)
            "moveX": 0.0,
            "moveY": 0.0,
            "aimX": 0.0,
            "aimY": 0.0,
            "shoot": False,
            "alignTurret": False,
            # Wii Sports Resort (Bowling & Tennis)
            "aim": 0.0,
            "bowlingMode": "move",
            "bowlingHold": False,
            "swingSeq": 0,
            "swingPower": 0.0,
            "swingSpin": 0.0,
            "swingDir": 0.0,
            "swingType": "normal",
            # Live continuous phone motion telemetry
            "phonePitch": 0.0,
            "phoneRoll": 0.0,
            "phoneYaw": 0.0,
            "motionEnergy": 0.0,
            "swingArm": 0.0,
        }

    @classmethod
    def _default_hud(cls) -> Dict[str, Any]:
        return {
            "activeGame": "lounge",
            "gameTitle": "Pause Lounge",
            "rank": 1,
            "totalRacers": 1,
            "lap": 1,
            "totalLaps": 3,
            "speedKmh": 0,
            "driftCharge": 0,
            "health": 100,
            "maxHealth": 100,
            "kills": 0,
            "deaths": 0,
            "tank": "medium",
            "hitSeq": 0,
            "boostSeq": 0,
            "pickupSeq": 0,
            "bowlingFrame": 1,
            "bowlingRoll": 1,
            "bowlingTotalFrames": 5,
            "bowlingScore": 0,
            "isMyTurn": False,
            "turnPlayerName": "",
            "tennisGamesA": 0,
            "tennisGamesB": 0,
            "tennisPoints": "0 – 0",
            "tennisTeam": "A",
            "canServe": False,
            "sportPrompt": "",
            "status": "lobby",
        }

    @classmethod
    def _merged_hud(cls, ent: Dict[str, Any], ctx: Dict[str, Any]) -> Dict[str, Any]:
        hud = dict(ctx)
        cached = ent.get("hud") or {}
        for k in (
            "rank", "totalRacers", "lap", "totalLaps", "speedKmh", "driftCharge",
            "health", "maxHealth", "kills", "deaths", "tank", "status",
            "bowlingFrame", "bowlingRoll", "bowlingTotalFrames", "bowlingScore",
            "isMyTurn", "turnPlayerName", "tennisGamesA", "tennisGamesB",
            "tennisPoints", "tennisTeam", "canServe", "sportPrompt",
        ):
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
            result = {
                "ok": True,
                "controllerToken": token,
                "sessionId": session_id,
                "pairCode": ent["pairCode"],
                "roomCode": rcode,
                "playerId": pid,
                "playerName": ent["playerName"],
                "hud": cls._merged_hud(ent, ctx),
            }

        _bump_party_room(rcode)
        return result

    @classmethod
    def resolve_token(cls, token: str) -> Optional[Tuple[str, str]]:
        tok = (token or "").strip()
        if not tok:
            return None
        with cls._lock:
            key = cls._tokens.get(tok)
            if not key:
                return None
            ent = cls._by_key.get(key)
            if not ent or ent.get("token") != tok:
                return None
            return key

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
                inp = ent["input"]
                inp["seq"] = seq
                inp["sessionId"] = ent["sessionId"]
                inp["steer"] = _clamp(payload.get("steer", 0.0), -1.0, 1.0)
                inp["throttle"] = _clamp(payload.get("throttle", 0.0), 0.0, 1.0)
                inp["brake"] = _clamp(payload.get("brake", 0.0), 0.0, 1.0)
                inp["drift"] = bool(payload.get("drift", False))
                inp["itemSeq"] = max(inp["itemSeq"], int(payload.get("itemSeq", inp["itemSeq"]) or 0))
                inp["lookBack"] = bool(payload.get("lookBack", False))
                inp["steerMode"] = steer_mode
                inp["moveX"] = _clamp(payload.get("moveX", 0.0), -1.0, 1.0)
                inp["moveY"] = _clamp(payload.get("moveY", 0.0), -1.0, 1.0)
                inp["aimX"] = _clamp(payload.get("aimX", 0.0), -1.0, 1.0)
                inp["aimY"] = _clamp(payload.get("aimY", 0.0), -1.0, 1.0)
                inp["shoot"] = bool(payload.get("shoot", False))
                inp["alignTurret"] = bool(payload.get("alignTurret", False))
                inp["aim"] = _clamp(payload.get("aim", inp.get("aim", 0.0)), -1.0, 1.0)
                bmode = str(payload.get("bowlingMode", inp.get("bowlingMode", "move")) or "move").strip().lower()
                inp["bowlingMode"] = bmode if bmode in ("move", "angle") else "move"
                inp["bowlingHold"] = bool(payload.get("bowlingHold", False))
                inp["phonePitch"] = _clamp(payload.get("phonePitch", inp.get("phonePitch", 0.0)), -1.0, 1.0)
                inp["phoneRoll"] = _clamp(payload.get("phoneRoll", inp.get("phoneRoll", 0.0)), -1.0, 1.0)
                inp["phoneYaw"] = _clamp(payload.get("phoneYaw", inp.get("phoneYaw", 0.0)), -1.0, 1.0)
                inp["motionEnergy"] = _clamp(payload.get("motionEnergy", inp.get("motionEnergy", 0.0)), 0.0, 1.0)
                inp["swingArm"] = _clamp(payload.get("swingArm", inp.get("swingArm", 0.0)), -1.0, 1.0)
                try:
                    in_swing_seq = int(payload.get("swingSeq", 0) or 0)
                except (TypeError, ValueError):
                    in_swing_seq = 0
                if in_swing_seq > int(inp.get("swingSeq", 0) or 0):
                    stype = str(payload.get("swingType", "normal") or "normal").strip().lower()
                    if stype not in ("normal", "forehand", "backhand", "lob", "smash", "serve"):
                        stype = "normal"
                    inp["swingSeq"] = in_swing_seq
                    inp["swingPower"] = _clamp(payload.get("swingPower", 0.7), 0.0, 1.0, 0.7)
                    inp["swingSpin"] = _clamp(payload.get("swingSpin", 0.0), -1.0, 1.0)
                    inp["swingDir"] = _clamp(payload.get("swingDir", 0.0), -1.0, 1.0)
                    inp["swingType"] = stype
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
            for int_key, lo in (
                ("rank", 1), ("totalRacers", 1), ("lap", 1), ("totalLaps", 1),
                ("speedKmh", 0), ("driftCharge", 0), ("health", 0), ("maxHealth", 1),
                ("kills", 0), ("deaths", 0), ("itemCharges", 0), ("driftTier", 0),
                ("bowlingFrame", 1), ("bowlingRoll", 1), ("bowlingTotalFrames", 1),
                ("bowlingScore", 0), ("tennisGamesA", 0), ("tennisGamesB", 0),
            ):
                if int_key in hud_patch:
                    try:
                        hud[int_key] = max(lo, int(hud_patch[int_key]))
                    except (TypeError, ValueError):
                        pass
            for str_key in ("tank", "status", "turnPlayerName", "tennisPoints", "tennisTeam", "sportPrompt"):
                if str_key in hud_patch:
                    hud[str_key] = str(hud_patch[str_key])
            for bool_key in ("isMyTurn", "canServe"):
                if bool_key in hud_patch:
                    hud[bool_key] = bool(hud_patch[bool_key])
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
    def poll_room_for_host(cls, room_code: str) -> Dict[str, Any]:
        code = (room_code or "").strip().upper()
        now = time.time()
        controllers: Dict[str, Dict[str, Any]] = {}
        with cls._lock:
            for (rc, pid), ent in cls._by_key.items():
                if rc != code:
                    continue
                if cls._is_entry_connected(ent, now):
                    controllers[pid] = {
                        "connected": True,
                        "sessionId": ent["sessionId"],
                        "input": dict(ent["input"]),
                    }
        return {"ok": True, "controllers": controllers}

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
            rcode_to_bump = key[0]

        _bump_party_room(rcode_to_bump)
        return True
