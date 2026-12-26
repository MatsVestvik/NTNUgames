"""
Quizshow Room & Multi-Device API Gateway.
Manages host big-screen rooms, QR/link phone joins, shared category selection,
and switching seamlessly between pluggable gamemodes (Jeopardy, Bezzerwizzer, ...).
"""

from __future__ import annotations

import random
import threading
import time
import uuid
from typing import Any, Dict, List, Optional, Set, Tuple

from games.f1.controller import detect_lan_ip
from games.quizshow.categories import get_category, list_categories
from games.quizshow.modes import create_mode, get_mode_class, list_modes
from games.quizshow.modes.base import BaseQuizMode
from games.quizshow.modes.pappskalle import list_pappskalle_decks
from games.quizshow.modes.tegne import list_tegne_decks

ROOM_CODE_WORDS = [
    "QUIZ", "SHOW", "GULL", "BZWZ", "SPIL", "LURT", "GIRA", "STAR",
    "HOST", "BUZZ", "FAST", "TEAM", "NORD", "GLOS", "FEST", "EPIC",
    "HERO", "MIND", "FACT", "WISE", "IDEA", "BOOM", "RING", "BEAT",
    "LIVE", "PLAY", "GAME", "TACT", "SWAP", "WINN", "NERD", "RUSH",
]
ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

PLAYER_COLORS = [
    "#38bdf8",
    "#f59e0b",
    "#ec4899",
    "#10b981",
    "#a855f7",
    "#ef4444",
    "#06b6d4",
    "#84cc16",
    "#f97316",
    "#eab308",
    "#6366f1",
    "#14b8a6",
]

CONNECTED_TTL = 12.0
STALE_ROOM_TTL = 4 * 3600.0

_rooms: Dict[str, "QuizshowRoom"] = {}
_rooms_lock = threading.RLock()


def _generate_room_code() -> str:
    avoid: Set[str] = set()
    try:
        from games.party.api import _rooms as party_rooms
        avoid.update(party_rooms.keys())
    except Exception:
        pass
    with _rooms_lock:
        words = list(ROOM_CODE_WORDS)
        random.shuffle(words)
        for w in words:
            if w not in _rooms and w not in avoid:
                return w
        for _ in range(200):
            code = "".join(random.choice(ROOM_ALPHABET) for _ in range(4))
            if code not in _rooms and code not in avoid:
                return code
        return uuid.uuid4().hex[:4].upper()


def _cleanup_stale_rooms(now: float) -> None:
    with _rooms_lock:
        stale = [
            code for code, room in _rooms.items()
            if (now - room.last_activity) > STALE_ROOM_TTL
        ]
        for code in stale:
            _rooms.pop(code, None)


def _pick_unique_color(taken: Set[str], preferred: Optional[str] = None) -> str:
    taken_low = {c.lower() for c in taken if c}
    if preferred and preferred.startswith("#") and len(preferred) in (4, 7):
        if preferred.lower() not in taken_low:
            return preferred.lower()
    for c in PLAYER_COLORS:
        if c.lower() not in taken_low:
            return c.lower()
    return PLAYER_COLORS[len(taken_low) % len(PLAYER_COLORS)]


def _extract_color_from_avatar(avatar: Optional[str], fallback: str = "#ffd166") -> str:
    if not avatar:
        return fallback.lower()
    av = str(avatar).strip()
    if av.startswith("char:"):
        for part in av[5:].split(":"):
            if part.startswith("c_"):
                hx = part[2:].strip()
                if len(hx) in (3, 6):
                    return "#" + hx.lower()
            elif part.startswith("c") and not part.startswith("char"):
                hx = part[1:].strip()
                if len(hx) in (3, 6):
                    return "#" + hx.lower()
    return fallback.lower()


def _default_avatar_for_color(hex_color: str) -> str:
    clean = str(hex_color or "#ffd166").lstrip("#").lower()
    if len(clean) not in (3, 6):
        clean = "ffd166"
    return f"char:h1:c_{clean}:r1:e1:m1"


def _sanitize_avatar(avatar: Optional[str], fallback_color: str) -> str:
    if avatar and isinstance(avatar, str):
        av = avatar.strip()
        if av.startswith("char:") and len(av) <= 80:
            return av
    return _default_avatar_for_color(fallback_color)


class QuizshowRoom:
    def __init__(self, room_code: str, mode_id: str = "jeopardy") -> None:
        self.room_code = room_code
        self.host_token = uuid.uuid4().hex
        self.lock = threading.RLock()
        now = time.time()
        self.created_at = now
        self.last_activity = now
        self.version = 1

        self.status = "lobby"  # lobby | playing | finished
        self.mode_id = mode_id if get_mode_class(mode_id) else "jeopardy"
        all_cat_ids = [c["id"] for c in list_categories()]
        self.selected_categories: List[str] = list(all_cat_ids)
        self.mode_settings: Dict[str, Dict[str, Any]] = {
            m["id"]: dict(m["defaultSettings"]) for m in list_modes()
        }
        self.players: Dict[str, Dict[str, Any]] = {}
        self.player_order: List[str] = []
        self.vip_id: Optional[str] = None
        self.used_question_ids: Set[str] = set()
        self.engine: Optional[BaseQuizMode] = None
        self.controller_tokens: Dict[str, str] = {}
        self.sport_host_id: Optional[str] = None

    def _bump(self, now: Optional[float] = None) -> None:
        self.version += 1
        self.last_activity = now if now is not None else time.time()

    def _is_authorized_controller(self, host_token: Optional[str], player_id: Optional[str]) -> bool:
        if host_token and host_token == self.host_token:
            return True
        if player_id and player_id == self.vip_id:
            return True
        return False

    def _players_list(self, now: float) -> List[Dict[str, Any]]:
        scores = self.engine.get_scores() if self.engine else {}
        out: List[Dict[str, Any]] = []
        for pid in self.player_order:
            p = self.players.get(pid)
            if not p:
                continue
            out.append({
                "id": pid,
                "name": p["name"],
                "color": p["color"],
                "avatar": p.get("avatar") or _default_avatar_for_color(p["color"]),
                "isVip": pid == self.vip_id,
                "connected": (now - p.get("lastSeen", 0.0)) <= CONNECTED_TTL,
                "score": int(scores.get(pid, 0)),
            })
        return out

    def _tick_locked(self, now: float) -> None:
        if self.status == "playing" and self.engine:
            if self.engine.tick(now):
                if self.engine.is_finished():
                    self.status = "finished"
                self._bump(now)

    def join(
        self,
        name: str,
        color: Optional[str] = None,
        player_id: Optional[str] = None,
        avatar: Optional[str] = None,
    ) -> Tuple[Optional[str], Optional[str]]:
        now = time.time()
        with self.lock:
            clean_name = " ".join((name or "").strip().split())[:18]
            if not clean_name:
                return None, "Skriv inn navnet ditt."

            # Reconnect existing player by ID
            if player_id and player_id in self.players:
                p = self.players[player_id]
                p["name"] = clean_name
                if avatar and isinstance(avatar, str) and avatar.strip().startswith("char:"):
                    p["avatar"] = _sanitize_avatar(avatar, p["color"])
                    p["color"] = _extract_color_from_avatar(p["avatar"], p["color"])
                elif color and color.startswith("#") and len(color) in (4, 7):
                    taken = {op["color"] for oid, op in self.players.items() if oid != player_id}
                    if color.lower() not in {c.lower() for c in taken}:
                        p["color"] = color.lower()
                p["lastSeen"] = now
                self._bump(now)
                return player_id, None

            if self.status != "lobby":
                # Allow a disconnected player to seamlessly reclaim their seat by exact name
                for oid, op in self.players.items():
                    if op["name"].lower() == clean_name.lower() and (now - op.get("lastSeen", 0.0)) > CONNECTED_TTL:
                        op["lastSeen"] = now
                        if avatar and isinstance(avatar, str) and avatar.strip().startswith("char:"):
                            op["avatar"] = _sanitize_avatar(avatar, op["color"])
                            op["color"] = _extract_color_from_avatar(op["avatar"], op["color"])
                            if self.engine and hasattr(self.engine, "player_map") and oid in self.engine.player_map:
                                self.engine.player_map[oid]["avatar"] = op["avatar"]
                                self.engine.player_map[oid]["color"] = op["color"]
                        elif color and color.startswith("#") and len(color) in (4, 7):
                            taken = {xp["color"] for xid, xp in self.players.items() if xid != oid}
                            if color.lower() not in {c.lower() for c in taken}:
                                op["color"] = color.lower()
                                if self.engine and hasattr(self.engine, "player_map") and oid in self.engine.player_map:
                                    self.engine.player_map[oid]["color"] = op["color"]
                        self._bump(now)
                        return oid, None
                return None, "Spillet er allerede i gang. Vent til neste runde!"

            if len(self.players) >= 12:
                return None, "Rommet er fullt (maks 12 spillere)."

            # Disambiguate duplicate names among active players
            existing_lower = {op["name"].lower() for op in self.players.values()}
            unique_name = clean_name
            suffix = 2
            while unique_name.lower() in existing_lower:
                tag = f" {suffix}"
                unique_name = clean_name[: max(1, 18 - len(tag))] + tag
                suffix += 1

            taken_colors = {p["color"] for p in self.players.values()}
            pid = uuid.uuid4().hex[:12]
            preferred = color or (_extract_color_from_avatar(avatar, "") if avatar else None)
            chosen_color = _pick_unique_color(taken_colors, preferred or None)
            chosen_avatar = _sanitize_avatar(avatar, chosen_color)
            if avatar and str(avatar).strip().startswith("char:"):
                chosen_color = _extract_color_from_avatar(chosen_avatar, chosen_color)
            self.players[pid] = {
                "id": pid,
                "name": unique_name,
                "color": chosen_color,
                "avatar": chosen_avatar,
                "lastSeen": now,
            }
            self.player_order.append(pid)
            if not self.vip_id or self.vip_id not in self.players:
                self.vip_id = pid
            self._bump(now)
            return pid, None

    def update_avatar(self, player_id: str, avatar: str) -> Tuple[bool, Optional[str]]:
        now = time.time()
        with self.lock:
            p = self.players.get(player_id)
            if not p:
                return False, "Spilleren finnes ikke."
            clean_av = _sanitize_avatar(avatar, p["color"])
            p["avatar"] = clean_av
            p["color"] = _extract_color_from_avatar(clean_av, p["color"])
            p["lastSeen"] = now
            # Sync active engine player_map if currently playing
            if self.engine and hasattr(self.engine, "player_map") and player_id in self.engine.player_map:
                self.engine.player_map[player_id]["avatar"] = clean_av
                self.engine.player_map[player_id]["color"] = p["color"]
            self._bump(now)
            return True, None

    def kick_player(self, target_id: str) -> Tuple[bool, Optional[str]]:
        now = time.time()
        with self.lock:
            if self.status == "playing":
                return False, "Kan bare fjerne spillere i lobbyen."
            if target_id not in self.players:
                return False, "Spilleren finnes ikke."
            self.players.pop(target_id, None)
            self.player_order = [pid for pid in self.player_order if pid != target_id]
            if self.vip_id == target_id:
                self.vip_id = self.player_order[0] if self.player_order else None
            self._bump(now)
            return True, None

    def update_settings(
        self,
        mode_id: Optional[str] = None,
        selected_categories: Optional[List[str]] = None,
        mode_settings: Optional[Dict[str, Any]] = None,
    ) -> Tuple[bool, Optional[str]]:
        now = time.time()
        with self.lock:
            if self.status != "lobby":
                return False, "Innstillinger kan bare endres i lobbyen."
            if mode_id is not None:
                cls = get_mode_class(mode_id)
                if not cls:
                    return False, "Ukjent spillmodus."
                self.mode_id = cls.mode_id

            if selected_categories is not None:
                valid = [cid for cid in selected_categories if get_category(str(cid))]
                # Deduplicate preserving order
                seen = set()
                dedup = []
                for cid in valid:
                    if cid not in seen:
                        seen.add(cid)
                        dedup.append(cid)
                if not dedup:
                    return False, "Velg minst én kategori."
                self.selected_categories = dedup

            if isinstance(mode_settings, dict):
                cls = get_mode_class(self.mode_id)
                if cls:
                    merged = dict(self.mode_settings.get(self.mode_id) or cls.default_settings())
                    merged.update(mode_settings)
                    self.mode_settings[self.mode_id] = cls.sanitize_settings(merged)

            self._bump(now)
            return True, None

    def _cleanup_sport_room(self) -> None:
        if self.controller_tokens:
            try:
                from games.f1.controller import KartControllerHub
                for tok in list(self.controller_tokens.values()):
                    if tok:
                        KartControllerHub.disconnect(token=tok)
            except Exception:
                pass
            self.controller_tokens.clear()
        self.sport_host_id = None
        try:
            from games.bowling.api import _rooms as bw_rooms, _rooms_lock as bw_lock
            with bw_lock:
                bw_rooms.pop(self.room_code, None)
        except Exception:
            pass
        try:
            from games.tennis.api import _rooms as tn_rooms, _rooms_lock as tn_lock
            with tn_lock:
                tn_rooms.pop(self.room_code, None)
        except Exception:
            pass

    def start_game(self) -> Tuple[bool, Optional[str]]:
        now = time.time()
        with self.lock:
            if not self.players:
                return False, "Minst én spiller må bli med først!"
            cls = get_mode_class(self.mode_id)
            if not cls:
                return False, "Ukjent spillmodus."
            engine = create_mode(self.mode_id)
            if not engine:
                return False, "Kunne ikke starte spillmodus."
            plist = [self.players[pid] for pid in self.player_order if pid in self.players]
            settings = cls.sanitize_settings(self.mode_settings.get(self.mode_id))
            self.mode_settings[self.mode_id] = settings

            self._cleanup_sport_room()

            if self.mode_id == "bowling":
                if len(plist) > 8:
                    return False, "Bowling støtter maks 8 spillere."
                from games.bowling.api import BowlingRoom, _rooms as bw_rooms, _rooms_lock as bw_lock
                from games.f1.controller import KartControllerHub

                host_p = self.players.get(self.vip_id or "") or plist[0]
                b_room = BowlingRoom(
                    code=self.room_code,
                    host_id=host_p["id"],
                    host_name=host_p["name"],
                    host_color=host_p["color"],
                    host_avatar=host_p.get("avatar"),
                    total_frames=int(settings.get("totalFrames", 5)),
                )
                for p in plist:
                    if p["id"] != host_p["id"]:
                        b_room.add_player(
                            player_id=p["id"],
                            name=p["name"],
                            color=p["color"],
                            avatar=p.get("avatar"),
                            is_host=False,
                        )
                b_room.start_game()
                with bw_lock:
                    bw_rooms[self.room_code] = b_room
                self.sport_host_id = host_p["id"]
                for p in plist:
                    pair = KartControllerHub.pair_device(room_code=self.room_code, player_id=p["id"])
                    if pair and pair.get("controllerToken"):
                        self.controller_tokens[p["id"]] = str(pair["controllerToken"])

            elif self.mode_id == "tennis":
                if len(plist) > 4:
                    return False, "Tennis støtter maks 4 spillere."
                from games.tennis.api import TennisRoom, _rooms as tn_rooms, _rooms_lock as tn_lock
                from games.f1.controller import KartControllerHub

                active_plist = plist[:4]
                host_p = next((p for p in active_plist if p["id"] == self.vip_id), active_plist[0])
                t_room = TennisRoom(
                    code=self.room_code,
                    host_id=host_p["id"],
                    host_name=host_p["name"],
                    host_color=host_p["color"],
                    host_avatar=host_p.get("avatar"),
                    games_to_win=int(settings.get("gamesToWin", 2)),
                    bot_difficulty=str(settings.get("botDifficulty", "medium")),
                    match_format=str(settings.get("matchFormat", "auto")),
                )
                for p in active_plist:
                    if p["id"] != host_p["id"]:
                        t_room.add_or_update_player(
                            player_id=p["id"],
                            name=p["name"],
                            color=p["color"],
                            avatar=p.get("avatar"),
                        )
                t_room.assign_teams()
                t_room.start_match()
                with tn_lock:
                    tn_rooms[self.room_code] = t_room
                self.sport_host_id = host_p["id"]
                for p in active_plist:
                    pair = KartControllerHub.pair_device(room_code=self.room_code, player_id=p["id"])
                    if pair and pair.get("controllerToken"):
                        self.controller_tokens[p["id"]] = str(pair["controllerToken"])

            engine.start(
                players=plist,
                selected_categories=list(self.selected_categories),
                settings=settings,
                used_ids=self.used_question_ids,
                now=now,
            )
            self.engine = engine
            self.status = "playing"
            self._bump(now)
            return True, None

    def return_lobby(self) -> None:
        now = time.time()
        with self.lock:
            self._cleanup_sport_room()
            self.engine = None
            self.status = "lobby"
            self._bump(now)

    def handle_player_action(
        self,
        player_id: str,
        action: str,
        payload: Dict[str, Any],
    ) -> Tuple[bool, Optional[str]]:
        now = time.time()
        with self.lock:
            if player_id not in self.players:
                return False, "Du er ikke med i dette rommet."
            self.players[player_id]["lastSeen"] = now
            self._tick_locked(now)

            if action == "start_game" and player_id == self.vip_id and self.status == "lobby":
                return self.start_game()
            if action == "play_again" and player_id == self.vip_id and self.status == "finished":
                return self.start_game()
            if action == "return_lobby" and player_id == self.vip_id and self.status in ("playing", "finished"):
                self.return_lobby()
                return True, None
            if action == "next" and player_id == self.vip_id and self.engine:
                ok, err = self.engine.handle_host_action("next", payload, now)
                if ok:
                    if self.engine.is_finished():
                        self.status = "finished"
                    self._bump(now)
                return ok, err

            if self.status != "playing" or not self.engine:
                return False, "Spillet er ikke aktivt."
            ok, err = self.engine.handle_player_action(player_id, action, payload, now)
            if ok:
                if self.engine.is_finished():
                    self.status = "finished"
                self._bump(now)
            return ok, err

    def handle_host_action(
        self,
        action: str,
        payload: Dict[str, Any],
    ) -> Tuple[bool, Optional[str]]:
        now = time.time()
        with self.lock:
            self._tick_locked(now)
            if action == "return_lobby":
                self.return_lobby()
                return True, None
            if action == "play_again":
                return self.start_game()
            if action == "kick_player":
                return self.kick_player(str(payload.get("playerId") or ""))
            if action == "reset_used":
                self.used_question_ids.clear()
                self._bump(now)
                return True, None
            if not self.engine:
                return False, "Ingen aktiv runde."
            ok, err = self.engine.handle_host_action(action, payload, now)
            if ok:
                if self.engine.is_finished():
                    self.status = "finished"
                self._bump(now)
            return ok, err

    def serialize_host(self) -> Dict[str, Any]:
        now = time.time()
        with self.lock:
            self._tick_locked(now)
            self.last_activity = now
            launch_url = None
            if self.status == "playing" and self.mode_id in ("bowling", "tennis") and self.sport_host_id:
                launch_url = f"/{self.mode_id}/?room={self.room_code}&player={self.sport_host_id}&from=livingroom"
            return {
                "roomCode": self.room_code,
                "status": self.status,
                "modeId": self.mode_id,
                "selectedCategories": list(self.selected_categories),
                "modeSettings": dict(self.mode_settings.get(self.mode_id) or {}),
                "allModeSettings": {k: dict(v) for k, v in self.mode_settings.items()},
                "players": self._players_list(now),
                "vipId": self.vip_id,
                "usedQuestionCount": len(self.used_question_ids),
                "launchUrl": launch_url,
                "game": self.engine.serialize_host(now) if self.engine else None,
                "lanIp": detect_lan_ip(),
                "version": self.version,
                "serverTime": now,
            }

    def serialize_player(self, player_id: str) -> Optional[Dict[str, Any]]:
        now = time.time()
        with self.lock:
            if player_id not in self.players:
                return None
            self.players[player_id]["lastSeen"] = now
            self._tick_locked(now)
            p = self.players[player_id]
            scores = self.engine.get_scores() if self.engine else {}
            ctrl_tok = None
            sport_hud = None
            if self.status == "playing" and self.mode_id in ("bowling", "tennis"):
                ctrl_tok = self.controller_tokens.get(player_id)
                try:
                    from games.f1.controller import resolve_player_context
                    sport_hud = resolve_player_context(self.room_code, player_id)
                except Exception:
                    sport_hud = None
            return {
                "roomCode": self.room_code,
                "status": self.status,
                "modeId": self.mode_id,
                "selectedCategories": list(self.selected_categories),
                "me": {
                    "id": p["id"],
                    "name": p["name"],
                    "color": p["color"],
                    "avatar": p.get("avatar") or _default_avatar_for_color(p["color"]),
                    "isVip": p["id"] == self.vip_id,
                    "score": int(scores.get(p["id"], 0)),
                },
                "players": self._players_list(now),
                "controllerToken": ctrl_tok,
                "sportHud": sport_hud,
                "game": self.engine.serialize_player(player_id, now) if self.engine else None,
                "version": self.version,
                "serverTime": now,
            }


def _get_room(room_code: str) -> Optional[QuizshowRoom]:
    code = (room_code or "").strip().upper()
    if not code:
        return None
    with _rooms_lock:
        return _rooms.get(code)


class QuizshowAPI:
    @staticmethod
    def handle_get(path: str, query: Dict[str, List[str]]) -> Optional[Tuple[int, Any]]:
        _cleanup_stale_rooms(time.time())

        if path == "/api/quizshow/meta":
            return 200, {
                "modes": list_modes(),
                "categories": list_categories(),
                "pappskalleDecks": list_pappskalle_decks(),
                "tegneDecks": list_tegne_decks(),
                "lanIp": detect_lan_ip(),
                "playerColors": PLAYER_COLORS,
            }

        if path == "/api/quizshow/host-state":
            code = (query.get("room") or [""])[0].strip().upper()
            room = _get_room(code)
            if not room:
                return 404, {"error": "Rommet finnes ikke."}
            return 200, room.serialize_host()

        if path == "/api/quizshow/player-state":
            code = (query.get("room") or [""])[0].strip().upper()
            pid = (query.get("playerId") or [""])[0].strip()
            room = _get_room(code)
            if not room:
                return 404, {"error": "Rommet finnes ikke."}
            state = room.serialize_player(pid)
            if not state:
                return 404, {"error": "Spilleren ble ikke funnet i rommet."}
            return 200, state

        return None

    @staticmethod
    def handle_post(path: str, body: Dict[str, Any]) -> Optional[Tuple[int, Any]]:
        _cleanup_stale_rooms(time.time())

        if path == "/api/quizshow/create":
            mode_id = str(body.get("modeId") or "jeopardy").strip().lower()
            code = _generate_room_code()
            room = QuizshowRoom(code, mode_id=mode_id)
            with _rooms_lock:
                _rooms[code] = room
            return 200, {
                "roomCode": code,
                "hostToken": room.host_token,
                "lanIp": detect_lan_ip(),
                "state": room.serialize_host(),
            }

        if path == "/api/quizshow/join":
            code = str(body.get("roomCode") or body.get("room") or "").strip().upper()
            room = _get_room(code)
            if not room:
                return 404, {"error": f"Fant ingen quizshow-rom med kode '{code}'."}
            pid, err = room.join(
                name=str(body.get("name") or ""),
                color=body.get("color"),
                player_id=body.get("playerId"),
                avatar=body.get("avatar"),
            )
            if err or not pid:
                return 400, {"error": err or "Kunne ikke bli med."}
            return 200, {
                "roomCode": code,
                "playerId": pid,
                "state": room.serialize_player(pid),
            }

        if path == "/api/quizshow/update-avatar":
            code = str(body.get("roomCode") or body.get("room") or "").strip().upper()
            pid = str(body.get("playerId") or "").strip()
            room = _get_room(code)
            if not room:
                return 404, {"error": "Rommet finnes ikke."}
            ok, err = room.update_avatar(pid, str(body.get("avatar") or ""))
            if not ok:
                return 400, {"error": err or "Kunne ikke oppdatere figur."}
            return 200, {"ok": True, "state": room.serialize_player(pid)}

        if path == "/api/quizshow/settings":
            code = str(body.get("roomCode") or body.get("room") or "").strip().upper()
            room = _get_room(code)
            if not room:
                return 404, {"error": "Rommet finnes ikke."}
            ok, err = room.update_settings(
                mode_id=body.get("modeId"),
                selected_categories=body.get("selectedCategories"),
                mode_settings=body.get("modeSettings"),
            )
            if not ok:
                return 400, {"error": err or "Kunne ikke oppdatere innstillinger."}
            return 200, {"ok": True, "state": room.serialize_host()}

        if path == "/api/quizshow/start":
            code = str(body.get("roomCode") or body.get("room") or "").strip().upper()
            room = _get_room(code)
            if not room:
                return 404, {"error": "Rommet finnes ikke."}
            ok, err = room.start_game()
            if not ok:
                return 400, {"error": err or "Kunne ikke starte spillet."}
            return 200, {"ok": True, "state": room.serialize_host()}

        if path == "/api/quizshow/action":
            code = str(body.get("roomCode") or body.get("room") or "").strip().upper()
            pid = str(body.get("playerId") or "").strip()
            action = str(body.get("action") or "").strip()
            payload = body.get("payload") if isinstance(body.get("payload"), dict) else {}
            room = _get_room(code)
            if not room:
                return 404, {"error": "Rommet finnes ikke."}
            ok, err = room.handle_player_action(pid, action, payload)
            if not ok:
                return 400, {"error": err or "Handling avvist."}
            return 200, {"ok": True, "state": room.serialize_player(pid)}

        if path == "/api/quizshow/host-action":
            code = str(body.get("roomCode") or body.get("room") or "").strip().upper()
            action = str(body.get("action") or "").strip()
            payload = body.get("payload") if isinstance(body.get("payload"), dict) else {}
            room = _get_room(code)
            if not room:
                return 404, {"error": "Rommet finnes ikke."}
            ok, err = room.handle_host_action(action, payload)
            if not ok:
                return 400, {"error": err or "Handling avvist."}
            return 200, {"ok": True, "state": room.serialize_host()}

        return None

