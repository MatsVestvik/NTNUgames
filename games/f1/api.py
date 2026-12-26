"""
F1 3D API - First-person Formula 1-inspired multiplayer & splitscreen 3D racing backend.
Handles room lobbies, 4 tracks, F3/F2/F1 classes, 1-16 players + AI bots, 2P splitscreen,
checkpoint lap validation, real-time player telemetry sync, and wireless phone wheel integration.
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

_rooms: Dict[str, "F1Room"] = {}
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
    "f3": {"label": "F3 (Trening)", "speedMult": 0.90, "baseMaxSpeed": 37.0},
    "f2": {"label": "F2 (Grand Prix)", "speedMult": 1.00, "baseMaxSpeed": 45.0},
    "f1": {"label": "F1 (Hyper-fart)", "speedMult": 1.18, "baseMaxSpeed": 54.0},
}
CC_ALIASES: Dict[str, str] = {"100cc": "f3", "150cc": "f2", "200cc": "f1"}

BOT_NAMES = [
    "Verstappen", "Norris", "Leclerc", "Hamilton",
    "Piastri", "Russell", "Sainz", "Alonso",
]
VALID_BOT_DIFFICULTIES = ("easy", "medium", "hard")

ITEMS: Dict[str, Dict[str, Any]] = {}

ROOM_TTL_SECONDS = 3600.0
BOT_AI_TUNING = {
    "easy": {"speedFactor": 0.78, "steerRate": 2.6, "rubberBand": 0.03},
    "medium": {"speedFactor": 0.91, "steerRate": 3.5, "rubberBand": 0.06},
    "hard": {"speedFactor": 1.00, "steerRate": 4.6, "rubberBand": 0.10},
}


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


class F1Room:
    def __init__(
        self,
        code: str,
        host_name: str,
        host_color: str = "#ef4444",
        track_id: str = "gloshaugen",
        laps: int = 3,
        cc_class: str = "f2",
        bot_count: int = 3,
        bot_difficulty: str = "medium",
        host_avatar: str = "",
        host_id: Optional[str] = None,
        splitscreen: bool = False,
    ) -> None:
        self.code = code
        self.lock = threading.RLock()
        self.created_at = time.time()
        self.last_active = self.created_at
        self.version = 1

        self.track_id = track_id if track_id in TRACKS else "gloshaugen"
        self.laps = max(1, min(7, int(laps or 3)))
        norm_cc = CC_ALIASES.get(cc_class, cc_class)
        self.cc_class = norm_cc if norm_cc in CC_CLASSES else "f2"
        self.bot_count = max(0, min(7, int(bot_count if bot_count is not None else 3)))
        self.bot_difficulty = bot_difficulty if bot_difficulty in VALID_BOT_DIFFICULTIES else "medium"
        self.splitscreen = bool(splitscreen)

        self.status = "lobby"  # lobby | countdown | racing | finished | returned
        self.returned_to_lounge = False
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
        self.local_p2_id: Optional[str] = None

        self.box_respawn_until: Dict[str, float] = {}
        self.hazards: List[Dict[str, Any]] = []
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
        self._sync_splitscreen_player()
        self._sync_bots()

    def _sync_splitscreen_player(self) -> None:
        if self.splitscreen:
            if not self.local_p2_id:
                self.local_p2_id = f"{self.host_id}_p2"
            p2 = self.players.get(self.local_p2_id)
            used_colors = {
                p["color"] for pid, p in self.players.items()
                if pid != self.local_p2_id and not p.get("isBot") and not p.get("left")
            }
            p2_color = PLAYER_PALETTE[1]["color"]
            for pal in PLAYER_PALETTE:
                if pal["color"] not in used_colors:
                    p2_color = pal["color"]
                    break
            if not p2:
                self.players[self.local_p2_id] = self._make_racer(
                    pid=self.local_p2_id,
                    name="Spiller 2",
                    color=p2_color,
                    avatar="",
                    is_host=False,
                    is_bot=False,
                    slot=1,
                )
            else:
                p2["left"] = False
            if self.local_p2_id not in self.player_order:
                if self.host_id in self.player_order:
                    h_idx = self.player_order.index(self.host_id)
                    self.player_order.insert(h_idx + 1, self.local_p2_id)
                else:
                    self.player_order.append(self.local_p2_id)
        else:
            if self.local_p2_id and self.local_p2_id in self.players:
                self.players.pop(self.local_p2_id, None)
            if self.local_p2_id and self.local_p2_id in self.player_order:
                self.player_order = [pid for pid in self.player_order if pid != self.local_p2_id]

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
                    (
                        pid for pid in self.player_order
                        if pid != self.local_p2_id
                        and not self.players[pid].get("isBot")
                        and not self.players[pid].get("left")
                    ),
                    None,
                )
                if next_host:
                    self.host_id = next_host
                    self.players[next_host]["isHost"] = True
                if self.splitscreen:
                    self.splitscreen = False
                    self._sync_splitscreen_player()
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
                cc_raw = str(settings["ccClass"]).strip().lower()
                cc = CC_ALIASES.get(cc_raw, cc_raw)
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
            if "splitscreen" in settings:
                self.splitscreen = bool(settings["splitscreen"])
            self._sync_splitscreen_player()
            self._sync_bots()
            self._reset_racers_for_start()
            self.bump()

    def start_race(self) -> None:
        with self.lock:
            self._sync_bots()
            self._reset_racers_for_start()
            now = time.time()
            self.returned_to_lounge = False
            self.status = "countdown"
            self.countdown_ends_at = now + 3.2
            self.race_started_at = self.countdown_ends_at
            self.last_step_at = now
            self._push_event("start", "Gjør klar ved startstreken!")
            self.bump()

    def restart_to_lobby(self) -> None:
        with self.lock:
            self.returned_to_lounge = False
            self.status = "lobby"
            self._sync_bots()
            self._reset_racers_for_start()
            self.bump()

    def return_all_to_lounge(self, player_id: str) -> Tuple[int, Dict[str, Any]]:
        with self.lock:
            if player_id != self.host_id:
                return 403, {"ok": False, "error": "Bare party-mesteren kan sende alle tilbake til loungen."}
            self.returned_to_lounge = True
            self.status = "returned"
            self.bump()

        try:
            from games.party.api import _rooms as party_rooms, _rooms_lock as party_lock
            with party_lock:
                p_room = party_rooms.get(self.code)
            if p_room:
                with p_room.lock:
                    p_room.current_game = None
                    p_room.game_state = {}
                    for rp in p_room.players.values():
                        rp["is_ready"] = True
                        rp["in_game"] = False
                    p_room.bump()
        except Exception as err:
            print("Error returning party room to lounge from F1:", err)

        return 200, {"ok": True}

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
                    self._push_event("finish", f"{p['name']} passerte mål!", actor_id=p["id"])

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
        elif now < float(p.get("boostUntil", 0.0)):
            target_speed = cc_max * 1.28

        curr_idx = int(p.get("trackIdx", 0))
        look_ahead_idx = (curr_idx + 4) % n
        aim_pt = pts[look_ahead_idx]
        lane_off = float(p.get("botLaneOffset", 0.0))

        tx = aim_pt["x"] + aim_pt["nx"] * lane_off
        tz = aim_pt["z"] + aim_pt["nz"] * lane_off
        desired_yaw = math.atan2(tx - p["x"], tz - p["z"])
        err = _normalize_angle(desired_yaw - p["yaw"])
        max_turn = tuning["steerRate"] * dt
        turn = max(-max_turn, min(max_turn, err))
        p["yaw"] = _normalize_angle(p["yaw"] + turn)
        p["steer"] = max(-1.0, min(1.0, err * 1.6))

        if abs(err) > 0.32:
            target_speed *= max(0.68, 1.0 - abs(err) * 0.40)

        if target_speed > p["speed"]:
            speed_frac = min(1.0, max(0.0, p["speed"] / max(1.0, cc_max)))
            accel = 2.6 + 19.0 * ((1.0 - speed_frac) ** 1.75)
            p["speed"] = min(target_speed, p["speed"] + accel * dt)
        else:
            p["speed"] = max(target_speed, p["speed"] - 38.0 * dt)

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

        p["speedKmh"] = int(round(abs(p["speed"]) * 5.2))

    def _step(self, now: Optional[float] = None) -> None:
        with self.lock:
            now = now if now is not None else time.time()
            if self.status == "countdown":
                if now >= self.countdown_ends_at:
                    self.status = "racing"
                    self.last_step_at = now
                    self._push_event("go", "KJØR!")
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
                    if p.get("isBot"):
                        self._step_bot(p, track, dt, t_step)
                    self._update_racer_progress(p, track, t_step)

                self._recompute_ranks()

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
                self._push_event("race_over", "Løpet er ferdig!")
                for p in humans:
                    KartControllerHub.update_hud(self.code, p["id"], {
                        "status": "finished",
                        "rank": p["rank"],
                        "lap": p["lap"],
                        "totalLaps": self.laps,
                        "speedKmh": 0,
                    })
                self.bump()

    def _apply_client_telemetry(self, p: Dict[str, Any], payload: Dict[str, Any], track: Dict[str, Any], now: float) -> None:
        try:
            p["x"] = round(max(-400.0, min(400.0, float(payload.get("x", p["x"])))), 2)
            p["y"] = round(max(-50.0, min(150.0, float(payload.get("y", p["y"])))), 2)
            p["z"] = round(max(-400.0, min(400.0, float(payload.get("z", p["z"])))), 2)
            p["yaw"] = round(float(payload.get("yaw", p["yaw"])), 4)
            p["speed"] = round(float(payload.get("speed", p["speed"])), 2)
            p["speedKmh"] = max(0, min(400, int(round(float(payload.get("speedKmh", abs(p["speed"]) * 5.2))))))
            p["steer"] = round(max(-1.0, min(1.0, float(payload.get("steer", 0.0)))), 3)
            p["driftDir"] = 0
            p["driftTier"] = 0
        except (TypeError, ValueError):
            pass

        if payload.get("boostTriggered"):
            p["boostUntil"] = max(float(p.get("boostUntil", 0.0)), now + 1.1)
            p["boostSeq"] = int(p.get("boostSeq", 0)) + 1
        else:
            for pad in track["boostPads"]:
                if (p["x"] - pad["x"]) ** 2 + (p["z"] - pad["z"]) ** 2 < pad["radius"] ** 2:
                    if now >= float(p.get("boostUntil", 0.0)) - 0.5:
                        p["boostUntil"] = max(float(p.get("boostUntil", 0.0)), now + 1.25)
                        p["boostSeq"] = int(p.get("boostSeq", 0)) + 1
                    break

        self._update_racer_progress(p, track, now)

    def sync_player(self, player_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        with self.lock:
            now = time.time()
            self._step(now)
            p = self.players.get(player_id)
            if not p or p.get("left"):
                return {"ok": False, "error": "Spiller ikke funnet i rommet."}

            track = get_track(self.track_id)
            if self.status == "racing" and not p.get("finished"):
                self._apply_client_telemetry(p, payload, track, now)
                self._recompute_ranks()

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
                "item": None,
                "itemCharges": 0,
                "itemRolling": False,
                "driftTier": 0,
                "hitSeq": p["hitSeq"],
                "boostSeq": p["boostSeq"],
                "pickupSeq": 0,
            })

            p2_phone_poll: Dict[str, Any] = {"connected": False, "input": None}
            if self.splitscreen and self.local_p2_id and player_id == self.host_id:
                p2 = self.players.get(self.local_p2_id)
                if p2 and not p2.get("left"):
                    p2_payload = payload.get("p2")
                    if self.status == "racing" and not p2.get("finished") and isinstance(p2_payload, dict):
                        self._apply_client_telemetry(p2, p2_payload, track, now)
                        self._recompute_ranks()
                    p2_phone_poll = KartControllerHub.poll_for_host(self.code, self.local_p2_id)
                    p2["lastSyncAt"] = now
                    KartControllerHub.update_hud(self.code, self.local_p2_id, {
                        "status": self.status,
                        "rank": p2["rank"],
                        "totalRacers": active_count,
                        "lap": p2["lap"],
                        "totalLaps": self.laps,
                        "speedKmh": p2["speedKmh"],
                        "item": None,
                        "itemCharges": 0,
                        "itemRolling": False,
                        "driftTier": 0,
                        "hitSeq": p2["hitSeq"],
                        "boostSeq": p2["boostSeq"],
                        "pickupSeq": 0,
                    })

            state = self.get_public_state(viewer_id=player_id, include_track=False)
            state["phoneConnected"] = bool(phone_poll.get("connected"))
            state["phoneInput"] = phone_poll.get("input")
            state["p2PhoneConnected"] = bool(p2_phone_poll.get("connected"))
            state["p2PhoneInput"] = p2_phone_poll.get("input")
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

            p2_obj = (
                next((r for r in racers if r["id"] == self.local_p2_id), None)
                if self.splitscreen and self.local_p2_id
                else None
            )
            me_obj = next((r for r in racers if r["id"] == viewer_id), None) if viewer_id else None
            out: Dict[str, Any] = {
                "ok": True,
                "roomCode": self.code,
                "status": self.status,
                "returnedToLounge": bool(self.returned_to_lounge),
                "version": self.version,
                "hostId": self.host_id,
                "isHost": bool(viewer_id and viewer_id == self.host_id),
                "splitscreen": self.splitscreen,
                "localP2Id": self.local_p2_id if self.splitscreen else None,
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
                "p2": p2_obj,
                "hiddenBoxes": [],
                "hazards": [],
                "events": list(self.recent_events[-6:]),
                "itemsMeta": {},
                "tracksSummary": list_tracks_summary(),
            }
            if include_track:
                out["track"] = track
            return out


class F1API:
    @staticmethod
    def handle_get(path: str, query: Dict[str, List[str]]) -> Optional[Tuple[int, Any]]:
        _clean_expired_rooms()

        if path == "/api/f1/tracks":
            return 200, {"ok": True, "tracks": list_tracks_summary()}

        if path == "/api/f1/state":
            code = ((query.get("room") or query.get("code") or [""])[0]).strip().upper()
            pid = ((query.get("player") or query.get("playerId") or [""])[0]).strip() or None
            include_track = ((query.get("track") or ["1"])[0]) != "0"
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            return 200, room.get_public_state(viewer_id=pid, include_track=include_track)

        if path == "/api/f1/controller/poll":
            code = ((query.get("room") or query.get("code") or [""])[0]).strip().upper()
            pid = ((query.get("player") or query.get("playerId") or [""])[0]).strip()
            if not code or not pid:
                return 400, {"ok": False, "error": "Mangler room eller playerId."}
            return 200, KartControllerHub.poll_for_host(code, pid)

        if path == "/api/f1/controller/poll-room":
            code = ((query.get("room") or query.get("code") or [""])[0]).strip().upper()
            if not code:
                return 400, {"ok": False, "error": "Mangler room."}
            return 200, KartControllerHub.poll_room_for_host(code)

        if path == "/api/f1/controller/room-players":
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

        if path == "/api/f1/create":
            name = (body.get("playerName") or "Spiller 1").strip()[:18]
            color = body.get("color")
            avatar = str(body.get("avatar") or "")
            track_id = str(body.get("trackId") or "gloshaugen").strip().lower()
            laps = int(body.get("laps", 3) or 3)
            cc_class = str(body.get("ccClass") or "f2").strip().lower()
            bot_count = int(body.get("botCount", 3) if body.get("botCount") is not None else 3)
            bot_diff = str(body.get("botDifficulty") or "medium").strip().lower()
            splitscreen = bool(body.get("splitscreen", False))

            code = _gen_room_code()
            room = F1Room(
                code=code,
                host_name=name,
                host_color=color or PLAYER_PALETTE[0]["color"],
                track_id=track_id,
                laps=laps,
                cc_class=cc_class,
                bot_count=bot_count,
                bot_difficulty=bot_diff,
                host_avatar=avatar,
                splitscreen=splitscreen,
            )
            with _rooms_lock:
                _rooms[code] = room
            return 200, {
                "ok": True,
                "roomCode": code,
                "playerId": room.host_id,
                "state": room.get_public_state(viewer_id=room.host_id, include_track=True),
            }

        if path == "/api/f1/join":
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

        if path == "/api/f1/settings":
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

        if path == "/api/f1/start":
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

        if path == "/api/f1/sync":
            code = (body.get("roomCode") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            return 200, room.sync_player(pid, body)

        if path == "/api/f1/restart":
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

        if path == "/api/f1/return-to-lounge":
            code = (body.get("roomCode") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            return room.return_all_to_lounge(pid)

        if path == "/api/f1/leave":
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

        if path == "/api/f1/controller/create-pair":
            code = (body.get("roomCode") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            pname = (body.get("playerName") or "").strip()
            if not code or not pid:
                return 400, {"ok": False, "error": "Mangler roomCode eller playerId."}
            return 200, KartControllerHub.create_pair(code, pid, pname)

        if path == "/api/f1/controller/pair":
            pcode = (body.get("pairCode") or "").strip().upper() or None
            rcode = (body.get("roomCode") or "").strip().upper() or None
            pid = (body.get("playerId") or "").strip() or None
            res = KartControllerHub.pair_device(pair_code=pcode, room_code=rcode, player_id=pid)
            if not res:
                return 404, {"ok": False, "error": "Fant ikke paringskode eller aktiv spiller i rommet."}
            return 200, res

        if path == "/api/f1/controller/join-room":
            code = (body.get("roomCode") or body.get("code") or "").strip().upper()
            pname = (body.get("playerName") or "").strip()[:18]
            avatar = str(body.get("avatar") or "").strip()[:200000]
            if not code:
                return 400, {"ok": False, "error": "Oppgi en romkode."}
            if not pname:
                return 400, {"ok": False, "error": "Skriv inn navnet ditt."}
            try:
                from games.party.api import PartyAPI, _rooms as party_rooms, _rooms_lock as party_lock
            except Exception:
                return 500, {"ok": False, "error": "Party API er ikke tilgjengelig."}
            join_res = PartyAPI.handle_post("/api/join", {
                "roomCode": code,
                "playerName": pname,
                "avatar": avatar,
            })
            if not join_res:
                return 500, {"ok": False, "error": "Kunne ikke koble til rommet."}
            status_code, join_data = join_res
            if status_code != 200 or not isinstance(join_data, dict) or not join_data.get("ok"):
                return status_code, join_data
            pid = str(join_data.get("playerId") or "")
            with party_lock:
                p_room = party_rooms.get(code)
            if p_room and pid:
                with p_room.lock:
                    if pid in p_room.players:
                        p_room.players[pid]["joined_via_phone"] = True
                        p_room.bump()
            pair_data = KartControllerHub.pair_device(room_code=code, player_id=pid)
            if not pair_data:
                return 500, {"ok": False, "error": "Ble med i rommet, men kunne ikke koble kontroller."}
            return 200, {
                **pair_data,
                "ok": True,
                "avatar": join_data.get("avatar", avatar),
                "color": join_data.get("color", ""),
            }

        if path == "/api/f1/controller/update-avatar":
            tok = (body.get("controllerToken") or "").strip()
            avatar = str(body.get("avatar") or "").strip()[:200000]
            resolved = KartControllerHub.resolve_token(tok)
            if not resolved:
                return 401, {"ok": False, "error": "Ugyldig eller utløpt kontrollertoken."}
            rcode, pid = resolved
            try:
                from games.party.api import PartyAPI
            except Exception:
                return 500, {"ok": False, "error": "Party API er ikke tilgjengelig."}
            upd_res = PartyAPI.handle_post("/api/update-avatar", {
                "roomCode": rcode,
                "playerId": pid,
                "avatar": avatar,
            })
            if not upd_res:
                return 500, {"ok": False, "error": "Kunne ikke oppdatere figur."}
            status_code, upd_data = upd_res
            if status_code != 200 or not isinstance(upd_data, dict) or not upd_data.get("ok"):
                return status_code, upd_data
            final_avatar = str(upd_data.get("avatar") or avatar)
            final_color = str(upd_data.get("color") or "")
            # Best-effort sync into active game rooms
            for mod_name in ("games.f1.api", "games.bowling.api", "games.tennis.api"):
                try:
                    mod = __import__(mod_name, fromlist=["_rooms", "_rooms_lock"])
                    rooms = getattr(mod, "_rooms", {})
                    lock = getattr(mod, "_rooms_lock", None)
                    if lock:
                        lock.acquire()
                    try:
                        groom = rooms.get(rcode)
                    finally:
                        if lock:
                            lock.release()
                    if groom:
                        with groom.lock:
                            gp = groom.players.get(pid)
                            if gp:
                                gp["avatar"] = final_avatar
                                if final_color:
                                    gp["color"] = final_color
                                if hasattr(groom, "bump"):
                                    groom.bump()
                except Exception:
                    pass
            ctx = resolve_player_context(rcode, pid)
            return 200, {
                "ok": True,
                "avatar": final_avatar,
                "color": final_color,
                "hud": ctx,
            }

        if path == "/api/f1/controller/input":
            tok = (body.get("controllerToken") or "").strip()
            res = KartControllerHub.submit_input(tok, body)
            if not res:
                return 401, {"ok": False, "error": "Ugyldig eller utløpt kontrollertoken."}
            return 200, res

        if path == "/api/f1/controller/disconnect":
            tok = (body.get("controllerToken") or "").strip() or None
            rcode = (body.get("roomCode") or "").strip().upper() or None
            pid = (body.get("playerId") or "").strip() or None
            KartControllerHub.disconnect(room_code=rcode, player_id=pid, token=tok)
            return 200, {"ok": True}

        return None

