"""
Quiz API – Unified Backend for NTNU Games Fagquiz (Jeopardy & Bezzerwizzer).
Auto-discovers subjects inside games/Quiz/Info/<SUBJECT>/questions.json.
Supports:
- Solo Study Mode (1 player)
- Local Pass-and-Play (2-6 players on one screen)
- Party Lounge Multi-Device Multiplayer (1-16 players on phones/PC)
Settings are always chosen inside the Quiz game once launched!
"""

import json
import os
import random
import threading
import time
import uuid
from typing import Any, Dict, List, Optional, Tuple

from games.Quiz.Gamemode.Jeopardy.engine import JeopardyEngine
from games.Quiz.Gamemode.Bezzerwizzer.engine import BezzerwizzerEngine

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
INFO_DIR = os.path.join(BASE_DIR, "Info")

PLAYER_COLORS = [
    "#38bdf8", "#f59e0b", "#10b981", "#ef4444",
    "#a855f7", "#06b6d4", "#ec4899", "#84cc16",
    "#fb923c", "#6366f1", "#14b8a6", "#f43f5e",
]

# Known friendly metadata for empty subject folders (future subjects)
KNOWN_SUBJECT_META: Dict[str, Dict[str, str]] = {
    "ALGDAT": {
        "code": "TDT4120",
        "name": "AlgDat",
        "fullName": "Algoritmer og datastrukturer",
        "description": "Kommer snart – legg til pensum og questions.json i Info/ALGDAT.",
        "icon": "🧮",
    },
    "EXPHIL": {
        "code": "EXPH0600",
        "name": "Exphil",
        "fullName": "Examen Philosophicum (NTNU)",
        "description": "Argumentasjon, etikk, natur & teknologi, vitenskapsfilosofi, politikk og ingeniøretikk.",
        "icon": "🏛️",
    },
}

_subject_cache: Dict[str, Dict[str, Any]] = {}
_rooms: Dict[str, "QuizRoom"] = {}
_rooms_lock = threading.RLock()


def load_subject(subject_id: str) -> Optional[Dict[str, Any]]:
    sid = (subject_id or "EXPHIL").strip().upper()
    q_path = os.path.join(INFO_DIR, sid, "questions.json")
    if not os.path.isfile(q_path):
        # Case-insensitive folder lookup
        if os.path.isdir(INFO_DIR):
            for entry in os.listdir(INFO_DIR):
                if entry.upper() == sid:
                    cand = os.path.join(INFO_DIR, entry, "questions.json")
                    if os.path.isfile(cand):
                        q_path = cand
                        break
    if not os.path.isfile(q_path):
        return None

    mtime = os.path.getmtime(q_path)
    cached = _subject_cache.get(sid)
    if cached and cached.get("_mtime") == mtime:
        return cached

    with open(q_path, "r", encoding="utf-8") as f:
        data = json.load(f)
    data["_mtime"] = mtime
    _subject_cache[sid] = data
    return data


def list_subjects() -> List[Dict[str, Any]]:
    results: List[Dict[str, Any]] = []
    if not os.path.isdir(INFO_DIR):
        return results

    entries = sorted(os.listdir(INFO_DIR))
    for entry in entries:
        full = os.path.join(INFO_DIR, entry)
        if not os.path.isdir(full):
            continue
        sid = entry.upper()
        data = load_subject(sid)
        if data:
            results.append({
                "id": data.get("id", sid),
                "code": data.get("code", sid),
                "name": data.get("name", sid),
                "fullName": data.get("fullName", sid),
                "description": data.get("description", ""),
                "icon": data.get("icon", "📚"),
                "ready": True,
                "questionCount": len(data.get("questions", [])),
                "categories": data.get("categories", []),
            })
        else:
            meta = KNOWN_SUBJECT_META.get(sid, {})
            results.append({
                "id": sid,
                "code": meta.get("code", sid),
                "name": meta.get("name", entry),
                "fullName": meta.get("fullName", entry),
                "description": meta.get("description", "Ingen spørsmål lagt til enda."),
                "icon": meta.get("icon", "📘"),
                "ready": False,
                "questionCount": 0,
                "categories": [],
            })

    # Put ready subjects first, EXPHIL at the top
    results.sort(key=lambda s: (0 if s["ready"] else 1, 0 if s["id"] == "EXPHIL" else 1, s["name"]))
    return results


def default_settings(subject_id: str = "EXPHIL") -> Dict[str, Any]:
    subj = load_subject(subject_id)
    cats = [c["id"] for c in subj.get("categories", [])] if subj else []
    return {
        "subject": subject_id,
        "gamemode": "jeopardy",  # jeopardy | bezzerwizzer
        "categories": cats,
        # Jeopardy settings
        "boardSize": 5,
        "timer": 25,
        "negativePoints": False,
        "dailyDoubles": True,
        "finalJeopardy": True,
        "answerMode": "all",  # all | turn
        # Bezzerwizzer settings
        "rounds": 3,
        "useChips": True,
    }


class QuizRoom:
    def __init__(self, code: str, host_id: str, is_party_room: bool = False, is_local: bool = False) -> None:
        self.code = code.upper()
        self.host_id = host_id
        self.is_party_room = is_party_room
        self.is_local = is_local
        self.lock = threading.RLock()
        self.version = 1
        self.created_at = time.time()
        self.last_active = time.time()

        self.status = "setup"  # setup | playing | finished
        self.settings: Dict[str, Any] = default_settings("EXPHIL")
        self.players: Dict[str, Dict[str, Any]] = {}
        self.player_order: List[str] = []
        self.engine: Optional[Any] = None

    def bump(self) -> None:
        self.version += 1
        self.last_active = time.time()

    def add_player(
        self,
        pid: str,
        name: str,
        avatar: str = "",
        color: Optional[str] = None,
        is_host: bool = False,
    ) -> None:
        with self.lock:
            if pid not in self.players:
                idx = len(self.player_order)
                self.players[pid] = {
                    "id": pid,
                    "name": (name or f"Spiller {idx + 1}")[:20],
                    "avatar": avatar or "",
                    "color": color or PLAYER_COLORS[idx % len(PLAYER_COLORS)],
                    "isHost": is_host,
                    "score": 0,
                    "correctCount": 0,
                    "answeredCount": 0,
                }
                self.player_order.append(pid)
                self.bump()

    def remove_player(self, pid: str) -> None:
        with self.lock:
            if pid in self.players:
                del self.players[pid]
            if pid in self.player_order:
                self.player_order.remove(pid)
            if self.engine and hasattr(self.engine, "player_order"):
                if pid in self.engine.player_order:
                    self.engine.player_order.remove(pid)
            if not self.player_order:
                self.status = "finished"
            elif self.host_id == pid:
                self.host_id = self.player_order[0]
                self.players[self.host_id]["isHost"] = True
            self.bump()

    def update_settings(self, new_settings: Dict[str, Any]) -> Dict[str, Any]:
        with self.lock:
            if self.status != "setup":
                return {"ok": False, "error": "Innstillinger kan bare endres før spillet starter."}

            subj_id = str(new_settings.get("subject", self.settings["subject"])).strip().upper()
            subj = load_subject(subj_id)
            if not subj:
                return {"ok": False, "error": f"Faget '{subj_id}' har ingen spørsmål enda."}

            if subj_id != self.settings["subject"]:
                self.settings["subject"] = subj_id
                self.settings["categories"] = [c["id"] for c in subj.get("categories", [])]

            if "gamemode" in new_settings and new_settings["gamemode"] in ("jeopardy", "bezzerwizzer"):
                self.settings["gamemode"] = new_settings["gamemode"]

            if "categories" in new_settings and isinstance(new_settings["categories"], list):
                valid_ids = {c["id"] for c in subj.get("categories", [])}
                filtered = [cid for cid in new_settings["categories"] if cid in valid_ids]
                if filtered:
                    self.settings["categories"] = filtered

            if "boardSize" in new_settings:
                bs = int(new_settings["boardSize"])
                if bs in (4, 5):
                    self.settings["boardSize"] = bs

            if "timer" in new_settings:
                t = int(new_settings["timer"])
                if t in (0, 15, 20, 25, 30, 40, 45, 60):
                    self.settings["timer"] = t

            for bool_key in ("negativePoints", "dailyDoubles", "finalJeopardy", "useChips"):
                if bool_key in new_settings:
                    self.settings[bool_key] = bool(new_settings[bool_key])

            if "answerMode" in new_settings and new_settings["answerMode"] in ("all", "turn"):
                self.settings["answerMode"] = new_settings["answerMode"]

            if "rounds" in new_settings:
                r = int(new_settings["rounds"])
                self.settings["rounds"] = max(1, min(5, r))

            self.bump()
            return {"ok": True, "settings": self.settings}

    def start_game(self, override_settings: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        with self.lock:
            if override_settings:
                res = self.update_settings(override_settings)
                if not res.get("ok"):
                    return res

            subj = load_subject(self.settings["subject"])
            if not subj:
                return {"ok": False, "error": "Fant ikke valgt fag."}

            # Reset player scores
            for p in self.players.values():
                p["score"] = 0
                p["correctCount"] = 0
                p["answeredCount"] = 0

            gm = self.settings.get("gamemode", "jeopardy")
            if gm == "bezzerwizzer":
                self.engine = BezzerwizzerEngine(subj, self.players, self.player_order, self.settings)
            else:
                self.engine = JeopardyEngine(subj, self.players, self.player_order, self.settings)

            self.status = "playing"
            self.bump()
            return {"ok": True}

    def reset_to_setup(self) -> None:
        with self.lock:
            self.status = "setup"
            self.engine = None
            for p in self.players.values():
                p["score"] = 0
                p["correctCount"] = 0
                p["answeredCount"] = 0
            self.bump()

    def handle_action(self, player_id: str, action: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        with self.lock:
            if action == "play_again":
                is_host = self.is_local or (player_id == self.host_id)
                if not is_host:
                    return {"ok": False, "error": "Kun verten kan starte et nytt spill."}
                self.reset_to_setup()
                return {"ok": True}

            if self.status != "playing" or not self.engine:
                return {"ok": False, "error": "Spillet har ikke startet enda."}

            # In local pass-and-play, allow acting on behalf of the requested playerId
            effective_pid = payload.get("asPlayerId") if self.is_local and payload.get("asPlayerId") else player_id
            is_host = self.is_local or (effective_pid == self.host_id) or (player_id == self.host_id)

            res = self.engine.handle_action(effective_pid, is_host, action, payload)
            if res.get("ok"):
                if getattr(self.engine, "phase", "") == "finished":
                    self.status = "finished"
                self.bump()
            return res

    def get_public_state(self, viewer_id: Optional[str] = None) -> Dict[str, Any]:
        with self.lock:
            if self.engine and self.status == "playing":
                changed = self.engine.tick()
                if getattr(self.engine, "phase", "") == "finished":
                    self.status = "finished"
                    changed = True
                if changed:
                    self.bump()

            players_list = [
                self.players[pid] for pid in self.player_order if pid in self.players
            ]
            sorted_leaderboard = sorted(
                players_list,
                key=lambda p: (-p["score"], -p.get("correctCount", 0), p["name"]),
            )

            subj = load_subject(self.settings["subject"])
            subject_info = {
                "id": subj["id"],
                "code": subj.get("code", subj["id"]),
                "name": subj.get("name", subj["id"]),
                "fullName": subj.get("fullName", subj["id"]),
                "icon": subj.get("icon", "🏛️"),
            } if subj else None

            return {
                "ok": True,
                "roomCode": self.code,
                "isPartyRoom": self.is_party_room,
                "isLocal": self.is_local,
                "status": self.status,
                "version": self.version,
                "hostId": self.host_id,
                "isHost": self.is_local or (viewer_id == self.host_id),
                "settings": self.settings,
                "subjectInfo": subject_info,
                "players": players_list,
                "leaderboard": sorted_leaderboard,
                "game": self.engine.get_public_state(viewer_id) if self.engine else None,
                "serverTime": time.time(),
            }


def create_party_quiz_room(code: str, party_players: Dict[str, Dict[str, Any]], host_id: str) -> QuizRoom:
    """Called by PartyAPI when host selects Quiz in the Party Lounge."""
    with _rooms_lock:
        q_room = QuizRoom(code=code, host_id=host_id, is_party_room=True, is_local=False)
        # Add host first
        if host_id in party_players:
            hp = party_players[host_id]
            q_room.add_player(
                pid=host_id,
                name=hp.get("name", "Vert"),
                avatar=hp.get("avatar", ""),
                color=hp.get("color"),
                is_host=True,
            )
        for pid, pdata in party_players.items():
            if pid != host_id:
                q_room.add_player(
                    pid=pid,
                    name=pdata.get("name", "Spiller"),
                    avatar=pdata.get("avatar", ""),
                    color=pdata.get("color"),
                    is_host=False,
                )
        _rooms[code.upper()] = q_room
        return q_room


class QuizAPI:
    @staticmethod
    def _clean_expired_rooms() -> None:
        now = time.time()
        with _rooms_lock:
            expired = [code for code, r in _rooms.items() if now - r.last_active > 7200]
            for code in expired:
                del _rooms[code]

    @staticmethod
    def handle_get(path: str, query: Dict[str, Any]) -> Optional[Tuple[int, Any]]:
        QuizAPI._clean_expired_rooms()

        if path == "/api/quiz/subjects":
            return 200, {
                "ok": True,
                "subjects": list_subjects(),
                "gamemodes": [
                    {
                        "id": "jeopardy",
                        "name": "Jeopardy",
                        "tagline": "Strategisk brettquiz med 100–500 poeng, Dobbel sjanse og Finale",
                        "icon": "🎯",
                    },
                    {
                        "id": "bezzerwizzer",
                        "name": "Bezzerwizzer",
                        "tagline": "Prioriter 4 kategorier fra 1–4 poeng, stjel med B-brikke og bytt med ZWAP",
                        "icon": "⚡",
                    },
                ],
            }

        if path == "/api/quiz/state":
            code = (query.get("room", [""])[0] or query.get("code", [""])[0] or "").strip().upper()
            pid = (query.get("player", [""])[0] or query.get("playerId", [""])[0] or "").strip()
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Quiz-rommet finnes ikke."}
            return 200, room.get_public_state(pid)

        return None

    @staticmethod
    def handle_post(path: str, body: Dict[str, Any]) -> Optional[Tuple[int, Any]]:
        QuizAPI._clean_expired_rooms()

        if path == "/api/quiz/create-local":
            raw_players = body.get("players") or [{"name": "Deg"}]
            settings = body.get("settings") or {}
            code = "L" + uuid.uuid4().hex[:5].upper()
            first_pid = "lp_1"
            room = QuizRoom(code=code, host_id=first_pid, is_party_room=False, is_local=True)
            for idx, p in enumerate(raw_players[:8]):
                pid = f"lp_{idx + 1}"
                name = str(p.get("name") or f"Spiller {idx + 1}").strip()[:20] or f"Spiller {idx + 1}"
                room.add_player(
                    pid=pid,
                    name=name,
                    avatar=p.get("avatar", ""),
                    color=p.get("color") or PLAYER_COLORS[idx % len(PLAYER_COLORS)],
                    is_host=(idx == 0),
                )
            res = room.start_game(settings)
            if not res.get("ok"):
                return 400, res
            with _rooms_lock:
                _rooms[code] = room
            return 200, {
                "ok": True,
                "roomCode": code,
                "playerId": first_pid,
                "state": room.get_public_state(first_pid),
            }

        if path == "/api/quiz/update-settings":
            code = (body.get("roomCode") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            settings = body.get("settings") or {}
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Quiz-rommet finnes ikke."}
            if not room.is_local and pid != room.host_id:
                return 403, {"ok": False, "error": "Kun verten kan endre innstillinger."}
            res = room.update_settings(settings)
            if not res.get("ok"):
                return 400, res
            return 200, {"ok": True, "state": room.get_public_state(pid)}

        if path == "/api/quiz/start":
            code = (body.get("roomCode") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            settings = body.get("settings")
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Quiz-rommet finnes ikke."}
            if not room.is_local and pid != room.host_id:
                return 403, {"ok": False, "error": "Kun verten kan starte spillet."}
            res = room.start_game(settings)
            if not res.get("ok"):
                return 400, res
            return 200, {"ok": True, "state": room.get_public_state(pid)}

        if path == "/api/quiz/action":
            code = (body.get("roomCode") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            action = (body.get("action") or "").strip()
            payload = body.get("payload") or {}
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Quiz-rommet finnes ikke."}
            res = room.handle_action(pid, action, payload)
            if not res.get("ok"):
                return 400, res
            return 200, {"ok": True, "state": room.get_public_state(pid)}

        if path == "/api/quiz/leave":
            code = (body.get("roomCode") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            with _rooms_lock:
                room = _rooms.get(code)
            if room and pid:
                room.remove_player(pid)
            return 200, {"ok": True}

        return None
