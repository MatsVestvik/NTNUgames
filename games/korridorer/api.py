"""
Korridorer API - Multiplayer backend for Quoridor (2-16 players).
Handles board validation, pawn jumps, wall placements, BFS pathfinding,
lobby management, and game state synchronization.
"""

from collections import deque
import random
import string
import threading
import time
import uuid
from typing import Any, Dict, List, Optional, Set, Tuple

_rooms: Dict[str, "KorridorerRoom"] = {}
_rooms_lock = threading.Lock()

CLEAN_ROOM_CODES = [
    "VEGG", "GANG", "LABY", "SPUR", "RUTE", "TARN", "SKAN", "HURT",
    "SMAL", "PORT", "HEKK", "BOMM", "MAZE", "TRAP", "STEP", "MOVE",
    "BLOK", "STIS", "TRIP", "KROS", "FELT", "PASS", "LOCK", "PATH"
]


def get_multi_start_positions(board_size: int = 11) -> List[Tuple[int, int]]:
    """Return up to 16 symmetric perimeter starting positions for >2 players."""
    mid = board_size // 2
    m = board_size - 1
    return [
        (m, mid), (0, mid), (mid, 0), (mid, m),
        (m, max(0, mid - 2)), (0, min(m, mid + 2)), (max(0, mid - 2), 0), (min(m, mid + 2), m),
        (m, min(m, mid + 2)), (0, max(0, mid - 2)), (min(m, mid + 2), 0), (max(0, mid - 2), m),
        (m, max(0, mid - 4)), (0, min(m, mid + 4)), (max(0, mid - 4), 0), (min(m, mid + 4), m),
    ]


PLAYER_CONFIGS = [
    {
        "slot": 0,
        "color": "#ef4444",
        "colorName": "Rød",
        "start": (8, 4),
        "goalDesc": "Nå øverste rad (rad 0)",
        "goalFn": lambda r, c: r == 0,
        "defaultAvatar": "charbear",
    },
    {
        "slot": 1,
        "color": "#06b6d4",
        "colorName": "Cyan",
        "start": (0, 4),
        "goalDesc": "Nå nederste rad (rad 8)",
        "goalFn": lambda r, c: r == 8,
        "defaultAvatar": "jormundgandr",
    },
    {
        "slot": 2,
        "color": "#10b981",
        "colorName": "Grønn",
        "start": (5, 0),
        "goalDesc": "Nå sentrum (rute 5, 5)",
        "goalFn": lambda r, c: r == 5 and c == 5,
        "defaultAvatar": "tanuki",
    },
    {
        "slot": 3,
        "color": "#a855f7",
        "colorName": "Lilla",
        "start": (5, 10),
        "goalDesc": "Nå sentrum (rute 5, 5)",
        "goalFn": lambda r, c: r == 5 and c == 5,
        "defaultAvatar": "squitonkey",
    },
    {
        "slot": 4,
        "color": "#f59e0b",
        "colorName": "Oransje",
        "start": (10, 3),
        "goalDesc": "Nå sentrum (rute 5, 5)",
        "goalFn": lambda r, c: r == 5 and c == 5,
        "defaultAvatar": "pixiu",
    },
    {
        "slot": 5,
        "color": "#ec4899",
        "colorName": "Rosa",
        "start": (0, 7),
        "goalFn": lambda r, c: r == 5 and c == 5,
        "goalDesc": "Nå sentrum (rute 5, 5)",
        "defaultAvatar": "totter",
    },
    {
        "slot": 6,
        "color": "#3b82f6",
        "colorName": "Blå",
        "start": (3, 0),
        "goalDesc": "Nå sentrum (rute 5, 5)",
        "goalFn": lambda r, c: r == 5 and c == 5,
        "defaultAvatar": "charbear",
    },
    {
        "slot": 7,
        "color": "#eab308",
        "colorName": "Gul",
        "start": (7, 10),
        "goalDesc": "Nå sentrum (rute 5, 5)",
        "goalFn": lambda r, c: r == 5 and c == 5,
        "defaultAvatar": "jormundgandr",
    },
    {
        "slot": 8,
        "color": "#14b8a6",
        "colorName": "Turkis",
        "start": (10, 7),
        "goalDesc": "Nå sentrum (rute 5, 5)",
        "goalFn": lambda r, c: r == 5 and c == 5,
        "defaultAvatar": "tanuki",
    },
    {
        "slot": 9,
        "color": "#f97316",
        "colorName": "Korall",
        "start": (0, 3),
        "goalDesc": "Nå sentrum (rute 5, 5)",
        "goalFn": lambda r, c: r == 5 and c == 5,
        "defaultAvatar": "squitonkey",
    },
    {
        "slot": 10,
        "color": "#8b5cf6",
        "colorName": "Indigo",
        "start": (7, 0),
        "goalDesc": "Nå sentrum (rute 5, 5)",
        "goalFn": lambda r, c: r == 5 and c == 5,
        "defaultAvatar": "pixiu",
    },
    {
        "slot": 11,
        "color": "#84cc16",
        "colorName": "Lime",
        "start": (3, 10),
        "goalDesc": "Nå sentrum (rute 5, 5)",
        "goalFn": lambda r, c: r == 5 and c == 5,
        "defaultAvatar": "totter",
    },
    {
        "slot": 12,
        "color": "#f43f5e",
        "colorName": "Rubin",
        "start": (10, 1),
        "goalDesc": "Nå sentrum (rute 5, 5)",
        "goalFn": lambda r, c: r == 5 and c == 5,
        "defaultAvatar": "charbear",
    },
    {
        "slot": 13,
        "color": "#0ea5e9",
        "colorName": "Himmelblå",
        "start": (0, 9),
        "goalDesc": "Nå sentrum (rute 5, 5)",
        "goalFn": lambda r, c: r == 5 and c == 5,
        "defaultAvatar": "jormundgandr",
    },
    {
        "slot": 14,
        "color": "#d946ef",
        "colorName": "ibis",
        "start": (1, 0),
        "goalDesc": "Nå sentrum (rute 5, 5)",
        "goalFn": lambda r, c: r == 5 and c == 5,
        "defaultAvatar": "tanuki",
    },
    {
        "slot": 15,
        "color": "#22c55e",
        "colorName": "Smaragd",
        "start": (9, 10),
        "goalDesc": "Nå sentrum (rute 5, 5)",
        "goalFn": lambda r, c: r == 5 and c == 5,
        "defaultAvatar": "squitonkey",
    },
]


def extract_color_from_avatar(avatar: str, fallback: str = "#ef4444") -> str:
    """Extract head color hex string from avatar string or config."""
    if not avatar:
        return fallback
    av_str = str(avatar).strip()
    if av_str.startswith("char:"):
        for part in av_str[5:].split(":"):
            if part.startswith("c_"):
                hex_val = part[2:].strip()
                if hex_val:
                    return "#" + hex_val.lower()
            elif part.startswith("c") and not part.startswith("char"):
                hex_val = part[1:].strip()
                if hex_val:
                    return "#" + hex_val.lower()
    elif av_str.startswith("{"):
        try:
            import json
            data = json.loads(av_str)
            if "headColor" in data:
                return str(data["headColor"]).lower()
        except Exception:
            pass
    elif av_str.startswith("#") and len(av_str) in (4, 7):
        return av_str.lower()
    return fallback


def in_bounds(r: int, c: int, board_size: int = 9) -> bool:
    return 0 <= r < board_size and 0 <= c < board_size


def is_passage_blocked(r1: int, c1: int, r2: int, c2: int, walls_set: Set[Tuple[int, int, str]], board_size: int = 9) -> bool:
    """Check if movement between adjacent cells (r1, c1) and (r2, c2) is blocked by any wall."""
    if not in_bounds(r2, c2, board_size):
        return True
    if r2 == r1 - 1 and c2 == c1:  # North
        return (r1 - 1, c1 - 1, "H") in walls_set or (r1 - 1, c1, "H") in walls_set
    elif r2 == r1 + 1 and c2 == c1:  # South
        return (r1, c1 - 1, "H") in walls_set or (r1, c1, "H") in walls_set
    elif r2 == r1 and c2 == c1 - 1:  # West
        return (r1 - 1, c1 - 1, "V") in walls_set or (r1, c1 - 1, "V") in walls_set
    elif r2 == r1 and c2 == c1 + 1:  # East
        return (r1 - 1, c1, "V") in walls_set or (r1, c1, "V") in walls_set
    return True


def get_valid_pawn_moves(curr_pos: Tuple[int, int], all_players_pos: List[Tuple[int, int]], walls_set: Set[Tuple[int, int, str]], board_size: int = 9) -> List[Tuple[int, int]]:
    """Calculate all legal destination squares for a pawn under Quoridor tournament jump rules."""
    r, c = curr_pos
    moves: List[Tuple[int, int]] = []
    directions = [(-1, 0), (1, 0), (0, -1), (0, 1)]
    occupied = set(all_players_pos) - {curr_pos}

    for dr, dc in directions:
        nr, nc = r + dr, c + dc
        if not in_bounds(nr, nc, board_size) or is_passage_blocked(r, c, nr, nc, walls_set, board_size):
            continue

        if (nr, nc) not in occupied:
            moves.append((nr, nc))
        else:
            # Adjacent square is occupied by an opponent -> check jumps
            br, bc = nr + dr, nc + dc
            can_straight_jump = in_bounds(br, bc, board_size) and not is_passage_blocked(nr, nc, br, bc, walls_set, board_size) and (br, bc) not in occupied
            if can_straight_jump:
                moves.append((br, bc))
            else:
                # Square behind is blocked by a wall, off the board, or occupied -> diagonal jumps allowed!
                perp_dirs = [(-dc, dr), (dc, -dr)]
                for pdr, pdc in perp_dirs:
                    dr_diag, dc_diag = nr + pdr, nc + pdc
                    if (
                        in_bounds(dr_diag, dc_diag, board_size)
                        and not is_passage_blocked(nr, nc, dr_diag, dc_diag, walls_set, board_size)
                        and (dr_diag, dc_diag) not in occupied
                    ):
                        moves.append((dr_diag, dc_diag))

    return sorted(list(set(moves)))


def has_path_to_goal(start_pos: Tuple[int, int], goal_fn, walls_set: Set[Tuple[int, int, str]], board_size: int = 9) -> bool:
    """BFS check to ensure there is at least one open path from start_pos to any goal cell."""
    queue = deque([start_pos])
    visited = {start_pos}

    while queue:
        cr, cc = queue.popleft()
        if goal_fn(cr, cc):
            return True

        for dr, dc in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
            nr, nc = cr + dr, cc + dc
            if in_bounds(nr, nc, board_size) and (nr, nc) not in visited:
                if not is_passage_blocked(cr, cc, nr, nc, walls_set, board_size):
                    visited.add((nr, nc))
                    queue.append((nr, nc))

    return False


def get_shortest_path_distance(start_pos: Tuple[int, int], goal_fn, walls_set: Set[Tuple[int, int, str]], board_size: int = 9) -> int:
    """BFS shortest path distance from start_pos to goal cell, or 999 if unreachable."""
    queue = deque([(start_pos[0], start_pos[1], 0)])
    visited = {start_pos}

    while queue:
        cr, cc, dist = queue.popleft()
        if goal_fn(cr, cc):
            return dist

        for dr, dc in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
            nr, nc = cr + dr, cc + dc
            if in_bounds(nr, nc, board_size) and (nr, nc) not in visited:
                if not is_passage_blocked(cr, cc, nr, nc, walls_set, board_size):
                    visited.add((nr, nc))
                    queue.append((nr, nc, dist + 1))

    return 999


def validate_wall_placement(r: int, c: int, orientation: str, walls: List[Dict[str, Any]], active_players: List[Dict[str, Any]], board_size: int = 9) -> Tuple[bool, str]:
    """Check whether placing a 2-unit wall at (r, c) with given orientation is legal."""
    max_slot = board_size - 2
    if not (0 <= r <= max_slot and 0 <= c <= max_slot):
        return False, f"Vegg må plasseres innenfor brettet (rad 0-{max_slot}, kolonne 0-{max_slot})."

    if orientation not in ("H", "V"):
        return False, "Ugyldig orientering (må være 'H' eller 'V')."

    # Check collisions with existing walls
    for w in walls:
        wr, wc, wo = w["r"], w["c"], w["orientation"]
        if wo == orientation:
            if orientation == "H" and wr == r and abs(wc - c) <= 1:
                return False, "Vegg overlapper med en eksisterende horisontal vegg."
            elif orientation == "V" and wc == c and abs(wr - r) <= 1:
                return False, "Vegg overlapper med en eksisterende vertikal vegg."
        else:
            # Perpendicular intersection at center
            if wr == r and wc == c:
                return False, "Vegger kan ikke krysse hverandre i samme kryss."

    # Build prospective walls set including the new wall
    prospective_walls_set = {(w["r"], w["c"], w["orientation"]) for w in walls}
    prospective_walls_set.add((r, c, orientation))

    # Pathfinding check: EVERY active player must retain a reachable path to their goal
    is_multi = len(active_players) > 2
    mid = board_size // 2
    for idx, p in enumerate(active_players):
        pos = tuple(p["pos"])
        if is_multi:
            goal_fn = lambda r_val, c_val, m=mid: r_val == m and c_val == m
        else:
            goal_fn = (lambda r_val, c_val: r_val == 0) if idx == 0 else (lambda r_val, c_val, b=board_size: r_val == (b - 1))

        if not has_path_to_goal(pos, goal_fn, prospective_walls_set, board_size):
            return False, f"Ugyldig vegg: Stenger alle veier til målet for {p['name']}!"

    return True, "Gyldig vegg."


class KorridorerRoom:
    def __init__(self, code: str, host_name: str, host_avatar: str, max_players: int = 16, turn_time_limit: int = 30, wall_setting: str = "standard"):
        self.code = code
        self.created_at = time.time()
        self.last_active = time.time()
        self.version = 1
        self.lock = threading.RLock()

        self.max_players = max(2, min(16, max_players))
        self.status = "waiting"  # waiting, active, finished
        self.current_turn = 0
        self.winner: Optional[Dict[str, Any]] = None
        self.win_reason: Optional[str] = None
        self.turn_time_limit: int = max(0, int(turn_time_limit if turn_time_limit is not None else 30))
        self.wall_setting: str = wall_setting if wall_setting in ("fewer", "standard", "more") else "standard"
        self.turn_start_time: float = time.time()

        self.host_id = f"p_{uuid.uuid4().hex[:8]}"
        self.players: List[Dict[str, Any]] = [
            {
                "id": self.host_id,
                "name": host_name[:18].strip() or "Spiller 1",
                "avatar": host_avatar or "charbear",
                "color": extract_color_from_avatar(host_avatar, PLAYER_CONFIGS[0]["color"]),
                "colorName": PLAYER_CONFIGS[0]["colorName"],
                "pos": list(PLAYER_CONFIGS[0]["start"]),
                "walls": 10,
                "goalDesc": PLAYER_CONFIGS[0]["goalDesc"],
                "isHost": True,
                "eliminated": False,
                "lastSeen": time.time(),
            }
        ]
        self.spectators: Dict[str, Dict[str, Any]] = {}
        self.walls: List[Dict[str, Any]] = []
        self.chat_messages: List[Dict[str, Any]] = []
        self.rematch_votes: Set[str] = set()

    def touch(self) -> None:
        self.last_active = time.time()

    def bump(self) -> None:
        self.version += 1
        self.touch()

    def get_walls_set(self) -> Set[Tuple[int, int, str]]:
        return {(w["r"], w["c"], w["orientation"]) for w in self.walls}

    def add_bot(self) -> Tuple[bool, str, Optional[Dict[str, Any]]]:
        with self.lock:
            if self.status != "waiting":
                return False, "Kan bare legge til bot i venterommet.", None
            if len(self.players) >= self.max_players:
                return False, "Rommet er fullt.", None

            bot_idx = len(self.players)
            cfg = PLAYER_CONFIGS[bot_idx % len(PLAYER_CONFIGS)]
            bot_names = [
                "Bot Sigurd", "Bot Freja", "Bot Thor", "Bot Odin",
                "Bot Loke", "Bot Balder", "Bot Frigg", "Bot Tyr",
                "Bot Idunn", "Bot Brage", "Bot Heimdall", "Bot Njord",
                "Bot Skade", "Bot Vidar", "Bot Vale",
            ]
            bot_avatars = [
                "char:h1:c_06d6a0:r2:e2:m2",
                "char:h1:c_ffd166:r3:e3:m3",
                "char:h1:c_ef476f:r1:e1:m1",
                "char:h1:c_8338ec:r3:e2:m3",
                "char:h2:c_f59e0b:r1:e2:m1",
                "char:h2:c_ec4899:r2:e1:m3",
                "char:h3:c_3b82f6:r3:e3:m2",
                "char:h3:c_eab308:r1:e1:m2",
            ]

            bot_id = f"bot_{uuid.uuid4().hex[:6]}"
            name = bot_names[(bot_idx - 1) % len(bot_names)]
            avatar = bot_avatars[(bot_idx - 1) % len(bot_avatars)]

            bot_player = {
                "id": bot_id,
                "name": name,
                "avatar": avatar,
                "color": extract_color_from_avatar(avatar, cfg["color"]),
                "colorName": cfg["colorName"],
                "pos": list(cfg["start"]),
                "walls": 10 if self.max_players == 2 else 5,
                "goalDesc": cfg["goalDesc"],
                "isHost": False,
                "isBot": True,
                "eliminated": False,
                "lastSeen": time.time(),
            }
            self.players.append(bot_player)
            self.bump()
            return True, f"{name} ble lagt til!", bot_player

    def get_board_size(self) -> int:
        return 11 if len(self.players) > 2 else 9

    def get_goal_fn(self, slot: int):
        board_size = self.get_board_size()
        if len(self.players) > 2:
            mid = board_size // 2
            return lambda r, c: r == mid and c == mid
        return (lambda r, c: r == 0) if slot == 0 else (lambda r, c: r == (board_size - 1))

    def step_bot_if_needed(self) -> None:
        if self.status != "active":
            return
        if self.current_turn >= len(self.players):
            return
        current_player = self.players[self.current_turn]
        if current_player.get("eliminated") or not current_player.get("isBot"):
            return

        board_size = self.get_board_size()
        all_pos = [tuple(p["pos"]) for p in self.players if not p.get("eliminated")]
        curr_pos = tuple(current_player["pos"])
        walls_set = self.get_walls_set()
        valid_moves = get_valid_pawn_moves(curr_pos, all_pos, walls_set, board_size)
        if not valid_moves:
            self._advance_to_next_active_turn()
            return

        bot_goal = self.get_goal_fn(self.current_turn)
        best_move = valid_moves[0]
        best_dist = 999
        for mr, mc in valid_moves:
            d = get_shortest_path_distance((mr, mc), bot_goal, walls_set, board_size)
            if d < best_dist:
                best_dist = d
                best_move = (mr, mc)

        self.make_pawn_move(current_player["id"], best_move[0], best_move[1])

    def _advance_to_next_active_turn(self) -> None:
        active_players = [p for p in self.players if not p.get("eliminated")]
        if len(active_players) <= 1:
            if len(active_players) == 1:
                self.status = "finished"
                self.winner = {
                    "id": active_players[0]["id"],
                    "name": active_players[0]["name"],
                    "avatar": active_players[0]["avatar"],
                    "color": active_players[0]["color"],
                    "slot": self.players.index(active_players[0]),
                }
                self.win_reason = f"{active_players[0]['name']} vant fordi alle andre ga opp!"
                self.bump()
            return

        for _ in range(len(self.players)):
            self.current_turn = (self.current_turn + 1) % len(self.players)
            if not self.players[self.current_turn].get("eliminated"):
                break
        self.turn_start_time = time.time()
        self.bump()
        self.step_bot_if_needed()

    def check_timeout_if_needed(self) -> None:
        if self.status != "active" or self.turn_time_limit <= 0:
            return
        now = time.time()
        if now - self.turn_start_time >= self.turn_time_limit:
            self._auto_step_current_player()

    def _auto_step_current_player(self) -> None:
        if self.status != "active":
            return
        current_player = self.players[self.current_turn]
        if current_player.get("eliminated"):
            self._advance_to_next_active_turn()
            return

        board_size = self.get_board_size()
        all_pos = [tuple(p["pos"]) for p in self.players if not p.get("eliminated")]
        curr_pos = tuple(current_player["pos"])
        walls_set = self.get_walls_set()

        valid_moves = get_valid_pawn_moves(curr_pos, all_pos, walls_set, board_size)
        if valid_moves:
            bot_goal = self.get_goal_fn(self.current_turn)
            best_move = valid_moves[0]
            best_dist = 999
            for mr, mc in valid_moves:
                d = get_shortest_path_distance((mr, mc), bot_goal, walls_set, board_size)
                if d < best_dist:
                    best_dist = d
                    best_move = (mr, mc)
            self.make_pawn_move(current_player["id"], best_move[0], best_move[1])
        else:
            self._advance_to_next_active_turn()

    def forfeit_player(self, player_id: str) -> Tuple[bool, str]:
        with self.lock:
            if self.status != "active":
                return False, "Partiet er ikke aktivt."

            player = next((p for p in self.players if p["id"] == player_id), None)
            if not player:
                return False, "Fant ikke spilleren i rommet."

            if player.get("eliminated"):
                return False, "Spilleren har allerede gitt opp."

            player["eliminated"] = True
            player["pos"] = [-99, -99]
            player_name = player["name"]

            active = [p for p in self.players if not p.get("eliminated")]
            if len(active) <= 1:
                self.status = "finished"
                self.winner = {
                    "id": active[0]["id"],
                    "name": active[0]["name"],
                    "avatar": active[0]["avatar"],
                    "color": active[0]["color"],
                    "slot": self.players.index(active[0]),
                } if active else None
                winner_name = self.winner["name"] if self.winner else "Ingen"
                self.win_reason = f"{player_name} ga opp. {winner_name} vinner partiet!"
                self.bump()
                return True, self.win_reason

            # If it was the forfeiting player's turn, advance
            if self.players[self.current_turn]["id"] == player_id:
                self._advance_to_next_active_turn()
            else:
                self.bump()

            return True, f"{player_name} ga opp partiet."

    def _wall_count_for_players(self) -> int:
        base = 5 if self.wall_setting == "fewer" else (15 if self.wall_setting == "more" else 10)
        return base if len(self.players) <= 2 else max(3, (base + 1) // 2)

    def update_settings(self, player_id: str, walls: Optional[str] = None, time_limit: Optional[int] = None) -> Tuple[bool, str]:
        with self.lock:
            if player_id != self.host_id:
                return False, "Kun romverten kan endre innstillinger."
            if self.status != "waiting":
                return False, "Innstillinger kan bare endres før spillet starter."
            if walls is not None:
                w = str(walls).strip().lower()
                if w in ("fewer", "standard", "more"):
                    self.wall_setting = w
            if time_limit is not None:
                try:
                    t = int(time_limit)
                    if t in (0, 15, 30, 45, 60):
                        self.turn_time_limit = t
                except (TypeError, ValueError):
                    pass
            w_count = self._wall_count_for_players()
            for p in self.players:
                p["walls"] = w_count
            self.bump()
            return True, "Innstillinger oppdatert."

    def start_game(self) -> Tuple[bool, str]:
        with self.lock:
            # If only host is in room, automatically add a bot so game can start immediately!
            if len(self.players) < 2:
                self.add_bot()

            board_size = self.get_board_size()
            is_multi = len(self.players) > 2
            mid = board_size // 2
            walls_per_player = self._wall_count_for_players()

            starts_multi = get_multi_start_positions(board_size)
            starts_2p = [(8, 4), (0, 4)]

            # Position each player at their starting slot
            for idx, p in enumerate(self.players):
                cfg = PLAYER_CONFIGS[idx % len(PLAYER_CONFIGS)]
                p["color"] = p.get("color") or extract_color_from_avatar(p.get("avatar"), cfg["color"])
                p["colorName"] = p.get("colorName") or cfg["colorName"]
                p["pos"] = list(starts_multi[idx % len(starts_multi)] if is_multi else starts_2p[idx])
                p["walls"] = walls_per_player
                p["goalDesc"] = f"Nå sentrum (rute {mid}, {mid})" if is_multi else cfg["goalDesc"]
                p["eliminated"] = False

            self.walls.clear()
            self.current_turn = 0
            self.status = "active"
            self.winner = None
            self.win_reason = None
            self.turn_start_time = time.time()
            self.rematch_votes.clear()
            self.bump()
            # If first player is bot (rare), step it
            self.step_bot_if_needed()
            return True, "Spillet er i gang!"

    def make_pawn_move(self, player_id: str, target_r: int, target_c: int) -> Tuple[bool, str]:
        with self.lock:
            if self.status != "active":
                return False, "Partiet er ikke aktivt."

            current_player = self.players[self.current_turn]
            if current_player["id"] != player_id:
                return False, "Det er ikke din tur."

            board_size = self.get_board_size()
            all_pos = [tuple(p["pos"]) for p in self.players if not p.get("eliminated")]
            curr_pos = tuple(current_player["pos"])
            walls_set = self.get_walls_set()

            valid_moves = get_valid_pawn_moves(curr_pos, all_pos, walls_set, board_size)
            if (target_r, target_c) not in valid_moves:
                return False, f"Ugyldig trekk til ({target_r}, {target_c})."

            # Apply move
            current_player["pos"] = [target_r, target_c]
            current_player["lastSeen"] = time.time()

            # Check win condition
            goal_fn = self.get_goal_fn(self.current_turn)
            if goal_fn(target_r, target_c):
                self.status = "finished"
                self.winner = {
                    "id": current_player["id"],
                    "name": current_player["name"],
                    "avatar": current_player["avatar"],
                    "color": current_player["color"],
                    "slot": self.current_turn,
                }
                self.win_reason = f"{current_player['name']} nådde målet først!"
                self.bump()
                return True, f"{current_player['name']} vant partiet!"

            # Advance turn to next active player
            self._advance_to_next_active_turn()
            return True, "Trekk utført."

    def place_wall(self, player_id: str, r: int, c: int, orientation: str) -> Tuple[bool, str]:
        with self.lock:
            if self.status != "active":
                return False, "Partiet er ikke aktivt."

            current_player = self.players[self.current_turn]
            if current_player["id"] != player_id:
                return False, "Det er ikke din tur."

            if current_player.get("walls", 0) <= 0:
                return False, "Du har ingen vegger igjen."

            board_size = self.get_board_size()
            active_players = [p for p in self.players if not p.get("eliminated")]
            ok, msg = validate_wall_placement(r, c, orientation, self.walls, active_players, board_size)
            if not ok:
                return False, msg

            current_player["lastSeen"] = time.time()
            if current_player.get("walls", 0) < 999:
                current_player["walls"] = max(0, current_player["walls"] - 1)
            self.walls.append({
                "r": r,
                "c": c,
                "orientation": orientation,
                "owner": current_player["id"],
                "color": current_player["color"],
            })

            # Advance turn to next active player
            self._advance_to_next_active_turn()
            return True, "Vegg plassert."

    def add_chat(self, player_id: str, text: str) -> None:
        with self.lock:
            sender_name = "Ukjent"
            sender_avatar = "charbear"
            for p in self.players:
                if p["id"] == player_id:
                    sender_name = p["name"]
                    sender_avatar = p["avatar"]
                    break
            else:
                if player_id in self.spectators:
                    sender_name = self.spectators[player_id]["name"]
                    sender_avatar = self.spectators[player_id]["avatar"]

            self.chat_messages.append({
                "id": uuid.uuid4().hex[:6],
                "sender": sender_name,
                "avatar": sender_avatar,
                "text": text[:120].strip(),
                "time": time.time(),
            })
            if len(self.chat_messages) > 30:
                self.chat_messages = self.chat_messages[-30:]
            self.bump()

    def vote_rematch(self, player_id: str) -> Tuple[bool, str]:
        with self.lock:
            self.rematch_votes.add(player_id)
            # If host or majority votes rematch, restart
            if player_id == self.host_id or len(self.rematch_votes) >= max(2, len(self.players) // 2):
                self.start_game()
                return True, "Omkamp startet!"
            self.bump()
            return True, "Stemme på omkamp registrert."

    def get_public_state(self, player_id: Optional[str] = None) -> Dict[str, Any]:
        with self.lock:
            # Check timeout if game is running
            self.check_timeout_if_needed()

            board_size = self.get_board_size()
            is_multi = len(self.players) > 2
            mid = board_size // 2

            my_role = "spectator"
            my_index: Optional[int] = None
            is_my_turn = False
            my_valid_moves: List[List[int]] = []

            for idx, p in enumerate(self.players):
                if p["id"] == player_id:
                    my_role = f"p{idx + 1}"
                    my_index = idx
                    p["lastSeen"] = time.time()
                    if self.status == "active" and self.current_turn == idx and not p.get("eliminated"):
                        is_my_turn = True
                    break
            else:
                if player_id and player_id in self.spectators:
                    self.spectators[player_id]["lastSeen"] = time.time()

            if is_my_turn and my_index is not None:
                all_pos = [tuple(p["pos"]) for p in self.players if not p.get("eliminated")]
                curr_pos = tuple(self.players[my_index]["pos"])
                walls_set = self.get_walls_set()
                my_valid_moves = [list(m) for m in get_valid_pawn_moves(curr_pos, all_pos, walls_set, board_size)]

            time_rem = 0.0
            if self.turn_time_limit > 0 and self.status == "active":
                time_rem = max(0.0, self.turn_time_limit - (time.time() - self.turn_start_time))

            return {
                "ok": True,
                "roomCode": self.code,
                "status": self.status,
                "version": self.version,
                "maxPlayers": self.max_players,
                "isHost": bool(player_id and player_id == self.host_id),
                "wallSetting": self.wall_setting,
                "turnTimeLimit": self.turn_time_limit,
                "turnTimeRemaining": round(time_rem, 1),
                "winReason": self.win_reason,
                "boardSize": board_size,
                "isCenterGoal": is_multi,
                "centerGoal": [mid, mid] if is_multi else None,
                "currentTurn": self.current_turn,
                "players": [
                    {
                        "id": p["id"],
                        "name": p["name"],
                        "avatar": p["avatar"],
                        "color": p["color"],
                        "colorName": p["colorName"],
                        "pos": p["pos"],
                        "walls": p["walls"],
                        "goalDesc": p["goalDesc"],
                        "isHost": p["isHost"],
                        "isBot": p.get("isBot", False),
                        "eliminated": p.get("eliminated", False),
                    }
                    for p in self.players
                ],
                "spectatorCount": len(self.spectators),
                "walls": self.walls,
                "winner": self.winner,
                "myRole": my_role,
                "myIndex": my_index,
                "isMyTurn": is_my_turn,
                "validMoves": my_valid_moves,
                "chatMessages": self.chat_messages,
                "rematchVotes": list(self.rematch_votes),
            }


class KorridorerAPI:
    @staticmethod
    def _clean_expired_rooms() -> None:
        now = time.time()
        with _rooms_lock:
            to_remove = [
                code
                for code, room in _rooms.items()
                if (now - room.last_active > 7200) or (now - room.created_at > 21600)
            ]
            for code in to_remove:
                del _rooms[code]

    @staticmethod
    def handle_get(path: str, query: Dict[str, List[str]]) -> Optional[Tuple[int, Dict[str, Any]]]:
        KorridorerAPI._clean_expired_rooms()

        if path == "/api/korridorer/state":
            room_code = (query.get("room") or query.get("code") or [""])[0].strip().upper()
            player_id = (query.get("player") or query.get("playerId") or [""])[0].strip()

            with _rooms_lock:
                room = _rooms.get(room_code)
                if not room:
                    try:
                        from games.party.api import _rooms as party_rooms, extract_color_from_avatar
                        p_room = party_rooms.get(room_code)
                        if p_room:
                            host_player = p_room.players.get(p_room.host_id, {})
                            turn_time_limit = int(p_room.game_state.get("settings", {}).get("timeLimit", 30))
                            wall_setting = str(p_room.game_state.get("settings", {}).get("walls", "standard"))
                            room = KorridorerRoom(
                                code=room_code,
                                host_name=host_player.get("name", "Spiller 1"),
                                host_avatar=host_player.get("avatar", "charbear"),
                                max_players=16,
                                turn_time_limit=turn_time_limit,
                                wall_setting=wall_setting,
                            )
                            room.host_id = p_room.host_id
                            room.players[0]["id"] = p_room.host_id
                            room.players[0]["avatar"] = host_player.get("avatar", "charbear")
                            room.players[0]["color"] = host_player.get("color") or extract_color_from_avatar(host_player.get("avatar"), PLAYER_CONFIGS[0]["color"])
                            for pid, pdata in p_room.players.items():
                                if pid != p_room.host_id and len(room.players) < 16:
                                    idx = len(room.players)
                                    cfg = PLAYER_CONFIGS[idx % len(PLAYER_CONFIGS)]
                                    p_color = pdata.get("color") or extract_color_from_avatar(pdata.get("avatar"), cfg["color"])
                                    room.players.append({
                                        "id": pid,
                                        "name": pdata.get("name", f"Spiller {idx + 1}"),
                                        "avatar": pdata.get("avatar", cfg["defaultAvatar"]),
                                        "color": p_color,
                                        "colorName": pdata.get("colorName", cfg["colorName"]),
                                        "pos": list(cfg["start"]),
                                        "walls": room._wall_count_for_players(),
                                        "goalDesc": cfg["goalDesc"],
                                        "isHost": False,
                                        "eliminated": False,
                                        "lastSeen": time.time(),
                                    })
                            w_cnt = room._wall_count_for_players()
                            for p in room.players:
                                p["walls"] = w_cnt
                            _rooms[room_code] = room
                    except Exception as err:
                        print("Korridorer auto-bridge error:", err)

            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke eller har utløpt."}

            if player_id and not any(p["id"] == player_id for p in room.players):
                try:
                    from games.party.api import _rooms as party_rooms, extract_color_from_avatar
                    p_room = party_rooms.get(room_code)
                    if p_room and player_id in p_room.players:
                        pdata = p_room.players[player_id]
                        with room.lock:
                            idx = len(room.players)
                            cfg = PLAYER_CONFIGS[idx % len(PLAYER_CONFIGS)]
                            p_color = pdata.get("color") or extract_color_from_avatar(pdata.get("avatar"), cfg["color"])
                            room.players.append({
                                "id": player_id,
                                "name": pdata.get("name", f"Spiller {idx + 1}"),
                                "avatar": pdata.get("avatar", cfg["defaultAvatar"]),
                                "color": p_color,
                                "colorName": pdata.get("colorName", cfg["colorName"]),
                                "pos": list(cfg["start"]),
                                "walls": room._wall_count_for_players(),
                                "goalDesc": cfg["goalDesc"],
                                "isHost": False,
                                "eliminated": False,
                                "lastSeen": time.time(),
                            })
                except Exception:
                    pass

            return 200, room.get_public_state(player_id)

        return None

    @staticmethod
    def handle_post(path: str, body: Dict[str, Any]) -> Optional[Tuple[int, Dict[str, Any]]]:
        KorridorerAPI._clean_expired_rooms()

        if path == "/api/korridorer/create":
            host_name = str(body.get("hostName", "Spiller 1")).strip()[:18] or "Spiller 1"
            host_avatar = str(body.get("avatar", "charbear")).strip()[:200000] or "charbear"
            max_players = int(body.get("maxPlayers", 4))
            turn_time_limit = int(body.get("turnTimeLimit") if body.get("turnTimeLimit") is not None else (body.get("timeLimit") or 30))

            with _rooms_lock:
                available = [c for c in CLEAN_ROOM_CODES if c not in _rooms]
                code = random.choice(available) if available else "".join(random.choices(string.ascii_uppercase, k=4))

                room = KorridorerRoom(
                    code=code,
                    host_name=host_name,
                    host_avatar=host_avatar,
                    max_players=max_players,
                    turn_time_limit=turn_time_limit,
                )
                _rooms[code] = room

            return 200, {
                "ok": True,
                "roomCode": room.code,
                "playerId": room.host_id,
                "playerIndex": 0,
                "isHost": True,
            }

        elif path == "/api/korridorer/join":
            code = str(body.get("roomCode", "")).strip().upper()
            player_name = str(body.get("playerName", "Spiller")).strip()[:18] or "Spiller"
            avatar = str(body.get("avatar", "jormundgandr")).strip()[:200000] or "jormundgandr"

            with _rooms_lock:
                room = _rooms.get(code)

            if not room:
                return 404, {"ok": False, "error": "Fant ikke Korridorer-rommet."}

            with room.lock:
                player_id = f"p_{uuid.uuid4().hex[:8]}"

                if room.status == "waiting" and len(room.players) < room.max_players:
                    idx = len(room.players)
                    cfg = PLAYER_CONFIGS[idx % len(PLAYER_CONFIGS)]
                    new_player = {
                        "id": player_id,
                        "name": player_name,
                        "avatar": avatar,
                        "color": extract_color_from_avatar(avatar, cfg["color"]),
                        "colorName": cfg["colorName"],
                        "pos": list(cfg["start"]),
                        "walls": 10 if room.max_players == 2 else 5,
                        "goalDesc": cfg["goalDesc"],
                        "isHost": False,
                        "eliminated": False,
                        "lastSeen": time.time(),
                    }
                    room.players.append(new_player)
                    role = f"p{idx + 1}"
                    room.bump()
                    return 200, {
                        "ok": True,
                        "roomCode": room.code,
                        "playerId": player_id,
                        "playerIndex": idx,
                        "role": role,
                        "isHost": False,
                    }
                else:
                    # Join as Spectator
                    room.spectators[player_id] = {
                        "id": player_id,
                        "name": player_name,
                        "avatar": avatar,
                        "lastSeen": time.time(),
                    }
                    room.bump()
                    return 200, {
                        "ok": True,
                        "roomCode": room.code,
                        "playerId": player_id,
                        "role": "spectator",
                        "isHost": False,
                    }

        elif path in ("/api/korridorer/forfeit", "/api/korridorer/resign"):
            code = str(body.get("roomCode") or body.get("code") or "").strip().upper()
            player_id = str(body.get("playerId") or body.get("player") or "").strip()

            with _rooms_lock:
                room = _rooms.get(code)

            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}

            ok, msg = room.forfeit_player(player_id)
            if not ok:
                return 400, {"ok": False, "error": msg}

            return 200, {"ok": True, "message": msg, "state": room.get_public_state(player_id)}

        elif path == "/api/korridorer/timeout":
            code = str(body.get("roomCode") or body.get("code") or "").strip().upper()
            player_id = str(body.get("playerId") or body.get("player") or "").strip()

            with _rooms_lock:
                room = _rooms.get(code)

            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}

            with room.lock:
                room.check_timeout_if_needed()

            return 200, {"ok": True, "state": room.get_public_state(player_id)}

        elif path == "/api/korridorer/settings":
            code = str(body.get("roomCode") or body.get("code") or "").strip().upper()
            player_id = str(body.get("playerId") or body.get("player") or "").strip()

            with _rooms_lock:
                room = _rooms.get(code)

            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}

            ok, msg = room.update_settings(player_id, body.get("walls"), body.get("timeLimit"))
            if not ok:
                status_code = 403 if "romvert" in msg.lower() else 400
                return status_code, {"ok": False, "error": msg}

            return 200, {"ok": True, "message": msg, "state": room.get_public_state(player_id)}

        elif path == "/api/korridorer/start":
            code = str(body.get("roomCode") or body.get("code") or "").strip().upper()
            player_id = str(body.get("playerId") or body.get("player") or "").strip()

            with _rooms_lock:
                room = _rooms.get(code)

            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}

            if room.host_id != player_id:
                return 403, {"ok": False, "error": "Kun romverten kan starte spillet."}

            if "walls" in body or "timeLimit" in body:
                room.update_settings(player_id, body.get("walls"), body.get("timeLimit"))

            ok, msg = room.start_game()
            if not ok:
                return 400, {"ok": False, "error": msg}

            return 200, {"ok": True, "message": msg, "state": room.get_public_state(player_id)}

        elif path == "/api/korridorer/bot":
            code = str(body.get("roomCode") or body.get("code") or "").strip().upper()
            player_id = str(body.get("playerId") or body.get("player") or "").strip()

            with _rooms_lock:
                room = _rooms.get(code)

            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}

            if room.host_id != player_id:
                return 403, {"ok": False, "error": "Kun romverten kan legge til boter."}

            ok, msg, bot = room.add_bot()
            if not ok:
                return 400, {"ok": False, "error": msg}

            return 200, {"ok": True, "message": msg, "state": room.get_public_state(player_id)}

        elif path == "/api/korridorer/move":
            code = str(body.get("roomCode") or body.get("code") or "").strip().upper()
            player_id = str(body.get("playerId") or body.get("player") or "").strip()
            target_r = int(body.get("r", -1))
            target_c = int(body.get("c", -1))

            with _rooms_lock:
                room = _rooms.get(code)

            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}

            ok, msg = room.make_pawn_move(player_id, target_r, target_c)
            if not ok:
                return 400, {"ok": False, "error": msg}

            return 200, {"ok": True, "message": msg, "state": room.get_public_state(player_id)}

        elif path == "/api/korridorer/wall":
            code = str(body.get("roomCode") or body.get("code") or "").strip().upper()
            player_id = str(body.get("playerId") or body.get("player") or "").strip()
            r = int(body.get("r", -1))
            c = int(body.get("c", -1))
            orientation = str(body.get("orientation", "")).strip().upper()

            with _rooms_lock:
                room = _rooms.get(code)

            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}

            ok, msg = room.place_wall(player_id, r, c, orientation)
            if not ok:
                return 400, {"ok": False, "error": msg}

            return 200, {"ok": True, "message": msg, "state": room.get_public_state(player_id)}

        elif path == "/api/korridorer/chat":
            code = str(body.get("roomCode") or body.get("code") or "").strip().upper()
            player_id = str(body.get("playerId") or body.get("player") or "").strip()
            message = str(body.get("message", "")).strip()

            with _rooms_lock:
                room = _rooms.get(code)

            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}

            if message:
                room.add_chat(player_id, message)

            return 200, {"ok": True}

        elif path == "/api/korridorer/rematch":
            code = str(body.get("roomCode") or body.get("code") or "").strip().upper()
            player_id = str(body.get("playerId") or body.get("player") or "").strip()

            with _rooms_lock:
                room = _rooms.get(code)

            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}

            ok, msg = room.vote_rematch(player_id)
            return 200, {"ok": True, "message": msg, "state": room.get_public_state(player_id)}

        return None
