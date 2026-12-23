"""
Bezzerwizzer gamemode for Quizshow.
Uses the exact same shared category library (`games/quizshow/categories.py`) as Jeopardy.
Each round, players rank 4 categories from 1 to 4 points, optionally swap categories
with ZWAP tiles, then answer questions while opponents can play BZW steal tiles.
"""

from __future__ import annotations

import random
from typing import Any, Dict, List, Optional, Set, Tuple

from games.quizshow.categories import (
    check_answer,
    get_category,
    list_categories,
    pick_question,
)
from games.quizshow.modes.base import BaseQuizMode

SLOT_POINTS = [1, 2, 3, 4]


class BezzerwizzerMode(BaseQuizMode):
    mode_id = "bezzerwizzer"
    name = "Bezzerwizzer"
    tagline = "Brettspill, ZWAP og BZW-stjel"
    description = "Ranger 4 kategorier fra 1 til 4 poeng, rykk fremover på spillbrettet og vær førstemann i mål!"
    min_players = 1
    recommended_players = "2–8"
    max_players = 12
    accent_color = "#f59e0b"
    icon = "layers"

    def __init__(self) -> None:
        self.players: List[Dict[str, Any]] = []
        self.player_map: Dict[str, Dict[str, Any]] = {}
        self.scores: Dict[str, int] = {}
        self.stats: Dict[str, Dict[str, int]] = {}
        self.settings: Dict[str, Any] = self.default_settings()
        self.used_ids: Set[str] = set()
        self.selected_categories: List[str] = []

        self.round_num: int = 1
        self.goal_spaces: int = 20
        self.phase: str = "round_order"
        # round_order | zwap_phase | zwap_banner | question | judging | bzw_steal | turn_reveal | finished

        # Per player round state: { playerId: [ {id, name, shortName, color, icon, status}, ... x4 ] }
        self.player_tracks: Dict[str, List[Dict[str, Any]]] = {}
        self.locked_order_ids: Set[str] = set()
        self.zwap_left: Dict[str, int] = {}
        self.bzw_left: Dict[str, int] = {}

        # ZWAP phase ordering
        self.zwap_queue: List[str] = []
        self.zwap_idx: int = 0
        self.last_zwap_info: Optional[Dict[str, Any]] = None

        # Turn progression across slot 0..3 and player turn order
        self.turn_order: List[str] = []
        self.slot_idx: int = 0
        self.player_turn_idx: int = 0
        self.current_question: Optional[Dict[str, Any]] = None
        self.active_player_id: Optional[str] = None
        self.active_submission: str = ""
        self.active_correct: Optional[bool] = None
        self.active_delta: int = 0
        self.bzw_players: List[str] = []
        self.bzw_answers: Dict[str, str] = {}
        self.pending_judging: Optional[Dict[str, Any]] = None
        self.last_reveal: Optional[Dict[str, Any]] = None

        self.phase_ends_at: float = 0.0
        self.phase_duration: float = 0.0
        self.toast: Optional[str] = None
        self.toast_seq: int = 0
        self.sound_event: Optional[Dict[str, Any]] = None
        self.sound_seq: int = 0

    @classmethod
    def default_settings(cls) -> Dict[str, Any]:
        return {
            "difficulty": "mixed",
            "goalSpaces": 20,
            "answerMode": "choice",
            "tactics": True,
            "answerSeconds": 25,
        }

    @classmethod
    def settings_schema(cls) -> List[Dict[str, Any]]:
        return [
            {
                "key": "difficulty",
                "label": "Vanskelighetsgrad",
                "type": "select",
                "options": [
                    {"value": "easy", "label": "Lett"},
                    {"value": "medium", "label": "Middels"},
                    {"value": "hard", "label": "Vanskelig"},
                    {"value": "mixed", "label": "Blandet"},
                ],
            },
            {
                "key": "goalSpaces",
                "label": "Banelengde (førstemann i mål)",
                "type": "select",
                "options": [
                    {"value": 12, "label": "12 felt (Kort)"},
                    {"value": 20, "label": "20 felt (Klassisk)"},
                    {"value": 30, "label": "30 felt (Lang)"},
                ],
            },
            {
                "key": "answerMode",
                "label": "Svartype",
                "type": "select",
                "options": [
                    {"value": "choice", "label": "Flervalg (4 knapper)"},
                    {"value": "text", "label": "Fritekst (med fasitkontroll)"},
                ],
            },
            {
                "key": "answerSeconds",
                "label": "Svartid",
                "type": "select",
                "options": [
                    {"value": 20, "label": "20 sek"},
                    {"value": 25, "label": "25 sek"},
                    {"value": 30, "label": "30 sek"},
                ],
            },
            {
                "key": "tactics",
                "label": "ZWAP & BZW taktikkbrikker",
                "type": "toggle",
            },
        ]

    @classmethod
    def sanitize_settings(cls, raw: Optional[Dict[str, Any]]) -> Dict[str, Any]:
        s = cls.default_settings()
        if not isinstance(raw, dict):
            return s
        if raw.get("difficulty") in ("easy", "medium", "hard", "mixed"):
            s["difficulty"] = raw["difficulty"]
        if raw.get("goalSpaces") in (12, 20, 30, "12", "20", "30"):
            s["goalSpaces"] = int(raw["goalSpaces"])
        if raw.get("answerMode") in ("choice", "text"):
            s["answerMode"] = raw["answerMode"]
        if raw.get("answerSeconds") in (20, 25, 30, "20", "25", "30"):
            s["answerSeconds"] = int(raw["answerSeconds"])
        if "tactics" in raw:
            s["tactics"] = bool(raw["tactics"])
        return s

    def _emit_sound(self, kind: str) -> None:
        self.sound_seq += 1
        self.sound_event = {"seq": self.sound_seq, "kind": kind}

    def _emit_toast(self, msg: str) -> None:
        self.toast_seq += 1
        self.toast = msg

    def _set_timer(self, now: float, seconds: float) -> None:
        self.phase_duration = float(seconds)
        self.phase_ends_at = now + float(seconds)

    def _cat_pool(self) -> List[str]:
        all_ids = [c["id"] for c in list_categories()]
        valid = [cid for cid in self.selected_categories if get_category(cid)]
        if len(valid) >= 4:
            return valid
        rest = [cid for cid in all_ids if cid not in valid]
        random.shuffle(rest)
        return valid + rest[: max(0, 4 - len(valid))]

    def _deal_round(self, now: float) -> None:
        pool = self._cat_pool()
        self.player_tracks = {}
        self.locked_order_ids = set()
        self.last_zwap_info = None
        self.last_reveal = None
        self.pending_judging = None

        # Deal 4 distinct categories per player from the shared category pool
        bag: List[str] = []
        for p in self.players:
            pid = p["id"]
            chosen: List[str] = []
            while len(chosen) < 4:
                if not bag:
                    bag = list(pool)
                    random.shuffle(bag)
                candidate = bag.pop()
                if candidate not in chosen:
                    chosen.append(candidate)
                elif len(pool) <= len(chosen):
                    chosen.append(candidate)
            self.player_tracks[pid] = [
                {
                    "id": cat["id"],
                    "name": cat["name"],
                    "shortName": cat["shortName"],
                    "color": cat["color"],
                    "icon": cat["icon"],
                    "status": "pending",  # pending | active | correct | wrong
                    "swapped": False,
                }
                for cid in chosen
                for cat in [get_category(cid)]
                if cat is not None
            ]
            self.zwap_left[pid] = 1 if (self.settings["tactics"] and len(self.players) >= 2) else 0
            self.bzw_left[pid] = 2 if (self.settings["tactics"] and len(self.players) >= 2) else 0

        self.slot_idx = 0
        self.player_turn_idx = 0
        self.turn_order = sorted(
            [p["id"] for p in self.players],
            key=lambda pid: (self.scores.get(pid, 0), random.random()),
        )
        self.zwap_queue = list(self.turn_order)
        self.zwap_idx = 0
        self.phase = "round_order"
        self._set_timer(now, 35.0)
        self._emit_sound("start")
        self._emit_toast(f"Runde {self.round_num}: Ranger kategoriene dine (Mål: {self.goal_spaces} felt)!")

    def _board_position(self, player_id: str) -> int:
        return min(self.goal_spaces, max(0, int(self.scores.get(player_id, 0))))

    def _goal_winners(self) -> List[str]:
        return [p["name"] for p in self.players if self.scores.get(p["id"], 0) >= self.goal_spaces]

    def start(
        self,
        players: List[Dict[str, Any]],
        selected_categories: List[str],
        settings: Dict[str, Any],
        used_ids: Set[str],
        now: float,
    ) -> None:
        self.settings = self.sanitize_settings(settings)
        self.players = [dict(p) for p in players]
        self.player_map = {p["id"]: p for p in self.players}
        self.scores = {p["id"]: 0 for p in self.players}
        self.stats = {p["id"]: {"correct": 0, "wrong": 0, "steals": 0, "zwaps": 0} for p in self.players}
        self.used_ids = used_ids
        self.selected_categories = list(selected_categories)
        self.round_num = 1
        self.goal_spaces = int(self.settings["goalSpaces"])
        self._deal_round(now)

    def _enter_zwap_or_questions(self, now: float) -> None:
        if self.settings["tactics"] and len(self.players) >= 2:
            self.zwap_idx = 0
            self.phase = "zwap_phase"
            self._set_timer(now, 18.0)
            self._emit_sound("buzzer_open")
            active_name = self.player_map.get(self.zwap_queue[0], {}).get("name", "Spiller")
            self._emit_toast(f"ZWAP-runde! {active_name} velger først.")
        else:
            self._start_turn(now)

    def _advance_zwap(self, now: float) -> None:
        self.zwap_idx += 1
        if self.zwap_idx >= len(self.zwap_queue):
            self._start_turn(now)
        else:
            self.phase = "zwap_phase"
            self._set_timer(now, 18.0)

    def _start_turn(self, now: float) -> None:
        if self._goal_winners():
            self.phase = "finished"
            self._set_timer(now, 0.0)
            self._emit_sound("finish")
            return
        if self.slot_idx >= 4:
            self.round_num += 1
            self._deal_round(now)
            return

        pid = self.turn_order[self.player_turn_idx]
        self.active_player_id = pid
        track = self.player_tracks.get(pid, [])
        if self.slot_idx >= len(track):
            self._advance_turn(now)
            return
        cat_slot = track[self.slot_idx]
        cat_slot["status"] = "active"
        diff_mode = self.settings.get("difficulty", "mixed")
        if diff_mode == "mixed":
            if self.slot_idx == 0:
                pref_tier, pref_diff = "easy", random.choice([2, 3, 4])
            elif self.slot_idx == 1:
                pref_tier, pref_diff = random.choice(["easy", "medium"]), random.choice([2, 3])
            elif self.slot_idx == 2:
                pref_tier, pref_diff = "medium", random.choice([3, 4, 5])
            else:
                pref_tier, pref_diff = "hard", random.choice([2, 3, 4, 5])
        else:
            pref_tier = diff_mode
            pref_diff = min(5, self.slot_idx + 1 + (1 if random.random() < 0.35 else 0))
        q = pick_question(
            cat_slot["id"],
            self.used_ids,
            preferred_difficulty=pref_diff,
            difficulty_mode=diff_mode,
            preferred_tier=pref_tier,
        )
        if q:
            self.used_ids.add(q["id"])
        self.current_question = q
        self.active_submission = ""
        self.active_correct = None
        self.active_delta = 0
        self.bzw_players = []
        self.bzw_answers = {}
        self.pending_judging = None
        self.last_reveal = None
        self.phase = "question"
        self._set_timer(now, float(self.settings["answerSeconds"]))
        self._emit_sound("tile_open")

    def _advance_turn(self, now: float) -> None:
        if self._goal_winners():
            self.phase = "finished"
            self._set_timer(now, 0.0)
            self._emit_sound("finish")
            return
        self.player_turn_idx += 1
        if self.player_turn_idx >= len(self.turn_order):
            self.player_turn_idx = 0
            self.slot_idx += 1
        self._start_turn(now)

    def _consume_bzw_tiles(self) -> None:
        for bid in self.bzw_players:
            if self.bzw_left.get(bid, 0) > 0:
                self.bzw_left[bid] -= 1

    def _resolve_active_verdict(
        self,
        submitted: str,
        correct: bool,
        match_type: str,
        now: float,
    ) -> None:
        pid = self.active_player_id
        if not pid or not self.current_question:
            self._advance_turn(now)
            return
        pts = SLOT_POINTS[self.slot_idx]
        track = self.player_tracks.get(pid, [])
        self.active_submission = submitted
        self.active_correct = correct
        self.pending_judging = None

        if correct:
            self.active_delta = pts
            self.scores[pid] = self.scores.get(pid, 0) + pts
            self.stats[pid]["correct"] += 1
            if self.slot_idx < len(track):
                track[self.slot_idx]["status"] = "correct"
            self._consume_bzw_tiles()
            winners = self._goal_winners()
            self.last_reveal = {
                "activePlayerId": pid,
                "activePlayerName": self.player_map[pid]["name"],
                "slotPoints": pts,
                "categoryName": self.current_question["categoryName"],
                "categoryColor": self.current_question["categoryColor"],
                "question": self.current_question["question"],
                "answer": self.current_question["answer"],
                "fact": self.current_question["fact"],
                "submitted": submitted,
                "correct": True,
                "matchType": match_type,
                "delta": pts,
                "reachedGoal": bool(winners),
                "goalWinners": winners,
                "bzwResults": [
                    {
                        "playerId": bid,
                        "playerName": self.player_map.get(bid, {}).get("name", "Spiller"),
                        "submitted": "",
                        "correct": False,
                        "delta": 0,
                        "blocked": True,
                    }
                    for bid in self.bzw_players
                ],
                "canOverride": self.settings["answerMode"] == "text",
            }
            self.phase = "turn_reveal"
            self._set_timer(now, 7.5 if winners else 6.5)
            self._emit_sound("finish" if winners else "correct")
            if winners:
                self._emit_toast(f"MÅL! {', '.join(winners)} nådde målstreken!")
        else:
            self.active_delta = 0
            self.stats[pid]["wrong"] += 1
            if self.slot_idx < len(track):
                track[self.slot_idx]["status"] = "wrong"
            if self.bzw_players:
                self._consume_bzw_tiles()
                self.phase = "bzw_steal"
                self.bzw_answers = {}
                self._set_timer(now, 15.0)
                self._emit_sound("bzw")
                self._emit_toast("Feil svar! BZW-sjanse for å stjele +2 poeng!")
            else:
                self.last_reveal = {
                    "activePlayerId": pid,
                    "activePlayerName": self.player_map[pid]["name"],
                    "slotPoints": pts,
                    "categoryName": self.current_question["categoryName"],
                    "categoryColor": self.current_question["categoryColor"],
                    "question": self.current_question["question"],
                    "answer": self.current_question["answer"],
                    "fact": self.current_question["fact"],
                    "submitted": submitted,
                    "correct": False,
                    "matchType": match_type,
                    "delta": 0,
                    "reachedGoal": False,
                    "goalWinners": [],
                    "bzwResults": [],
                    "canOverride": self.settings["answerMode"] == "text",
                }
                self.phase = "turn_reveal"
                self._set_timer(now, 6.5)
                self._emit_sound("wrong")

    def _finish_bzw_steal(self, now: float) -> None:
        pid = self.active_player_id or ""
        pts = SLOT_POINTS[self.slot_idx]
        q = self.current_question
        bzw_results = []
        any_steal = False
        for bid in self.bzw_players:
            sub = self.bzw_answers.get(bid, "")
            check = check_answer(q, sub) if (q and sub) else {"correct": False}
            ok = bool(check["correct"])
            delta = 2 if ok else 0
            if ok:
                any_steal = True
                self.scores[bid] = self.scores.get(bid, 0) + delta
                self.stats[bid]["steals"] += 1
                self.stats[bid]["correct"] += 1
            bzw_results.append({
                "playerId": bid,
                "playerName": self.player_map.get(bid, {}).get("name", "Spiller"),
                "submitted": sub,
                "correct": ok,
                "delta": delta,
                "blocked": False,
                "origCorrect": ok,
                "origDelta": delta,
                "origBlocked": False,
            })

        winners = self._goal_winners()
        self.last_reveal = {
            "activePlayerId": pid,
            "activePlayerName": self.player_map.get(pid, {}).get("name", "Spiller"),
            "slotPoints": pts,
            "categoryName": q["categoryName"] if q else "",
            "categoryColor": q["categoryColor"] if q else "#f59e0b",
            "question": q["question"] if q else "",
            "answer": q["answer"] if q else "",
            "fact": q["fact"] if q else "",
            "submitted": self.active_submission,
            "correct": False,
            "matchType": "wrong",
            "delta": 0,
            "reachedGoal": bool(winners),
            "goalWinners": winners,
            "bzwResults": bzw_results,
            "canOverride": self.settings["answerMode"] == "text",
        }
        self.phase = "turn_reveal"
        self._set_timer(now, 7.5)
        self._emit_sound("finish" if winners else ("correct" if any_steal else "wrong"))
        if winners:
            self._emit_toast(f"MÅL! {', '.join(winners)} nådde målstreken!")

    def tick(self, now: float) -> bool:
        if self.phase == "finished":
            return False
        if self.phase_ends_at <= 0 or now < self.phase_ends_at:
            return False

        if self.phase == "round_order":
            for p in self.players:
                self.locked_order_ids.add(p["id"])
            self._enter_zwap_or_questions(now)
            return True

        if self.phase == "zwap_phase":
            self._advance_zwap(now)
            return True

        if self.phase == "zwap_banner":
            self._advance_zwap(now)
            return True

        if self.phase == "question":
            self._resolve_active_verdict("(tiden gikk ut)", False, "timeout", now)
            return True

        if self.phase == "judging":
            pj = self.pending_judging
            if pj:
                self._resolve_active_verdict(pj["submitted"], False, "rejected", now)
                return True
            self._advance_turn(now)
            return True

        if self.phase == "bzw_steal":
            self._finish_bzw_steal(now)
            return True

        if self.phase == "turn_reveal":
            self._advance_turn(now)
            return True

        return False

    def handle_player_action(
        self,
        player_id: str,
        action: str,
        payload: Dict[str, Any],
        now: float,
    ) -> Tuple[bool, Optional[str]]:
        if player_id not in self.player_map:
            return False, "Ukjent spiller."

        if action == "submit_order":
            if self.phase != "round_order":
                return False, "Kan ikke endre rekkefølge nå."
            if player_id in self.locked_order_ids:
                return False, "Rekkefølgen er allerede låst."
            order = payload.get("order") or []
            track = self.player_tracks.get(player_id, [])
            if isinstance(order, list) and len(order) == len(track):
                # Allow ordering by indices [0,1,2,3] or category IDs
                if all(isinstance(i, int) for i in order) and sorted(order) == list(range(len(track))):
                    self.player_tracks[player_id] = [track[i] for i in order]
                elif all(isinstance(x, str) for x in order):
                    rebuilt = []
                    remaining = list(track)
                    for cid in order:
                        found = next((i for i, t in enumerate(remaining) if t["id"] == cid), None)
                        if found is not None:
                            rebuilt.append(remaining.pop(found))
                    if len(rebuilt) == len(track):
                        self.player_tracks[player_id] = rebuilt
            self.locked_order_ids.add(player_id)
            if len(self.locked_order_ids) >= len(self.players):
                self._enter_zwap_or_questions(now)
            return True, None

        if action == "submit_zwap":
            if self.phase != "zwap_phase":
                return False, "Ikke ZWAP-fase nå."
            current_pid = self.zwap_queue[self.zwap_idx]
            if player_id != current_pid:
                return False, "Det er ikke din ZWAP-tur."
            if self.zwap_left.get(player_id, 0) <= 0:
                return False, "Du har ingen ZWAP-brikker igjen."
            my_slot = payload.get("mySlot")
            target_id = str(payload.get("targetPlayerId") or "")
            target_slot = payload.get("targetSlot")
            if target_id == player_id or target_id not in self.player_tracks:
                return False, "Velg en motstander å bytte med."
            try:
                my_idx = int(my_slot)
                t_idx = int(target_slot)
            except (TypeError, ValueError):
                return False, "Ugyldig kategori-plass."
            my_track = self.player_tracks[player_id]
            t_track = self.player_tracks[target_id]
            if not (0 <= my_idx < len(my_track) and 0 <= t_idx < len(t_track)):
                return False, "Ugyldig kategori-plass."
            my_cat = my_track[my_idx]
            t_cat = t_track[t_idx]
            if my_cat["id"] == t_cat["id"]:
                return False, "Dere har allerede samme kategori på den plassen!"
            my_track[my_idx], t_track[t_idx] = t_cat, my_cat
            my_track[my_idx]["swapped"] = True
            t_track[t_idx]["swapped"] = True
            self.zwap_left[player_id] -= 1
            self.stats[player_id]["zwaps"] += 1
            self.last_zwap_info = {
                "fromPlayerId": player_id,
                "fromPlayerName": self.player_map[player_id]["name"],
                "fromSlot": my_idx + 1,
                "gaveCategory": my_cat["name"],
                "targetPlayerId": target_id,
                "targetPlayerName": self.player_map[target_id]["name"],
                "targetSlot": t_idx + 1,
                "receivedCategory": t_cat["name"],
            }
            self.phase = "zwap_banner"
            self._set_timer(now, 3.0)
            self._emit_sound("zwap")
            self._emit_toast(
                f"{self.player_map[player_id]['name']} ZWAP-et {my_cat['shortName']} mot {self.player_map[target_id]['name']} sin {t_cat['shortName']}!"
            )
            return True, None

        if action == "skip_zwap":
            if self.phase != "zwap_phase":
                return False, "Ikke ZWAP-fase nå."
            if player_id != self.zwap_queue[self.zwap_idx]:
                return False, "Det er ikke din ZWAP-tur."
            self._advance_zwap(now)
            return True, None

        if action == "play_bzw":
            if self.phase != "question":
                return False, "Kan bare spille BZW mens spørsmålet pågår."
            if player_id == self.active_player_id:
                return False, "Du kan ikke spille BZW på ditt eget spørsmål."
            if self.bzw_left.get(player_id, 0) <= 0:
                return False, "Du har ingen BZW-brikker igjen denne runden."
            if player_id in self.bzw_players:
                return False, "Du har allerede lagt inn BZW."
            self.bzw_players.append(player_id)
            self._emit_sound("bzw")
            self._emit_toast(f"{self.player_map[player_id]['name']} spilte en BZW-brikke!")
            return True, None

        if action == "submit_answer":
            text = str(payload.get("answer") or "").strip()
            if self.phase == "question":
                if player_id != self.active_player_id:
                    return False, "Det er ikke din tur til å svare."
                check = check_answer(self.current_question or {}, text)
                if check["correct"]:
                    self._resolve_active_verdict(text, True, check["matchType"], now)
                elif self.settings["answerMode"] == "text" and text:
                    self.pending_judging = {
                        "playerId": player_id,
                        "playerName": self.player_map[player_id]["name"],
                        "submitted": text,
                        "expected": (self.current_question or {}).get("answer", ""),
                        "hideExpected": bool(self.bzw_players),
                        "similarity": check["similarity"],
                    }
                    self.phase = "judging"
                    self._set_timer(now, 6.0)
                    self._emit_sound("judge")
                else:
                    self._resolve_active_verdict(text, False, check["matchType"], now)
                return True, None

            if self.phase == "bzw_steal":
                if player_id not in self.bzw_players:
                    return False, "Du har ikke spilt BZW på denne runden."
                if player_id in self.bzw_answers:
                    return False, "Du har allerede sendt svar."
                self.bzw_answers[player_id] = text
                if len(self.bzw_answers) >= len(self.bzw_players):
                    self._finish_bzw_steal(now)
                return True, None

            return False, "Ikke svarfase nå."

        return False, "Ukjent handling."

    def handle_host_action(
        self,
        action: str,
        payload: Dict[str, Any],
        now: float,
    ) -> Tuple[bool, Optional[str]]:
        if action == "judge":
            if self.phase != "judging" or not self.pending_judging:
                return False, "Ingenting å vurdere."
            approve = bool(payload.get("approve"))
            pj = self.pending_judging
            self._resolve_active_verdict(
                pj["submitted"],
                approve,
                "host_approved" if approve else "host_rejected",
                now,
            )
            return True, None

        if action == "override_reveal":
            if self.phase != "turn_reveal" or not self.last_reveal:
                return False, "Kan ikke overstyre nå."
            pid = self.last_reveal.get("activePlayerId")
            if not pid or pid not in self.scores:
                return False, "Ingen spiller å overstyre."
            pts = int(self.last_reveal["slotPoints"])
            if self.last_reveal["correct"]:
                self.scores[pid] -= pts
                self.stats[pid]["correct"] = max(0, self.stats[pid]["correct"] - 1)
                self.stats[pid]["wrong"] += 1
                self.last_reveal["correct"] = False
                self.last_reveal["delta"] = 0
                # Restore any BZW steal points that were revoked when this turn was flipped to correct
                for bres in self.last_reveal.get("bzwResults") or []:
                    orig_delta = int(bres.get("origDelta", 0))
                    if bres.get("origCorrect") and orig_delta > 0 and not bres.get("correct"):
                        bid = bres["playerId"]
                        self.scores[bid] = self.scores.get(bid, 0) + orig_delta
                        if bid in self.stats:
                            self.stats[bid]["steals"] = self.stats[bid].get("steals", 0) + 1
                            self.stats[bid]["correct"] = self.stats[bid].get("correct", 0) + 1
                        bres["correct"] = True
                        bres["delta"] = orig_delta
                        bres["blocked"] = bool(bres.get("origBlocked", False))
                    elif "origBlocked" in bres:
                        bres["blocked"] = bool(bres.get("origBlocked", False))
                if self.slot_idx < len(self.player_tracks.get(pid, [])):
                    self.player_tracks[pid][self.slot_idx]["status"] = "wrong"
                self._emit_sound("wrong")
            else:
                self.scores[pid] += pts
                self.stats[pid]["wrong"] = max(0, self.stats[pid]["wrong"] - 1)
                self.stats[pid]["correct"] += 1
                self.last_reveal["correct"] = True
                self.last_reveal["delta"] = pts
                # Revoke any BZW steal points granted on this turn since active player was actually right
                for bres in self.last_reveal.get("bzwResults") or []:
                    if bres.get("correct") and bres.get("delta", 0) > 0:
                        bid = bres["playerId"]
                        self.scores[bid] = self.scores.get(bid, 0) - int(bres["delta"])
                        if bid in self.stats:
                            self.stats[bid]["steals"] = max(0, self.stats[bid]["steals"] - 1)
                            self.stats[bid]["correct"] = max(0, self.stats[bid]["correct"] - 1)
                    bres["correct"] = False
                    bres["delta"] = 0
                    bres["blocked"] = True
                if self.slot_idx < len(self.player_tracks.get(pid, [])):
                    self.player_tracks[pid][self.slot_idx]["status"] = "correct"
                self._emit_sound("correct")
            winners = self._goal_winners()
            self.last_reveal["reachedGoal"] = bool(winners)
            self.last_reveal["goalWinners"] = winners
            self._set_timer(now, 6.0)
            return True, None

        if action == "next":
            if self.phase == "turn_reveal":
                self._advance_turn(now)
                return True, None
            if self.phase == "zwap_phase":
                self._advance_zwap(now)
                return True, None
            if self.phase == "zwap_banner":
                self._advance_zwap(now)
                return True, None
            if self.phase == "round_order":
                for p in self.players:
                    self.locked_order_ids.add(p["id"])
                self._enter_zwap_or_questions(now)
                return True, None
            return False, "Kan ikke gå videre nå."

        return False, "Ukjent host-handling."

    def _leaderboard(self) -> List[Dict[str, Any]]:
        rows = []
        for p in self.players:
            pid = p["id"]
            st = self.stats.get(pid, {})
            rows.append({
                "id": pid,
                "name": p["name"],
                "color": p["color"],
                "avatar": p.get("avatar"),
                "score": self.scores.get(pid, 0),
                "position": self._board_position(pid),
                "correct": st.get("correct", 0),
                "wrong": st.get("wrong", 0),
                "steals": st.get("steals", 0),
                "zwaps": st.get("zwaps", 0),
            })
        rows.sort(key=lambda r: (r["score"], r["correct"]), reverse=True)
        return rows

    def _serialize_tracks(self, hide_unrevealed_for_order: bool = False) -> List[Dict[str, Any]]:
        out = []
        for p in self.players:
            pid = p["id"]
            track = self.player_tracks.get(pid, [])
            out.append({
                "playerId": pid,
                "name": p["name"],
                "color": p["color"],
                "avatar": p.get("avatar"),
                "score": self.scores.get(pid, 0),
                "position": self._board_position(pid),
                "locked": pid in self.locked_order_ids,
                "zwapLeft": self.zwap_left.get(pid, 0),
                "bzwLeft": self.bzw_left.get(pid, 0),
                "slots": [
                    {
                        "slot": idx + 1,
                        "points": SLOT_POINTS[idx],
                        "id": None if hide_unrevealed_for_order else s["id"],
                        "name": "Skjult" if hide_unrevealed_for_order else s["name"],
                        "shortName": "?" if hide_unrevealed_for_order else s["shortName"],
                        "color": "#334155" if hide_unrevealed_for_order else s["color"],
                        "icon": "lock" if hide_unrevealed_for_order else s["icon"],
                        "status": s["status"],
                        "swapped": s["swapped"],
                    }
                    for idx, s in enumerate(track)
                ],
            })
        return out

    def serialize_host(self, now: float) -> Dict[str, Any]:
        zwap_player_id = self.zwap_queue[self.zwap_idx] if (self.phase == "zwap_phase" and self.zwap_idx < len(self.zwap_queue)) else None
        q = self.current_question
        active_q = None
        if q and self.phase in ("question", "judging", "bzw_steal"):
            active_q = {
                "categoryId": q["categoryId"],
                "categoryName": q["categoryName"],
                "categoryColor": q["categoryColor"],
                "points": SLOT_POINTS[self.slot_idx],
                "tier": q.get("tier"),
                "question": q["question"],
                "choices": q["choices"] if (self.settings["answerMode"] == "choice" and self.phase in ("question", "bzw_steal")) else [],
            }

        pending_judging_pub = None
        if self.phase == "judging" and self.pending_judging:
            pending_judging_pub = dict(self.pending_judging)
            if pending_judging_pub.get("hideExpected"):
                pending_judging_pub["expected"] = None

        return {
            "modeId": self.mode_id,
            "phase": self.phase,
            "settings": self.settings,
            "roundNum": self.round_num,
            "goalSpaces": self.goal_spaces,
            "positions": {pid: self._board_position(pid) for pid in self.scores},
            "slotPoints": SLOT_POINTS[self.slot_idx] if self.slot_idx < 4 else 4,
            "tracks": self._serialize_tracks(hide_unrevealed_for_order=(self.phase == "round_order")),
            "lockedOrderIds": list(self.locked_order_ids),
            "zwapPlayerId": zwap_player_id,
            "zwapPlayerName": self.player_map.get(zwap_player_id or "", {}).get("name"),
            "zwapPlayerAvatar": self.player_map.get(zwap_player_id or "", {}).get("avatar"),
            "lastZwap": self.last_zwap_info if self.phase == "zwap_banner" else None,
            "activePlayerId": self.active_player_id,
            "activePlayerName": self.player_map.get(self.active_player_id or "", {}).get("name"),
            "activePlayerAvatar": self.player_map.get(self.active_player_id or "", {}).get("avatar"),
            "activeQuestion": active_q,
            "activeWrongAnswer": self.active_submission if self.phase == "bzw_steal" else None,
            "bzwPlayers": [
                {"id": bid, "name": self.player_map.get(bid, {}).get("name", "Spiller"), "answered": bid in self.bzw_answers}
                for bid in self.bzw_players
            ],
            "pendingJudging": pending_judging_pub,
            "reveal": self.last_reveal if self.phase == "turn_reveal" else None,
            "timeLeft": max(0.0, round(self.phase_ends_at - now, 2)) if self.phase_ends_at > 0 else 0.0,
            "phaseDuration": self.phase_duration,
            "scores": dict(self.scores),
            "leaderboard": self._leaderboard(),
            "toast": self.toast,
            "toastSeq": self.toast_seq,
            "soundEvent": self.sound_event,
        }

    def serialize_player(self, player_id: str, now: float) -> Dict[str, Any]:
        zwap_player_id = self.zwap_queue[self.zwap_idx] if (self.phase == "zwap_phase" and self.zwap_idx < len(self.zwap_queue)) else None
        q = self.current_question
        is_active = self.active_player_id == player_id
        in_bzw = player_id in self.bzw_players
        show_choices = False
        if q and self.settings["answerMode"] == "choice":
            if self.phase == "question" and is_active:
                show_choices = True
            elif self.phase == "bzw_steal" and in_bzw and player_id not in self.bzw_answers:
                show_choices = True

        my_track = [
            {
                "slot": idx + 1,
                "points": SLOT_POINTS[idx],
                "id": s["id"],
                "name": s["name"],
                "shortName": s["shortName"],
                "color": s["color"],
                "icon": s["icon"],
                "status": s["status"],
                "swapped": s["swapped"],
            }
            for idx, s in enumerate(self.player_tracks.get(player_id, []))
        ]

        opponents_tracks = []
        if self.phase == "zwap_phase" and zwap_player_id == player_id:
            for p in self.players:
                if p["id"] == player_id:
                    continue
                opponents_tracks.append({
                    "playerId": p["id"],
                    "name": p["name"],
                    "color": p["color"],
                    "slots": [
                        {
                            "slot": idx + 1,
                            "points": SLOT_POINTS[idx],
                            "id": s["id"],
                            "name": s["name"],
                            "shortName": s["shortName"],
                            "color": s["color"],
                        }
                        for idx, s in enumerate(self.player_tracks.get(p["id"], []))
                    ],
                })

        my_bzw_res = None
        if self.phase == "turn_reveal" and self.last_reveal:
            my_bzw_res = next((r for r in self.last_reveal.get("bzwResults", []) if r["playerId"] == player_id), None)

        return {
            "modeId": self.mode_id,
            "phase": self.phase,
            "answerMode": self.settings["answerMode"],
            "roundNum": self.round_num,
            "goalSpaces": self.goal_spaces,
            "myPosition": self._board_position(player_id),
            "slotPoints": SLOT_POINTS[self.slot_idx] if self.slot_idx < 4 else 4,
            "myTrack": my_track,
            "orderLocked": player_id in self.locked_order_ids,
            "zwapLeft": self.zwap_left.get(player_id, 0),
            "bzwLeft": self.bzw_left.get(player_id, 0),
            "isZwapTurn": self.phase == "zwap_phase" and zwap_player_id == player_id,
            "zwapPlayerName": self.player_map.get(zwap_player_id or "", {}).get("name"),
            "opponentsTracks": opponents_tracks,
            "lastZwap": self.last_zwap_info if self.phase == "zwap_banner" else None,
            "isActivePlayer": is_active,
            "activePlayerId": self.active_player_id,
            "activePlayerName": self.player_map.get(self.active_player_id or "", {}).get("name"),
            "activeQuestion": {
                "id": q["id"],
                "categoryName": q["categoryName"],
                "categoryColor": q["categoryColor"],
                "points": SLOT_POINTS[self.slot_idx],
                "tier": q.get("tier"),
                "question": q["question"],
                "choices": q["choices"] if show_choices else [],
            } if (q and self.phase in ("question", "judging", "bzw_steal")) else None,
            "activeWrongAnswer": self.active_submission if self.phase == "bzw_steal" else None,
            "hasPlayedBzw": in_bzw,
            "canPlayBzw": (
                self.phase == "question"
                and (not is_active)
                and (not in_bzw)
                and self.bzw_left.get(player_id, 0) > 0
                and self.settings["tactics"]
            ),
            "hasAnsweredBzw": player_id in self.bzw_answers,
            "reveal": {
                "activePlayerId": self.last_reveal["activePlayerId"],
                "activePlayerName": self.last_reveal["activePlayerName"],
                "categoryName": self.last_reveal["categoryName"],
                "slotPoints": self.last_reveal["slotPoints"],
                "answer": self.last_reveal["answer"],
                "correct": self.last_reveal["correct"],
                "delta": self.last_reveal["delta"],
                "reachedGoal": bool(self.last_reveal.get("reachedGoal")),
                "goalWinners": list(self.last_reveal.get("goalWinners") or []),
                "myBzwResult": my_bzw_res,
            } if (self.phase == "turn_reveal" and self.last_reveal) else None,
            "timeLeft": max(0.0, round(self.phase_ends_at - now, 2)) if self.phase_ends_at > 0 else 0.0,
            "phaseDuration": self.phase_duration,
            "myScore": self.scores.get(player_id, 0),
            "leaderboard": self._leaderboard() if self.phase == "finished" else [],
        }

    def get_scores(self) -> Dict[str, int]:
        return dict(self.scores)

    def is_finished(self) -> bool:
        return self.phase == "finished"

