"""
Quiz API – Unified Backend for NTNU Games Fagquiz (Jeopardy & Bezzerwizzer).
Auto-discovers subjects inside games/Quiz/Info/<SUBJECT>/questions.json.
Supports:
- Storskjerm + Mobiler (Kahoot-style): Big screen hosts board & QR code, players join & play from phones
- Solo Study Mode: 1 player practicing directly on one screen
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
from games.Quiz.Gamemode.Fritekst.engine import FritekstEngine
from games.Quiz.qr import generate_qr_svg

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
INFO_DIR = os.path.join(BASE_DIR, "Info")

PLAYER_COLORS = [
    "#38bdf8", "#f59e0b", "#10b981", "#ef4444",
    "#a855f7", "#06b6d4", "#ec4899", "#84cc16",
    "#fb923c", "#6366f1", "#14b8a6", "#f43f5e",
]

QUIZ_ROOM_CODES = [
    "KANT", "MILL", "KUHN", "HUME", "ETIK", "TENK", "QUIZ", "EXPH",
    "NORM", "LOGI", "KRIT", "DYDD", "PLIK", "VITA", "SANN", "BEVI",
    "TEST", "NTNU", "GLOS", "FAGQ", "KODE", "SPIL", "LERE", "STUD",
]

KNOWN_SUBJECT_META: Dict[str, Dict[str, str]] = {
    "ALGDAT": {
        "code": "TDT4120",
        "name": "AlgDat",
        "fullName": "Algoritmer og datastrukturer",
        "description": "Kommer snart – legg til pensum og questions.json i Info/ALGDAT.",
    },
    "EXPHIL": {
        "code": "EXPH0600",
        "name": "Exphil",
        "fullName": "Examen Philosophicum (NTNU)",
        "description": "Argumentasjon, etikk, natur & teknologi, vitenskapsfilosofi, politikk og ingeniøretikk.",
    },
}

_subject_cache: Dict[str, Dict[str, Any]] = {}
_rooms: Dict[str, "QuizRoom"] = {}
_rooms_lock = threading.RLock()


def load_subject(subject_id: str) -> Optional[Dict[str, Any]]:
    sid = (subject_id or "EXPHIL").strip().upper()
    q_path = os.path.join(INFO_DIR, sid, "questions.json")
    if not os.path.isfile(q_path) and os.path.isdir(INFO_DIR):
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

    for entry in sorted(os.listdir(INFO_DIR)):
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
                "ready": False,
                "questionCount": 0,
                "categories": [],
            })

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
        "targetScore": 20,
        "useChips": True,
        # Fritekst (AI-graded essay) settings
        "essayRounds": 3,
        "difficulty": "medium",
    }


def _generate_room_code() -> str:
    available = [w for w in QUIZ_ROOM_CODES if w not in _rooms]
    if available:
        return random.choice(available)
    letters = "ABCDEFGHJKLMNPQRSTUVWXYZ"
    for _ in range(100):
        code = "".join(random.choice(letters) for _ in range(4))
        if code not in _rooms:
            return code
    return uuid.uuid4().hex[:4].upper()


class QuizRoom:
    def __init__(self, code: str, is_host_screen: bool = True, is_local: bool = False) -> None:
        self.code = code.upper()
        self.host_token = uuid.uuid4().hex
        self.is_host_screen = is_host_screen  # True = Kahoot-style shared display + phones
        self.is_local = is_local              # True = Solo on one device
        self.lock = threading.RLock()
        self.version = 1
        self.created_at = time.time()
        self.last_active = time.time()

        self.status = "lobby"  # lobby | playing | finished
        self.settings: Dict[str, Any] = default_settings("EXPHIL")
        self.players: Dict[str, Dict[str, Any]] = {}
        self.player_order: List[str] = []
        self.engine: Optional[Any] = None

    def bump(self) -> None:
        self.version += 1
        self.last_active = time.time()

    def add_player(
        self,
        name: str,
        player_id: Optional[str] = None,
        color: Optional[str] = None,
    ) -> Dict[str, Any]:
        with self.lock:
            clean_name = (name or "").strip()[:18]
            # Reconnect if matching existing playerId
            if player_id and player_id in self.players:
                if clean_name:
                    self.players[player_id]["name"] = clean_name
                self.bump()
                return self.players[player_id]

            idx = len(self.player_order)
            pid = player_id or f"qp_{uuid.uuid4().hex[:8]}"
            if not clean_name:
                clean_name = f"Spiller {idx + 1}"
            # Avoid duplicate names
            existing_names = {p["name"].lower() for p in self.players.values()}
            if clean_name.lower() in existing_names:
                suffix = 2
                while f"{clean_name} {suffix}".lower() in existing_names:
                    suffix += 1
                clean_name = f"{clean_name} {suffix}"[:18]

            used_colors = {p["color"] for p in self.players.values()}
            picked_color = color
            if not picked_color:
                for c in PLAYER_COLORS:
                    if c not in used_colors:
                        picked_color = c
                        break
            if not picked_color:
                picked_color = PLAYER_COLORS[idx % len(PLAYER_COLORS)]

            pdata = {
                "id": pid,
                "name": clean_name,
                "color": picked_color,
                "score": 0,
                "correctCount": 0,
                "answeredCount": 0,
            }
            self.players[pid] = pdata
            self.player_order.append(pid)
            self.bump()
            return pdata

    def remove_player(self, pid: str) -> None:
        with self.lock:
            if pid in self.players:
                del self.players[pid]
            if pid in self.player_order:
                self.player_order.remove(pid)
            if self.engine and hasattr(self.engine, "player_order"):
                if pid in self.engine.player_order:
                    self.engine.player_order.remove(pid)
            self.bump()

    def update_settings(self, new_settings: Dict[str, Any]) -> Dict[str, Any]:
        with self.lock:
            if self.status != "lobby":
                return {"ok": False, "error": "Innstillinger kan bare endres før spillet starter."}

            subj_id = str(new_settings.get("subject", self.settings["subject"])).strip().upper()
            subj = load_subject(subj_id)
            if not subj:
                return {"ok": False, "error": f"Faget '{subj_id}' har ingen spørsmål enda."}

            if subj_id != self.settings["subject"]:
                self.settings["subject"] = subj_id
                self.settings["categories"] = [c["id"] for c in subj.get("categories", [])]

            if "gamemode" in new_settings and new_settings["gamemode"] in ("jeopardy", "bezzerwizzer", "fritekst"):
                self.settings["gamemode"] = new_settings["gamemode"]

            if "categories" in new_settings and isinstance(new_settings["categories"], list):
                valid_ids = {c["id"] for c in subj.get("categories", [])}
                filtered = [cid for cid in new_settings["categories"] if cid in valid_ids]
                if filtered:
                    self.settings["categories"] = filtered

            if new_settings.get("boardSize") is not None:
                try:
                    bs = int(new_settings["boardSize"])
                    if bs in (4, 5):
                        self.settings["boardSize"] = bs
                except (TypeError, ValueError):
                    pass

            if new_settings.get("timer") is not None:
                try:
                    t = int(new_settings["timer"])
                    if t in (0, 15, 20, 25, 30, 40, 45, 60, 90, 120, 180, 300):
                        self.settings["timer"] = t
                except (TypeError, ValueError):
                    pass

            for bool_key in ("negativePoints", "dailyDoubles", "finalJeopardy", "useChips"):
                if bool_key in new_settings:
                    self.settings[bool_key] = bool(new_settings[bool_key])

            if "answerMode" in new_settings and new_settings["answerMode"] in ("all", "turn"):
                self.settings["answerMode"] = new_settings["answerMode"]

            if new_settings.get("targetScore") is not None:
                try:
                    ts = int(new_settings["targetScore"])
                    self.settings["targetScore"] = max(10, min(40, ts))
                except (TypeError, ValueError):
                    pass

            if new_settings.get("essayRounds") is not None:
                try:
                    er = int(new_settings["essayRounds"])
                    self.settings["essayRounds"] = max(1, min(10, er))
                except (TypeError, ValueError):
                    pass

            if new_settings.get("difficulty") in ("easy", "medium", "hard", "mixed"):
                self.settings["difficulty"] = new_settings["difficulty"]

            self.bump()
            return {"ok": True, "settings": self.settings}

    def _on_engine_async_update(self) -> None:
        with self.lock:
            if self.engine and getattr(self.engine, "phase", "") == "finished":
                self.status = "finished"
            self.bump()

    def start_game(self, override_settings: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        with self.lock:
            if override_settings:
                res = self.update_settings(override_settings)
                if not res.get("ok"):
                    return res

            if not self.player_order:
                return {"ok": False, "error": "Minst én spiller må koble til før spillet starter."}

            subj = load_subject(self.settings["subject"])
            if not subj:
                return {"ok": False, "error": "Fant ikke valgt fag."}

            for p in self.players.values():
                p["score"] = 0
                p["correctCount"] = 0
                p["answeredCount"] = 0

            gm = self.settings.get("gamemode", "jeopardy")
            if gm == "bezzerwizzer":
                self.engine = BezzerwizzerEngine(subj, self.players, self.player_order, self.settings)
            elif gm == "fritekst":
                self.engine = FritekstEngine(
                    subj,
                    self.players,
                    self.player_order,
                    self.settings,
                    on_async_update=self._on_engine_async_update,
                )
            else:
                self.engine = JeopardyEngine(subj, self.players, self.player_order, self.settings)

            self.status = "playing"
            self.bump()
            return {"ok": True}

    def reset_to_lobby(self) -> None:
        with self.lock:
            self.status = "lobby"
            self.engine = None
            for p in self.players.values():
                p["score"] = 0
                p["correctCount"] = 0
                p["answeredCount"] = 0
            self.bump()

    def handle_action(
        self,
        player_id: str,
        host_token: str,
        action: str,
        payload: Dict[str, Any],
    ) -> Dict[str, Any]:
        with self.lock:
            is_host = self.is_local or (bool(host_token) and host_token == self.host_token)

            if action == "play_again":
                if not is_host:
                    return {"ok": False, "error": "Kun vertsskjermen kan starte nytt spill."}
                self.reset_to_lobby()
                return {"ok": True}

            if self.status != "playing" or not self.engine:
                return {"ok": False, "error": "Spillet har ikke startet enda."}

            res = self.engine.handle_action(player_id, is_host, action, payload)
            if res.get("ok"):
                if getattr(self.engine, "phase", "") == "finished":
                    self.status = "finished"
                if not res.get("silent"):
                    self.bump()
            return res

    def get_public_state(self, viewer_id: Optional[str] = None, host_token: Optional[str] = None) -> Dict[str, Any]:
        with self.lock:
            if self.engine and self.status == "playing":
                changed = self.engine.tick()
                if getattr(self.engine, "phase", "") == "finished":
                    self.status = "finished"
                    changed = True
                if changed:
                    self.bump()

            is_host = self.is_local or (bool(host_token) and host_token == self.host_token)
            if self.is_local:
                role = "solo"
            elif is_host and viewer_id and viewer_id in self.players:
                role = "host_player"
            elif is_host:
                role = "host"
            else:
                role = "player"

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
            } if subj else None

            return {
                "ok": True,
                "roomCode": self.code,
                "role": role,
                "isHost": is_host,
                "isHostScreen": self.is_host_screen,
                "isLocal": self.is_local,
                "status": self.status,
                "version": self.version,
                "settings": self.settings,
                "subjectInfo": subject_info,
                "players": players_list,
                "leaderboard": sorted_leaderboard,
                "me": self.players.get(viewer_id) if viewer_id else None,
                "game": self.engine.get_public_state(viewer_id) if self.engine else None,
                "serverTime": time.time(),
            }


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
                        "tagline": "Strategisk brettquiz med 100-500 poeng, Dobbel sjanse og Finale",
                    },
                    {
                        "id": "bezzerwizzer",
                        "name": "Bezzerwizzer",
                        "tagline": "Prioriter 4 kategorier fra 1-4 poeng, stjel med B-brikke og bytt med ZWAP",
                    },
                    {
                        "id": "fritekst",
                        "name": "Fritekst",
                        "tagline": "Skriv på PC i 2 minutter og bli vurdert fra 0 til 1000 av KI-agent",
                    },
                ],
            }

        if path == "/api/quiz/qr":
            url = (query.get("url", [""])[0] or "").strip()
            if not url or len(url) > 106:
                return 400, {"ok": False, "error": "Ugyldig URL for QR-kode."}
            return 200, {"ok": True, "svg": generate_qr_svg(url)}

        if path == "/api/quiz/state":
            code = (query.get("room", [""])[0] or query.get("code", [""])[0] or "").strip().upper()
            pid = (query.get("player", [""])[0] or query.get("playerId", [""])[0] or "").strip()
            htoken = (query.get("hostToken", [""])[0] or "").strip()
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Quiz-rommet finnes ikke eller er utløpt."}
            return 200, room.get_public_state(viewer_id=pid, host_token=htoken)

        return None

    @staticmethod
    def handle_post(path: str, body: Dict[str, Any]) -> Optional[Tuple[int, Any]]:
        QuizAPI._clean_expired_rooms()

        if path == "/api/quiz/create-host":
            settings = body.get("settings") or {}
            origin = str(body.get("origin") or "").strip().rstrip("/")
            join_as_player = bool(body.get("joinAsPlayer")) or (settings.get("gamemode") == "fritekst")
            host_player_name = (body.get("playerName") or "").strip()
            with _rooms_lock:
                code = _generate_room_code()
                room = QuizRoom(code=code, is_host_screen=not join_as_player, is_local=False)
                if settings:
                    res = room.update_settings(settings)
                    if not res.get("ok"):
                        return 400, res
                host_pdata = None
                if join_as_player:
                    host_pdata = room.add_player(name=host_player_name or "Vert")
                _rooms[code] = room

            join_origin = origin
            if join_origin and ("localhost" in join_origin or "127.0.0.1" in join_origin):
                try:
                    import socket
                    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
                    s.settimeout(0.2)
                    s.connect(("8.8.8.8", 80))
                    lan_ip = s.getsockname()[0]
                    s.close()
                    if lan_ip and not lan_ip.startswith("127."):
                        join_origin = join_origin.replace("localhost", lan_ip).replace("127.0.0.1", lan_ip)
                except Exception:
                    pass

            join_url = f"{join_origin}/quiz/?join={code}" if join_origin else f"/quiz/?join={code}"
            qr_svg = generate_qr_svg(join_url) if len(join_url) <= 106 else ""
            host_pid = host_pdata["id"] if host_pdata else None
            return 200, {
                "ok": True,
                "roomCode": code,
                "hostToken": room.host_token,
                "playerId": host_pid,
                "joinUrl": join_url,
                "qrSvg": qr_svg,
                "state": room.get_public_state(viewer_id=host_pid, host_token=room.host_token),
            }

        if path == "/api/quiz/join":
            code = (body.get("roomCode") or "").strip().upper()
            name = (body.get("playerName") or "").strip()
            existing_pid = (body.get("playerId") or "").strip() or None
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": f"Fant ikke quiz-rom med kode '{code}'."}
            if room.is_local:
                return 400, {"ok": False, "error": "Dette er en solo-økt og kan ikke kobles til fra mobil."}
            if room.status != "lobby" and not (existing_pid and existing_pid in room.players):
                return 400, {"ok": False, "error": "Spillet er allerede i gang."}

            pdata = room.add_player(name=name, player_id=existing_pid)
            return 200, {
                "ok": True,
                "roomCode": room.code,
                "playerId": pdata["id"],
                "playerName": pdata["name"],
                "state": room.get_public_state(viewer_id=pdata["id"]),
            }

        if path == "/api/quiz/kick":
            code = (body.get("roomCode") or "").strip().upper()
            htoken = (body.get("hostToken") or "").strip()
            pid = (body.get("playerId") or "").strip() or None
            target_pid = (body.get("targetPlayerId") or "").strip()
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Quiz-rommet finnes ikke."}
            if htoken != room.host_token:
                return 403, {"ok": False, "error": "Kun verten kan fjerne spillere."}
            room.remove_player(target_pid)
            return 200, {"ok": True, "state": room.get_public_state(viewer_id=pid, host_token=htoken)}

        if path == "/api/quiz/create-local":
            name = (body.get("playerName") or "Deg").strip() or "Deg"
            settings = body.get("settings") or {}
            with _rooms_lock:
                code = "S" + uuid.uuid4().hex[:5].upper()
                room = QuizRoom(code=code, is_host_screen=False, is_local=True)
                pdata = room.add_player(name=name, player_id="solo_1")
                res = room.start_game(settings)
                if not res.get("ok"):
                    return 400, res
                _rooms[code] = room
            return 200, {
                "ok": True,
                "roomCode": code,
                "playerId": pdata["id"],
                "hostToken": room.host_token,
                "state": room.get_public_state(viewer_id=pdata["id"], host_token=room.host_token),
            }

        if path == "/api/quiz/update-settings":
            code = (body.get("roomCode") or "").strip().upper()
            htoken = (body.get("hostToken") or "").strip()
            pid = (body.get("playerId") or "").strip() or None
            settings = body.get("settings") or {}
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Quiz-rommet finnes ikke."}
            if not room.is_local and htoken != room.host_token:
                return 403, {"ok": False, "error": "Kun vertsskjermen kan endre innstillinger."}
            res = room.update_settings(settings)
            if not res.get("ok"):
                return 400, res
            return 200, {"ok": True, "state": room.get_public_state(viewer_id=pid, host_token=htoken)}

        if path == "/api/quiz/start":
            code = (body.get("roomCode") or "").strip().upper()
            htoken = (body.get("hostToken") or "").strip()
            pid = (body.get("playerId") or "").strip() or None
            settings = body.get("settings")
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Quiz-rommet finnes ikke."}
            if not room.is_local and htoken != room.host_token:
                return 403, {"ok": False, "error": "Kun vertsskjermen kan starte spillet."}
            res = room.start_game(settings)
            if not res.get("ok"):
                return 400, res
            return 200, {"ok": True, "state": room.get_public_state(viewer_id=pid, host_token=htoken)}

        if path == "/api/quiz/action":
            code = (body.get("roomCode") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            htoken = (body.get("hostToken") or "").strip()
            action = (body.get("action") or "").strip()
            payload = body.get("payload") or {}
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Quiz-rommet finnes ikke."}
            res = room.handle_action(pid, htoken, action, payload)
            if not res.get("ok"):
                return 400, res
            return 200, {"ok": True, "state": room.get_public_state(viewer_id=pid, host_token=htoken)}

        if path == "/api/quiz/leave":
            code = (body.get("roomCode") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            with _rooms_lock:
                room = _rooms.get(code)
            if room and pid:
                room.remove_player(pid)
            return 200, {"ok": True}

        return None
