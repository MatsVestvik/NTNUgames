"""
Kartkamp 3D API - Mario Kart-inspired multiplayer 3D racing backend.
Handles room lobbies, 4 tracks, 100cc/150cc/200cc classes, 1-16 players + smart bots,
9 items with rank-weighted odds, projectiles & hazards, checkpoint lap validation,
real-time player telemetry sync, and wireless phone wheel integration.
"""

from __future__ import annotations

import math
import random
import string
import threading
import time
import uuid
from typing import Any, Dict, List, Optional, Tuple

from .tracks import TRACKS, TRACK_ORDER, get_track, list_tracks_summary, project_point_to_track, spawn_pose_for_slot
from .controller import KartControllerHub, list_room_players, resolve_player_context

_rooms: Dict[str, "KartkampRoom"] = {}
_rooms_lock = threading.RLock()

CLEAN_ROOM_CODES = [
    "KART", "SLAD", "FART", "TURB", "BANAN", "SKAL", "BANE", "SVIN",
    "DRIF", "MÅL1", "POKA", "GASS", "DEKK", "RATT", "LØP1", "GULL",
    "GLØS", "SOL1", "ISBR", "REGN", "SPUR", "TOPP",
]

PLAYER_PALETTE = [
    {"color": "#ef4444", "name": "Karmosin Rød"},
    {"color": "#38bdf8", "name": "Himmelblå"},
    {"color": "#22c55e", "name": "Smaragdgrønn"},
    {"color": "#facc15", "name": "Solgul"},
    {"color": "#a855f7", "name": "Neon Lilla"},
    {"color": "#f97316", "name": "Turbo Oransje"},
    {"color": "#ec4899", "name": "Rosa Stjerne"},
    {"color": "#14b8a6", "name": "Turkis"},
    {"color": "#84cc16", "name": "Limegrønn"},
    {"color": "#6366f1", "name": "Indigo"},
    {"color": "#f43f5e", "name": "Rubin"},
    {"color": "#06b6d4", "name": "Isblå"},
    {"color": "#eab308", "name": "Gull"},
    {"color": "#3b82f6", "name": "Kongeblå"},
    {"color": "#e879f9", "name": "Fuchsia"},
    {"color": "#10b981", "name": "Mint"},
]

CC_CLASSES: Dict[str, Dict[str, Any]] = {
    "100cc": {"label": "100cc (Enkel)", "speedMult": 0.88, "baseMaxSpeed": 32.0},
    "150cc": {"label": "150cc (Standard)", "speedMult": 1.00, "baseMaxSpeed": 37.0},
    "200cc": {"label": "200cc (Lynrask)", "speedMult": 1.18, "baseMaxSpeed": 44.0},
}

BOT_NAMES = [
    "Bot-Mario", "Bot-Luigi", "Bot-Yoshi", "Bot-Toad",
    "Bot-Peach", "Bot-Bowser", "Bot-Kongs", "Bot-Koopa",
]
VALID_BOT_DIFFICULTIES = ("easy", "medium", "hard")

ITEMS: Dict[str, Dict[str, Any]] = {
    "mushroom": {"id": "mushroom", "name": "Turbo-sopp", "emoji": "🍄", "charges": 1, "color": "#ef4444"},
    "triple_mushroom": {"id": "triple_mushroom", "name": "Trippel-sopp", "emoji": "🍄×3", "charges": 3, "color": "#f97316"},
    "banana": {"id": "banana", "name": "Bananskall", "emoji": "🍌", "charges": 1, "color": "#facc15"},
    "green_shell": {"id": "green_shell", "name": "Grønt skall", "emoji": "🐢", "charges": 1, "color": "#22c55e"},
    "red_shell": {"id": "red_shell", "name": "Rødt skall", "emoji": "🎯", "charges": 1, "color": "#f43f5e"},
    "blue_shell": {"id": "blue_shell", "name": "Blått piggskall", "emoji": "💠", "charges": 1, "color": "#38bdf8"},
    "star": {"id": "star", "name": "Superstjerne", "emoji": "⭐", "charges": 1, "color": "#fde047"},
    "lightning": {"id": "lightning", "name": "Lynnedslag", "emoji": "⚡", "charges": 1, "color": "#eab308"},
    "shield": {"id": "shield", "name": "Bobleskjold", "emoji": "🛡️", "charges": 1, "color": "#60a5fa"},
}

ITEM_ROLL_POOL = list(ITEMS.keys())

ROOM_TTL_SECONDS = 3600.0
BOT_AI_TUNING = {
    "easy": {"speedFactor": 0.78, "steerRate": 2.4, "itemDelay": 3.4, "rubberBand": 0.03},
    "medium": {"speedFactor": 0.90, "steerRate": 3.2, "itemDelay": 2.2, "rubberBand": 0.06},
    "hard": {"speedFactor": 0.99, "steerRate": 4.2, "itemDelay": 1.3, "rubberBand": 0.10},
}


def roll_item_for_rank(rank: int, total_racers: int) -> str:
    """Weighted Mario Kart-style item odds based on current race placement."""
    n = max(1, total_racers)
    rel = (rank - 1) / max(1, n - 1) if n > 1 else 0.5
    if rank == 1:
        table = [("banana", 36), ("green_shell", 30), ("shield", 22), ("mushroom", 12)]
    elif rel < 0.55:
        table = [
            ("red_shell", 26),
            ("mushroom", 22),
            ("green_shell", 16),
            ("triple_mushroom", 14),
            ("shield", 12),
            ("banana", 10),
        ]
    else:
        table = [
            ("triple_mushroom", 28),
            ("star", 22),
            ("red_shell", 18),
            ("blue_shell", 14),
            ("lightning", 10),
            ("mushroom", 8),
        ]
    total_w = sum(w for _, w in table)
    pick = random.uniform(0, total_w)
    acc = 0.0
    for item_id, w in table:
        acc += w
        if pick <= acc:
            return item_id
    return table[0][0]


def _normalize_angle(a: float) -> float:
    while a > math.pi:
        a -= 2.0 * math.pi
    while a < -math.pi:
        a += 2.0 * math.pi
    return a


def _clean_expired_rooms() -> None:
    now = time.time()
    with _rooms_lock:
        expired = [
            code for code, r in _rooms.items()
            if now - r.last_active > ROOM_TTL_SECONDS
        ]
        for code in expired:
            _rooms.pop(code, None)


def _gen_room_code() -> str:
    with _rooms_lock:
        for word in random.sample(CLEAN_ROOM_CODES, min(len(CLEAN_ROOM_CODES), 12)):
            if len(word) == 4 and word.isascii() and word not in _rooms:
                return word
        for _ in range(40):
            cand = "".join(random.choices(string.ascii_uppercase + "23456789", k=4))
            if cand not in _rooms:
                return cand
        return uuid.uuid4().hex[:4].upper()


class KartkampRoom:
    def __init__(
        self,
        code: str,
        host_name: str,
        host_color: str = "#ef4444",
        track_id: str = "gloshaugen",
        laps: int = 3,
        cc_class: str = "150cc",
        bot_count: int = 3,
        bot_difficulty: str = "medium",
        host_avatar: str = "",
        host_id: Optional[str] = None,
    ) -> None:
        self.code = code
        self.lock = threading.RLock()
        self.created_at = time.time()
        self.last_active = self.created_at
        self.version = 1

        self.track_id = track_id if track_id in TRACKS else "gloshaugen"
        self.laps = max(1, min(7, int(laps or 3)))
        self.cc_class = cc_class if cc_class in CC_CLASSES else "150cc"
        self.bot_count = max(0, min(7, int(bot_count if bot_count is not None else 3)))
        self.bot_difficulty = bot_difficulty if bot_difficulty in VALID_BOT_DIFFICULTIES else "medium"

        self.status = "lobby"  # lobby | countdown | racing | finished
        self.countdown_ends_at = 0.0
        self.race_started_at = 0.0
        self.first_finish_at = 0.0
        self.finish_grace_seconds = 25.0
        self.last_step_at = self.created_at
        self.event_seq = 0
        self.recent_events: List[Dict[str, Any]] = []

        self.players: Dict[str, Dict[str, Any]] = {}
        self.player_order: List[str] = []
        self.host_id = host_id or f"kk_{uuid.uuid4().hex[:8]}"

        self.box_respawn_until: Dict[str, float] = {}
        self.hazards: List[Dict[str, Any]] = []  # bananas, shells
        self.next_hazard_id = 1

        self.players[self.host_id] = self._make_racer(
            pid=self.host_id,
            name=(host_name or "Spiller 1")[:18],
            color=host_color or PLAYER_PALETTE[0]["color"],
            avatar=host_avatar,
            is_host=True,
            is_bot=False,
            slot=0,
        )
        self.player_order.append(self.host_id)
        self._sync_bots()

    def _make_racer(
        self,
        pid: str,
        name: str,
        color: str,
        avatar: str = "",
        is_host: bool = False,
        is_bot: bool = False,
        slot: int = 0,
    ) -> Dict[str, Any]:
        track = get_track(self.track_id)
        pose = spawn_pose_for_slot(track, slot)
        return {
            "id": pid,
            "name": name,
            "color": color,
            "avatar": avatar,
            "isHost": is_host,
            "isBot": is_bot,
            "left": False,
            "slot": slot,
            "x": pose["x"],
            "y": pose["y"],
            "z": pose["z"],
            "yaw": pose["yaw"],
            "speed": 0.0,
            "speedKmh": 0,
            "steer": 0.0,
            "driftDir": 0,
            "driftTier": 0,
            "lap": 1,
            "sectorMask": 0,
            "passedStart": False,
            "trackIdx": pose["idx"],
            "trackProgress": -5.0 - slot * 2.0,
            "rank": slot + 1,
            "finished": False,
            "finishTime": None,
            "item": None,
            "itemCharges": 0,
            "pendingItem": None,
            "itemRollUntil": 0.0,
            "boostUntil": 0.0,
            "starUntil": 0.0,
            "shieldUntil": 0.0,
            "spinUntil": 0.0,
            "shrinkUntil": 0.0,
            "hitSeq": 0,
            "boostSeq": 0,
            "pickupSeq": 0,
            "lastItemSeq": 0,
            "lastSyncAt": time.time(),
            "botLaneOffset": random.uniform(-3.6, 3.6),
            "botUseItemAt": 0.0,
        }

    def bump(self) -> None:
        self.version += 1
        self.last_active = time.time()

    def _push_event(self, kind: str, text: str, actor_id: str = "", target_id: str = "") -> None:
        self.event_seq += 1
        self.recent_events.append({
            "seq": self.event_seq,
            "kind": kind,
            "text": text,
            "actorId": actor_id,
            "targetId": target_id,
            "at": round(time.time(), 2),
        })
        if len(self.recent_events) > 12:
            self.recent_events = self.recent_events[-12:]

    def _sync_bots(self) -> None:
        # Remove existing bots cleanly and respawn up to self.bot_count
        human_ids = [pid for pid in self.player_order if pid in self.players and not self.players[pid].get("isBot") and not self.players[pid].get("left")]
        new_order = list(human_ids)
        for pid in list(self.players.keys()):
            if self.players[pid].get("isBot"):
                self.players.pop(pid, None)

        used_names = {self.players[pid]["name"] for pid in human_ids}
        used_colors = {self.players[pid]["color"] for pid in human_ids}
        available_names = [n for n in BOT_NAMES if n not in used_names]
        available_colors = [p["color"] for p in PLAYER_PALETTE if p["color"] not in used_colors] or [p["color"] for p in PLAYER_PALETTE]

        max_bots = max(0, min(self.bot_count, 16 - len(human_ids)))
        for b_idx in range(max_bots):
            bot_id = f"bot_{b_idx + 1}"
            b_name = available_names[b_idx] if b_idx < len(available_names) else f"Bot-{b_idx + 1}"
            b_color = available_colors[b_idx % len(available_colors)]
            slot = len(new_order)
            self.players[bot_id] = self._make_racer(
                pid=bot_id,
                name=b_name,
                color=b_color,
                is_host=False,
                is_bot=True,
                slot=slot,
            )
            new_order.append(bot_id)
        self.player_order = new_order

    def _reset_racers_for_start(self) -> None:
        track = get_track(self.track_id)
        n_pts = track["numSamples"]
        slot = 0
        for pid in self.player_order:
            p = self.players.get(pid)
            if not p or p.get("left"):
                continue
            pose = spawn_pose_for_slot(track, slot)
            p["slot"] = slot
            p["x"] = pose["x"]
            p["y"] = pose["y"]
            p["z"] = pose["z"]
            p["yaw"] = pose["yaw"]
            p["speed"] = 0.0
            p["speedKmh"] = 0
            p["steer"] = 0.0
            p["driftDir"] = 0
            p["driftTier"] = 0
            p["lap"] = 1
            p["sectorMask"] = 0
            p["passedStart"] = False
            p["trackIdx"] = pose["idx"]
            # Grid sits just behind start line (indices near end of track)
            dist_behind = max(2.0, ((n_pts - pose["idx"]) / float(n_pts)) * track["length"])
            p["trackProgress"] = -dist_behind
            p["rank"] = slot + 1
            p["finished"] = False
            p["finishTime"] = None
            p["item"] = None
            p["itemCharges"] = 0
            p["pendingItem"] = None
            p["itemRollUntil"] = 0.0
            p["boostUntil"] = 0.0
            p["starUntil"] = 0.0
            p["shieldUntil"] = 0.0
            p["spinUntil"] = 0.0
            p["shrinkUntil"] = 0.0
            p["botUseItemAt"] = 0.0
            slot += 1

        self.box_respawn_until.clear()
        self.hazards.clear()
        self.recent_events.clear()
        self.first_finish_at = 0.0

    def add_player(self, name: str, color: Optional[str] = None, avatar: str = "", player_id: Optional[str] = None) -> Dict[str, Any]:
        with self.lock:
            if player_id and player_id in self.players:
                p = self.players[player_id]
                p["left"] = False
                if name:
                    p["name"] = name[:18]
                self.bump()
                return p

            clean_name = (name or "").strip()[:18]
            existing_names = {p["name"].lower() for p in self.players.values() if not p.get("isBot") and not p.get("left")}
            if not clean_name:
                clean_name = f"Spiller {len(existing_names) + 1}"
            if clean_name.lower() in existing_names:
                suffix = 2
                while f"{clean_name[:15]} {suffix}".lower() in existing_names:
                    suffix += 1
                clean_name = f"{clean_name[:15]} {suffix}"

            used_colors = {p["color"] for p in self.players.values() if not p.get("isBot") and not p.get("left")}
            chosen_color = color
            if not chosen_color or chosen_color in used_colors:
                for pal in PLAYER_PALETTE:
                    if pal["color"] not in used_colors:
                        chosen_color = pal["color"]
                        break
                if not chosen_color:
                    chosen_color = PLAYER_PALETTE[len(self.player_order) % len(PLAYER_PALETTE)]["color"]

            pid = player_id or f"kk_{uuid.uuid4().hex[:8]}"
            human_count = len([p for p in self.players.values() if not p.get("isBot") and not p.get("left")])
            self.players[pid] = self._make_racer(
                pid=pid,
                name=clean_name,
                color=chosen_color,
                avatar=avatar,
                is_host=False,
                is_bot=False,
                slot=human_count,
            )
            self.player_order.append(pid)
            self._sync_bots()
            self.bump()
            return self.players[pid]

    def remove_player(self, player_id: str) -> None:
        with self.lock:
            p = self.players.get(player_id)
            if not p:
                return
            p["left"] = True
            if player_id == self.host_id:
                next_host = next(
                    (pid for pid in self.player_order if not self.players[pid].get("isBot") and not self.players[pid].get("left")),
                    None,
                )
                if next_host:
                    self.host_id = next_host
                    self.players[next_host]["isHost"] = True
            self._sync_bots()
            self.bump()

    def update_settings(self, settings: Dict[str, Any]) -> None:
        with self.lock:
            if self.status != "lobby":
                return
            if "trackId" in settings:
                tid = str(settings["trackId"]).strip().lower()
                if tid in TRACKS:
                    self.track_id = tid
            if "laps" in settings:
                try:
                    self.laps = max(1, min(7, int(settings["laps"])))
                except (TypeError, ValueError):
                    pass
            if "ccClass" in settings:
                cc = str(settings["ccClass"]).strip().lower()
                if cc in CC_CLASSES:
                    self.cc_class = cc
            if "botCount" in settings:
                try:
                    self.bot_count = max(0, min(7, int(settings["botCount"])))
                except (TypeError, ValueError):
                    pass
            if "botDifficulty" in settings:
                bd = str(settings["botDifficulty"]).strip().lower()
                if bd in VALID_BOT_DIFFICULTIES:
                    self.bot_difficulty = bd
            self._sync_bots()
            self._reset_racers_for_start()
            self.bump()

    def start_race(self) -> None:
        with self.lock:
            self._sync_bots()
            self._reset_racers_for_start()
            now = time.time()
            self.status = "countdown"
            self.countdown_ends_at = now + 3.2
            self.race_started_at = self.countdown_ends_at
            self.last_step_at = now
            self._push_event("start", "Gjør klar ved startstreken!")
            self.bump()

    def restart_to_lobby(self) -> None:
        with self.lock:
            self.status = "lobby"
            self._sync_bots()
            self._reset_racers_for_start()
            self.bump()

    def _update_racer_progress(self, p: Dict[str, Any], track: Dict[str, Any], now: float) -> None:
        proj = project_point_to_track(track, p["x"], p["z"], hint_idx=p.get("trackIdx"))
        p["trackIdx"] = proj["idx"]
        s = proj["s"]
        total_len = track["length"]
        sector = min(3, max(0, int((s / max(1.0, total_len)) * 4.0)))

        if not p["passedStart"]:
            # Grid starts just behind start line (sector 3). Wait until kart crosses s >= 0 (sector 0).
            if sector == 0:
                p["passedStart"] = True
                p["sectorMask"] = 1
        else:
            prev_mask = int(p.get("sectorMask", 1))
            if sector == 1 and (prev_mask & 1):
                p["sectorMask"] = prev_mask | 2
            elif sector == 2 and (prev_mask & 2):
                p["sectorMask"] = prev_mask | 4
            elif sector == 3 and (prev_mask & 4):
                p["sectorMask"] = prev_mask | 8
            elif sector == 0 and (prev_mask & 0b1110) == 0b1110:
                p["lap"] += 1
                p["sectorMask"] = 1
                if p["lap"] == self.laps and not p["finished"] and not p.get("isBot"):
                    self._push_event("final_lap", f"{p['name']} er på siste runde!", actor_id=p["id"])
                if p["lap"] > self.laps and not p["finished"]:
                    p["finished"] = True
                    p["lap"] = self.laps
                    p["finishTime"] = round(max(0.1, now - self.race_started_at), 2)
                    if self.first_finish_at <= 0.0:
                        self.first_finish_at = now
                    self._push_event("finish", f"🏁 {p['name']} passerte mål!", actor_id=p["id"])

        if p["finished"]:
            p["trackProgress"] = float(self.laps) * total_len + 1000.0
        elif not p["passedStart"]:
            # Behind start line: keep monotonic negative progress from -dist to 0
            neg = s - total_len if s > total_len * 0.5 else s
            p["trackProgress"] = neg
        else:
            p["trackProgress"] = float(p["lap"] - 1) * total_len + s

    def _recompute_ranks(self) -> None:
        active = [p for p in self.players.values() if not p.get("left")]
        active.sort(
            key=lambda p: (
                0 if p.get("finished") else 1,
                p.get("finishTime") if p.get("finishTime") is not None else 999999.0,
                -float(p.get("trackProgress", -999.0)),
            )
        )
        for idx, p in enumerate(active):
            p["rank"] = idx + 1

    def _finalize_item_roulette(self, p: Dict[str, Any], now: float) -> None:
        if p.get("pendingItem") and now >= float(p.get("itemRollUntil", 0.0)):
            item_id = p["pendingItem"]
            spec = ITEMS.get(item_id, ITEMS["mushroom"])
            p["item"] = item_id
            p["itemCharges"] = int(spec["charges"])
            p["pendingItem"] = None
            p["itemRollUntil"] = 0.0
            p["pickupSeq"] = int(p.get("pickupSeq", 0)) + 1

    def _apply_hit_to_racer(self, victim: Dict[str, Any], attacker_name: str, reason: str, now: float, shrink: bool = False) -> None:
        if victim.get("finished"):
            return
        if now < float(victim.get("starUntil", 0.0)):
            return
        if now < float(victim.get("shieldUntil", 0.0)):
            victim["shieldUntil"] = 0.0
            victim["hitSeq"] = int(victim.get("hitSeq", 0)) + 1
            self._push_event("shield", f"🛡️ {victim['name']} blokkerte {reason} med bobleskjold!", target_id=victim["id"])
            return
        victim["spinUntil"] = max(float(victim.get("spinUntil", 0.0)), now + 1.35)
        victim["speed"] *= 0.35
        if shrink:
            victim["shrinkUntil"] = max(float(victim.get("shrinkUntil", 0.0)), now + 4.5)
        victim["hitSeq"] = int(victim.get("hitSeq", 0)) + 1
        self._push_event("hit", f"💥 {victim['name']} ble truffet av {attacker_name} ({reason})!", target_id=victim["id"])

    def _use_item(self, p: Dict[str, Any], track: Dict[str, Any], now: float) -> None:
        self._finalize_item_roulette(p, now)
        item_id = p.get("item")
        if not item_id or int(p.get("itemCharges", 0)) <= 0:
            return

        charges = int(p["itemCharges"]) - 1
        if charges <= 0:
            p["item"] = None
            p["itemCharges"] = 0
        else:
            p["itemCharges"] = charges

        yaw = float(p["yaw"])
        fx = math.sin(yaw)
        fz = math.cos(yaw)

        if item_id in ("mushroom", "triple_mushroom"):
            dur = 1.6 if item_id == "mushroom" else 1.35
            p["boostUntil"] = max(float(p.get("boostUntil", 0.0)), now + dur)
            p["boostSeq"] = int(p.get("boostSeq", 0)) + 1
        elif item_id == "star":
            p["starUntil"] = max(float(p.get("starUntil", 0.0)), now + 6.0)
            p["boostSeq"] = int(p.get("boostSeq", 0)) + 1
            self._push_event("star", f"⭐ {p['name']} aktiverte Superstjerne!", actor_id=p["id"])
        elif item_id == "shield":
            p["shieldUntil"] = max(float(p.get("shieldUntil", 0.0)), now + 24.0)
            p["boostSeq"] = int(p.get("boostSeq", 0)) + 1
        elif item_id == "lightning":
            p["boostSeq"] = int(p.get("boostSeq", 0)) + 1
            my_rank = int(p.get("rank", 99))
            for other in self.players.values():
                if other["id"] != p["id"] and not other.get("left") and not other.get("finished"):
                    if int(other.get("rank", 99)) < my_rank or my_rank == 1:
                        self._apply_hit_to_racer(other, p["name"], "Lynnedslag", now, shrink=True)
            self._push_event("lightning", f"⚡ {p['name']} slapp løs lynnedslag!", actor_id=p["id"])
        elif item_id == "banana":
            hid = f"hz_{self.next_hazard_id}"
            self.next_hazard_id += 1
            self.hazards.append({
                "id": hid,
                "kind": "banana",
                "ownerId": p["id"],
                "ownerName": p["name"],
                "x": round(p["x"] - fx * 3.2, 2),
                "y": round(p["y"] + 0.35, 2),
                "z": round(p["z"] - fz * 3.2, 2),
                "vx": 0.0,
                "vz": 0.0,
                "bounces": 0,
                "trackIdx": p.get("trackIdx", 0),
                "targetId": None,
                "bornAt": now,
                "expiresAt": now + 35.0,
            })
        elif item_id in ("green_shell", "red_shell", "blue_shell"):
            target_id = None
            if item_id == "red_shell":
                my_rank = int(p.get("rank", 1))
                candidates = [
                    o for o in self.players.values()
                    if o["id"] != p["id"] and not o.get("left") and not o.get("finished")
                    and int(o.get("rank", 99)) < my_rank
                ]
                if candidates:
                    candidates.sort(key=lambda o: (my_rank - int(o["rank"])))
                    target_id = candidates[0]["id"]
            elif item_id == "blue_shell":
                leaders = [
                    o for o in self.players.values()
                    if o["id"] != p["id"] and not o.get("left") and not o.get("finished")
                ]
                if leaders:
                    leaders.sort(key=lambda o: int(o.get("rank", 99)))
                    target_id = leaders[0]["id"]
                self._push_event("blue_shell", f"💠 {p['name']} sendte et Blått Piggskall mot 1. plass!", actor_id=p["id"])

            spd = 58.0 if item_id == "green_shell" else (63.0 if item_id == "red_shell" else 78.0)
            hid = f"hz_{self.next_hazard_id}"
            self.next_hazard_id += 1
            self.hazards.append({
                "id": hid,
                "kind": item_id,
                "ownerId": p["id"],
                "ownerName": p["name"],
                "x": round(p["x"] + fx * 3.2, 2),
                "y": round(p["y"] + (1.2 if item_id == "blue_shell" else 0.5), 2),
                "z": round(p["z"] + fz * 3.2, 2),
                "vx": round(fx * spd, 2),
                "vz": round(fz * spd, 2),
                "speed": spd,
                "bounces": 0,
                "trackIdx": p.get("trackIdx", 0),
                "targetId": target_id,
                "bornAt": now,
                "expiresAt": now + (10.0 if item_id == "green_shell" else 14.0),
            })

    def _step_bot(self, p: Dict[str, Any], track: Dict[str, Any], dt: float, now: float) -> None:
        pts = track["points"]
        n = len(pts)
        tuning = BOT_AI_TUNING.get(self.bot_difficulty, BOT_AI_TUNING["medium"])
        cc_max = CC_CLASSES[self.cc_class]["baseMaxSpeed"]

        # Pick leader progress for mild rubber-banding
        human_progs = [o["trackProgress"] for o in self.players.values() if not o.get("isBot") and not o.get("left")]
        max_human_prog = max(human_progs) if human_progs else p["trackProgress"]
        diff_prog = max_human_prog - p["trackProgress"]
        rb = max(-0.08, min(tuning["rubberBand"], diff_prog * 0.0012))

        target_speed = cc_max * (tuning["speedFactor"] + rb)
        if p.get("finished"):
            target_speed = cc_max * 0.45
        if now < float(p.get("spinUntil", 0.0)):
            target_speed = 8.0
        elif now < float(p.get("starUntil", 0.0)):
            target_speed = cc_max * 1.25
        elif now < float(p.get("boostUntil", 0.0)):
            target_speed = cc_max * 1.32
        elif now < float(p.get("shrinkUntil", 0.0)):
            target_speed *= 0.72

        curr_idx = int(p.get("trackIdx", 0))
        look_ahead_idx = (curr_idx + 4) % n
        aim_pt = pts[look_ahead_idx]
        lane_off = float(p.get("botLaneOffset", 0.0))

        # Slight avoidance of nearby bananas
        for h in self.hazards:
            if h["kind"] == "banana":
                if (h["x"] - p["x"]) ** 2 + (h["z"] - p["z"]) ** 2 < 225.0:
                    lane_off = -3.8 if lane_off >= 0 else 3.8
                    break

        tx = aim_pt["x"] + aim_pt["nx"] * lane_off
        tz = aim_pt["z"] + aim_pt["nz"] * lane_off
        desired_yaw = math.atan2(tx - p["x"], tz - p["z"])
        err = _normalize_angle(desired_yaw - p["yaw"])
        max_turn = tuning["steerRate"] * dt
        turn = max(-max_turn, min(max_turn, err))
        p["yaw"] = _normalize_angle(p["yaw"] + turn)
        p["steer"] = max(-1.0, min(1.0, err * 1.6))

        # Slow slightly in tight turns
        if abs(err) > 0.55:
            target_speed *= 0.85

        accel = 28.0 if target_speed > p["speed"] else 34.0
        if p["speed"] < target_speed:
            p["speed"] = min(target_speed, p["speed"] + accel * dt)
        else:
            p["speed"] = max(target_speed, p["speed"] - accel * dt)

        p["x"] += math.sin(p["yaw"]) * p["speed"] * dt
        p["z"] += math.cos(p["yaw"]) * p["speed"] * dt

        proj = project_point_to_track(track, p["x"], p["z"], hint_idx=curr_idx)
        p["y"] = proj["y"]
        half_w = proj["width"] * 0.5 - 1.1
        if abs(proj["lat"]) > half_w:
            clamped_lat = max(-half_w, min(half_w, proj["lat"]))
            p["x"] += proj["nx"] * (clamped_lat - proj["lat"])
            p["z"] += proj["nz"] * (clamped_lat - proj["lat"])
            p["speed"] *= 0.96

        # Boost pad check for bots
        for pad in track["boostPads"]:
            if (p["x"] - pad["x"]) ** 2 + (p["z"] - pad["z"]) ** 2 < pad["radius"] ** 2:
                p["boostUntil"] = max(float(p.get("boostUntil", 0.0)), now + 1.25)

        p["speedKmh"] = int(round(abs(p["speed"]) * 3.1))

        # Use bot items intelligently after a short delay
        if p.get("item") and not p.get("finished"):
            if p.get("botUseItemAt", 0.0) <= 0.0:
                p["botUseItemAt"] = now + random.uniform(1.2, tuning["itemDelay"])
            elif now >= p["botUseItemAt"]:
                self._use_item(p, track, now)
                p["botUseItemAt"] = now + 0.9 if p.get("item") else 0.0

    def _step_hazards(self, track: Dict[str, Any], dt: float, now: float) -> None:
        alive_hazards: List[Dict[str, Any]] = []
        total_len = track["length"]
        pts = track["points"]
        n = len(pts)

        for h in self.hazards:
            if now >= h["expiresAt"]:
                continue

            kind = h["kind"]
            if kind in ("green_shell", "red_shell", "blue_shell"):
                spd = float(h.get("speed", 60.0))
                if kind == "red_shell":
                    tgt = self.players.get(h.get("targetId") or "")
                    if tgt and not tgt.get("left") and not tgt.get("finished"):
                        d_tgt = math.hypot(tgt["x"] - h["x"], tgt["z"] - h["z"])
                        if d_tgt < 26.0:
                            ang = math.atan2(tgt["x"] - h["x"], tgt["z"] - h["z"])
                            h["vx"] = math.sin(ang) * spd
                            h["vz"] = math.cos(ang) * spd
                        else:
                            proj = project_point_to_track(track, h["x"], h["z"], hint_idx=h.get("trackIdx"))
                            h["trackIdx"] = proj["idx"]
                            aim_pt = pts[(proj["idx"] + 4) % n]
                            ang = math.atan2(aim_pt["x"] - h["x"], aim_pt["z"] - h["z"])
                            h["vx"] = math.sin(ang) * spd
                            h["vz"] = math.cos(ang) * spd
                    else:
                        proj = project_point_to_track(track, h["x"], h["z"], hint_idx=h.get("trackIdx"))
                        h["trackIdx"] = proj["idx"]
                        h["vx"] = proj["tx"] * spd
                        h["vz"] = proj["tz"] * spd

                elif kind == "blue_shell":
                    tgt = self.players.get(h.get("targetId") or "")
                    if not tgt or tgt.get("left") or tgt.get("finished"):
                        active = [o for o in self.players.values() if not o.get("left") and not o.get("finished")]
                        if active:
                            active.sort(key=lambda o: int(o.get("rank", 99)))
                            tgt = active[0]
                            h["targetId"] = tgt["id"]
                    if tgt:
                        d_tgt = math.hypot(tgt["x"] - h["x"], tgt["z"] - h["z"])
                        if d_tgt < 32.0:
                            ang = math.atan2(tgt["x"] - h["x"], tgt["z"] - h["z"])
                            h["vx"] = math.sin(ang) * spd
                            h["vz"] = math.cos(ang) * spd
                        else:
                            proj = project_point_to_track(track, h["x"], h["z"], hint_idx=h.get("trackIdx"))
                            h["trackIdx"] = proj["idx"]
                            aim_pt = pts[(proj["idx"] + 5) % n]
                            ang = math.atan2(aim_pt["x"] - h["x"], aim_pt["z"] - h["z"])
                            h["vx"] = math.sin(ang) * spd
                            h["vz"] = math.cos(ang) * spd

                h["x"] += h["vx"] * dt
                h["z"] += h["vz"] * dt
                proj = project_point_to_track(track, h["x"], h["z"], hint_idx=h.get("trackIdx"))
                h["trackIdx"] = proj["idx"]
                h["y"] = proj["y"] + (1.4 if kind == "blue_shell" else 0.5)

                if kind == "green_shell":
                    half_w = proj["width"] * 0.5
                    if abs(proj["lat"]) > half_w:
                        # Reflect shell off track edge
                        dot_n = h["vx"] * proj["nx"] + h["vz"] * proj["nz"]
                        h["vx"] -= 2.0 * dot_n * proj["nx"]
                        h["vz"] -= 2.0 * dot_n * proj["nz"]
                        clamped_lat = max(-half_w + 0.4, min(half_w - 0.4, proj["lat"]))
                        h["x"] += proj["nx"] * (clamped_lat - proj["lat"])
                        h["z"] += proj["nz"] * (clamped_lat - proj["lat"])
                        h["bounces"] = int(h.get("bounces", 0)) + 1
                        if h["bounces"] > 4:
                            continue

            # Check collision against racers
            hit_someone = False
            grace = (now - float(h["bornAt"])) < 0.45
            hit_radius = 2.6 if kind != "blue_shell" else 3.2
            for p in self.players.values():
                if p.get("left") or p.get("finished"):
                    continue
                if grace and p["id"] == h.get("ownerId"):
                    continue
                if kind == "blue_shell" and p["id"] != h.get("targetId"):
                    continue
                if (p["x"] - h["x"]) ** 2 + (p["z"] - h["z"]) ** 2 <= hit_radius ** 2:
                    if kind == "blue_shell":
                        # Blast nearby racers within 6.5m
                        for other in self.players.values():
                            if not other.get("left") and not other.get("finished"):
                                if (other["x"] - h["x"]) ** 2 + (other["z"] - h["z"]) ** 2 <= 6.5 ** 2:
                                    self._apply_hit_to_racer(other, h["ownerName"], "Blått piggskall", now)
                    else:
                        label = {"banana": "Bananskall", "green_shell": "Grønt skall", "red_shell": "Rødt skall"}.get(kind, "Gjenstand")
                        self._apply_hit_to_racer(p, h["ownerName"], label, now)
                    hit_someone = True
                    break

            if not hit_someone:
                alive_hazards.append(h)

        self.hazards = alive_hazards

    def _step_item_boxes(self, track: Dict[str, Any], now: float) -> None:
        active_racers = [p for p in self.players.values() if not p.get("left") and not p.get("finished")]
        total_racers = max(1, len(active_racers))
        for box in track["itemBoxes"]:
            bid = box["id"]
            if self.box_respawn_until.get(bid, 0.0) > now:
                continue
            bx, bz = box["x"], box["z"]
            for p in active_racers:
                if (p["x"] - bx) ** 2 + (p["z"] - bz) ** 2 <= 2.75 ** 2:
                    self.box_respawn_until[bid] = now + 4.0
                    if not p.get("item") and not p.get("pendingItem"):
                        p["pendingItem"] = roll_item_for_rank(int(p.get("rank", 1)), total_racers)
                        p["itemRollUntil"] = now + 1.15
                        p["pickupSeq"] = int(p.get("pickupSeq", 0)) + 1
                    break

    def _step(self, now: Optional[float] = None) -> None:
        with self.lock:
            now = now if now is not None else time.time()
            if self.status == "countdown":
                if now >= self.countdown_ends_at:
                    self.status = "racing"
                    self.last_step_at = now
                    self._push_event("go", "🏁 KJØR!")
                    self.bump()
                return

            if self.status != "racing":
                self.last_step_at = now
                return

            elapsed = now - self.last_step_at
            if elapsed < 0.012:
                return
            self.last_step_at = now

            track = get_track(self.track_id)
            dt_total = min(0.45, elapsed)
            substeps = max(1, min(6, int(math.ceil(dt_total / 0.05))))
            dt = dt_total / float(substeps)

            for s_idx in range(substeps):
                t_step = now - dt_total + (s_idx + 1) * dt
                for pid in self.player_order:
                    p = self.players.get(pid)
                    if not p or p.get("left"):
                        continue
                    self._finalize_item_roulette(p, t_step)
                    if p.get("isBot"):
                        self._step_bot(p, track, dt, t_step)
                    self._update_racer_progress(p, track, t_step)

                self._recompute_ranks()
                self._step_item_boxes(track, t_step)
                self._step_hazards(track, dt, t_step)

            # Star ramming check for all racers
            racers_list = [p for p in self.players.values() if not p.get("left") and not p.get("finished")]
            for p in racers_list:
                if now < float(p.get("starUntil", 0.0)):
                    for o in racers_list:
                        if o["id"] != p["id"] and (p["x"] - o["x"]) ** 2 + (p["z"] - o["z"]) ** 2 <= 3.0 ** 2:
                            self._apply_hit_to_racer(o, p["name"], "Superstjerne", now)

            # Check race completion
            humans = [p for p in self.players.values() if not p.get("isBot") and not p.get("left")]
            all_humans_done = bool(humans) and all(p.get("finished") for p in humans)
            grace_done = self.first_finish_at > 0.0 and (now - self.first_finish_at) >= self.finish_grace_seconds
            if all_humans_done or grace_done:
                # Assign provisional finish times to unfinished racers based on trackProgress
                elapsed_race = max(1.0, now - self.race_started_at)
                for p in self.players.values():
                    if not p.get("left") and not p.get("finished"):
                        p["finished"] = True
                        p["finishTime"] = round(elapsed_race + max(0.5, (self.laps * track["length"] - p["trackProgress"]) / 28.0), 2)
                self._recompute_ranks()
                self.status = "finished"
                self._push_event("race_over", "🏆 Løpet er ferdig!")
                for p in humans:
                    KartControllerHub.update_hud(self.code, p["id"], {
                        "status": "finished",
                        "rank": p["rank"],
                        "lap": p["lap"],
                        "totalLaps": self.laps,
                        "speedKmh": 0,
                    })
                self.bump()

    def sync_player(self, player_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        with self.lock:
            now = time.time()
            self._step(now)
            p = self.players.get(player_id)
            if not p or p.get("left"):
                return {"ok": False, "error": "Spiller ikke funnet i rommet."}

            if self.status == "racing" and not p.get("finished"):
                try:
                    p["x"] = round(max(-400.0, min(400.0, float(payload.get("x", p["x"])))), 2)
                    p["y"] = round(max(-50.0, min(150.0, float(payload.get("y", p["y"])))), 2)
                    p["z"] = round(max(-400.0, min(400.0, float(payload.get("z", p["z"])))), 2)
                    p["yaw"] = round(float(payload.get("yaw", p["yaw"])), 4)
                    p["speed"] = round(float(payload.get("speed", p["speed"])), 2)
                    p["speedKmh"] = max(0, min(260, int(round(float(payload.get("speedKmh", abs(p["speed"]) * 3.6))))))
                    p["steer"] = round(max(-1.0, min(1.0, float(payload.get("steer", 0.0)))), 3)
                    p["driftDir"] = int(payload.get("driftDir", 0) or 0)
                    p["driftTier"] = max(0, min(3, int(payload.get("driftTier", 0) or 0)))
                except (TypeError, ValueError):
                    pass

                track = get_track(self.track_id)
                self._finalize_item_roulette(p, now)

                # Local mini-turbo / boost pad notification from client
                if payload.get("boostTriggered"):
                    p["boostUntil"] = max(float(p.get("boostUntil", 0.0)), now + 1.1)
                    p["boostSeq"] = int(p.get("boostSeq", 0)) + 1

                # Item activation from keyboard or phone wheel
                client_item_seq = int(payload.get("useItemSeq", 0) or 0)
                phone_poll = KartControllerHub.poll_for_host(self.code, player_id)
                phone_item_seq = int((phone_poll.get("input") or {}).get("itemSeq", 0) or 0) if phone_poll.get("connected") else 0
                combined_item_seq = max(client_item_seq, phone_item_seq)
                if combined_item_seq > int(p.get("lastItemSeq", 0)):
                    p["lastItemSeq"] = combined_item_seq
                    self._use_item(p, track, now)

                self._update_racer_progress(p, track, now)
                self._recompute_ranks()
            else:
                phone_poll = KartControllerHub.poll_for_host(self.code, player_id)

            p["lastSyncAt"] = now
            self.last_active = now

            active_count = len([x for x in self.players.values() if not x.get("left")])
            KartControllerHub.update_hud(self.code, player_id, {
                "status": self.status,
                "rank": p["rank"],
                "totalRacers": active_count,
                "lap": p["lap"],
                "totalLaps": self.laps,
                "speedKmh": p["speedKmh"],
                "item": p["item"] or p["pendingItem"],
                "itemCharges": p["itemCharges"],
                "itemRolling": bool(p.get("pendingItem") and p.get("itemRollUntil", 0.0) > now),
                "driftTier": p["driftTier"],
                "hitSeq": p["hitSeq"],
                "boostSeq": p["boostSeq"],
                "pickupSeq": p["pickupSeq"],
            })

            state = self.get_public_state(viewer_id=player_id, include_track=False)
            state["phoneConnected"] = bool(phone_poll.get("connected"))
            state["phoneInput"] = phone_poll.get("input")
            return {"ok": True, "state": state}

    def get_public_state(self, viewer_id: Optional[str] = None, include_track: bool = True) -> Dict[str, Any]:
        with self.lock:
            now = time.time()
            self._step(now)
            track = get_track(self.track_id)

            racers = []
            for pid in self.player_order:
                p = self.players.get(pid)
                if not p or p.get("left"):
                    continue
                racers.append({
                    "id": p["id"],
                    "name": p["name"],
                    "color": p["color"],
                    "avatar": p.get("avatar", ""),
                    "isHost": bool(p.get("isHost")),
                    "isBot": bool(p.get("isBot")),
                    "slot": p["slot"],
                    "x": round(p["x"], 2),
                    "y": round(p["y"], 2),
                    "z": round(p["z"], 2),
                    "yaw": round(p["yaw"], 4),
                    "speed": round(p["speed"], 2),
                    "speedKmh": int(p.get("speedKmh", 0)),
                    "steer": round(p.get("steer", 0.0), 3),
                    "driftDir": int(p.get("driftDir", 0)),
                    "driftTier": int(p.get("driftTier", 0)),
                    "lap": int(p["lap"]),
                    "rank": int(p["rank"]),
                    "trackProgress": round(float(p["trackProgress"]), 2),
                    "finished": bool(p["finished"]),
                    "finishTime": p["finishTime"],
                    "item": p.get("item"),
                    "itemCharges": int(p.get("itemCharges", 0)),
                    "pendingItem": p.get("pendingItem"),
                    "itemRolling": bool(p.get("pendingItem") and p.get("itemRollUntil", 0.0) > now),
                    "boostActive": now < float(p.get("boostUntil", 0.0)),
                    "starActive": now < float(p.get("starUntil", 0.0)),
                    "shieldActive": now < float(p.get("shieldUntil", 0.0)),
                    "spinActive": now < float(p.get("spinUntil", 0.0)),
                    "shrinkActive": now < float(p.get("shrinkUntil", 0.0)),
                    "hitSeq": int(p.get("hitSeq", 0)),
                    "boostSeq": int(p.get("boostSeq", 0)),
                    "pickupSeq": int(p.get("pickupSeq", 0)),
                    "phoneConnected": False if p.get("isBot") else KartControllerHub.is_connected(self.code, pid),
                })

            racers_sorted = sorted(racers, key=lambda r: (r["rank"], r["slot"]))

            hidden_boxes = [bid for bid, until in self.box_respawn_until.items() if until > now]
            hazards_pub = [
                {
                    "id": h["id"],
                    "kind": h["kind"],
                    "x": round(h["x"], 2),
                    "y": round(h["y"], 2),
                    "z": round(h["z"], 2),
                    "vx": round(h.get("vx", 0.0), 2),
                    "vz": round(h.get("vz", 0.0), 2),
                }
                for h in self.hazards
            ]

            me_obj = next((r for r in racers if r["id"] == viewer_id), None) if viewer_id else None
            out: Dict[str, Any] = {
                "ok": True,
                "roomCode": self.code,
                "status": self.status,
                "version": self.version,
                "hostId": self.host_id,
                "isHost": bool(viewer_id and viewer_id == self.host_id),
                "trackId": self.track_id,
                "laps": self.laps,
                "ccClass": self.cc_class,
                "ccSpec": CC_CLASSES[self.cc_class],
                "botCount": self.bot_count,
                "botDifficulty": self.bot_difficulty,
                "countdownRemaining": round(max(0.0, self.countdown_ends_at - now), 2) if self.status == "countdown" else 0.0,
                "raceElapsed": round(max(0.0, now - self.race_started_at), 2) if self.status in ("racing", "finished") and self.race_started_at > 0 else 0.0,
                "racers": racers_sorted,
                "me": me_obj,
                "hiddenBoxes": hidden_boxes,
                "hazards": hazards_pub,
                "events": list(self.recent_events[-6:]),
                "itemsMeta": ITEMS,
                "tracksSummary": list_tracks_summary(),
            }
            if include_track:
                out["track"] = track
            return out


class KartkampAPI:
    @staticmethod
    def handle_get(path: str, query: Dict[str, List[str]]) -> Optional[Tuple[int, Any]]:
        _clean_expired_rooms()

        if path == "/api/kartkamp/tracks":
            return 200, {"ok": True, "tracks": list_tracks_summary()}

        if path == "/api/kartkamp/state":
            code = ((query.get("room") or query.get("code") or [""])[0]).strip().upper()
            pid = ((query.get("player") or query.get("playerId") or [""])[0]).strip() or None
            include_track = ((query.get("track") or ["1"])[0]) != "0"
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            return 200, room.get_public_state(viewer_id=pid, include_track=include_track)

        if path == "/api/kartkamp/controller/poll":
            code = ((query.get("room") or query.get("code") or [""])[0]).strip().upper()
            pid = ((query.get("player") or query.get("playerId") or [""])[0]).strip()
            if not code or not pid:
                return 400, {"ok": False, "error": "Mangler room eller playerId."}
            return 200, KartControllerHub.poll_for_host(code, pid)

        if path == "/api/kartkamp/controller/room-players":
            code = ((query.get("room") or query.get("code") or [""])[0]).strip().upper()
            if not code:
                return 400, {"ok": False, "error": "Oppgi en romkode."}
            players = list_room_players(code)
            if not players:
                return 404, {"ok": False, "error": "Fant ingen spillere i rommet."}
            return 200, {"ok": True, "roomCode": code, "players": players}

        return None

    @staticmethod
    def handle_post(path: str, body: Dict[str, Any]) -> Optional[Tuple[int, Any]]:
        _clean_expired_rooms()

        if path == "/api/kartkamp/create":
            name = (body.get("playerName") or "Spiller 1").strip()[:18]
            color = body.get("color")
            avatar = str(body.get("avatar") or "")
            track_id = str(body.get("trackId") or "gloshaugen").strip().lower()
            laps = int(body.get("laps", 3) or 3)
            cc_class = str(body.get("ccClass") or "150cc").strip().lower()
            bot_count = int(body.get("botCount", 3) if body.get("botCount") is not None else 3)
            bot_diff = str(body.get("botDifficulty") or "medium").strip().lower()

            code = _gen_room_code()
            room = KartkampRoom(
                code=code,
                host_name=name,
                host_color=color or PLAYER_PALETTE[0]["color"],
                track_id=track_id,
                laps=laps,
                cc_class=cc_class,
                bot_count=bot_count,
                bot_difficulty=bot_diff,
                host_avatar=avatar,
            )
            with _rooms_lock:
                _rooms[code] = room
            return 200, {
                "ok": True,
                "roomCode": code,
                "playerId": room.host_id,
                "state": room.get_public_state(viewer_id=room.host_id, include_track=True),
            }

        if path == "/api/kartkamp/join":
            code = (body.get("roomCode") or body.get("code") or "").strip().upper()
            name = (body.get("playerName") or "").strip()[:18]
            color = body.get("color")
            avatar = str(body.get("avatar") or "")
            pid = (body.get("playerId") or "").strip() or None
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            p = room.add_player(name, color=color, avatar=avatar, player_id=pid)
            return 200, {
                "ok": True,
                "roomCode": code,
                "playerId": p["id"],
                "state": room.get_public_state(viewer_id=p["id"], include_track=True),
            }

        if path == "/api/kartkamp/settings":
            code = (body.get("roomCode") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            if pid != room.host_id:
                return 403, {"ok": False, "error": "Bare verten kan endre bane og innstillinger."}
            room.update_settings(body)
            return 200, {"ok": True, "state": room.get_public_state(viewer_id=pid, include_track=True)}

        if path == "/api/kartkamp/start":
            code = (body.get("roomCode") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            if pid != room.host_id:
                return 403, {"ok": False, "error": "Bare verten kan starte løpet."}
            room.start_race()
            return 200, {"ok": True, "state": room.get_public_state(viewer_id=pid, include_track=True)}

        if path == "/api/kartkamp/sync":
            code = (body.get("roomCode") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            return 200, room.sync_player(pid, body)

        if path == "/api/kartkamp/restart":
            code = (body.get("roomCode") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            if pid != room.host_id:
                return 403, {"ok": False, "error": "Bare verten kan starte om igjen."}
            room.restart_to_lobby()
            return 200, {"ok": True, "state": room.get_public_state(viewer_id=pid, include_track=True)}

        if path == "/api/kartkamp/leave":
            code = (body.get("roomCode") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            with _rooms_lock:
                room = _rooms.get(code)
                if room and pid:
                    room.remove_player(pid)
                    humans_left = [p for p in room.players.values() if not p.get("isBot") and not p.get("left")]
                    if not humans_left:
                        _rooms.pop(code, None)
            return 200, {"ok": True}

        if path == "/api/kartkamp/controller/create-pair":
            code = (body.get("roomCode") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            pname = (body.get("playerName") or "").strip()
            if not code or not pid:
                return 400, {"ok": False, "error": "Mangler roomCode eller playerId."}
            return 200, KartControllerHub.create_pair(code, pid, pname)

        if path == "/api/kartkamp/controller/pair":
            pcode = (body.get("pairCode") or "").strip().upper() or None
            rcode = (body.get("roomCode") or "").strip().upper() or None
            pid = (body.get("playerId") or "").strip() or None
            res = KartControllerHub.pair_device(pair_code=pcode, room_code=rcode, player_id=pid)
            if not res:
                return 404, {"ok": False, "error": "Fant ikke paringskode eller aktiv spiller i rommet."}
            return 200, res

        if path == "/api/kartkamp/controller/input":
            tok = (body.get("controllerToken") or "").strip()
            res = KartControllerHub.submit_input(tok, body)
            if not res:
                return 401, {"ok": False, "error": "Ugyldig eller utløpt kontrollertoken."}
            return 200, res

        if path == "/api/kartkamp/controller/disconnect":
            tok = (body.get("controllerToken") or "").strip() or None
            rcode = (body.get("roomCode") or "").strip().upper() or None
            pid = (body.get("playerId") or "").strip() or None
            KartControllerHub.disconnect(room_code=rcode, player_id=pid, token=tok)
            return 200, {"ok": True}

        return None

