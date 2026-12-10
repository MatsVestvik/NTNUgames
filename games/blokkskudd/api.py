"""
Blokkskudd API - Backend for 3D Krunker-style multiplayer FPS party shooter.
Handles room lobbies, 4 game modes (FFA, TDM, Hardpoint, Gun Game),
6 weapon classes, 3D telemetry synchronization, hit validation, and AI bots.
"""

from __future__ import annotations

import math
import random
import string
import threading
import time
import uuid
from collections import deque
from typing import Any, Deque, Dict, List, Optional, Tuple

from .maps import MAPS, raycast_boxes
from .controller import ControllerHub, list_room_players, resolve_player_context

_rooms: Dict[str, "BlokkskuddRoom"] = {}
_rooms_lock = threading.RLock()

CLEAN_ROOM_CODES = [
    "KUBE", "SKUD", "KRUT", "SIKT", "BLOK", "AREN", "SNIP", "HOPP",
    "SKLI", "VAPN", "KAMP", "SEIR", "LAG1", "SONE", "FAST", "FIRE",
    "RUSH", "APEX", "DUEL", "HAVN", "SAND", "CAMP", "BANG", "BOOM",
]

PLAYER_PALETTE = [
    {"color": "#f97316", "name": "Krunker Oransje"},
    {"color": "#38bdf8", "name": "Himmelblå"},
    {"color": "#10b981", "name": "Smaragdgrønn"},
    {"color": "#fbbf24", "name": "Solgul"},
    {"color": "#a855f7", "name": "Neon Lilla"},
    {"color": "#ef4444", "name": "Karmosin Rød"},
    {"color": "#ec4899", "name": "Cyber Rosa"},
    {"color": "#06b6d4", "name": "Turkis"},
    {"color": "#84cc16", "name": "Giftgrønn"},
    {"color": "#6366f1", "name": "Indigo Blå"},
    {"color": "#14b8a6", "name": "Teal Frost"},
    {"color": "#e879f9", "name": "Fuchsia"},
    {"color": "#3b82f6", "name": "Kongeblå"},
    {"color": "#f43f5e", "name": "Rubin"},
    {"color": "#22c55e", "name": "Militærgrønn"},
    {"color": "#eab308", "name": "Gull Pokal"},
]

VALID_MODES = ("ffa", "tdm", "hardpoint", "gungame")
MODE_LABELS = {
    "ffa": "Alle mot alle",
    "tdm": "Lagkamp (Rød vs Blå)",
    "hardpoint": "Kontrollpunkt",
    "gungame": "Våpenkappløp",
}
VALID_BOT_DIFFICULTIES = ("easy", "medium", "hard")

BOT_NAMES = [
    "Bot-Trigg", "Bot-Kvikk", "Bot-Sikte", "Bot-Hopper",
    "Bot-Fantom", "Bot-Viper", "Bot-Kube", "Bot-Falke",
]

GUNGAME_ORDER = ["rifle", "smg", "shotgun", "revolver", "sniper", "laser"]

WEAPONS: Dict[str, Dict[str, Any]] = {
    "rifle": {
        "id": "rifle",
        "name": "Stormrifle",
        "role": "Stormsoldat",
        "desc": "Allsidig automatrifle med stabil rekyl og god treffsikkerhet på mellomdistanse.",
        "maxHealth": 100,
        "damage": 28,
        "headDamage": 46,
        "fireRate": 0.115,
        "magSize": 28,
        "reloadTime": 1.45,
        "speedMult": 1.0,
        "pellets": 1,
        "spread": 0.017,
        "adsSpread": 0.004,
        "adsFov": 62,
        "range": 95.0,
        "auto": True,
        "recoil": 0.022,
        "tracerColor": "#fbbf24",
        "impulseJump": False,
        "hasScope": False,
    },
    "sniper": {
        "id": "sniper",
        "name": "Snikskytter",
        "role": "Langholdsskytter",
        "desc": "Ekstrem skade med kikkertsikte (ADS). Étt hodeskudd eller to kroppsskudd.",
        "maxHealth": 90,
        "damage": 75,
        "headDamage": 120,
        "fireRate": 1.05,
        "magSize": 5,
        "reloadTime": 2.0,
        "speedMult": 0.94,
        "pellets": 1,
        "spread": 0.042,
        "adsSpread": 0.0005,
        "adsFov": 35,
        "range": 140.0,
        "auto": False,
        "recoil": 0.065,
        "tracerColor": "#38bdf8",
        "impulseJump": False,
        "hasScope": True,
    },
    "smg": {
        "id": "smg",
        "name": "Maskinpistol",
        "role": "Løper",
        "desc": "Svært høy skuddtakt og raskeste bevegelsesfarten for slide-hop og flanker.",
        "maxHealth": 95,
        "damage": 18,
        "headDamage": 29,
        "fireRate": 0.075,
        "magSize": 36,
        "reloadTime": 1.3,
        "speedMult": 1.15,
        "pellets": 1,
        "spread": 0.026,
        "adsSpread": 0.01,
        "adsFov": 68,
        "range": 68.0,
        "auto": True,
        "recoil": 0.014,
        "tracerColor": "#34d399",
        "impulseJump": False,
        "hasScope": False,
    },
    "shotgun": {
        "id": "shotgun",
        "name": "Hagle",
        "role": "Nærkamp",
        "desc": "7 hagl per skudd – dødelig på kloss hold og gir ekstra hopp-boost når du skyter nedover!",
        "maxHealth": 110,
        "damage": 15,
        "headDamage": 23,
        "fireRate": 0.78,
        "magSize": 6,
        "reloadTime": 1.8,
        "speedMult": 1.04,
        "pellets": 7,
        "spread": 0.072,
        "adsSpread": 0.048,
        "adsFov": 72,
        "range": 36.0,
        "auto": False,
        "recoil": 0.055,
        "tracerColor": "#f97316",
        "impulseJump": True,
        "hasScope": False,
    },
    "revolver": {
        "id": "revolver",
        "name": "Revolver",
        "role": "Skarpskytter",
        "desc": "Presis sekssløper med tungt hodeskudd og rask trekkhastighet.",
        "maxHealth": 100,
        "damage": 45,
        "headDamage": 82,
        "fireRate": 0.36,
        "magSize": 6,
        "reloadTime": 1.5,
        "speedMult": 1.06,
        "pellets": 1,
        "spread": 0.013,
        "adsSpread": 0.002,
        "adsFov": 60,
        "range": 100.0,
        "auto": False,
        "recoil": 0.042,
        "tracerColor": "#e879f9",
        "impulseJump": False,
        "hasScope": False,
    },
    "laser": {
        "id": "laser",
        "name": "Laserpistol",
        "role": "Fremtidssoldat",
        "desc": "Sylskarp plasma-karabin med nesten null spredning og jevn ildtakt.",
        "maxHealth": 100,
        "damage": 24,
        "headDamage": 40,
        "fireRate": 0.145,
        "magSize": 20,
        "reloadTime": 1.4,
        "speedMult": 1.08,
        "pellets": 1,
        "spread": 0.007,
        "adsSpread": 0.001,
        "adsFov": 64,
        "range": 110.0,
        "auto": True,
        "recoil": 0.011,
        "tracerColor": "#22d3ee",
        "impulseJump": False,
        "hasScope": False,
    },
}

ROOM_TTL_SECONDS = 3600
HARDPOINT_ROTATION_SECONDS = 35.0
RESPAWN_DELAY_SECONDS = 2.4
SPAWN_PROTECT_SECONDS = 1.4


class BlokkskuddRoom:
    def __init__(
        self,
        code: str,
        host_name: str,
        host_color: str = "",
        map_id: str = "sandstorm",
        mode: str = "ffa",
        score_limit: int = 15,
        time_limit: int = 180,
        bot_count: int = 3,
        bot_difficulty: str = "medium",
        host_weapon: str = "rifle",
        host_avatar: str = "",
    ) -> None:
        self.code = code
        self.lock = threading.RLock()
        self.created_at = time.time()
        self.last_activity = self.created_at

        self.map_id = map_id if map_id in MAPS else "sandstorm"
        self.mode = mode if mode in VALID_MODES else "ffa"
        self.score_limit = max(3, min(50, int(score_limit or 15)))
        self.time_limit = max(60, min(600, int(time_limit or 180)))
        self.bot_count = max(0, min(8, int(bot_count if bot_count is not None else 3)))
        self.bot_difficulty = bot_difficulty if bot_difficulty in VALID_BOT_DIFFICULTIES else "medium"

        self.status = "lobby"  # lobby | countdown | playing | finished
        self.countdown_start: Optional[float] = None
        self.match_start_time: Optional[float] = None
        self.match_end_time: Optional[float] = None
        self.last_tick_time: float = self.created_at
        self.winner_id: Optional[str] = None
        self.winner_team: Optional[str] = None
        self.finish_reason: str = ""

        # Hardpoint state
        self.hardpoint_index: int = 0
        self.hardpoint_next_swap: float = 0.0
        self.hardpoint_owner: Optional[str] = None  # player_id or 'red'/'blue' or 'contested'
        self.team_scores: Dict[str, float] = {"red": 0.0, "blue": 0.0}

        self.host_id = f"p_{uuid.uuid4().hex[:8]}"
        self.host_token = uuid.uuid4().hex
        self.players: Dict[str, Dict[str, Any]] = {}
        self.recent_shots: Deque[Dict[str, Any]] = deque(maxlen=80)
        self.kill_feed: Deque[Dict[str, Any]] = deque(maxlen=12)
        self.seen_events: Deque[str] = deque(maxlen=500)
        self.seen_events_set: set[str] = set()

        h_weapon = host_weapon if host_weapon in WEAPONS else "rifle"
        w_spec = WEAPONS[h_weapon]
        h_color = host_color or PLAYER_PALETTE[0]["color"]

        self.players[self.host_id] = self._make_player(
            pid=self.host_id,
            name=host_name[:18] or "Spiller 1",
            color=h_color,
            avatar=host_avatar,
            weapon=h_weapon,
            team="red",
            is_host=True,
            is_bot=False,
            slot=0,
            max_hp=w_spec["maxHealth"],
        )
        self._sync_bots()

    def _make_player(
        self,
        pid: str,
        name: str,
        color: str,
        avatar: str,
        weapon: str,
        team: str,
        is_host: bool,
        is_bot: bool,
        slot: int,
        max_hp: int,
    ) -> Dict[str, Any]:
        sp = self._pick_spawn(team=team, exclude_id=pid)
        return {
            "id": pid,
            "name": name,
            "color": color,
            "avatar": avatar,
            "weapon": weapon,
            "preferredWeapon": weapon,
            "weaponTier": 0,
            "team": team,
            "isHost": is_host,
            "isReady": is_bot,
            "isBot": is_bot,
            "slot": slot,
            "x": sp["x"],
            "y": sp["y"],
            "z": sp["z"],
            "yaw": sp["yaw"],
            "pitch": 0.0,
            "vx": 0.0,
            "vy": 0.0,
            "vz": 0.0,
            "crouching": False,
            "sliding": False,
            "maxHealth": max_hp,
            "health": max_hp,
            "alive": True,
            "respawnAt": 0.0,
            "spawnProtectUntil": 0.0,
            "kills": 0,
            "deaths": 0,
            "headshots": 0,
            "score": 0.0,
            "streak": 0,
            "highestStreak": 0,
            "left": False,
            "forfeit": False,
            "lastSeen": time.time(),
        }

    def _pick_spawn(self, team: Optional[str] = None, exclude_id: Optional[str] = None) -> Dict[str, Any]:
        m = MAPS.get(self.map_id, MAPS["sandstorm"])
        spawns = list(m["spawns"])
        if self.mode == "tdm" and team in ("red", "blue"):
            team_spawns = [s for s in spawns if s.get("team") == team]
            if team_spawns:
                spawns = team_spawns

        enemies = [
            p for pid, p in self.players.items()
            if pid != exclude_id and p.get("alive", True) and not p.get("left")
            and (self.mode != "tdm" or p.get("team") != team)
        ]
        if not enemies:
            return dict(random.choice(spawns))

        # Choose spawn with highest minimum distance to any living enemy
        best_spawn = spawns[0]
        best_dist = -1.0
        random.shuffle(spawns)
        for sp in spawns:
            min_d = min(
                math.sqrt((sp["x"] - e["x"]) ** 2 + (sp["z"] - e["z"]) ** 2)
                for e in enemies
            )
            if min_d > best_dist:
                best_dist = min_d
                best_spawn = sp
        return dict(best_spawn)

    def _balanced_team(self) -> str:
        red_cnt = sum(1 for p in self.players.values() if not p.get("left") and p.get("team") == "red")
        blue_cnt = sum(1 for p in self.players.values() if not p.get("left") and p.get("team") == "blue")
        return "red" if red_cnt <= blue_cnt else "blue"

    def _sync_bots(self) -> None:
        existing_bots = [pid for pid, p in self.players.items() if p.get("isBot")]
        while len(existing_bots) > self.bot_count:
            rm_id = existing_bots.pop()
            self.players.pop(rm_id, None)

        used_names = {p["name"] for p in self.players.values()}
        while len(existing_bots) < self.bot_count and len(self.players) < 16:
            idx = len(existing_bots)
            bid = f"bot_{uuid.uuid4().hex[:6]}"
            bname = next((n for n in BOT_NAMES if n not in used_names), f"Bot-{idx + 1}")
            used_names.add(bname)
            pal = PLAYER_PALETTE[(len(self.players) + idx) % len(PLAYER_PALETTE)]
            weapon_id = random.choice(["rifle", "smg", "shotgun", "revolver"])
            w_spec = WEAPONS[weapon_id]
            team = self._balanced_team()
            self.players[bid] = self._make_player(
                pid=bid,
                name=bname,
                color=pal["color"],
                avatar="",
                weapon=weapon_id,
                team=team,
                is_host=False,
                is_bot=True,
                slot=len(self.players),
                max_hp=w_spec["maxHealth"],
            )
            existing_bots.append(bid)

    def add_player(self, name: str, color: str = "", avatar: str = "", weapon: str = "rifle") -> Optional[Dict[str, Any]]:
        with self.lock:
            self.last_activity = time.time()
            # Drop excess bots if room is getting full
            humans = [p for p in self.players.values() if not p.get("isBot") and not p.get("left")]
            if len(humans) >= 16:
                return None
            if len(self.players) >= 16:
                bot_ids = [pid for pid, p in self.players.items() if p.get("isBot")]
                if bot_ids:
                    self.players.pop(bot_ids[-1], None)
                else:
                    return None

            pid = f"p_{uuid.uuid4().hex[:8]}"
            slot = len(self.players)
            pal = PLAYER_PALETTE[slot % len(PLAYER_PALETTE)]
            w_id = weapon if weapon in WEAPONS else "rifle"
            if self.mode == "gungame":
                w_id = GUNGAME_ORDER[0]
            w_spec = WEAPONS[w_id]
            team = self._balanced_team()
            pdata = self._make_player(
                pid=pid,
                name=(name.strip()[:18] or f"Spiller {slot + 1}"),
                color=(color or pal["color"]),
                avatar=avatar,
                weapon=w_id,
                team=team,
                is_host=False,
                is_bot=False,
                slot=slot,
                max_hp=w_spec["maxHealth"],
            )
            self.players[pid] = pdata
            return pdata

    def set_ready(self, player_id: str, ready: bool) -> bool:
        with self.lock:
            p = self.players.get(player_id)
            if not p or self.status != "lobby":
                return False
            p["isReady"] = bool(ready)
            p["lastSeen"] = time.time()
            self.last_activity = time.time()
            return True

    def update_profile(
        self,
        player_id: str,
        color: Optional[str] = None,
        avatar: Optional[str] = None,
        name: Optional[str] = None,
        weapon: Optional[str] = None,
        team: Optional[str] = None,
    ) -> bool:
        with self.lock:
            p = self.players.get(player_id)
            if not p:
                return False
            if color:
                p["color"] = color
            if avatar is not None:
                p["avatar"] = avatar
            if name:
                p["name"] = name[:18]
            if weapon and weapon in WEAPONS:
                p["preferredWeapon"] = weapon
                if self.mode != "gungame":
                    p["weapon"] = weapon
                    w_spec = WEAPONS[weapon]
                    p["maxHealth"] = w_spec["maxHealth"]
                    p["health"] = min(p["health"], w_spec["maxHealth"])
                    if self.status == "lobby":
                        p["health"] = w_spec["maxHealth"]
            if team and team in ("red", "blue"):
                p["team"] = team
            p["lastSeen"] = time.time()
            self.last_activity = time.time()
            return True

    def update_settings(self, player_id: str, settings: Dict[str, Any]) -> bool:
        with self.lock:
            if player_id != self.host_id or self.status != "lobby":
                return False
            if "mapId" in settings and settings["mapId"] in MAPS:
                self.map_id = settings["mapId"]
            if "mode" in settings and settings["mode"] in VALID_MODES:
                self.mode = settings["mode"]
            if "scoreLimit" in settings:
                try:
                    self.score_limit = max(3, min(50, int(settings["scoreLimit"])))
                except (TypeError, ValueError):
                    pass
            if "timeLimit" in settings:
                try:
                    self.time_limit = max(60, min(600, int(settings["timeLimit"])))
                except (TypeError, ValueError):
                    pass
            if "botCount" in settings:
                try:
                    self.bot_count = max(0, min(8, int(settings["botCount"])))
                except (TypeError, ValueError):
                    pass
                self._sync_bots()
            if "botDifficulty" in settings and settings["botDifficulty"] in VALID_BOT_DIFFICULTIES:
                self.bot_difficulty = settings["botDifficulty"]
            self.last_activity = time.time()
            return True

    def _reset_players_for_match(self, now: float) -> None:
        m = MAPS.get(self.map_id, MAPS["sandstorm"])
        spawns = list(m["spawns"])
        self.recent_shots.clear()
        self.kill_feed.clear()
        self.seen_events.clear()
        self.seen_events_set.clear()
        self.winner_id = None
        self.winner_team = None
        self.finish_reason = ""
        self.team_scores = {"red": 0.0, "blue": 0.0}
        self.hardpoint_index = 0
        self.hardpoint_next_swap = now + HARDPOINT_ROTATION_SECONDS
        self.hardpoint_owner = None

        red_idx = 0
        blue_idx = 0
        for idx, p in enumerate(self.players.values()):
            if p.get("left"):
                continue
            if self.mode == "tdm":
                team_sp = [s for s in spawns if s.get("team") == p.get("team")] or spawns
                if p.get("team") == "red":
                    sp = team_sp[red_idx % len(team_sp)]
                    red_idx += 1
                else:
                    sp = team_sp[blue_idx % len(team_sp)]
                    blue_idx += 1
            else:
                sp = spawns[idx % len(spawns)]

            if self.mode == "gungame":
                p["weaponTier"] = 0
                w_id = GUNGAME_ORDER[0]
            else:
                w_id = p.get("preferredWeapon") or p.get("weapon") or "rifle"
                if w_id not in WEAPONS:
                    w_id = "rifle"
                p["weaponTier"] = 0

            w_spec = WEAPONS[w_id]
            p["weapon"] = w_id
            p["maxHealth"] = w_spec["maxHealth"]
            p["health"] = w_spec["maxHealth"]
            p["alive"] = True
            p["respawnAt"] = 0.0
            p["spawnProtectUntil"] = now + SPAWN_PROTECT_SECONDS
            p["x"] = sp["x"]
            p["y"] = sp["y"]
            p["z"] = sp["z"]
            p["yaw"] = sp["yaw"]
            p["pitch"] = 0.0
            p["vx"] = 0.0
            p["vy"] = 0.0
            p["vz"] = 0.0
            p["kills"] = 0
            p["deaths"] = 0
            p["headshots"] = 0
            p["score"] = 0.0
            p["streak"] = 0
            p["highestStreak"] = 0

    def start_match(self, player_id: str) -> bool:
        with self.lock:
            if player_id != self.host_id or self.status != "lobby":
                return False
            now = time.time()
            self._reset_players_for_match(now)
            self.status = "countdown"
            self.countdown_start = now
            self.match_start_time = now + 3.0
            self.match_end_time = None
            self.last_tick_time = self.match_start_time
            self.last_activity = now
            return True

    def restart_match(self, player_id: str) -> bool:
        with self.lock:
            if player_id != self.host_id:
                return False
            now = time.time()
            self._reset_players_for_match(now)
            self.status = "countdown"
            self.countdown_start = now
            self.match_start_time = now + 3.0
            self.match_end_time = None
            self.last_tick_time = self.match_start_time
            self.last_activity = now
            return True

    def reset_to_lobby(self, player_id: str) -> bool:
        with self.lock:
            if player_id != self.host_id:
                return False
            self.status = "lobby"
            self.countdown_start = None
            self.match_start_time = None
            self.match_end_time = None
            self.winner_id = None
            self.winner_team = None
            self.finish_reason = ""
            for p in self.players.values():
                p["isReady"] = bool(p.get("isBot"))
                w_id = p.get("preferredWeapon") or "rifle"
                if w_id not in WEAPONS:
                    w_id = "rifle"
                p["weapon"] = w_id
                p["maxHealth"] = WEAPONS[w_id]["maxHealth"]
                p["health"] = p["maxHealth"]
                p["alive"] = True
            self.last_activity = time.time()
            return True

    def remove_player(self, player_id: str, forfeit: bool = False) -> bool:
        with self.lock:
            p = self.players.get(player_id)
            if not p:
                return False
            if forfeit:
                p["left"] = True
                p["forfeit"] = True
                p["alive"] = False
            else:
                self.players.pop(player_id, None)

            active_humans = [pl for pl in self.players.values() if not pl.get("isBot") and not pl.get("left")]
            if not active_humans:
                self.status = "finished"
                self.finish_reason = "Alle spillere forlot rommet."
            elif player_id == self.host_id:
                new_host = active_humans[0]
                new_host["isHost"] = True
                self.host_id = new_host["id"]
            self.last_activity = time.time()
            return True

    def _finish_match(self, now: float, reason: str, winner_id: Optional[str] = None, winner_team: Optional[str] = None) -> None:
        if self.status == "finished":
            return
        self.status = "finished"
        self.match_end_time = now
        self.finish_reason = reason
        self.winner_team = winner_team
        if winner_id:
            self.winner_id = winner_id
        else:
            active = [p for p in self.players.values() if not p.get("left")]
            if active:
                active.sort(key=lambda pl: (pl["score"], pl["kills"], -pl["deaths"]), reverse=True)
                self.winner_id = active[0]["id"]

    def _tick(self, now: float) -> None:
        if self.status == "countdown":
            if self.match_start_time is not None and now >= self.match_start_time:
                self.status = "playing"
                self.last_tick_time = self.match_start_time
                for p in self.players.values():
                    p["spawnProtectUntil"] = self.match_start_time + SPAWN_PROTECT_SECONDS
                self.hardpoint_next_swap = self.match_start_time + HARDPOINT_ROTATION_SECONDS

        if self.status != "playing":
            return

        # Respawn expired dead players/bots
        for pid, p in self.players.items():
            if not p.get("left") and not p.get("alive") and now >= p.get("respawnAt", 0.0):
                sp = self._pick_spawn(team=p.get("team"), exclude_id=pid)
                p["x"] = sp["x"]
                p["y"] = sp["y"]
                p["z"] = sp["z"]
                p["yaw"] = sp["yaw"]
                p["pitch"] = 0.0
                p["vx"] = 0.0
                p["vy"] = 0.0
                p["vz"] = 0.0
                w_spec = WEAPONS.get(p.get("weapon", "rifle"), WEAPONS["rifle"])
                p["maxHealth"] = w_spec["maxHealth"]
                p["health"] = w_spec["maxHealth"]
                p["alive"] = True
                p["spawnProtectUntil"] = now + SPAWN_PROTECT_SECONDS

        # Hardpoint ticking
        dt = max(0.0, min(0.5, now - self.last_tick_time))
        self.last_tick_time = now

        if self.mode == "hardpoint" and dt > 0.0:
            m = MAPS.get(self.map_id, MAPS["sandstorm"])
            hps = m.get("hardpoints") or []
            if hps:
                if now >= self.hardpoint_next_swap:
                    self.hardpoint_index = (self.hardpoint_index + 1) % len(hps)
                    self.hardpoint_next_swap = now + HARDPOINT_ROTATION_SECONDS
                hp = hps[self.hardpoint_index % len(hps)]
                occupants: List[Dict[str, Any]] = []
                for p in self.players.values():
                    if not p.get("alive") or p.get("left"):
                        continue
                    dist_xz = math.hypot(p["x"] - hp["x"], p["z"] - hp["z"])
                    dy = abs(p["y"] - hp["y"])
                    if dist_xz <= hp["r"] and dy <= 2.4:
                        occupants.append(p)
                if len(occupants) == 1:
                    occ = occupants[0]
                    occ["score"] += 10.0 * dt
                    self.hardpoint_owner = occ["id"]
                    target_pts = float(self.score_limit * 10)
                    if occ["score"] >= target_pts:
                        self._finish_match(now, f"{occ['name']} tok kontroll over sonen!", winner_id=occ["id"])
                        return
                elif len(occupants) > 1:
                    self.hardpoint_owner = "contested"
                    # Award small contested ticks (half speed)
                    for occ in occupants:
                        occ["score"] += 3.5 * dt
                else:
                    self.hardpoint_owner = None

        # Check time limit
        if self.match_start_time is not None and now - self.match_start_time >= self.time_limit:
            if self.mode == "tdm":
                w_team = "red" if self.team_scores["red"] >= self.team_scores["blue"] else "blue"
                label = "Rødt lag" if w_team == "red" else "Blått lag"
                self._finish_match(now, f"Tiden er ute – {label} vant!", winner_team=w_team)
            else:
                self._finish_match(now, "Tiden er ute!")

    def _record_event_once(self, event_id: str) -> bool:
        if not event_id:
            return True
        if event_id in self.seen_events_set:
            return False
        if len(self.seen_events) >= 500:
            old = self.seen_events.popleft()
            self.seen_events_set.discard(old)
        self.seen_events.append(event_id)
        self.seen_events_set.add(event_id)
        return True

    def _apply_hit(self, shooter_id: str, hit: Dict[str, Any], now: float) -> None:
        if self.status != "playing":
            return
        eid = str(hit.get("eventId") or "")
        if not self._record_event_once(eid):
            return

        shooter = self.players.get(shooter_id)
        if not shooter or not shooter.get("alive") or shooter.get("left"):
            return

        target_id = str(hit.get("targetId") or "")
        target = self.players.get(target_id)
        if not target or not target.get("alive") or target.get("left") or target_id == shooter_id:
            return
        if now < target.get("spawnProtectUntil", 0.0):
            return
        if self.mode == "tdm" and shooter.get("team") == target.get("team"):
            return

        w_id = str(hit.get("weapon") or shooter.get("weapon") or "rifle")
        w_spec = WEAPONS.get(w_id, WEAPONS["rifle"])
        headshot = bool(hit.get("headshot"))
        raw_dmg = float(hit.get("damage") or (w_spec["headDamage"] if headshot else w_spec["damage"]))
        # Clamp per hit to sane weapon ceiling (prevents client tampering while allowing shotgun multi-pellet)
        max_possible = w_spec["headDamage"] * max(1, w_spec["pellets"])
        dmg = max(1.0, min(float(max_possible), raw_dmg))

        target["health"] = max(0.0, float(target["health"]) - dmg)
        if target["health"] <= 0.0:
            target["alive"] = False
            target["deaths"] += 1
            target["streak"] = 0
            target["respawnAt"] = now + RESPAWN_DELAY_SECONDS

            shooter["kills"] += 1
            shooter["streak"] += 1
            if shooter["streak"] > shooter["highestStreak"]:
                shooter["highestStreak"] = shooter["streak"]
            if headshot:
                shooter["headshots"] += 1

            if self.mode == "hardpoint":
                pts = 15.0 if headshot else 10.0
            else:
                pts = 100.0 + (50.0 if headshot else 0.0) + min(50.0, max(0, shooter["streak"] - 1) * 15.0)
            shooter["score"] += pts

            if self.mode == "tdm":
                t_key = shooter.get("team", "red")
                self.team_scores[t_key] = self.team_scores.get(t_key, 0.0) + 1.0

            self.kill_feed.appendleft({
                "id": eid or uuid.uuid4().hex[:8],
                "killerId": shooter_id,
                "killerName": shooter["name"],
                "killerColor": shooter["color"],
                "victimId": target_id,
                "victimName": target["name"],
                "victimColor": target["color"],
                "weapon": w_id,
                "weaponName": w_spec["name"],
                "headshot": headshot,
                "ts": now,
            })

            # Check win conditions
            if self.mode == "ffa":
                if shooter["kills"] >= self.score_limit:
                    self._finish_match(now, f"{shooter['name']} nådde {self.score_limit} elimineringer!", winner_id=shooter_id)
            elif self.mode == "tdm":
                t_key = shooter.get("team", "red")
                if self.team_scores.get(t_key, 0) >= self.score_limit:
                    label = "Rødt lag" if t_key == "red" else "Blått lag"
                    self._finish_match(now, f"{label} nådde {self.score_limit} lag-elimineringer!", winner_team=t_key)
            elif self.mode == "hardpoint":
                if shooter["score"] >= self.score_limit * 10:
                    self._finish_match(now, f"{shooter['name']} vant Kontrollpunkt!", winner_id=shooter_id)
            elif self.mode == "gungame":
                next_tier = int(shooter.get("weaponTier", 0)) + 1
                if next_tier >= len(GUNGAME_ORDER):
                    self._finish_match(now, f"{shooter['name']} fullførte alle våpennivåene!", winner_id=shooter_id)
                else:
                    shooter["weaponTier"] = next_tier
                    new_w = GUNGAME_ORDER[next_tier]
                    shooter["weapon"] = new_w
                    shooter["maxHealth"] = WEAPONS[new_w]["maxHealth"]
                    shooter["health"] = min(shooter["maxHealth"], shooter["health"] + 35.0)

    def update_telemetry(
        self,
        player_id: str,
        telemetry: Dict[str, Any],
        shots: Optional[List[Dict[str, Any]]] = None,
        hits: Optional[List[Dict[str, Any]]] = None,
        bot_states: Optional[List[Dict[str, Any]]] = None,
    ) -> None:
        with self.lock:
            now = time.time()
            self.last_activity = now
            self._tick(now)

            p = self.players.get(player_id)
            if p and not p.get("left"):
                p["lastSeen"] = now
                if isinstance(telemetry, dict) and p.get("alive") and self.status in ("countdown", "playing"):
                    p["x"] = float(telemetry.get("x", p["x"]))
                    p["y"] = float(telemetry.get("y", p["y"]))
                    p["z"] = float(telemetry.get("z", p["z"]))
                    p["yaw"] = float(telemetry.get("yaw", p["yaw"]))
                    p["pitch"] = float(telemetry.get("pitch", p["pitch"]))
                    p["vx"] = float(telemetry.get("vx", p["vx"]))
                    p["vy"] = float(telemetry.get("vy", p["vy"]))
                    p["vz"] = float(telemetry.get("vz", p["vz"]))
                    p["crouching"] = bool(telemetry.get("crouching", False))
                    p["sliding"] = bool(telemetry.get("sliding", False))
                    if self.mode != "gungame":
                        req_w = telemetry.get("weapon")
                        if req_w in WEAPONS:
                            p["weapon"] = req_w
                if isinstance(telemetry, dict):
                    ControllerHub.update_hud(self.code, player_id, telemetry)

            # Update host-authoritative AI bots
            if player_id == self.host_id and isinstance(bot_states, list):
                for bs in bot_states:
                    bid = bs.get("id")
                    bot = self.players.get(bid)
                    if not bot or not bot.get("isBot"):
                        continue
                    bot["lastSeen"] = now
                    if bot.get("alive") and self.status in ("countdown", "playing"):
                        bot["x"] = float(bs.get("x", bot["x"]))
                        bot["y"] = float(bs.get("y", bot["y"]))
                        bot["z"] = float(bs.get("z", bot["z"]))
                        bot["yaw"] = float(bs.get("yaw", bot["yaw"]))
                        bot["pitch"] = float(bs.get("pitch", bot["pitch"]))
                        bot["vx"] = float(bs.get("vx", bot["vx"]))
                        bot["vy"] = float(bs.get("vy", bot["vy"]))
                        bot["vz"] = float(bs.get("vz", bot["vz"]))
                    if isinstance(bs.get("shots"), list):
                        for sh in bs["shots"]:
                            sh_obj = dict(sh)
                            sh_obj["shooterId"] = bid
                            sh_obj["ts"] = now
                            self.recent_shots.append(sh_obj)
                    if isinstance(bs.get("hits"), list):
                        for h in bs["hits"]:
                            self._apply_hit(bid, h, now)

            if isinstance(shots, list):
                for sh in shots[:12]:
                    sh_obj = dict(sh)
                    sh_obj["shooterId"] = player_id
                    sh_obj["ts"] = now
                    self.recent_shots.append(sh_obj)

            if isinstance(hits, list):
                for h in hits[:24]:
                    self._apply_hit(player_id, h, now)

    def get_public_state(self, player_id: Optional[str] = None) -> Dict[str, Any]:
        with self.lock:
            now = time.time()
            self._tick(now)

            m = MAPS.get(self.map_id, MAPS["sandstorm"])
            hps = m.get("hardpoints") or []
            active_hp = hps[self.hardpoint_index % len(hps)] if hps else None

            countdown_rem = 0.0
            if self.status == "countdown" and self.match_start_time is not None:
                countdown_rem = max(0.0, self.match_start_time - now)

            time_rem = float(self.time_limit)
            if self.status == "playing" and self.match_start_time is not None:
                time_rem = max(0.0, float(self.time_limit) - (now - self.match_start_time))
            elif self.status == "finished":
                time_rem = 0.0

            players_list = []
            for p in self.players.values():
                if p.get("left"):
                    continue
                players_list.append({
                    "id": p["id"],
                    "name": p["name"],
                    "color": p["color"],
                    "avatar": p.get("avatar", ""),
                    "weapon": p["weapon"],
                    "preferredWeapon": p.get("preferredWeapon", p["weapon"]),
                    "weaponTier": p.get("weaponTier", 0),
                    "team": p["team"],
                    "isHost": p["isHost"],
                    "isReady": p["isReady"],
                    "isBot": p["isBot"],
                    "slot": p["slot"],
                    "x": round(p["x"], 3),
                    "y": round(p["y"], 3),
                    "z": round(p["z"], 3),
                    "yaw": round(p["yaw"], 4),
                    "pitch": round(p["pitch"], 4),
                    "vx": round(p["vx"], 2),
                    "vy": round(p["vy"], 2),
                    "vz": round(p["vz"], 2),
                    "crouching": bool(p.get("crouching")),
                    "sliding": bool(p.get("sliding")),
                    "maxHealth": p["maxHealth"],
                    "health": int(math.ceil(p["health"])),
                    "alive": bool(p["alive"]),
                    "respawnIn": round(max(0.0, p.get("respawnAt", 0.0) - now), 2) if not p["alive"] else 0.0,
                    "spawnProtected": now < p.get("spawnProtectUntil", 0.0),
                    "kills": p["kills"],
                    "deaths": p["deaths"],
                    "headshots": p["headshots"],
                    "score": int(round(p["score"])),
                    "streak": p["streak"],
                    "highestStreak": p["highestStreak"],
                })

            leaderboard = sorted(
                players_list,
                key=lambda pl: (pl["score"], pl["kills"], -pl["deaths"]),
                reverse=True,
            )

            live_shots = [s for s in self.recent_shots if now - s.get("ts", 0.0) <= 0.65]

            return {
                "ok": True,
                "roomCode": self.code,
                "status": self.status,
                "hostId": self.host_id,
                "myId": player_id,
                "mapId": self.map_id,
                "mode": self.mode,
                "modeLabel": MODE_LABELS.get(self.mode, self.mode),
                "scoreLimit": self.score_limit,
                "hardpointTarget": self.score_limit * 10,
                "gungameTotalTiers": len(GUNGAME_ORDER),
                "gungameOrder": list(GUNGAME_ORDER),
                "timeLimit": self.time_limit,
                "timeRemaining": round(time_rem, 2),
                "countdownRemaining": round(countdown_rem, 2),
                "botCount": self.bot_count,
                "botDifficulty": self.bot_difficulty,
                "teamScores": {"red": int(round(self.team_scores["red"])), "blue": int(round(self.team_scores["blue"]))},
                "hardpoint": {
                    "index": self.hardpoint_index,
                    "zone": active_hp,
                    "owner": self.hardpoint_owner,
                    "nextSwapIn": round(max(0.0, self.hardpoint_next_swap - now), 1),
                } if self.mode == "hardpoint" else None,
                "players": players_list,
                "leaderboard": leaderboard,
                "recentShots": live_shots,
                "killFeed": list(self.kill_feed),
                "winnerId": self.winner_id,
                "winnerTeam": self.winner_team,
                "finishReason": self.finish_reason,
                "phoneControllerConnected": ControllerHub.is_connected(self.code, player_id),
                "serverTime": now,
            }


class BlokkskuddAPI:
    @staticmethod
    def _clean_expired_rooms() -> None:
        now = time.time()
        with _rooms_lock:
            expired = [c for c, r in _rooms.items() if now - r.last_activity > ROOM_TTL_SECONDS]
            for c in expired:
                _rooms.pop(c, None)

    @staticmethod
    def _generate_room_code() -> str:
        with _rooms_lock:
            for _ in range(25):
                cand = random.choice(CLEAN_ROOM_CODES)
                if cand not in _rooms:
                    return cand
            while True:
                cand = "".join(random.choices(string.ascii_uppercase, k=4))
                if cand not in _rooms:
                    return cand

    @staticmethod
    def handle_get(path: str, query: Dict[str, List[str]]) -> Optional[Tuple[int, Dict[str, Any]]]:
        BlokkskuddAPI._clean_expired_rooms()

        if path == "/api/blokkskudd/state":
            room_code = (query.get("roomCode") or query.get("code") or [""])[0].strip().upper()
            player_id = (query.get("playerId") or [""])[0].strip() or None

            with _rooms_lock:
                room = _rooms.get(room_code)

            # Party bridge recovery if room exists in Party Lounge but not yet in Blokkskudd
            if not room and room_code:
                try:
                    from games.party.api import _rooms as party_rooms, _rooms_lock as party_lock
                    with party_lock:
                        p_room = party_rooms.get(room_code)
                    if p_room and getattr(p_room, "current_game", None) == "blokkskudd":
                        gs = getattr(p_room, "game_state", {}) or {}
                        settings = gs.get("settings", {}) or {}
                        host_p = p_room.players.get(p_room.host_id, {})
                        human_cnt = sum(1 for pl in p_room.players.values() if pl.get("connected", True))
                        default_bots = 3 if human_cnt <= 1 else 0
                        with _rooms_lock:
                            room = BlokkskuddRoom(
                                code=room_code,
                                host_name=host_p.get("name", "Spiller 1"),
                                host_color=host_p.get("color", "") or PLAYER_PALETTE[0]["color"],
                                map_id=str(settings.get("mapId", "sandstorm")),
                                mode=str(settings.get("mode", "ffa")),
                                score_limit=int(settings.get("scoreLimit", 15)),
                                time_limit=int(settings.get("timeLimit", 180)),
                                bot_count=int(settings.get("botCount", default_bots)),
                                bot_difficulty=str(settings.get("botDifficulty", "medium")),
                                host_avatar=host_p.get("avatar", ""),
                            )
                            room.host_id = p_room.host_id
                            room.players = {}
                            room.players[p_room.host_id] = room._make_player(
                                pid=p_room.host_id,
                                name=host_p.get("name", "Spiller 1")[:18],
                                color=host_p.get("color", "") or PLAYER_PALETTE[0]["color"],
                                avatar=host_p.get("avatar", ""),
                                weapon="rifle",
                                team="red",
                                is_host=True,
                                is_bot=False,
                                slot=0,
                                max_hp=WEAPONS["rifle"]["maxHealth"],
                            )
                            slot = 1
                            for pid, pdata in p_room.players.items():
                                if pid != p_room.host_id and len(room.players) < 16:
                                    pal = PLAYER_PALETTE[slot % len(PLAYER_PALETTE)]
                                    room.players[pid] = room._make_player(
                                        pid=pid,
                                        name=pdata.get("name", f"Spiller {slot + 1}")[:18],
                                        color=pdata.get("color") or pal["color"],
                                        avatar=pdata.get("avatar", ""),
                                        weapon="rifle",
                                        team="red" if slot % 2 == 0 else "blue",
                                        is_host=False,
                                        is_bot=False,
                                        slot=slot,
                                        max_hp=WEAPONS["rifle"]["maxHealth"],
                                    )
                                    slot += 1
                            room._sync_bots()
                            _rooms[room_code] = room
                except Exception as err:
                    print("Error creating Blokkskudd room from party bridge:", err)

            if not room:
                return 404, {"error": "Rommet ble ikke funnet."}

            return 200, room.get_public_state(player_id)

        if path == "/api/blokkskudd/maps":
            return 200, {
                "ok": True,
                "maps": list(MAPS.values()),
                "weapons": list(WEAPONS.values()),
                "gungameOrder": list(GUNGAME_ORDER),
                "modes": [
                    {"id": m, "name": MODE_LABELS[m]}
                    for m in VALID_MODES
                ],
            }

        if path == "/api/blokkskudd/controller/poll":
            room_code = (query.get("roomCode") or query.get("code") or [""])[0].strip().upper()
            player_id = (query.get("playerId") or [""])[0].strip()
            if not room_code or not player_id:
                return 400, {"ok": False, "error": "Mangler roomCode eller playerId."}
            return 200, ControllerHub.poll_input(room_code, player_id)

        if path == "/api/blokkskudd/controller/room-players":
            room_code = (query.get("roomCode") or query.get("code") or [""])[0].strip().upper()
            if not room_code:
                return 400, {"ok": False, "error": "Mangler romkode."}
            players = list_room_players(room_code)
            if not players:
                return 404, {"ok": False, "error": f"Fant ingen aktive spillere i rom '{room_code}'."}
            return 200, {"ok": True, "roomCode": room_code, "players": players}

        return None

    @staticmethod
    def handle_post(path: str, body: Dict[str, Any]) -> Optional[Tuple[int, Dict[str, Any]]]:
        BlokkskuddAPI._clean_expired_rooms()

        if path == "/api/blokkskudd/create":
            host_name = str(body.get("hostName", "Spiller 1")).strip()[:18] or "Spiller 1"
            host_color = str(body.get("color", "")).strip()
            host_avatar = str(body.get("avatar", "")).strip()
            host_weapon = str(body.get("weapon", "rifle")).strip()
            map_id = str(body.get("mapId", "sandstorm")).strip()
            mode = str(body.get("mode", "ffa")).strip()
            score_limit = int(body.get("scoreLimit", 15))
            time_limit = int(body.get("timeLimit", 180))
            bot_count = int(body.get("botCount", 3))
            bot_difficulty = str(body.get("botDifficulty", "medium")).strip().lower()

            code = BlokkskuddAPI._generate_room_code()
            room = BlokkskuddRoom(
                code=code,
                host_name=host_name,
                host_color=host_color,
                map_id=map_id,
                mode=mode,
                score_limit=score_limit,
                time_limit=time_limit,
                bot_count=bot_count,
                bot_difficulty=bot_difficulty,
                host_weapon=host_weapon,
                host_avatar=host_avatar,
            )
            with _rooms_lock:
                _rooms[code] = room

            return 200, {
                "ok": True,
                "roomCode": code,
                "playerId": room.host_id,
                "hostToken": room.host_token,
                "state": room.get_public_state(room.host_id),
            }

        if path == "/api/blokkskudd/join":
            code = str(body.get("roomCode", "")).strip().upper()
            player_name = str(body.get("playerName", "Spiller")).strip()[:18] or "Spiller"
            color = str(body.get("color", "")).strip()
            avatar = str(body.get("avatar", "")).strip()
            weapon = str(body.get("weapon", "rifle")).strip()

            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"error": "Fant ikke rommet."}

            player = room.add_player(player_name, color, avatar, weapon=weapon)
            if not player:
                return 400, {"error": "Rommet er fullt (maks 16 spillere)."}

            return 200, {
                "ok": True,
                "roomCode": room.code,
                "playerId": player["id"],
                "state": room.get_public_state(player["id"]),
            }

        if path == "/api/blokkskudd/ready":
            code = str(body.get("roomCode", "")).strip().upper()
            player_id = str(body.get("playerId", "")).strip()
            ready = bool(body.get("ready", True))
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"error": "Fant ikke rommet."}
            ok = room.set_ready(player_id, ready)
            return 200, {"ok": ok}

        if path in ("/api/blokkskudd/customize", "/api/blokkskudd/weapon", "/api/blokkskudd/team", "/api/blokkskudd/color"):
            code = str(body.get("roomCode", "")).strip().upper()
            player_id = str(body.get("playerId", "")).strip()
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"error": "Fant ikke rommet."}
            ok = room.update_profile(
                player_id=player_id,
                color=(str(body.get("color", "")).strip() or None),
                avatar=(body.get("avatar") if "avatar" in body else None),
                name=(str(body.get("name", "")).strip() or None),
                weapon=(str(body.get("weapon", "")).strip() or None),
                team=(str(body.get("team", "")).strip().lower() or None),
            )
            return 200, {"ok": ok, "state": room.get_public_state(player_id)}

        if path == "/api/blokkskudd/settings":
            code = str(body.get("roomCode", "")).strip().upper()
            player_id = str(body.get("playerId", "")).strip()
            settings = body.get("settings") if isinstance(body.get("settings"), dict) else body
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"error": "Fant ikke rommet."}
            ok = room.update_settings(player_id, settings)
            return 200, {"ok": ok, "state": room.get_public_state(player_id)}

        if path == "/api/blokkskudd/start":
            code = str(body.get("roomCode", "")).strip().upper()
            player_id = str(body.get("playerId", "")).strip()
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"error": "Fant ikke rommet."}
            ok = room.start_match(player_id)
            return 200, {"ok": ok, "state": room.get_public_state(player_id)}

        if path == "/api/blokkskudd/sync":
            code = str(body.get("roomCode", "")).strip().upper()
            player_id = str(body.get("playerId", "")).strip()
            telemetry = body.get("telemetry", {})
            shots = body.get("shots", [])
            hits = body.get("hits", [])
            bot_states = body.get("botStates")
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"error": "Fant ikke rommet."}
            room.update_telemetry(player_id, telemetry, shots=shots, hits=hits, bot_states=bot_states)
            return 200, room.get_public_state(player_id)

        if path == "/api/blokkskudd/restart":
            code = str(body.get("roomCode", "")).strip().upper()
            player_id = str(body.get("playerId", "")).strip()
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"error": "Fant ikke rommet."}
            ok = room.restart_match(player_id)
            return 200, {"ok": ok, "state": room.get_public_state(player_id)}

        if path in ("/api/blokkskudd/lobby", "/api/blokkskudd/reset_lobby"):
            code = str(body.get("roomCode", "")).strip().upper()
            player_id = str(body.get("playerId", "")).strip()
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"error": "Fant ikke rommet."}
            ok = room.reset_to_lobby(player_id)
            return 200, {"ok": ok, "state": room.get_public_state(player_id)}

        if path == "/api/blokkskudd/leave":
            code = str(body.get("roomCode", "")).strip().upper()
            player_id = str(body.get("playerId", "")).strip()
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 200, {"ok": True}
            ok = room.remove_player(player_id, forfeit=True)
            return 200, {"ok": ok}

        if path == "/api/blokkskudd/controller/create-pair":
            code = str(body.get("roomCode", "")).strip().upper()
            player_id = str(body.get("playerId", "")).strip()
            player_name = str(body.get("playerName", "")).strip()
            if not code or not player_id:
                return 400, {"ok": False, "error": "Mangler roomCode eller playerId."}
            ctx = resolve_player_context(code, player_id)
            if not ctx:
                return 404, {"ok": False, "error": "Fant ikke spilleren i aktivt rom."}
            return 200, ControllerHub.create_pair(code, player_id, player_name or ctx.get("playerName", ""))

        if path == "/api/blokkskudd/controller/pair":
            pair_code = str(body.get("pairCode", "")).strip().upper()
            code = str(body.get("roomCode", "")).strip().upper()
            player_id = str(body.get("playerId", "")).strip()
            res = ControllerHub.pair_device(
                pair_code=pair_code or None,
                room_code=code or None,
                player_id=player_id or None,
            )
            if not res:
                return 404, {"ok": False, "error": "Ugyldig paringskode eller fant ikke spilleren i rommet."}
            return 200, res

        if path == "/api/blokkskudd/controller/input":
            token = str(body.get("controllerToken", "")).strip()
            res = ControllerHub.update_input(token, body)
            if not res:
                return 401, {"ok": False, "disconnected": True, "error": "Kontrolleren er ikke lenger tilkoblet."}
            return 200, res

        if path == "/api/blokkskudd/controller/disconnect":
            token = str(body.get("controllerToken", "")).strip() or None
            code = str(body.get("roomCode", "")).strip().upper() or None
            player_id = str(body.get("playerId", "")).strip() or None
            ok = ControllerHub.disconnect(token=token, room_code=code, player_id=player_id)
            return 200, {"ok": ok}

        return None

