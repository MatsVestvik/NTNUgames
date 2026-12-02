"""
Bezzerwizzer Gamemode Engine for NTNU Games Quiz.
Authentic tactical gameplay:
- 4 category tiles dealt to each player per round
- Prioritize your 4 categories into 1, 2, 3, and 4-point slots
- ZWAP chip: Swap one of your categories with an opponent's during planning
- BEZZERWIZZER chip (B-brikke): Challenge an opponent's question to steal +3p (or +2p on steal window) / -1p if wrong
- Solo mode: 2x Bonus chip on your chosen confidence slot!
"""

import random
import time
from typing import Any, Dict, List, Optional

from games.Quiz.Gamemode.Jeopardy.engine import shuffle_question


class BezzerwizzerEngine:
    def __init__(
        self,
        subject_data: Dict[str, Any],
        players: Dict[str, Dict[str, Any]],
        player_order: List[str],
        settings: Dict[str, Any],
    ) -> None:
        self.subject_data = subject_data
        self.players = players
        self.player_order = list(player_order)
        self.settings = settings

        self.target_score = max(10, min(40, int(settings.get("targetScore", 20))))
        self.timer_sec = int(settings.get("timer", 30))
        self.use_chips = bool(settings.get("useChips", True))

        all_cats = self.subject_data.get("categories", [])
        selected_ids = settings.get("categories") or [c["id"] for c in all_cats]
        self.categories = [c for c in all_cats if c["id"] in selected_ids]
        if not self.categories:
            self.categories = list(all_cats)
        self.cat_by_id = {c["id"]: c for c in self.categories}

        self.used_question_ids: set = set()
        self.current_round = 0
        self.phase = "planning"  # planning | question | steal_window | reveal | round_summary | finished

        # Per-round state
        self.player_slots: Dict[str, List[str]] = {}  # pid -> [catId_1p, catId_2p, catId_3p, catId_4p]
        self.player_locked: Dict[str, bool] = {}
        self.zwap_chips: Dict[str, int] = {}
        self.bw_chips: Dict[str, int] = {}
        self.solo_double_slot: Optional[int] = None  # 0..3 when solo & use_chips

        # Question phase state
        self.turn_slot_index = 0  # 0..3 (worth 1..4 points)
        self.turn_player_index = 0  # 0..len(player_order)-1
        self.active_question: Optional[Dict[str, Any]] = None
        self.active_cat_id: Optional[str] = None
        self.active_points: int = 1
        self.active_answer: Optional[Dict[str, Any]] = None  # {optionIndex, correct, delta}
        self.bw_challenges: Dict[str, Dict[str, Any]] = {}  # challenger_pid -> {optionIndex, preAnswer, correct, delta}
        self.steal_passes: set = set()

        self.phase_started_at: float = time.time()
        self.phase_deadline: Optional[float] = None
        self.last_event: str = ""
        self.event_log: List[str] = []
        self.last_moves: Dict[str, Dict[str, int]] = {}
        self.history: List[Dict[str, Any]] = []

        self._start_next_round()

    def _has_winner(self) -> bool:
        return any(p.get("score", 0) >= self.target_score for p in self.players.values())

    def _start_next_round(self) -> None:
        if self._has_winner():
            self.phase = "finished"
            self.phase_deadline = None
            return

        self.current_round += 1
        self.phase = "planning"
        self.player_slots = {}
        self.player_locked = {pid: False for pid in self.player_order}
        self.solo_double_slot = None
        self.event_log = []
        self.last_moves = {}
        self.last_event = f"Runde {self.current_round} – først til {self.target_score} felt vinner!"

        cat_ids = [c["id"] for c in self.categories]
        for pid in self.player_order:
            if len(cat_ids) >= 4:
                dealt = random.sample(cat_ids, 4)
            else:
                dealt = [random.choice(cat_ids) for _ in range(4)]
            self.player_slots[pid] = dealt
            self.zwap_chips[pid] = 1 if (self.use_chips and len(self.player_order) >= 2) else 0
            self.bw_chips[pid] = 2 if (self.use_chips and len(self.player_order) >= 2) else 0

        self.phase_deadline = None

    def get_active_player_id(self) -> Optional[str]:
        if not self.player_order:
            return None
        return self.player_order[self.turn_player_index % len(self.player_order)]

    def _pick_question(self, cat_id: str, slot_index: int) -> Dict[str, Any]:
        # Higher point slots slightly favor higher difficulty tiers, while staying varied
        all_q = self.subject_data.get("questions", [])
        preferred_tiers = {
            0: (1, 2),
            1: (2, 3),
            2: (3, 4),
            3: (4, 5),
        }.get(slot_index, (1, 2, 3, 4, 5))

        pool = [
            q for q in all_q
            if q["category"] == cat_id and q["tier"] in preferred_tiers and q["id"] not in self.used_question_ids
        ]
        if not pool:
            pool = [q for q in all_q if q["category"] == cat_id and q["id"] not in self.used_question_ids]
        if not pool:
            pool = [q for q in all_q if q["category"] == cat_id]
        if not pool:
            pool = all_q

        chosen = random.choice(pool)
        self.used_question_ids.add(chosen["id"])
        return shuffle_question(chosen)

    def _start_question_turn(self) -> None:
        pid = self.get_active_player_id()
        if not pid:
            self.phase = "finished"
            return

        slots = self.player_slots.get(pid, [])
        cat_id = slots[self.turn_slot_index] if self.turn_slot_index < len(slots) else self.categories[0]["id"]
        base_points = self.turn_slot_index + 1
        if len(self.player_order) == 1 and self.use_chips and self.solo_double_slot == self.turn_slot_index:
            base_points *= 2

        self.active_cat_id = cat_id
        self.active_points = base_points
        self.active_question = self._pick_question(cat_id, self.turn_slot_index)
        self.active_answer = None
        self.bw_challenges = {}
        self.steal_passes = set()
        self.phase = "question"
        self.phase_started_at = time.time()
        self.phase_deadline = (time.time() + self.timer_sec) if self.timer_sec > 0 else None
        p_name = self.players.get(pid, {}).get("name", "Spiller")
        c_name = self.cat_by_id.get(cat_id, {}).get("name", cat_id)
        self.last_event = f"{p_name} svarer i {c_name} for {base_points} poeng!"

    def tick(self) -> bool:
        now = time.time()
        if self.phase_deadline and now >= self.phase_deadline:
            if self.phase == "question":
                self._resolve_active_answer(-1)
                return True
            elif self.phase == "steal_window":
                self._finalize_turn()
                return True
            elif self.phase == "reveal":
                self._advance_after_reveal()
                return True
            elif self.phase == "round_summary":
                self._start_next_round()
                return True
        return False

    def _advance_after_reveal(self) -> None:
        if self._has_winner():
            self.phase = "finished"
            self.phase_deadline = None
            return

        self.turn_player_index += 1
        if self.turn_player_index >= len(self.player_order):
            self.turn_player_index = 0
            self.turn_slot_index += 1
        if self.turn_slot_index >= 4:
            self.phase = "round_summary"
            self.phase_deadline = time.time() + 6.0
            return
        self._start_question_turn()

    def handle_action(self, player_id: str, is_host: bool, action: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        self.tick()

        if action == "set_order":
            if self.phase != "planning":
                return {"ok": False, "error": "Kan bare endre rekkefølge i planleggingsfasen."}
            if self.player_locked.get(player_id):
                return {"ok": False, "error": "Du har allerede låst inn rekkefølgen."}
            new_order = payload.get("slots")
            cur_slots = self.player_slots.get(player_id, [])
            if not isinstance(new_order, list) or sorted(new_order) != sorted(cur_slots):
                return {"ok": False, "error": "Ugyldig kategorirekkefølge."}
            self.player_slots[player_id] = list(new_order)
            if len(self.player_order) == 1 and "doubleSlot" in payload:
                ds = payload.get("doubleSlot")
                self.solo_double_slot = int(ds) if ds in (0, 1, 2, 3) else None
            return {"ok": True}

        if action == "set_solo_double":
            if self.phase != "planning" or len(self.player_order) != 1 or not self.use_chips:
                return {"ok": False, "error": "Dobbelbrikke er kun tilgjengelig i solo-planlegging."}
            ds = payload.get("slotIndex")
            self.solo_double_slot = int(ds) if ds in (0, 1, 2, 3) else None
            return {"ok": True}

        if action == "zwap":
            if self.phase != "planning":
                return {"ok": False, "error": "ZWAP kan kun brukes i planleggingsfasen."}
            if self.zwap_chips.get(player_id, 0) <= 0:
                return {"ok": False, "error": "Du har ingen ZWAP-brikke igjen denne runden."}
            target_pid = payload.get("targetPlayerId")
            my_idx = int(payload.get("mySlotIndex", -1))
            target_idx = int(payload.get("targetSlotIndex", -1))

            if target_pid == player_id or target_pid not in self.player_slots:
                return {"ok": False, "error": "Velg en annen spiller å bytte med."}
            if not (0 <= my_idx < 4 and 0 <= target_idx < 4):
                return {"ok": False, "error": "Ugyldige brikkeplasser."}

            my_cat = self.player_slots[player_id][my_idx]
            target_cat = self.player_slots[target_pid][target_idx]
            self.player_slots[player_id][my_idx] = target_cat
            self.player_slots[target_pid][target_idx] = my_cat
            self.zwap_chips[player_id] -= 1
            # Unlock target so they can re-prioritize their new category if they want
            self.player_locked[target_pid] = False

            me_name = self.players.get(player_id, {}).get("name", "Spiller")
            tg_name = self.players.get(target_pid, {}).get("name", "Spiller")
            c1 = self.cat_by_id.get(my_cat, {}).get("shortName", my_cat)
            c2 = self.cat_by_id.get(target_cat, {}).get("shortName", target_cat)
            msg = f"{me_name} brukte ZWAP på {tg_name} ({c1} byttet med {c2})"
            self.last_event = msg
            self.event_log.append(msg)
            return {"ok": True}

        if action == "lock_plan":
            if self.phase != "planning":
                return {"ok": False, "error": "Ikke i planleggingsfasen."}
            if "slots" in payload and isinstance(payload["slots"], list):
                cur_slots = self.player_slots.get(player_id, [])
                if sorted(payload["slots"]) == sorted(cur_slots):
                    self.player_slots[player_id] = list(payload["slots"])
            if len(self.player_order) == 1 and "doubleSlot" in payload:
                ds = payload.get("doubleSlot")
                self.solo_double_slot = int(ds) if ds in (0, 1, 2, 3) else None

            self.player_locked[player_id] = True
            if all(self.player_locked.get(pid, False) for pid in self.player_order):
                self.turn_slot_index = 0
                self.turn_player_index = 0
                self._start_question_turn()
            return {"ok": True}

        if action == "force_start_round":
            if self.phase != "planning" or not is_host:
                return {"ok": False, "error": "Kun verten kan starte runden."}
            for pid in self.player_order:
                self.player_locked[pid] = True
            self.turn_slot_index = 0
            self.turn_player_index = 0
            self._start_question_turn()
            return {"ok": True}

        if action == "submit_answer":
            if self.phase != "question":
                return {"ok": False, "error": "Ikke i spørsmålsfasen."}
            active_pid = self.get_active_player_id()
            if player_id != active_pid:
                return {"ok": False, "error": "Det er ikke din tur til å svare. Bruk B-brikke for å utfordre!"}
            opt_idx = int(payload.get("optionIndex", -1))
            if opt_idx < 0 or opt_idx > 3:
                return {"ok": False, "error": "Ugyldig svaralternativ."}
            self._resolve_active_answer(opt_idx)
            return {"ok": True}

        if action == "use_bw_chip":
            if self.phase not in ("question", "steal_window"):
                return {"ok": False, "error": "Kan bare bruke Bezzerwizzer-brikke under et spørsmål."}
            active_pid = self.get_active_player_id()
            if player_id == active_pid:
                return {"ok": False, "error": "Du kan ikke bruke B-brikke på ditt eget spørsmål."}
            if self.bw_chips.get(player_id, 0) <= 0:
                return {"ok": False, "error": "Du har ingen Bezzerwizzer-brikker igjen denne runden."}
            if player_id in self.bw_challenges:
                return {"ok": False, "error": "Du har allerede spilt B-brikke på dette spørsmålet."}
            opt_idx = int(payload.get("optionIndex", -1))
            if opt_idx < 0 or opt_idx > 3:
                return {"ok": False, "error": "Velg et svaralternativ for B-brikken din."}

            pre_answer = (self.phase == "question")
            self.bw_chips[player_id] -= 1
            self.bw_challenges[player_id] = {
                "optionIndex": opt_idx,
                "preAnswer": pre_answer,
                "correct": (opt_idx == self.active_question["correctIndex"]),
                "delta": 0,
            }
            c_name = self.players.get(player_id, {}).get("name", "Spiller")
            self.last_event = f"{c_name} la ned en Bezzerwizzer-brikke!"

            if self.phase == "steal_window":
                self._check_steal_window_done()
            return {"ok": True}

        if action == "pass_steal":
            if self.phase != "steal_window":
                return {"ok": False, "error": "Ingen aktiv stjel-vindu."}
            self.steal_passes.add(player_id)
            self._check_steal_window_done()
            return {"ok": True}

        if action == "reveal_now":
            if not is_host:
                return {"ok": False, "error": "Kun verten kan hoppe videre."}
            if self.phase == "question":
                self._resolve_active_answer(-1)
            elif self.phase == "steal_window":
                self._finalize_turn()
            return {"ok": True}

        if action == "next_step":
            if self.phase == "reveal":
                self._advance_after_reveal()
                return {"ok": True}
            elif self.phase == "round_summary":
                self._start_next_round()
                return {"ok": True}
            return {"ok": False, "error": "Kan ikke gå videre nå."}

        return {"ok": False, "error": f"Ukjent Bezzerwizzer-handling: {action}"}

    def _resolve_active_answer(self, opt_idx: int) -> None:
        if not self.active_question:
            return
        active_pid = self.get_active_player_id()
        is_correct = (opt_idx == self.active_question["correctIndex"])
        self.active_answer = {
            "optionIndex": opt_idx,
            "correct": is_correct,
            "delta": self.active_points if is_correct else 0,
        }

        # If active player missed, check if any opponent still has BW chips & hasn't challenged yet
        if not is_correct and self.use_chips and len(self.player_order) > 1:
            eligible = [
                pid for pid in self.player_order
                if pid != active_pid and self.bw_chips.get(pid, 0) > 0 and pid not in self.bw_challenges
            ]
            if eligible:
                self.phase = "steal_window"
                self.phase_started_at = time.time()
                self.phase_deadline = time.time() + 10
                p_name = self.players.get(active_pid, {}).get("name", "Spiller")
                self.last_event = f"{p_name} bommet! Motspillere med B-brikke kan stjele (+2p / -1p)."
                return

        self._finalize_turn()

    def _check_steal_window_done(self) -> None:
        active_pid = self.get_active_player_id()
        eligible = [
            pid for pid in self.player_order
            if pid != active_pid and (self.bw_chips.get(pid, 0) > 0 or pid in self.bw_challenges)
        ]
        done = all((pid in self.bw_challenges or pid in self.steal_passes) for pid in eligible)
        if done:
            self._finalize_turn()

    def _finalize_turn(self) -> None:
        active_pid = self.get_active_player_id()
        if not self.active_question or not active_pid:
            return

        self.last_moves = {}
        active_right = bool(self.active_answer and self.active_answer["correct"])
        if active_pid in self.players:
            old_score = self.players[active_pid]["score"]
            if active_right:
                new_score = old_score + self.active_points
                self.players[active_pid]["score"] = new_score
                self.players[active_pid]["correctCount"] = self.players[active_pid].get("correctCount", 0) + 1
                self.last_moves[active_pid] = {"from": old_score, "to": new_score, "delta": self.active_points}
            self.players[active_pid]["answeredCount"] = self.players[active_pid].get("answeredCount", 0) + 1

        # Resolve Bezzerwizzer chips!
        # Classic Bezzerwizzer scoring:
        # - If active player was RIGHT: any B-chip placed is wasted (0p if they also guessed right, -1p if wrong)
        # - If active player was WRONG: B-chip with RIGHT answer steals +3p (if pre-answer) or +2p (if steal window)! Wrong B-chip loses -1p!
        results_map = {active_pid: active_right}
        for c_pid, ch in self.bw_challenges.items():
            if active_right:
                delta = 0 if ch["correct"] else -1
            else:
                if ch["correct"]:
                    delta = 3 if ch["preAnswer"] else 2
                    if c_pid in self.players:
                        self.players[c_pid]["correctCount"] = self.players[c_pid].get("correctCount", 0) + 1
                else:
                    delta = -1
            ch["delta"] = delta
            if c_pid in self.players:
                old_score = self.players[c_pid]["score"]
                new_score = max(0, old_score + delta)
                self.players[c_pid]["score"] = new_score
                self.players[c_pid]["answeredCount"] = self.players[c_pid].get("answeredCount", 0) + 1
                if new_score != old_score:
                    self.last_moves[c_pid] = {"from": old_score, "to": new_score, "delta": new_score - old_score}
            results_map[c_pid] = ch["correct"]

        c_name = self.cat_by_id.get(self.active_cat_id or "", {}).get("name", self.active_cat_id or "")
        self.history.append({
            "question": self.active_question["question"],
            "category": c_name,
            "source": self.active_question.get("source", ""),
            "correctAnswer": self.active_question["options"][self.active_question["correctIndex"]],
            "explanation": self.active_question.get("explanation", ""),
            "value": f"{self.active_points}p (Runde {self.current_round})",
            "results": results_map,
        })

        self.phase = "reveal"
        self.phase_deadline = time.time() + 6.0

    def get_public_state(self, viewer_id: Optional[str] = None) -> Dict[str, Any]:
        self.tick()
        reveal = self.phase in ("reveal", "round_summary", "finished")

        pub_question = None
        if self.active_question and self.phase in ("question", "steal_window", "reveal"):
            pub_question = {
                "id": self.active_question["id"],
                "category": self.active_question["category"],
                "source": self.active_question["source"],
                "question": self.active_question["question"],
                "options": self.active_question["options"],
            }
            if reveal:
                pub_question["correctIndex"] = self.active_question["correctIndex"]
                pub_question["explanation"] = self.active_question["explanation"]

        pub_challenges = {}
        for c_pid, ch in self.bw_challenges.items():
            if reveal:
                pub_challenges[c_pid] = ch
            else:
                pub_challenges[c_pid] = {
                    "submitted": True,
                    "preAnswer": ch["preAnswer"],
                    "optionIndex": ch["optionIndex"] if c_pid == viewer_id else None,
                }

        pub_active_ans = None
        if self.active_answer:
            if reveal:
                pub_active_ans = self.active_answer
            elif self.phase == "steal_window":
                # Tell opponents which option the active player picked wrongly (so they know it's NOT that one!)
                pub_active_ans = {
                    "optionIndex": self.active_answer["optionIndex"],
                    "correct": False,
                }

        now = time.time()
        remaining = max(0, round(self.phase_deadline - now, 1)) if self.phase_deadline else None

        return {
            "gamemode": "bezzerwizzer",
            "phase": self.phase,
            "currentRound": self.current_round,
            "targetScore": self.target_score,
            "winnerReached": self._has_winner(),
            "lastMoves": self.last_moves if reveal else {},
            "categories": self.categories,
            "playerSlots": self.player_slots,
            "playerLocked": self.player_locked,
            "zwapChips": self.zwap_chips,
            "bwChips": self.bw_chips,
            "soloDoubleSlot": self.solo_double_slot,
            "useChips": self.use_chips,
            "turnSlotIndex": self.turn_slot_index,
            "activePlayerId": self.get_active_player_id(),
            "activeCatId": self.active_cat_id,
            "activePoints": self.active_points,
            "activeQuestion": pub_question,
            "activeAnswer": pub_active_ans,
            "bwChallenges": pub_challenges,
            "stealPasses": list(self.steal_passes),
            "timeRemaining": remaining,
            "timerTotal": self.timer_sec,
            "lastEvent": self.last_event,
            "eventLog": self.event_log[-5:],
            "history": self.history if self.phase == "finished" else [],
        }

