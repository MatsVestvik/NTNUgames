"""
Resort Bowling API - Thread-safe 10-pin multiplayer bowling backend.
Supports 3, 5, or 10 frames with official scoring (strikes, spares, bonus rolls),
round-robin turns, and live mobile controller HUD synchronization via KartControllerHub.
"""

from __future__ import annotations

import random
import string
import threading
import time
import uuid
from typing import Any, Dict, List, Optional, Tuple

_rooms: Dict[str, "BowlingRoom"] = {}
_rooms_lock = threading.RLock()

ROOM_TTL_SECONDS = 3600.0
VALID_FRAME_COUNTS = (3, 5, 10)
ALL_PINS = list(range(10))

PLAYER_COLORS = [
    "#0ea5e9",  # Ocean Blue
    "#f97316",  # Coral Orange
    "#10b981",  # Palm Emerald
    "#ec4899",  # Hibiscus Pink
    "#8b5cf6",  # Twilight Violet
    "#eab308",  # Sun Gold
    "#ef4444",  # Resort Red
    "#14b8a6",  # Lagoon Teal
    "#3b82f6",  # Azure
    "#84cc16",  # Lime
    "#f43f5e",  # Flamingo
    "#06b6d4",  # Aqua
]

CLEAN_CODES = [
    "BOWL", "STRK", "SPAR", "PINN", "KULE", "BANE", "GULL", "SOLA",
    "HAVN", "BØLG", "PALM", "STRD", "KAIA", "FEST", "VIND", "SKÅL",
]


def _clean_expired_rooms() -> None:
    now = time.time()
    with _rooms_lock:
        expired = [
            code for code, room in _rooms.items()
            if now - room.last_active > ROOM_TTL_SECONDS
        ]
        for code in expired:
            _rooms.pop(code, None)


def _gen_room_code() -> str:
    with _rooms_lock:
        for word in random.sample(CLEAN_CODES, min(len(CLEAN_CODES), 10)):
            if len(word) == 4 and word.isascii() and word not in _rooms:
                return word
        for _ in range(40):
            cand = "".join(random.choices(string.ascii_uppercase + "23456789", k=4))
            if cand not in _rooms:
                return cand
        return uuid.uuid4().hex[:4].upper()


def _normalize_total_frames(value: Any, default: int = 5) -> int:
    try:
        n = int(value)
        if n in VALID_FRAME_COUNTS:
            return n
    except (TypeError, ValueError):
        pass
    return default


def _lookup_party_room_info(code: str) -> Optional[Dict[str, Any]]:
    """Safely read host & players from Party Lounge room if it exists."""
    try:
        from games.party.api import _rooms as party_rooms, _rooms_lock as party_lock
        with party_lock:
            p_room = party_rooms.get(code)
            if not p_room:
                return None
            with p_room.lock:
                players: List[Dict[str, Any]] = []
                for pid, p in p_room.players.items():
                    players.append({
                        "id": pid,
                        "name": str(p.get("name") or "Spiller")[:18],
                        "color": str(p.get("color") or ""),
                        "avatar": p.get("avatar") or "",
                        "isHost": bool(pid == p_room.host_id),
                    })
                return {
                    "hostId": p_room.host_id,
                    "players": players,
                }
    except Exception:
        return None


def _phone_is_connected(code: str, pid: str) -> bool:
    try:
        from games.f1.controller import KartControllerHub
        return bool(KartControllerHub.is_connected(code, pid))
    except Exception:
        return False


def _update_controller_hud(code: str, pid: str, patch: Dict[str, Any]) -> None:
    try:
        from games.f1.controller import KartControllerHub
        KartControllerHub.update_hud(code, pid, patch)
    except Exception:
        pass


def compute_bowling_score(rolls: List[int], total_frames: int) -> Dict[str, Any]:
    """
    Official 10-pin bowling scorecard engine supporting any total_frames (3, 5, 10).
    Returns frames list, totalScore, strikes, spares, currentFrame, currentRoll,
    standingPins, frameCompleteCount, and finished flag.
    """
    n_frames = _normalize_total_frames(total_frames, 5)
    frames: List[Dict[str, Any]] = []
    running = 0
    strikes = 0
    spares = 0
    idx = 0
    total_rolls = len(rolls)

    current_frame = n_frames
    current_roll = 0
    standing_pins = 10
    finished = True

    for f in range(n_frames):
        is_last = f == n_frames - 1

        if not is_last:
            if idx >= total_rolls:
                if current_frame == n_frames:
                    current_frame = f
                    current_roll = 0
                    standing_pins = 10
                    finished = False
                frames.append({"display": ["", ""], "total": None, "complete": False})
                continue

            r1 = max(0, min(10, int(rolls[idx])))
            if r1 == 10:
                strikes += 1
                if idx + 2 < total_rolls:
                    bonus = int(rolls[idx + 1]) + int(rolls[idx + 2])
                    running += 10 + bonus
                    frames.append({"display": ["", "X"], "total": running, "complete": True})
                else:
                    frames.append({"display": ["", "X"], "total": None, "complete": False})
                idx += 1
                continue

            d1 = "-" if r1 == 0 else str(r1)
            if idx + 1 >= total_rolls:
                if current_frame == n_frames:
                    current_frame = f
                    current_roll = 1
                    standing_pins = 10 - r1
                    finished = False
                frames.append({"display": [d1, ""], "total": None, "complete": False})
                idx += 1
                continue

            r2 = max(0, min(10 - r1, int(rolls[idx + 1])))
            if r1 + r2 == 10:
                spares += 1
                if idx + 2 < total_rolls:
                    running += 10 + int(rolls[idx + 2])
                    frames.append({"display": [d1, "/"], "total": running, "complete": True})
                else:
                    frames.append({"display": [d1, "/"], "total": None, "complete": False})
            else:
                d2 = "-" if r2 == 0 else str(r2)
                running += r1 + r2
                frames.append({"display": [d1, d2], "total": running, "complete": True})
            idx += 2
        else:
            display = ["", "", ""]
            if idx >= total_rolls:
                if current_frame == n_frames:
                    current_frame = f
                    current_roll = 0
                    standing_pins = 10
                    finished = False
                frames.append({"display": display, "total": None, "complete": False})
                continue

            r1 = max(0, min(10, int(rolls[idx])))
            display[0] = "X" if r1 == 10 else ("-" if r1 == 0 else str(r1))
            if r1 == 10:
                strikes += 1

            if idx + 1 >= total_rolls:
                if current_frame == n_frames:
                    current_frame = f
                    current_roll = 1
                    standing_pins = 10 if r1 == 10 else (10 - r1)
                    finished = False
                frames.append({"display": display, "total": None, "complete": False})
                idx += 1
                continue

            r2_cap = 10 if r1 == 10 else (10 - r1)
            r2 = max(0, min(r2_cap, int(rolls[idx + 1])))
            needs_third = False

            if r1 == 10:
                display[1] = "X" if r2 == 10 else ("-" if r2 == 0 else str(r2))
                if r2 == 10:
                    strikes += 1
                needs_third = True
            elif r1 + r2 == 10:
                display[1] = "/"
                spares += 1
                needs_third = True
            else:
                display[1] = "-" if r2 == 0 else str(r2)

            if needs_third:
                if idx + 2 >= total_rolls:
                    if current_frame == n_frames:
                        current_frame = f
                        current_roll = 2
                        if r1 == 10 and r2 < 10:
                            standing_pins = 10 - r2
                        else:
                            standing_pins = 10
                        finished = False
                    frames.append({"display": display, "total": None, "complete": False})
                    idx += 2
                    continue

                r3_cap = (10 - r2) if (r1 == 10 and r2 < 10) else 10
                r3 = max(0, min(r3_cap, int(rolls[idx + 2])))
                if r1 == 10 and r2 < 10 and r2 + r3 == 10:
                    display[2] = "/"
                    spares += 1
                elif r3 == 10:
                    display[2] = "X"
                    strikes += 1
                else:
                    display[2] = "-" if r3 == 0 else str(r3)
                running += r1 + r2 + r3
                frames.append({"display": display, "total": running, "complete": True})
                idx += 3
            else:
                running += r1 + r2
                frames.append({"display": display, "total": running, "complete": True})
                idx += 2

    return {
        "frames": frames,
        "totalScore": running,
        "strikes": strikes,
        "spares": spares,
        "currentFrame": min(n_frames - 1, current_frame) if not finished else n_frames,
        "currentRoll": current_roll if not finished else 0,
        "standingCount": standing_pins if not finished else 0,
        "finished": finished,
    }


def _callout_for_streak(streak: int) -> str:
    if streak >= 3:
        return "TURKEY"
    if streak == 2:
        return "DOUBLE"
    return "STRIKE"


class BowlingRoom:
    def __init__(
        self,
        code: str,
        host_id: str,
        host_name: str = "Vert",
        host_color: str = "#0ea5e9",
        host_avatar: Optional[str] = None,
        total_frames: int = 5,
    ) -> None:
        self.code = code.strip().upper()
        self.lock = threading.RLock()
        self.created_at = time.time()
        self.last_active = self.created_at
        self.version = 1

        self.host_id = host_id
        self.total_frames = _normalize_total_frames(total_frames, 5)
        self.status = "lobby"  # lobby | playing | finished | returned

        self.players: Dict[str, Dict[str, Any]] = {}
        self.player_order: List[str] = []
        self.turn_index = 0
        self.turn_frame = 0
        self.last_roll_event: Optional[Dict[str, Any]] = None
        self.last_throw_event: Optional[Dict[str, Any]] = None
        self.event_seq = 0

        self.players[host_id] = self._make_player(
            pid=host_id,
            name=(host_name or "Vert")[:18],
            color=host_color or PLAYER_COLORS[0],
            avatar=host_avatar,
            is_host=True,
        )
        self.player_order.append(host_id)
        self._recompute_player(self.players[host_id])

    def _make_player(
        self,
        pid: str,
        name: str,
        color: str,
        avatar: Optional[str] = None,
        is_host: bool = False,
    ) -> Dict[str, Any]:
        return {
            "id": pid,
            "name": (name or "Spiller")[:18],
            "color": color or self._pick_color(),
            "avatar": avatar,
            "isHost": bool(is_host),
            "left": False,
            "rolls": [],
            "frames": [],
            "currentFrame": 0,
            "currentRoll": 0,
            "standingPins": list(ALL_PINS),
            "totalScore": 0,
            "strikes": 0,
            "spares": 0,
            "streak": 0,
        }

    def _pick_color(self) -> str:
        used = {p["color"] for p in self.players.values() if not p.get("left")}
        for c in PLAYER_COLORS:
            if c not in used:
                return c
        return PLAYER_COLORS[len(self.players) % len(PLAYER_COLORS)]

    def _recompute_player(self, p: Dict[str, Any]) -> Dict[str, Any]:
        score = compute_bowling_score(p["rolls"], self.total_frames)
        p["frames"] = score["frames"]
        p["totalScore"] = score["totalScore"]
        p["strikes"] = score["strikes"]
        p["spares"] = score["spares"]
        p["currentFrame"] = score["currentFrame"]
        p["currentRoll"] = score["currentRoll"]
        return score

    def _active_order(self) -> List[str]:
        return [
            pid for pid in self.player_order
            if pid in self.players and not self.players[pid].get("left")
        ]

    def bump(self) -> None:
        self.version += 1
        self.last_active = time.time()

    def add_player(
        self,
        player_id: Optional[str] = None,
        name: str = "Spiller",
        color: Optional[str] = None,
        avatar: Optional[str] = None,
        is_host: bool = False,
    ) -> Dict[str, Any]:
        with self.lock:
            pid = (player_id or f"bw_{uuid.uuid4().hex[:8]}").strip()
            existing = self.players.get(pid)
            if existing:
                existing["left"] = False
                if name:
                    existing["name"] = name[:18]
                if color:
                    existing["color"] = color
                if avatar is not None and avatar != "":
                    existing["avatar"] = avatar
                if is_host:
                    existing["isHost"] = True
                    self.host_id = pid
                self._recompute_player(existing)
                self.bump()
                self.sync_controller_huds()
                return existing

            if pid not in self.player_order:
                self.player_order.append(pid)
            p = self._make_player(
                pid=pid,
                name=name or f"Spiller {len(self._active_order()) + 1}",
                color=color or self._pick_color(),
                avatar=avatar,
                is_host=is_host or (pid == self.host_id),
            )
            self.players[pid] = p
            self._recompute_player(p)
            self.bump()
            self.sync_controller_huds()
            return p

    def update_settings(self, total_frames: Any) -> int:
        with self.lock:
            self.total_frames = _normalize_total_frames(total_frames, self.total_frames)
            for p in self.players.values():
                self._recompute_player(p)
            self.bump()
            self.sync_controller_huds()
            return self.total_frames

    def _reset_scores(self) -> None:
        for p in self.players.values():
            p["rolls"] = []
            p["standingPins"] = list(ALL_PINS)
            p["streak"] = 0
            p["currentFrame"] = 0
            p["currentRoll"] = 0
            self._recompute_player(p)
        self.turn_index = 0
        self.turn_frame = 0
        self.last_roll_event = None
        self.last_throw_event = None

    def start_game(self) -> None:
        with self.lock:
            self._reset_scores()
            self.status = "playing"
            self.bump()
            self.sync_controller_huds()

    def rematch(self) -> None:
        with self.lock:
            self._reset_scores()
            self.status = "playing"
            self.bump()
            self.sync_controller_huds()

    def return_lounge(self) -> None:
        with self.lock:
            self.status = "returned"
            self.bump()
            self.sync_controller_huds()

    def current_player_id(self) -> Optional[str]:
        with self.lock:
            if self.status != "playing":
                return None
            active = self._active_order()
            if not active:
                return None
            idx = self.turn_index % len(active)
            # Ensure the player hasn't already completed all frames
            for off in range(len(active)):
                cand = active[(idx + off) % len(active)]
                p = self.players[cand]
                if p["currentFrame"] < self.total_frames:
                    return cand
            return None

    def _advance_turn_after_frame(self) -> None:
        active = self._active_order()
        if not active:
            self.status = "finished"
            return

        # Move round-robin through active players in the current frame first
        all_done = all(
            self.players[pid]["currentFrame"] >= self.total_frames
            for pid in active
        )
        if all_done:
            self.status = "finished"
            return

        n = len(active)
        for step in range(1, n + 1):
            nxt_idx = (self.turn_index + step) % n
            nxt_pid = active[nxt_idx]
            p = self.players[nxt_pid]
            if p["currentFrame"] <= self.turn_frame and p["currentFrame"] < self.total_frames:
                self.turn_index = nxt_idx
                p["standingPins"] = list(ALL_PINS)
                return

        # Everyone completed this frame; advance to the next frame from player 0
        self.turn_frame += 1
        for idx, pid in enumerate(active):
            p = self.players[pid]
            if p["currentFrame"] < self.total_frames:
                self.turn_index = idx
                p["standingPins"] = list(ALL_PINS)
                return

        self.status = "finished"

    def record_roll(self, player_id: str, knocked_indices: List[int]) -> Dict[str, Any]:
        """
        Record a roll for player_id using the indices of pins knocked down on this throw.
        Validates against currently standing pins so counts can never exceed standing pins.
        Returns {ok, callout, knockedCount, frameComplete, finished, state}.
        """
        with self.lock:
            if self.status != "playing":
                return {"ok": False, "error": "Spillet er ikke aktivt."}

            cur_pid = self.current_player_id()
            if not cur_pid or player_id != cur_pid:
                return {"ok": False, "error": "Det er ikke denne spillerens tur."}

            p = self.players.get(player_id)
            if not p or p.get("left"):
                return {"ok": False, "error": "Spiller finnes ikke."}

            standing_set = set(p["standingPins"])
            clean_knocked: List[int] = []
            for raw in knocked_indices or []:
                try:
                    pin_idx = int(raw)
                except (TypeError, ValueError):
                    continue
                if 0 <= pin_idx <= 9 and pin_idx in standing_set and pin_idx not in clean_knocked:
                    clean_knocked.append(pin_idx)

            prev_frame = p["currentFrame"]
            prev_roll = p["currentRoll"]
            is_final_frame = prev_frame == self.total_frames - 1
            knocked_count = len(clean_knocked)
            was_full_rack = len(standing_set) == 10

            # Append roll count to raw roll list
            p["rolls"].append(knocked_count)

            # Determine callout & streak
            callout = "OPEN"
            if knocked_count == 0:
                callout = "GUTTER"
                if prev_roll == 0 or (is_final_frame and was_full_rack):
                    p["streak"] = 0
                elif not is_final_frame:
                    p["streak"] = 0
            elif was_full_rack and knocked_count == 10:
                p["streak"] = int(p.get("streak", 0)) + 1
                callout = _callout_for_streak(p["streak"])
            elif (not was_full_rack) and (knocked_count == len(standing_set)):
                p["streak"] = 0
                callout = "SPARE"
            else:
                if is_final_frame and prev_roll == 2:
                    p["streak"] = 0
                elif prev_roll == 1:
                    p["streak"] = 0
                callout = "OPEN"

            # Recompute scorecard from authoritative roll history
            score_info = self._recompute_player(p)
            remaining = sorted(standing_set - set(clean_knocked))
            frame_complete = score_info["finished"] or (score_info["currentFrame"] > prev_frame)

            if frame_complete:
                p["standingPins"] = list(ALL_PINS)
            else:
                # Reset rack if player got a strike/spare in the final frame bonus rolls
                if is_final_frame:
                    if knocked_count == len(standing_set):
                        p["standingPins"] = list(ALL_PINS)
                    else:
                        p["standingPins"] = remaining
                else:
                    p["standingPins"] = remaining if remaining else list(ALL_PINS)

            self.event_seq += 1
            self.last_roll_event = {
                "seq": self.event_seq,
                "playerId": player_id,
                "playerName": p["name"],
                "frame": prev_frame,
                "roll": prev_roll,
                "knockedPins": clean_knocked,
                "knockedCount": knocked_count,
                "callout": callout,
                "streak": p["streak"],
                "frameComplete": frame_complete,
            }

            if frame_complete:
                self._advance_turn_after_frame()

            self.bump()
            self.sync_controller_huds()

            return {
                "ok": True,
                "callout": callout,
                "knockedCount": knocked_count,
                "knockedPins": clean_knocked,
                "frameComplete": frame_complete,
                "finished": self.status == "finished",
                "totalScore": p["totalScore"],
                "state": self.get_public_state(),
            }

    def record_throw_input(self, player_id: str, aim: float, spin: float, power: float) -> Dict[str, Any]:
        with self.lock:
            self.event_seq += 1
            self.last_throw_event = {
                "seq": self.event_seq,
                "playerId": player_id,
                "aim": max(-1.0, min(1.0, float(aim))),
                "spin": max(-1.0, min(1.0, float(spin))),
                "power": max(0.0, min(1.0, float(power))),
                "ts": time.time(),
            }
            self.bump()
            return {"ok": True, "throw": self.last_throw_event}

    def sync_controller_huds(self) -> None:
        """Push live turn, frame, roll, and score updates to paired phones safely."""
        try:
            with self.lock:
                turn_pid = self.current_player_id()
                turn_p = self.players.get(turn_pid or "") or {}
                turn_name = turn_p.get("name", "")
                for pid, p in self.players.items():
                    if p.get("left"):
                        continue
                    is_my_turn = bool(self.status == "playing" and turn_pid == pid)
                    frame_num = min(self.total_frames, int(p.get("currentFrame", 0)) + 1)
                    roll_num = int(p.get("currentRoll", 0)) + 1
                    if self.status == "playing":
                        prompt = (
                            f"DIN TUR! Frame {frame_num} • Kast {roll_num}"
                            if is_my_turn
                            else f"Venter på {turn_name}…"
                        )
                    elif self.status == "finished":
                        prompt = f"Ferdig! Poengsum: {int(p.get('totalScore', 0))}"
                    else:
                        prompt = "Venter på start…"
                    _update_controller_hud(self.code, pid, {
                        "status": self.status,
                        "bowlingFrame": frame_num,
                        "bowlingRoll": roll_num,
                        "bowlingTotalFrames": int(self.total_frames),
                        "bowlingScore": int(p.get("totalScore", 0)),
                        "isMyTurn": is_my_turn,
                        "turnPlayerName": turn_name,
                        "sportPrompt": prompt,
                    })
        except Exception:
            pass

    def get_public_state(self, viewer_id: Optional[str] = None) -> Dict[str, Any]:
        with self.lock:
            cur_pid = self.current_player_id()
            players_out: List[Dict[str, Any]] = []
            for pid in self._active_order():
                p = self.players[pid]
                players_out.append({
                    "id": pid,
                    "name": p["name"],
                    "color": p["color"],
                    "avatar": p.get("avatar"),
                    "isHost": bool(p.get("isHost") or pid == self.host_id),
                    "left": bool(p.get("left")),
                    "rolls": list(p["rolls"]),
                    "frames": p["frames"],
                    "currentFrame": int(p["currentFrame"]),
                    "currentRoll": int(p["currentRoll"]),
                    "standingPins": list(p["standingPins"]),
                    "totalScore": int(p["totalScore"]),
                    "strikes": int(p["strikes"]),
                    "spares": int(p["spares"]),
                    "streak": int(p.get("streak", 0)),
                    "phoneConnected": _phone_is_connected(self.code, pid),
                })

            standings = sorted(
                players_out,
                key=lambda x: (-x["totalScore"], -x["strikes"], -x["spares"], x["name"].lower()),
            )
            return {
                "ok": True,
                "roomCode": self.code,
                "status": self.status,
                "version": self.version,
                "hostId": self.host_id,
                "isHost": bool(viewer_id and viewer_id == self.host_id),
                "totalFrames": self.total_frames,
                "currentPlayerId": cur_pid,
                "turnFrame": self.turn_frame,
                "players": players_out,
                "standings": standings,
                "lastRollEvent": self.last_roll_event,
                "lastThrowEvent": self.last_throw_event,
            }


def _get_or_hydrate_room(
    code: str,
    fallback_host_id: Optional[str] = None,
    fallback_host_name: str = "Vert",
    fallback_host_color: str = "#0ea5e9",
    fallback_host_avatar: Optional[str] = None,
    total_frames: int = 5,
) -> BowlingRoom:
    norm_code = (code or "").strip().upper()
    with _rooms_lock:
        existing = _rooms.get(norm_code)
        if existing:
            return existing

        party_info = _lookup_party_room_info(norm_code)
        if party_info and party_info.get("players"):
            host_id = party_info["hostId"]
            host_meta = next(
                (pl for pl in party_info["players"] if pl["id"] == host_id),
                party_info["players"][0],
            )
            room = BowlingRoom(
                code=norm_code,
                host_id=host_meta["id"],
                host_name=host_meta["name"],
                host_color=host_meta["color"] or PLAYER_COLORS[0],
                host_avatar=host_meta.get("avatar"),
                total_frames=total_frames,
            )
            for pl in party_info["players"]:
                if pl["id"] != room.host_id:
                    room.add_player(
                        player_id=pl["id"],
                        name=pl["name"],
                        color=pl["color"] or None,
                        avatar=pl.get("avatar"),
                        is_host=False,
                    )
        else:
            hid = (fallback_host_id or f"bw_{uuid.uuid4().hex[:8]}").strip()
            room = BowlingRoom(
                code=norm_code,
                host_id=hid,
                host_name=fallback_host_name,
                host_color=fallback_host_color,
                host_avatar=fallback_host_avatar,
                total_frames=total_frames,
            )
        _rooms[norm_code] = room
        return room


class BowlingAPI:
    @staticmethod
    def handle_get(path: str, query: Dict[str, List[str]]) -> Optional[Tuple[int, Any]]:
        _clean_expired_rooms()

        if path == "/api/bowling/state":
            code = ((query.get("room") or query.get("code") or [""])[0]).strip().upper()
            pid = ((query.get("playerId") or query.get("player") or [""])[0]).strip() or None
            if not code:
                return 400, {"ok": False, "error": "Mangler romkode."}
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Fant ikke bowlingrommet."}
            return 200, room.get_public_state(viewer_id=pid)

        return None

    @staticmethod
    def handle_post(path: str, body: Dict[str, Any]) -> Optional[Tuple[int, Any]]:
        _clean_expired_rooms()
        body = body or {}

        if path == "/api/bowling/create":
            req_code = str(body.get("roomCode") or body.get("code") or "").strip().upper()
            code = req_code if req_code else _gen_room_code()
            name = str(body.get("playerName") or body.get("hostName") or "Vert").strip()[:18]
            color = str(body.get("color") or PLAYER_COLORS[0]).strip()
            avatar = body.get("avatar")
            pid = str(body.get("playerId") or "").strip() or None
            total_frames = _normalize_total_frames(body.get("totalFrames", 5), 5)

            room = _get_or_hydrate_room(
                code=code,
                fallback_host_id=pid,
                fallback_host_name=name,
                fallback_host_color=color,
                fallback_host_avatar=avatar,
                total_frames=total_frames,
            )
            if pid and pid not in room.players:
                room.add_player(player_id=pid, name=name, color=color, avatar=avatar)
            viewer_id = pid or room.host_id
            return 200, {
                "ok": True,
                "roomCode": room.code,
                "playerId": viewer_id,
                "state": room.get_public_state(viewer_id=viewer_id),
            }

        if path == "/api/bowling/join":
            code = str(body.get("roomCode") or body.get("code") or "").strip().upper()
            if not code:
                return 400, {"ok": False, "error": "Mangler romkode."}
            name = str(body.get("playerName") or "Spiller").strip()[:18]
            color = body.get("color")
            avatar = body.get("avatar")
            pid = str(body.get("playerId") or "").strip() or None

            room = _get_or_hydrate_room(
                code=code,
                fallback_host_id=pid,
                fallback_host_name=name,
                fallback_host_color=str(color or PLAYER_COLORS[0]),
                fallback_host_avatar=avatar,
                total_frames=5,
            )
            p = room.add_player(player_id=pid, name=name, color=color, avatar=avatar)
            return 200, {
                "ok": True,
                "roomCode": room.code,
                "playerId": p["id"],
                "state": room.get_public_state(viewer_id=p["id"]),
            }

        if path == "/api/bowling/settings":
            code = str(body.get("roomCode") or body.get("code") or "").strip().upper()
            pid = str(body.get("playerId") or "").strip()
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            if pid and pid != room.host_id:
                return 403, {"ok": False, "error": "Bare verten kan endre antall runder."}
            room.update_settings(body.get("totalFrames", room.total_frames))
            return 200, {"ok": True, "state": room.get_public_state(viewer_id=pid or room.host_id)}

        if path == "/api/bowling/start":
            code = str(body.get("roomCode") or body.get("code") or "").strip().upper()
            pid = str(body.get("playerId") or "").strip()
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            if pid and pid != room.host_id:
                return 403, {"ok": False, "error": "Bare verten kan starte spillet."}
            if "totalFrames" in body:
                room.update_settings(body.get("totalFrames"))
            room.start_game()
            return 200, {"ok": True, "state": room.get_public_state(viewer_id=pid or room.host_id)}

        if path == "/api/bowling/roll-result":
            code = str(body.get("roomCode") or body.get("code") or "").strip().upper()
            pid = str(body.get("playerId") or "").strip()
            knocked = body.get("knockedPins")
            if knocked is None:
                knocked = []
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            target_pid = pid
            cur_pid = room.current_player_id()
            if body.get("targetPlayerId") and pid == room.host_id:
                target_pid = str(body.get("targetPlayerId")).strip()
            elif pid == room.host_id and cur_pid and pid != cur_pid:
                # Allow host-authoritative client to submit settled pins for current bowler
                target_pid = cur_pid
            res = room.record_roll(target_pid, knocked)
            if not res.get("ok"):
                return 400, res
            return 200, res

        if path == "/api/bowling/throw":
            code = str(body.get("roomCode") or body.get("code") or "").strip().upper()
            pid = str(body.get("playerId") or "").strip()
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            aim = float(body.get("aim", 0.0) or 0.0)
            spin = float(body.get("spin", 0.0) or 0.0)
            power = float(body.get("power", 0.7) or 0.7)
            return 200, room.record_throw_input(pid, aim, spin, power)

        if path == "/api/bowling/rematch":
            code = str(body.get("roomCode") or body.get("code") or "").strip().upper()
            pid = str(body.get("playerId") or "").strip()
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            if pid and pid != room.host_id:
                return 403, {"ok": False, "error": "Bare verten kan starte ny runde."}
            room.rematch()
            return 200, {"ok": True, "state": room.get_public_state(viewer_id=pid or room.host_id)}

        if path == "/api/bowling/return-lounge":
            code = str(body.get("roomCode") or body.get("code") or "").strip().upper()
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            room.return_lounge()
            return 200, {"ok": True, "state": room.get_public_state()}

        return None
