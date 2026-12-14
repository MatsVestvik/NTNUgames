"""
Skriverace API – TypeRacer-style study reading & writing game for NTNU Games.
Reuses auto-discovered syllabus subjects from games/Quiz/Info/<SUBJECT>/
(Exphil, AlgDat, and any future subjects) and normalizes model answers into
clean, keyboard-friendly Norwegian typing passages.

Supports:
- Singleplayer (instant passage fetching by subject, categories & length)
- Party Multiplayer (1-16 players, 4-letter room codes, all-ready lobby start,
  synchronized 3-2-1 countdown, real-time WPM/progress track, multi-round races)
"""

from __future__ import annotations

import random
import re
import threading
import time
import uuid
from typing import Any, Dict, List, Optional, Tuple

from games.Quiz.api import (
    PLAYER_COLORS,
    list_subjects as quiz_list_subjects,
    load_subject as quiz_load_subject,
)
from games.Quiz.Gamemode.Fritekst.engine import load_essay_questions

RACE_ROOM_CODES = [
    "RACE", "TAST", "FART", "SKRI", "ORDF", "LYNT", "ALGO", "KANT",
    "NTNU", "GLOS", "PENS", "LESE", "RASK", "BANE", "SPRI", "KODE",
    "EXPH", "GRAF", "HEAP", "SORT", "ETIK", "LOGI", "SANN", "STUD",
]

COUNTDOWN_SECONDS = 3.2
MAX_RACE_SECONDS = 240.0

_rooms: Dict[str, "RaceRoom"] = {}
_rooms_lock = threading.RLock()
_last_cleanup_ts: float = 0.0
_passage_cache: Dict[str, Tuple[float, List[Dict[str, Any]]]] = {}


def normalize_typing_text(raw: str) -> str:
    """Convert syllabus model answers into clean Norwegian keyboard-typable text."""
    text = str(raw or "")
    replacements = [
        ("«", '"'),
        ("»", '"'),
        ("“", '"'),
        ("”", '"'),
        ("’", "'"),
        ("‘", "'"),
        ("–", "-"),
        ("—", "-"),
        ("−", "-"),
        ("é", "e"),
        ("É", "E"),
        ("è", "e"),
        ("à", "a"),
        ("Θ", "Theta"),
        ("Ω", "Omega"),
        ("α", "alfa"),
        ("≈", "ca."),
        ("≤", "<="),
        ("≥", ">="),
        ("≠", "!="),
        ("→", "->"),
        ("`", ""),
        ("\u00a0", " "),
    ]
    for src, dst in replacements:
        text = text.replace(src, dst)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def classify_length(word_count: int) -> str:
    if word_count <= 50:
        return "short"
    if word_count <= 70:
        return "medium"
    return "long"


def load_subject_passages(subject_id: str) -> List[Dict[str, Any]]:
    sid = (subject_id or "EXPHIL").strip().upper()
    subj = quiz_load_subject(sid)
    if not subj:
        return []

    mtime = float(subj.get("_mtime", 0.0))
    cached = _passage_cache.get(sid)
    if cached and cached[0] == mtime:
        return cached[1]

    cat_map = {c["id"]: c.get("name", c["id"]) for c in subj.get("categories", [])}
    raw_qs = load_essay_questions(sid, subj)
    passages: List[Dict[str, Any]] = []

    for q in raw_qs:
        clean_text = normalize_typing_text(q.get("modelAnswer") or "")
        if len(clean_text) < 40:
            continue
        words = clean_text.split()
        wc = len(words)
        cat_id = q.get("category") or "generelt"
        passages.append({
            "id": q.get("id") or f"{sid}_{len(passages)}",
            "subject": sid,
            "subjectName": subj.get("name", sid),
            "category": cat_id,
            "categoryName": cat_map.get(cat_id, cat_id),
            "difficulty": q.get("difficulty") or "medium",
            "source": q.get("source") or "",
            "prompt": normalize_typing_text(q.get("prompt") or ""),
            "text": clean_text,
            "wordCount": wc,
            "charCount": len(clean_text),
            "lengthBucket": classify_length(wc),
            "keyPoints": [normalize_typing_text(kp) for kp in (q.get("keyPoints") or []) if kp],
        })

    _passage_cache[sid] = (mtime, passages)
    return passages


def pick_passages(
    subject_id: str,
    categories: Optional[List[str]] = None,
    length_filter: str = "any",
    count: int = 1,
    exclude_ids: Optional[List[str]] = None,
) -> List[Dict[str, Any]]:
    all_p = load_subject_passages(subject_id)
    if not all_p:
        return []

    pool = all_p
    if categories:
        cat_set = set(categories)
        cat_filtered = [p for p in pool if p["category"] in cat_set]
        if cat_filtered:
            pool = cat_filtered

    if length_filter in ("short", "medium", "long"):
        len_filtered = [p for p in pool if p["lengthBucket"] == length_filter]
        if len_filtered:
            pool = len_filtered

    if exclude_ids:
        ex_set = set(exclude_ids)
        fresh = [p for p in pool if p["id"] not in ex_set]
        if len(fresh) >= count:
            pool = fresh

    rng = random.Random()
    if len(pool) >= count:
        return rng.sample(pool, count)

    picked = list(pool)
    rng.shuffle(picked)
    while len(picked) < count:
        picked.append(rng.choice(all_p))
    return picked[:count]


def list_subjects_for_race() -> List[Dict[str, Any]]:
    subjects = quiz_list_subjects()
    out: List[Dict[str, Any]] = []
    for s in subjects:
        passages = load_subject_passages(s["id"]) if s.get("ready") else []
        out.append({
            **s,
            "passageCount": len(passages),
            "ready": bool(passages),
        })
    return out


def default_race_settings(subject_id: str = "EXPHIL") -> Dict[str, Any]:
    subj = quiz_load_subject(subject_id)
    cats = [c["id"] for c in subj.get("categories", [])] if subj else []
    return {
        "subject": subject_id,
        "categories": cats,
        "length": "any",  # any | short | medium | long
        "rounds": 3,      # 1 | 3 | 5
    }


def _generate_room_code() -> str:
    available = [w for w in RACE_ROOM_CODES if w not in _rooms]
    if available:
        return random.choice(available)
    letters = "ABCDEFGHJKLMNPQRSTUVWXYZ"
    for _ in range(100):
        code = "".join(random.choice(letters) for _ in range(4))
        if code not in _rooms:
            return code
    return uuid.uuid4().hex[:4].upper()


class RaceRoom:
    def __init__(self, code: str) -> None:
        self.code = code.upper()
        self.host_token = uuid.uuid4().hex
        self.lock = threading.RLock()
        self.version = 1
        self.created_at = time.time()
        self.last_active = time.time()

        self.status = "lobby"  # lobby | playing | finished
        self.phase = "lobby"   # lobby | countdown | racing | round_end | finished
        self.settings: Dict[str, Any] = default_race_settings("EXPHIL")
        self.players: Dict[str, Dict[str, Any]] = {}
        self.player_order: List[str] = []
        self.host_player_id: Optional[str] = None
        self.ready_start_ids: set = set()
        self.ready_next_ids: set = set()
        self.returned_to_lobby: set = set()

        # Match / round state
        self.round_passages: List[Dict[str, Any]] = []
        self.current_round: int = 0
        self.total_rounds: int = 3
        self.countdown_ends_at: float = 0.0
        self.race_started_at: float = 0.0
        self.race_progress: Dict[str, Dict[str, Any]] = {}
        self.finish_order: List[str] = []
        self.history: List[Dict[str, Any]] = []

    def bump(self) -> None:
        self.version += 1
        self.last_active = time.time()

    def is_host_viewer(self, player_id: Optional[str] = None, host_token: Optional[str] = None) -> bool:
        if host_token and host_token == self.host_token:
            return True
        if player_id and self.host_player_id and player_id == self.host_player_id:
            return True
        return False

    def add_player(self, name: str, player_id: Optional[str] = None) -> Dict[str, Any]:
        with self.lock:
            clean_name = (name or "").strip()[:18]
            if player_id and player_id in self.players:
                if clean_name:
                    self.players[player_id]["name"] = clean_name
                self.bump()
                return self.players[player_id]

            idx = len(self.player_order)
            pid = player_id or f"sr_{uuid.uuid4().hex[:8]}"
            if not clean_name:
                clean_name = f"Spiller {idx + 1}"

            existing_names = {p["name"].lower() for p in self.players.values()}
            if clean_name.lower() in existing_names:
                suffix = 2
                while f"{clean_name} {suffix}".lower() in existing_names:
                    suffix += 1
                clean_name = f"{clean_name} {suffix}"[:18]

            used_colors = {p["color"] for p in self.players.values()}
            picked_color = next((c for c in PLAYER_COLORS if c not in used_colors), None)
            if not picked_color:
                picked_color = PLAYER_COLORS[idx % len(PLAYER_COLORS)]

            pdata = {
                "id": pid,
                "name": clean_name,
                "color": picked_color,
                "points": 0,
                "wins": 0,
                "racesDone": 0,
                "wpmSum": 0.0,
                "accSum": 0.0,
                "bestWpm": 0,
            }
            self.players[pid] = pdata
            self.player_order.append(pid)
            self.bump()
            return pdata

    def remove_player(self, pid: str) -> None:
        with self.lock:
            self.players.pop(pid, None)
            if pid in self.player_order:
                self.player_order.remove(pid)
            self.ready_start_ids.discard(pid)
            self.ready_next_ids.discard(pid)
            self.returned_to_lobby.discard(pid)
            self.race_progress.pop(pid, None)
            if pid in self.finish_order:
                self.finish_order.remove(pid)

            if self.host_player_id == pid:
                self.host_player_id = self.player_order[0] if self.player_order else None

            if self.status == "finished" and self.player_order and all(
                p in self.returned_to_lobby for p in self.player_order
            ):
                self.ready_start_ids.clear()
                self._finish_return_to_lobby()
                return

            if self.status == "lobby":
                self.ready_start_ids.clear()
            elif self.status == "playing" and self.player_order:
                if self.phase == "racing" and all(
                    (self.race_progress.get(p) or {}).get("finished") for p in self.player_order
                ):
                    self._complete_current_round()
                    return
                if self.phase == "round_end" and all(
                    p in self.ready_next_ids for p in self.player_order
                ):
                    self._start_next_round()
                    return

            self.bump()

    def update_settings(self, new_settings: Dict[str, Any]) -> Dict[str, Any]:
        with self.lock:
            can_edit = self.status == "lobby" or (
                self.status == "finished" and self.host_player_id in self.returned_to_lobby
            )
            if not can_edit:
                return {"ok": False, "error": "Innstillinger kan bare endres før løpet starter."}

            subj_id = str(new_settings.get("subject", self.settings["subject"])).strip().upper()
            subj = quiz_load_subject(subj_id)
            if not subj or not load_subject_passages(subj_id):
                return {"ok": False, "error": f"Faget '{subj_id}' har ingen tekster enda."}

            if subj_id != self.settings["subject"]:
                self.settings["subject"] = subj_id
                self.settings["categories"] = [c["id"] for c in subj.get("categories", [])]

            if "categories" in new_settings and isinstance(new_settings["categories"], list):
                valid_ids = {c["id"] for c in subj.get("categories", [])}
                filtered = [cid for cid in new_settings["categories"] if cid in valid_ids]
                if filtered:
                    self.settings["categories"] = filtered

            if new_settings.get("length") in ("any", "short", "medium", "long"):
                self.settings["length"] = new_settings["length"]

            if new_settings.get("rounds") is not None:
                try:
                    r = int(new_settings["rounds"])
                    self.settings["rounds"] = max(1, min(10, r))
                except (TypeError, ValueError):
                    pass

            self.ready_start_ids.clear()
            self.bump()
            return {"ok": True, "settings": self.settings}

    def start_match(self) -> Dict[str, Any]:
        with self.lock:
            if not self.player_order:
                return {"ok": False, "error": "Minst én spiller må være i rommet."}

            rounds = int(self.settings.get("rounds", 3) or 3)
            passages = pick_passages(
                self.settings["subject"],
                categories=self.settings.get("categories"),
                length_filter=self.settings.get("length", "any"),
                count=rounds,
            )
            if not passages:
                return {"ok": False, "error": "Fant ingen tekster for valgte innstillinger."}

            for p in self.players.values():
                p["points"] = 0
                p["wins"] = 0
                p["racesDone"] = 0
                p["wpmSum"] = 0.0
                p["accSum"] = 0.0
                p["bestWpm"] = 0

            self.round_passages = passages
            self.total_rounds = len(passages)
            self.current_round = 0
            self.history = []
            self.ready_start_ids.clear()
            self.ready_next_ids.clear()
            self.returned_to_lobby.clear()
            self.status = "playing"
            self._start_next_round()
            return {"ok": True}

    def _active_passage(self) -> Optional[Dict[str, Any]]:
        if 1 <= self.current_round <= len(self.round_passages):
            return self.round_passages[self.current_round - 1]
        return None

    def _start_next_round(self) -> None:
        self.current_round += 1
        if self.current_round > self.total_rounds:
            self.status = "finished"
            self.phase = "finished"
            self.bump()
            return

        now = time.time()
        self.phase = "countdown"
        self.countdown_ends_at = now + COUNTDOWN_SECONDS
        self.race_started_at = self.countdown_ends_at
        self.finish_order = []
        self.ready_next_ids.clear()
        self.race_progress = {
            pid: {
                "charIndex": 0,
                "progressPct": 0.0,
                "wpm": 0,
                "accuracy": 100,
                "mistakes": 0,
                "finished": False,
                "finishRank": None,
                "finishTime": None,
                "roundPoints": 0,
            }
            for pid in self.player_order
        }
        self.bump()

    def _complete_current_round(self) -> None:
        passage = self._active_passage()
        if not passage or self.phase in ("round_end", "finished"):
            return

        # Award points to any unfinished players proportionally so everyone is ranked
        n = max(1, len(self.player_order))
        unfinished = [
            pid for pid in self.player_order
            if not (self.race_progress.get(pid) or {}).get("finished")
        ]
        unfinished.sort(
            key=lambda pid: (
                -(self.race_progress.get(pid) or {}).get("progressPct", 0.0),
                -(self.race_progress.get(pid) or {}).get("wpm", 0),
            )
        )

        # Record round results in history
        round_rows = []
        rank_counter = len(self.finish_order)
        for pid in unfinished:
            rank_counter += 1
            pr = self.race_progress.get(pid)
            if pr:
                pr["finishRank"] = rank_counter
                pr["roundPoints"] = int(round(pr.get("wpm", 0) * (pr.get("progressPct", 0.0) / 100.0)))
                pdata = self.players.get(pid)
                if pdata:
                    pdata["points"] += pr["roundPoints"]
                    pdata["racesDone"] += 1
                    pdata["wpmSum"] += pr.get("wpm", 0)
                    pdata["accSum"] += pr.get("accuracy", 100)
                    pdata["bestWpm"] = max(pdata["bestWpm"], int(pr.get("wpm", 0)))

        for pid in self.player_order:
            pdata = self.players.get(pid)
            pr = self.race_progress.get(pid) or {}
            if pdata:
                round_rows.append({
                    "playerId": pid,
                    "name": pdata["name"],
                    "color": pdata["color"],
                    "rank": pr.get("finishRank") or n,
                    "wpm": pr.get("wpm", 0),
                    "accuracy": pr.get("accuracy", 100),
                    "mistakes": pr.get("mistakes", 0),
                    "finishTime": pr.get("finishTime"),
                    "finished": bool(pr.get("finished")),
                    "roundPoints": pr.get("roundPoints", 0),
                })
        round_rows.sort(key=lambda r: (r["rank"], -r["wpm"]))

        self.history.append({
            "round": self.current_round,
            "category": passage["categoryName"],
            "source": passage["source"],
            "prompt": passage["prompt"],
            "text": passage["text"],
            "keyPoints": passage["keyPoints"],
            "results": round_rows,
        })

        if self.current_round >= self.total_rounds:
            self.status = "finished"
            self.phase = "finished"
        else:
            self.phase = "round_end"
            self.ready_next_ids.clear()
        self.bump()

    def tick(self) -> bool:
        now = time.time()
        if self.status != "playing":
            return False
        if self.phase == "countdown" and now >= self.countdown_ends_at:
            self.phase = "racing"
            self.race_started_at = now
            return True
        if self.phase == "racing" and self.race_started_at and (now - self.race_started_at) >= MAX_RACE_SECONDS:
            self._complete_current_round()
            return True
        return False

    def _finish_return_to_lobby(self) -> None:
        self.status = "lobby"
        self.phase = "lobby"
        self.round_passages = []
        self.current_round = 0
        self.race_progress = {}
        self.finish_order = []
        self.ready_next_ids.clear()
        self.returned_to_lobby.clear()
        self.ready_start_ids = {pid for pid in self.ready_start_ids if pid in self.players}
        for p in self.players.values():
            p["points"] = 0
            p["wins"] = 0
            p["racesDone"] = 0
            p["wpmSum"] = 0.0
            p["accSum"] = 0.0
            p["bestWpm"] = 0
        self.bump()

    def reset_to_lobby(self) -> None:
        with self.lock:
            self.ready_start_ids.clear()
            self._finish_return_to_lobby()

    def handle_action(
        self,
        player_id: str,
        host_token: str,
        action: str,
        payload: Dict[str, Any],
    ) -> Dict[str, Any]:
        with self.lock:
            self.tick()
            is_host = self.is_host_viewer(player_id=player_id, host_token=host_token)

            if action == "abort_to_lobby":
                if not is_host:
                    return {"ok": False, "error": "Kun verten kan avslutte løpet."}
                self.reset_to_lobby()
                return {"ok": True}

            if action == "return_to_lobby":
                if player_id not in self.players:
                    return {"ok": False, "error": "Ugyldig spiller."}
                if self.status == "finished":
                    self.returned_to_lobby.add(player_id)
                    if self.player_order and all(pid in self.returned_to_lobby for pid in self.player_order):
                        self._finish_return_to_lobby()
                    else:
                        self.bump()
                return {"ok": True}

            if action == "ready_start":
                if player_id not in self.players:
                    return {"ok": False, "error": "Ugyldig spiller."}
                in_lobby = self.status == "lobby" or (
                    self.status == "finished" and player_id in self.returned_to_lobby
                )
                if not in_lobby:
                    return {"ok": False, "error": "Kan bare markere klar i lobbyen."}
                if player_id in self.ready_start_ids:
                    self.ready_start_ids.discard(player_id)
                else:
                    self.ready_start_ids.add(player_id)

                all_in_lobby = self.status == "lobby" or (
                    self.status == "finished"
                    and all(pid in self.returned_to_lobby for pid in self.player_order)
                )
                if (
                    self.player_order
                    and all_in_lobby
                    and all(pid in self.ready_start_ids for pid in self.player_order)
                ):
                    return self.start_match()
                self.bump()
                return {"ok": True}

            if action == "progress":
                if self.status != "playing" or self.phase != "racing" or player_id not in self.players:
                    return {"ok": True}
                passage = self._active_passage()
                if not passage:
                    return {"ok": True}

                pr = self.race_progress.setdefault(player_id, {
                    "charIndex": 0, "progressPct": 0.0, "wpm": 0, "accuracy": 100,
                    "mistakes": 0, "finished": False, "finishRank": None, "finishTime": None, "roundPoints": 0,
                })
                if pr["finished"]:
                    return {"ok": True}

                total_chars = max(1, passage["charCount"])
                char_idx = max(0, min(total_chars, int(payload.get("charIndex", 0) or 0)))
                mistakes = max(0, int(payload.get("mistakes", 0) or 0))
                accuracy = max(0, min(100, int(round(float(payload.get("accuracy", 100) or 100)))))
                elapsed = max(0.5, time.time() - self.race_started_at)
                server_wpm = int(round((char_idx / 5.0) / (elapsed / 60.0)))
                # Clamp client/server WPM to sane values
                wpm = max(0, min(260, server_wpm))

                pr["charIndex"] = char_idx
                pr["progressPct"] = round((char_idx / total_chars) * 100.0, 1)
                pr["wpm"] = wpm
                pr["accuracy"] = accuracy
                pr["mistakes"] = mistakes

                if bool(payload.get("finished")) and char_idx >= total_chars:
                    pr["finished"] = True
                    pr["progressPct"] = 100.0
                    pr["finishTime"] = round(elapsed, 2)
                    if player_id not in self.finish_order:
                        self.finish_order.append(player_id)
                    rank = self.finish_order.index(player_id) + 1
                    pr["finishRank"] = rank

                    # Score formula: WPM * (accuracy / 100) + podium placement bonus
                    n_players = len(self.player_order)
                    place_bonus = max(0, (n_players - rank) * 15) if n_players > 1 else 0
                    pts = int(round(wpm * (accuracy / 100.0))) + place_bonus
                    pr["roundPoints"] = pts

                    pdata = self.players[player_id]
                    pdata["points"] += pts
                    pdata["racesDone"] += 1
                    pdata["wpmSum"] += wpm
                    pdata["accSum"] += accuracy
                    pdata["bestWpm"] = max(pdata["bestWpm"], wpm)
                    if rank == 1:
                        pdata["wins"] += 1

                    if all((self.race_progress.get(pid) or {}).get("finished") for pid in self.player_order):
                        self._complete_current_round()
                        return {"ok": True}

                self.bump()
                return {"ok": True}

            if action == "force_finish":
                if not is_host:
                    return {"ok": False, "error": "Kun verten kan avslutte runden tidlig."}
                if self.status == "playing" and self.phase == "racing":
                    self._complete_current_round()
                return {"ok": True}

            if action == "ready_next":
                if self.status != "playing" or self.phase != "round_end" or player_id not in self.players:
                    return {"ok": False, "error": "Kan bare markere klar mellom rundene."}
                if player_id in self.ready_next_ids:
                    self.ready_next_ids.discard(player_id)
                else:
                    self.ready_next_ids.add(player_id)
                if self.player_order and all(pid in self.ready_next_ids for pid in self.player_order):
                    self._start_next_round()
                    return {"ok": True}
                self.bump()
                return {"ok": True}

            return {"ok": False, "error": f"Ukjent handling: {action}"}

    def get_public_state(self, viewer_id: Optional[str] = None, host_token: Optional[str] = None) -> Dict[str, Any]:
        with self.lock:
            if self.tick():
                self.bump()

            is_host = self.is_host_viewer(player_id=viewer_id, host_token=host_token)
            effective_status = self.status
            if self.status == "finished" and viewer_id and viewer_id in self.returned_to_lobby:
                effective_status = "lobby"

            players_out = []
            for pid in self.player_order:
                p = self.players.get(pid)
                if not p:
                    continue
                races_done = max(1, p["racesDone"]) if p["racesDone"] else 0
                avg_wpm = int(round(p["wpmSum"] / races_done)) if races_done else 0
                avg_acc = int(round(p["accSum"] / races_done)) if races_done else 100
                pr = self.race_progress.get(pid) or {}
                players_out.append({
                    "id": p["id"],
                    "name": p["name"],
                    "color": p["color"],
                    "points": p["points"],
                    "wins": p["wins"],
                    "avgWpm": avg_wpm,
                    "avgAccuracy": avg_acc,
                    "bestWpm": p["bestWpm"],
                    "progressPct": pr.get("progressPct", 0.0),
                    "wpm": pr.get("wpm", 0),
                    "accuracy": pr.get("accuracy", 100),
                    "mistakes": pr.get("mistakes", 0),
                    "finished": bool(pr.get("finished", False)),
                    "finishRank": pr.get("finishRank"),
                    "finishTime": pr.get("finishTime"),
                    "roundPoints": pr.get("roundPoints", 0),
                })

            leaderboard = sorted(
                players_out,
                key=lambda x: (-x["points"], -x["avgWpm"], -x["bestWpm"], x["name"]),
            )

            subj = quiz_load_subject(self.settings["subject"])
            subject_info = {
                "id": subj["id"],
                "code": subj.get("code", subj["id"]),
                "name": subj.get("name", subj["id"]),
                "fullName": subj.get("fullName", subj["id"]),
            } if subj else None

            now = time.time()
            passage = self._active_passage() if self.status == "playing" else None
            countdown_left = max(0.0, round(self.countdown_ends_at - now, 2)) if self.phase == "countdown" else 0.0
            elapsed = max(0.0, round(now - self.race_started_at, 2)) if self.phase == "racing" else 0.0

            in_results_ids = (
                [pid for pid in self.player_order if pid not in self.returned_to_lobby]
                if self.status == "finished"
                else []
            )

            return {
                "ok": True,
                "roomCode": self.code,
                "isHost": is_host,
                "status": effective_status,
                "roomStatus": self.status,
                "phase": self.phase,
                "version": self.version,
                "settings": self.settings,
                "subjectInfo": subject_info,
                "players": players_out,
                "leaderboard": leaderboard,
                "me": next((p for p in players_out if p["id"] == viewer_id), None) if viewer_id else None,
                "readyStartIds": [pid for pid in self.player_order if pid in self.ready_start_ids],
                "myReadyStart": bool(viewer_id and viewer_id in self.ready_start_ids),
                "readyNextIds": [pid for pid in self.player_order if pid in self.ready_next_ids],
                "myReadyNext": bool(viewer_id and viewer_id in self.ready_next_ids),
                "inResultsIds": in_results_ids,
                "currentRound": self.current_round,
                "totalRounds": self.total_rounds,
                "countdownLeft": countdown_left,
                "elapsed": elapsed,
                "passage": passage,
                "history": self.history if (self.status == "finished" or self.phase == "round_end") else [],
                "serverTime": now,
            }


class SkriveraceAPI:
    @staticmethod
    def _clean_expired_rooms() -> None:
        global _last_cleanup_ts
        now = time.time()
        if now - _last_cleanup_ts < 60:
            return
        _last_cleanup_ts = now
        with _rooms_lock:
            expired = [code for code, r in _rooms.items() if now - r.last_active > 7200]
            for code in expired:
                del _rooms[code]

    @staticmethod
    def handle_get(path: str, query: Dict[str, Any]) -> Optional[Tuple[int, Any]]:
        SkriveraceAPI._clean_expired_rooms()

        if path == "/api/skriverace/subjects":
            return 200, {"ok": True, "subjects": list_subjects_for_race()}

        if path == "/api/skriverace/passage":
            subject = (query.get("subject", ["EXPHIL"])[0] or "EXPHIL").strip().upper()
            cats_raw = (query.get("categories", [""])[0] or "").strip()
            categories = [c.strip() for c in cats_raw.split(",") if c.strip()] if cats_raw else None
            length_filter = (query.get("length", ["any"])[0] or "any").strip().lower()
            exclude_raw = (query.get("exclude", [""])[0] or "").strip()
            exclude_ids = [e.strip() for e in exclude_raw.split(",") if e.strip()] if exclude_raw else None

            picked = pick_passages(
                subject,
                categories=categories,
                length_filter=length_filter,
                count=1,
                exclude_ids=exclude_ids,
            )
            if not picked:
                return 404, {"ok": False, "error": "Fant ingen tekster for dette faget."}
            return 200, {"ok": True, "passage": picked[0]}

        if path == "/api/skriverace/state":
            code = (query.get("room", [""])[0] or query.get("code", [""])[0] or "").strip().upper()
            pid = (query.get("player", [""])[0] or query.get("playerId", [""])[0] or "").strip()
            htoken = (query.get("hostToken", [""])[0] or "").strip()
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke eller er utløpt."}
            return 200, room.get_public_state(viewer_id=pid, host_token=htoken)

        return None

    @staticmethod
    def handle_post(path: str, body: Dict[str, Any]) -> Optional[Tuple[int, Any]]:
        SkriveraceAPI._clean_expired_rooms()

        if path == "/api/skriverace/create-host":
            settings = body.get("settings") or {}
            origin = str(body.get("origin") or "").strip().rstrip("/")
            host_name = (body.get("playerName") or "").strip() or "Vert"
            with _rooms_lock:
                code = _generate_room_code()
                room = RaceRoom(code=code)
                if settings:
                    res = room.update_settings(settings)
                    if not res.get("ok"):
                        return 400, res
                host_pdata = room.add_player(name=host_name)
                room.host_player_id = host_pdata["id"]
                _rooms[code] = room

            join_url = f"{origin}/skriverace/?join={code}" if origin else f"/skriverace/?join={code}"
            return 200, {
                "ok": True,
                "roomCode": code,
                "hostToken": room.host_token,
                "playerId": host_pdata["id"],
                "joinUrl": join_url,
                "state": room.get_public_state(viewer_id=host_pdata["id"], host_token=room.host_token),
            }

        if path == "/api/skriverace/join":
            code = (body.get("roomCode") or "").strip().upper()
            name = (body.get("playerName") or "").strip()
            existing_pid = (body.get("playerId") or "").strip() or None
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": f"Fant ikke rom med kode '{code}'."}
            if room.status != "lobby" and not (existing_pid and existing_pid in room.players):
                msg = (
                    "Venter på at alle spillerne går tilbake til lobbyen."
                    if room.status == "finished"
                    else "Løpet er allerede i gang."
                )
                return 400, {"ok": False, "error": msg}

            pdata = room.add_player(name=name, player_id=existing_pid)
            return 200, {
                "ok": True,
                "roomCode": room.code,
                "playerId": pdata["id"],
                "playerName": pdata["name"],
                "state": room.get_public_state(viewer_id=pdata["id"]),
            }

        if path == "/api/skriverace/kick":
            code = (body.get("roomCode") or "").strip().upper()
            htoken = (body.get("hostToken") or "").strip()
            pid = (body.get("playerId") or "").strip() or None
            target_pid = (body.get("targetPlayerId") or "").strip()
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            if not room.is_host_viewer(player_id=pid, host_token=htoken):
                return 403, {"ok": False, "error": "Kun verten kan fjerne spillere."}
            room.remove_player(target_pid)
            return 200, {"ok": True, "state": room.get_public_state(viewer_id=pid, host_token=htoken)}

        if path == "/api/skriverace/update-settings":
            code = (body.get("roomCode") or "").strip().upper()
            htoken = (body.get("hostToken") or "").strip()
            pid = (body.get("playerId") or "").strip() or None
            settings = body.get("settings") or {}
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            if not room.is_host_viewer(player_id=pid, host_token=htoken):
                return 403, {"ok": False, "error": "Kun verten kan endre innstillinger."}
            res = room.update_settings(settings)
            if not res.get("ok"):
                return 400, res
            return 200, {"ok": True, "state": room.get_public_state(viewer_id=pid, host_token=htoken)}

        if path == "/api/skriverace/action":
            code = (body.get("roomCode") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            htoken = (body.get("hostToken") or "").strip()
            action = (body.get("action") or "").strip()
            payload = body.get("payload") or {}
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            res = room.handle_action(pid, htoken, action, payload)
            if not res.get("ok"):
                return 400, res
            return 200, {"ok": True, "state": room.get_public_state(viewer_id=pid, host_token=htoken)}

        if path == "/api/skriverace/leave":
            code = (body.get("roomCode") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            with _rooms_lock:
                room = _rooms.get(code)
                if room and pid:
                    room.remove_player(pid)
                    if not room.player_order:
                        _rooms.pop(code, None)
            return 200, {"ok": True}

        return None

