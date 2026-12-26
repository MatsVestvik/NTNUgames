"""
Resort Tennis – Backend room state, team assignment, scoreboard sync,
and mobile controller HUD integration.
"""

from __future__ import annotations

import random
import threading
import time
import uuid
from typing import Any, Dict, List, Optional, Tuple

ROOM_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
ROOM_TTL_SECONDS = 7200.0
POINT_LABELS = ("0", "15", "30", "40")

TEAM_COLORS = {
    "A": ["#0284c7", "#38bdf8"],
    "B": ["#e11d48", "#fb7185"],
}

BOT_NAMES = [
    "Kyst-Bot",
    "Sol-Bot",
    "Bølge-Bot",
    "Palme-Bot",
    "Serve-Bot",
]


def _clamp_int(val: Any, lo: int, hi: int, fallback: int) -> int:
    try:
        n = int(val)
    except (TypeError, ValueError):
        return fallback
    return max(lo, min(hi, n))


def _clamp_float(val: Any, lo: float, hi: float, fallback: float = 0.0) -> float:
    try:
        n = float(val)
    except (TypeError, ValueError):
        return fallback
    if n != n:
        return fallback
    return max(lo, min(hi, n))


def _compute_point_labels(points_a: int, points_b: int) -> Tuple[str, str]:
    pa = max(0, int(points_a))
    pb = max(0, int(points_b))
    if pa >= 3 and pb >= 3:
        if pa == pb:
            return "DEUCE", "DEUCE"
        if pa > pb:
            return "ADV", "40"
        return "40", "ADV"
    la = POINT_LABELS[pa] if pa < 4 else "40"
    lb = POINT_LABELS[pb] if pb < 4 else "40"
    return la, lb


def _is_phone_connected(room_code: str, player_id: str) -> bool:
    try:
        from games.f1.controller import KartControllerHub

        return bool(KartControllerHub.is_connected(room_code, player_id))
    except Exception:
        return False


def _gen_room_code() -> str:
    with _rooms_lock:
        for _ in range(80):
            code = "".join(random.choice(ROOM_ALPHABET) for _ in range(4))
            if code not in _rooms:
                return code
    return "".join(random.choice(ROOM_ALPHABET) for _ in range(6))


def _clean_expired_rooms() -> None:
    now = time.time()
    with _rooms_lock:
        stale = [
            code
            for code, room in _rooms.items()
            if (now - room.updated_at) > ROOM_TTL_SECONDS
        ]
        for code in stale:
            _rooms.pop(code, None)


class TennisRoom:
    """Thread-safe room state for a Resort Tennis match."""

    def __init__(
        self,
        code: str,
        host_id: str,
        host_name: str = "Vert",
        host_color: str = "#10b981",
        host_avatar: Optional[str] = None,
        games_to_win: int = 2,
        bot_difficulty: str = "medium",
        match_format: str = "auto",
    ) -> None:
        now = time.time()
        self.lock = threading.RLock()
        self.code = (code or "").strip().upper()
        self.host_id = (host_id or uuid.uuid4().hex[:10]).strip()
        self.status = "lobby"  # lobby | playing | finished | returned
        self.games_to_win = self._norm_games_to_win(games_to_win)
        self.bot_difficulty = self._norm_difficulty(bot_difficulty)
        self.match_format = self._norm_format(match_format)
        self.created_at = now
        self.updated_at = now
        self.seq = 1
        self.match_stats: Dict[str, Any] = {
            "acesA": 0,
            "acesB": 0,
            "winnersA": 0,
            "winnersB": 0,
            "longestRally": 0,
            "pointsPlayed": 0,
        }
        self.players: Dict[str, Dict[str, Any]] = {}
        self.scoreboard: Dict[str, Any] = self._default_scoreboard()

        self.players[self.host_id] = {
            "id": self.host_id,
            "name": (host_name or "Vert").strip()[:18] or "Vert",
            "color": (host_color or "#10b981").strip() or "#10b981",
            "avatar": host_avatar or "",
            "isHost": True,
            "isBot": False,
            "left": False,
            "team": "A",
            "slot": 0,
            "courtRole": "singles",
            "joinedAt": now,
            "lastInputSeq": 0,
            "lastSwing": None,
        }
        self.assign_teams()

    @staticmethod
    def _norm_games_to_win(val: Any) -> int:
        n = _clamp_int(val, 1, 3, 2)
        return n if n in (1, 2, 3) else 2

    @staticmethod
    def _norm_difficulty(val: Any) -> str:
        s = str(val or "medium").strip().lower()
        return s if s in ("easy", "medium", "hard") else "medium"

    @staticmethod
    def _norm_format(val: Any) -> str:
        s = str(val or "auto").strip().lower()
        return s if s in ("auto", "singles", "doubles") else "auto"

    @staticmethod
    def _default_scoreboard() -> Dict[str, Any]:
        return {
            "gamesA": 0,
            "gamesB": 0,
            "pointsA": 0,
            "pointsB": 0,
            "pointLabelA": "0",
            "pointLabelB": "0",
            "serverPlayerId": "",
            "serverTeam": "A",
            "awaitingServe": True,
            "banner": "Klar til kamp!",
            "winnerTeam": None,
        }

    def bump(self) -> None:
        self.seq += 1
        self.updated_at = time.time()

    def _active_humans(self) -> List[Dict[str, Any]]:
        humans = [
            p
            for p in self.players.values()
            if not p.get("isBot") and not p.get("left")
        ]
        humans.sort(key=lambda p: (0 if p.get("isHost") else 1, float(p.get("joinedAt", 0.0)), p.get("id", "")))
        return humans

    def _make_bot(self, bot_id: str, name: str, team: str, slot: int, role: str) -> Dict[str, Any]:
        palette = TEAM_COLORS.get(team, TEAM_COLORS["B"])
        color = palette[min(slot, len(palette) - 1)]
        return {
            "id": bot_id,
            "name": name,
            "color": color,
            "avatar": "",
            "isHost": False,
            "isBot": True,
            "left": False,
            "team": team,
            "slot": slot,
            "courtRole": role,
            "joinedAt": time.time(),
            "lastInputSeq": 0,
            "lastSwing": None,
        }

    def assign_teams(self) -> None:
        """Assign teams automatically:
        - 1 human: Team A vs AI (or 2v2 with AI partners if format == 'doubles')
        - 2 humans: P1 vs P2 singles (or 2v2 with AI partners if format == 'doubles')
        - 3–4 humans: 2v2 doubles (fill 4th slot with AI if 3 humans)
        """
        with self.lock:
            # Drop previous bots
            for pid in [k for k, v in self.players.items() if v.get("isBot")]:
                self.players.pop(pid, None)

            humans = self._active_humans()
            n_humans = len(humans)

            if n_humans == 0:
                return

            use_doubles = (n_humans >= 3) or (self.match_format == "doubles")
            # Keep at most 4 active court slots
            playing = humans[:4]

            if not use_doubles:
                # 1v1 singles
                if len(playing) == 1:
                    p0 = playing[0]
                    p0["team"] = "A"
                    p0["slot"] = 0
                    p0["courtRole"] = "singles"
                    bot_b = self._make_bot("bot-b0", BOT_NAMES[0], "B", 0, "singles")
                    self.players[bot_b["id"]] = bot_b
                else:
                    p0, p1 = playing[0], playing[1]
                    p0["team"] = "A"
                    p0["slot"] = 0
                    p0["courtRole"] = "singles"
                    p1["team"] = "B"
                    p1["slot"] = 0
                    p1["courtRole"] = "singles"
            else:
                # 2v2 doubles
                team_a: List[Dict[str, Any]] = []
                team_b: List[Dict[str, Any]] = []
                if len(playing) == 1:
                    team_a.append(playing[0])
                elif len(playing) == 2:
                    team_a.append(playing[0])
                    team_b.append(playing[1])
                elif len(playing) == 3:
                    team_a.extend([playing[0], playing[2]])
                    team_b.append(playing[1])
                else:
                    team_a.extend([playing[0], playing[2]])
                    team_b.extend([playing[1], playing[3]])

                bot_idx = 0
                while len(team_a) < 2:
                    bid = f"bot-a{len(team_a)}"
                    bot = self._make_bot(bid, BOT_NAMES[bot_idx % len(BOT_NAMES)], "A", len(team_a), "net")
                    self.players[bid] = bot
                    team_a.append(bot)
                    bot_idx += 1

                while len(team_b) < 2:
                    bid = f"bot-b{len(team_b)}"
                    role = "baseline" if len(team_b) == 0 else "net"
                    bot = self._make_bot(bid, BOT_NAMES[bot_idx % len(BOT_NAMES)], "B", len(team_b), role)
                    self.players[bid] = bot
                    team_b.append(bot)
                    bot_idx += 1

                for idx, p in enumerate(team_a):
                    p["team"] = "A"
                    p["slot"] = idx
                    p["courtRole"] = "baseline" if idx == 0 else "net"
                for idx, p in enumerate(team_b):
                    p["team"] = "B"
                    p["slot"] = idx
                    p["courtRole"] = "baseline" if idx == 0 else "net"

            # Overflow spectators if >4 humans
            for idx, extra in enumerate(humans[4:]):
                extra["team"] = "A" if idx % 2 == 0 else "B"
                extra["slot"] = 2 + idx
                extra["courtRole"] = "spectator"

            # Ensure server points to a valid on-court player
            cur_server = self.scoreboard.get("serverPlayerId")
            if not cur_server or cur_server not in self.players or self.players[cur_server].get("left"):
                first_a = next((p for p in self.players.values() if p.get("team") == "A" and p.get("slot") == 0 and not p.get("left")), None)
                if first_a:
                    self.scoreboard["serverPlayerId"] = first_a["id"]
                    self.scoreboard["serverTeam"] = "A"

    def add_or_update_player(
        self,
        player_id: Optional[str],
        name: str = "Spiller",
        color: Optional[str] = None,
        avatar: Optional[str] = None,
    ) -> Dict[str, Any]:
        with self.lock:
            pid = (player_id or "").strip() or uuid.uuid4().hex[:10]
            clean_name = (name or "Spiller").strip()[:18] or "Spiller"
            existing = self.players.get(pid)
            if existing and not existing.get("isBot"):
                existing["name"] = clean_name
                if color:
                    existing["color"] = str(color).strip()
                if avatar is not None:
                    existing["avatar"] = str(avatar)
                existing["left"] = False
                player = existing
            else:
                humans_count = len(self._active_humans())
                default_color = "#0284c7" if humans_count % 2 == 0 else "#e11d48"
                player = {
                    "id": pid,
                    "name": clean_name,
                    "color": (color or default_color).strip() or default_color,
                    "avatar": str(avatar or ""),
                    "isHost": pid == self.host_id,
                    "isBot": False,
                    "left": False,
                    "team": "A",
                    "slot": 0,
                    "courtRole": "singles",
                    "joinedAt": time.time(),
                    "lastInputSeq": 0,
                    "lastSwing": None,
                }
                self.players[pid] = player
            if self.status == "lobby":
                self.assign_teams()
            self.bump()
            return player

    def update_settings(self, body: Dict[str, Any]) -> None:
        with self.lock:
            if "gamesToWin" in body:
                self.games_to_win = self._norm_games_to_win(body.get("gamesToWin"))
            if "botDifficulty" in body:
                self.bot_difficulty = self._norm_difficulty(body.get("botDifficulty"))
            if "matchFormat" in body:
                self.match_format = self._norm_format(body.get("matchFormat"))
            self.assign_teams()
            self.bump()

    def start_match(self) -> None:
        with self.lock:
            self.assign_teams()
            self.status = "playing"
            self.match_stats = {
                "acesA": 0,
                "acesB": 0,
                "winnersA": 0,
                "winnersB": 0,
                "longestRally": 0,
                "pointsPlayed": 0,
            }
            first_a = next(
                (p for p in self.players.values() if p.get("team") == "A" and p.get("slot") == 0 and not p.get("left")),
                None,
            )
            server_id = first_a["id"] if first_a else self.host_id
            self.scoreboard = {
                "gamesA": 0,
                "gamesB": 0,
                "pointsA": 0,
                "pointsB": 0,
                "pointLabelA": "0",
                "pointLabelB": "0",
                "serverPlayerId": server_id,
                "serverTeam": "A",
                "awaitingServe": True,
                "banner": "Kampstart!",
                "winnerTeam": None,
            }
            self.bump()
        self.sync_controller_huds()

    def sync_scoreboard(self, body: Dict[str, Any]) -> None:
        with self.lock:
            sc = body.get("scoreboard") if isinstance(body.get("scoreboard"), dict) else body
            if "gamesA" in sc:
                self.scoreboard["gamesA"] = _clamp_int(sc.get("gamesA"), 0, 99, self.scoreboard["gamesA"])
            if "gamesB" in sc:
                self.scoreboard["gamesB"] = _clamp_int(sc.get("gamesB"), 0, 99, self.scoreboard["gamesB"])
            if "pointsA" in sc:
                self.scoreboard["pointsA"] = _clamp_int(sc.get("pointsA"), 0, 99, self.scoreboard["pointsA"])
            if "pointsB" in sc:
                self.scoreboard["pointsB"] = _clamp_int(sc.get("pointsB"), 0, 99, self.scoreboard["pointsB"])

            la, lb = _compute_point_labels(self.scoreboard["pointsA"], self.scoreboard["pointsB"])
            self.scoreboard["pointLabelA"] = str(sc.get("pointLabelA") or la)[:10]
            self.scoreboard["pointLabelB"] = str(sc.get("pointLabelB") or lb)[:10]

            if "serverPlayerId" in sc and sc.get("serverPlayerId"):
                self.scoreboard["serverPlayerId"] = str(sc.get("serverPlayerId"))
            if "serverTeam" in sc and str(sc.get("serverTeam")) in ("A", "B"):
                self.scoreboard["serverTeam"] = str(sc.get("serverTeam"))
            if "awaitingServe" in sc:
                self.scoreboard["awaitingServe"] = bool(sc.get("awaitingServe"))
            if "banner" in sc and sc.get("banner") is not None:
                self.scoreboard["banner"] = str(sc.get("banner"))[:64]

            winner = sc.get("winnerTeam", body.get("winnerTeam"))
            if winner in ("A", "B"):
                self.scoreboard["winnerTeam"] = winner
                self.status = "finished"
            elif body.get("status") in ("lobby", "playing", "finished", "returned"):
                self.status = str(body.get("status"))

            if isinstance(body.get("stats"), dict):
                st = body["stats"]
                for k in ("acesA", "acesB", "winnersA", "winnersB", "longestRally", "pointsPlayed"):
                    if k in st:
                        self.match_stats[k] = _clamp_int(st.get(k), 0, 9999, self.match_stats.get(k, 0))

            self.bump()
        self.sync_controller_huds()

    def record_input(self, player_id: str, body: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        with self.lock:
            p = self.players.get(player_id)
            if not p or p.get("left"):
                return None
            seq = _clamp_int(body.get("seq", p.get("lastInputSeq", 0) + 1), 0, 10_000_000, int(p.get("lastInputSeq", 0)) + 1)
            stype = str(body.get("swingType") or "normal").strip().lower()
            if stype not in ("normal", "forehand", "backhand", "lob", "smash", "serve"):
                stype = "normal"
            swing = {
                "seq": seq,
                "swingType": stype,
                "swingPower": _clamp_float(body.get("swingPower"), 0.0, 1.0, 0.7),
                "swingSpin": _clamp_float(body.get("swingSpin"), -1.0, 1.0, 0.0),
                "swingDir": _clamp_float(body.get("swingDir"), -1.0, 1.0, 0.0),
                "ts": time.time(),
            }
            p["lastInputSeq"] = max(int(p.get("lastInputSeq", 0)), seq)
            p["lastSwing"] = swing
            self.updated_at = time.time()
            return swing

    def rematch(self) -> None:
        with self.lock:
            self.start_match()

    def return_to_lounge(self) -> None:
        with self.lock:
            self.status = "returned"
            self.bump()
        try:
            from games.party.api import _rooms as party_rooms, _rooms_lock as party_lock

            with party_lock:
                p_room = party_rooms.get(self.code)
                if p_room:
                    with p_room.lock:
                        p_room.current_game = None
                        p_room.lounge_seq = int(getattr(p_room, "lounge_seq", 0)) + 1
        except Exception:
            pass
        self.sync_controller_huds()

    def sync_controller_huds(self) -> None:
        """Push live Tennis scoreboard & serve prompt to all connected phone controllers."""
        try:
            from games.f1.controller import KartControllerHub
        except Exception:
            return

        with self.lock:
            sc = dict(self.scoreboard)
            status = self.status
            code = self.code
            players = [
                (pid, dict(p))
                for pid, p in self.players.items()
                if not p.get("isBot") and not p.get("left")
            ]

        pts_txt = f"{sc.get('pointLabelA', '0')} – {sc.get('pointLabelB', '0')}"
        for pid, p in players:
            try:
                can_serve = bool(
                    status == "playing"
                    and sc.get("awaitingServe")
                    and sc.get("serverPlayerId") == pid
                )
                if status == "finished":
                    winner = sc.get("winnerTeam")
                    if winner == p.get("team"):
                        prompt = "SEIER! Bra spilt!"
                    else:
                        prompt = "Kamp over!"
                elif can_serve:
                    prompt = "SERV! Sving for å serve!"
                elif status == "lobby":
                    prompt = "Venter på kampstart…"
                else:
                    prompt = str(sc.get("banner") or "Klar til å svinge!")

                KartControllerHub.update_hud(
                    code,
                    pid,
                    {
                        "tennisGamesA": int(sc.get("gamesA", 0)),
                        "tennisGamesB": int(sc.get("gamesB", 0)),
                        "tennisPoints": pts_txt,
                        "tennisTeam": str(p.get("team", "A")),
                        "canServe": can_serve,
                        "sportPrompt": prompt,
                        "status": status,
                    },
                )
            except Exception:
                pass

    def get_public_state(self, viewer_id: Optional[str] = None) -> Dict[str, Any]:
        with self.lock:
            players_list: List[Dict[str, Any]] = []
            for p in self.players.values():
                if p.get("left"):
                    continue
                is_bot = bool(p.get("isBot"))
                phone_conn = False if is_bot else _is_phone_connected(self.code, p["id"])
                players_list.append(
                    {
                        "id": p["id"],
                        "name": p["name"],
                        "color": p["color"],
                        "avatar": p.get("avatar", ""),
                        "isHost": bool(p.get("isHost")),
                        "isBot": is_bot,
                        "team": p.get("team", "A"),
                        "slot": int(p.get("slot", 0)),
                        "courtRole": p.get("courtRole", "singles"),
                        "phoneConnected": phone_conn,
                        "lastInputSeq": int(p.get("lastInputSeq", 0)),
                    }
                )
            players_list.sort(key=lambda x: (0 if x["team"] == "A" else 1, x["slot"], 0 if not x["isBot"] else 1))
            teams = {
                "A": [p for p in players_list if p["team"] == "A" and p["slot"] < 2],
                "B": [p for p in players_list if p["team"] == "B" and p["slot"] < 2],
            }
            return {
                "ok": True,
                "roomCode": self.code,
                "code": self.code,
                "hostId": self.host_id,
                "status": self.status,
                "seq": self.seq,
                "gamesToWin": self.games_to_win,
                "botDifficulty": self.bot_difficulty,
                "matchFormat": self.match_format,
                "players": players_list,
                "teams": teams,
                "scoreboard": dict(self.scoreboard),
                "stats": dict(self.match_stats),
                "viewerId": viewer_id or "",
                "isHost": bool(viewer_id and viewer_id == self.host_id),
            }


_rooms: Dict[str, TennisRoom] = {}
_rooms_lock = threading.RLock()


def _bootstrap_from_party(code: str) -> Optional[TennisRoom]:
    """If a Party Lounge room exists for `code`, auto-create a TennisRoom synced with its players."""
    try:
        from games.party.api import _rooms as party_rooms, _rooms_lock as party_lock

        with party_lock:
            p_room = party_rooms.get(code)
            if not p_room:
                return None
            with p_room.lock:
                host_id = str(getattr(p_room, "host_id", "") or uuid.uuid4().hex[:10])
                p_players = list(getattr(p_room, "players", {}).values())
                host_p = next((p for p in p_players if p.get("id") == host_id), None) or (p_players[0] if p_players else {})
                host_name = str(host_p.get("name") or "Vert")
                host_color = str(host_p.get("color") or "#10b981")
                host_avatar = str(host_p.get("avatar") or "")
                room = TennisRoom(
                    code=code,
                    host_id=host_id,
                    host_name=host_name,
                    host_color=host_color,
                    host_avatar=host_avatar,
                )
                for p in p_players:
                    pid = str(p.get("id") or "")
                    if not pid or pid == host_id:
                        continue
                    room.add_or_update_player(
                        pid,
                        name=str(p.get("name") or "Spiller"),
                        color=p.get("color"),
                        avatar=p.get("avatar"),
                    )
                room.assign_teams()
                return room
    except Exception:
        return None


def _get_or_bootstrap_room(code: str) -> Optional[TennisRoom]:
    clean = (code or "").strip().upper()
    if not clean:
        return None
    with _rooms_lock:
        room = _rooms.get(clean)
        if room:
            return room
        boot = _bootstrap_from_party(clean)
        if boot:
            _rooms[clean] = boot
            return boot
        return None


class TennisAPI:
    """HTTP API dispatcher for /api/tennis/* routes."""

    @staticmethod
    def handle_get(path: str, query: Dict[str, List[str]]) -> Optional[Tuple[int, Any]]:
        _clean_expired_rooms()

        if path == "/api/tennis/state":
            code = ((query.get("room") or query.get("code") or [""])[0]).strip().upper()
            pid = ((query.get("playerId") or query.get("player") or [""])[0]).strip()
            if not code:
                return 400, {"ok": False, "error": "Mangler room-parameter."}
            room = _get_or_bootstrap_room(code)
            if not room:
                return 404, {"ok": False, "error": "Fant ikke Tennis-rommet."}
            return 200, room.get_public_state(viewer_id=pid)

        return None

    @staticmethod
    def handle_post(path: str, body: Dict[str, Any]) -> Optional[Tuple[int, Any]]:
        _clean_expired_rooms()
        body = body if isinstance(body, dict) else {}

        if path == "/api/tennis/create":
            req_code = (body.get("roomCode") or body.get("code") or "").strip().upper()
            host_id = (body.get("playerId") or body.get("hostId") or "").strip() or uuid.uuid4().hex[:10]
            host_name = (body.get("playerName") or body.get("hostName") or "Vert").strip()[:18]
            host_color = (body.get("color") or "#10b981").strip()
            host_avatar = str(body.get("avatar") or "")
            games_to_win = body.get("gamesToWin", 2)
            bot_diff = body.get("botDifficulty", "medium")
            match_fmt = body.get("matchFormat", "auto")

            with _rooms_lock:
                code = req_code if req_code and len(req_code) <= 8 else _gen_room_code()
                room = _rooms.get(code)
                if room:
                    # Re-use existing room if caller is already joining/reopening
                    room.add_or_update_player(host_id, name=host_name, color=host_color, avatar=host_avatar)
                else:
                    room = TennisRoom(
                        code=code,
                        host_id=host_id,
                        host_name=host_name,
                        host_color=host_color,
                        host_avatar=host_avatar,
                        games_to_win=games_to_win,
                        bot_difficulty=bot_diff,
                        match_format=match_fmt,
                    )
                    _rooms[code] = room
            return 200, {
                "ok": True,
                "roomCode": code,
                "playerId": room.host_id,
                "state": room.get_public_state(viewer_id=host_id),
            }

        if path == "/api/tennis/join":
            code = (body.get("roomCode") or body.get("code") or "").strip().upper()
            if not code:
                return 400, {"ok": False, "error": "Mangler romkode."}
            room = _get_or_bootstrap_room(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            pid = (body.get("playerId") or "").strip() or uuid.uuid4().hex[:10]
            name = (body.get("playerName") or "Spiller").strip()[:18]
            color = body.get("color")
            avatar = body.get("avatar")
            p = room.add_or_update_player(pid, name=name, color=color, avatar=avatar)
            return 200, {
                "ok": True,
                "roomCode": code,
                "playerId": p["id"],
                "state": room.get_public_state(viewer_id=p["id"]),
            }

        if path == "/api/tennis/settings":
            code = (body.get("roomCode") or body.get("code") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            room = _get_or_bootstrap_room(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            if pid and pid != room.host_id:
                return 403, {"ok": False, "error": "Bare verten kan endre innstillinger."}
            room.update_settings(body)
            return 200, {"ok": True, "state": room.get_public_state(viewer_id=pid)}

        if path == "/api/tennis/start":
            code = (body.get("roomCode") or body.get("code") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            room = _get_or_bootstrap_room(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            if pid and pid != room.host_id:
                return 403, {"ok": False, "error": "Bare verten kan starte kampen."}
            room.start_match()
            return 200, {"ok": True, "state": room.get_public_state(viewer_id=pid)}

        if path == "/api/tennis/sync":
            code = (body.get("roomCode") or body.get("code") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            room = _get_or_bootstrap_room(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            if pid and pid != room.host_id:
                return 403, {"ok": False, "error": "Bare verten kan synkronisere kampen."}
            room.sync_scoreboard(body)
            return 200, {"ok": True, "state": room.get_public_state(viewer_id=pid)}

        if path == "/api/tennis/input":
            code = (body.get("roomCode") or body.get("code") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            room = _get_or_bootstrap_room(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            if not pid:
                return 400, {"ok": False, "error": "Mangler playerId."}
            swing = room.record_input(pid, body)
            if swing is None:
                return 404, {"ok": False, "error": "Spilleren finnes ikke i rommet."}
            return 200, {"ok": True, "swing": swing}

        if path == "/api/tennis/rematch":
            code = (body.get("roomCode") or body.get("code") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            room = _get_or_bootstrap_room(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            if pid and pid != room.host_id:
                return 403, {"ok": False, "error": "Bare verten kan starte ny kamp."}
            room.rematch()
            return 200, {"ok": True, "state": room.get_public_state(viewer_id=pid)}

        if path == "/api/tennis/return-lounge":
            code = (body.get("roomCode") or body.get("code") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            room = _get_or_bootstrap_room(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            if pid and pid != room.host_id:
                return 403, {"ok": False, "error": "Bare verten kan sende rommet tilbake."}
            room.return_to_lounge()
            return 200, {"ok": True, "state": room.get_public_state(viewer_id=pid)}

        return None
