"""
Jeopardy Gamemode Engine for NTNU Games Quiz.
Supports 1-16 players (Solo, Local Pass-and-Play, and Party Lounge Multiplayer).
"""

import random
import time
from typing import Any, Dict, List, Optional


def shuffle_question(q: Dict[str, Any]) -> Dict[str, Any]:
    """Return a copy of a question with shuffled answer options."""
    indexed = list(enumerate(q["options"]))
    random.shuffle(indexed)
    new_options = [text for _, text in indexed]
    new_correct = next(i for i, (orig_i, _) in enumerate(indexed) if orig_i == q["correct"])
    return {
        "id": q["id"],
        "category": q["category"],
        "tier": q["tier"],
        "source": q.get("source", ""),
        "question": q["question"],
        "options": new_options,
        "correctIndex": new_correct,
        "explanation": q.get("explanation", ""),
    }


class JeopardyEngine:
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

        self.board_size = int(settings.get("boardSize", 5))
        if self.board_size not in (4, 5):
            self.board_size = 5
        self.timer_sec = int(settings.get("timer", 25))
        self.negative_points = bool(settings.get("negativePoints", False))
        self.use_daily_double = bool(settings.get("dailyDoubles", True))
        self.use_final_jeopardy = bool(settings.get("finalJeopardy", True))
        self.answer_mode = settings.get("answerMode", "all")
        if len(self.player_order) <= 1:
            self.answer_mode = "all"

        self.phase = "board"  # board | wager | question | steal | reveal | final_wager | final_question | final_reveal | finished
        self.picker_index = 0
        self.categories: List[Dict[str, Any]] = []
        self.board: Dict[str, List[Dict[str, Any]]] = {}  # cat_id -> list of row tiles
        self.used_question_ids: set = set()

        self.active_tile: Optional[Dict[str, Any]] = None
        self.active_question: Optional[Dict[str, Any]] = None
        self.active_wager: int = 0
        self.phase_started_at: float = time.time()
        self.phase_deadline: Optional[float] = None

        self.answers: Dict[str, Dict[str, Any]] = {}  # pid -> {optionIndex, correct, delta, timeTaken}
        self.steal_answers: Dict[str, Dict[str, Any]] = {}
        self.final_wagers: Dict[str, int] = {}
        self.final_answers: Dict[str, Dict[str, Any]] = {}
        self.final_question: Optional[Dict[str, Any]] = None
        self.final_category: Optional[Dict[str, Any]] = None

        self.history: List[Dict[str, Any]] = []
        self.last_event: str = ""

        self._build_board()

    def _build_board(self) -> None:
        all_cats = self.subject_data.get("categories", [])
        selected_ids = self.settings.get("categories") or [c["id"] for c in all_cats]
        chosen_cats = [c for c in all_cats if c["id"] in selected_ids]
        if not chosen_cats:
            chosen_cats = list(all_cats)

        # Pick up to board_size categories (shuffle if more than board_size)
        if len(chosen_cats) > self.board_size:
            chosen_cats = random.sample(chosen_cats, self.board_size)
        self.categories = chosen_cats

        rows = self.board_size  # 4 -> 100..400, 5 -> 100..500
        all_questions = self.subject_data.get("questions", [])

        eligible_dd_coords = []
        for cat in self.categories:
            cid = cat["id"]
            cat_tiles = []
            for r in range(rows):
                tier = r + 1
                value = tier * 100
                pool = [
                    q for q in all_questions
                    if q["category"] == cid and q["tier"] == tier and q["id"] not in self.used_question_ids
                ]
                if not pool:
                    pool = [
                        q for q in all_questions
                        if q["category"] == cid and q["id"] not in self.used_question_ids
                    ]
                if not pool:
                    pool = [q for q in all_questions if q["id"] not in self.used_question_ids]

                chosen_q = random.choice(pool) if pool else None
                if chosen_q:
                    self.used_question_ids.add(chosen_q["id"])

                tile = {
                    "catId": cid,
                    "row": r,
                    "tier": tier,
                    "value": value,
                    "answered": False,
                    "winnerId": None,
                    "isDailyDouble": False,
                    "question": shuffle_question(chosen_q) if chosen_q else None,
                }
                cat_tiles.append(tile)
                if r >= 1 and chosen_q:
                    eligible_dd_coords.append((cid, r))
            self.board[cid] = cat_tiles

        # Place Daily Double tiles
        if self.use_daily_double and eligible_dd_coords:
            dd_count = 2 if (len(self.categories) >= 5 and rows >= 5) else 1
            for cid, r in random.sample(eligible_dd_coords, min(dd_count, len(eligible_dd_coords))):
                self.board[cid][r]["isDailyDouble"] = True

    def get_active_picker_id(self) -> Optional[str]:
        if not self.player_order:
            return None
        return self.player_order[self.picker_index % len(self.player_order)]

    def _remaining_tiles(self) -> int:
        count = 0
        for tiles in self.board.values():
            for t in tiles:
                if not t["answered"] and t["question"]:
                    count += 1
        return count

    def tick(self) -> bool:
        """Advance timers automatically if deadline passed. Returns True if state changed."""
        now = time.time()
        if self.phase_deadline and now >= self.phase_deadline:
            if self.phase == "question":
                self._finalize_question()
                return True
            elif self.phase == "steal":
                self._finalize_steal()
                return True
            elif self.phase == "reveal":
                self._advance_after_reveal()
                return True
            elif self.phase == "final_question":
                self._finalize_final_jeopardy()
                return True
            elif self.phase == "final_reveal":
                self.phase = "finished"
                self.phase_deadline = None
                return True
        return False

    def _advance_after_reveal(self) -> None:
        if self._remaining_tiles() <= 0:
            if self.use_final_jeopardy and self._setup_final_jeopardy():
                return
            self.phase = "finished"
            self.phase_deadline = None
            return
        self.phase = "board"
        self.active_tile = None
        self.active_question = None
        self.answers = {}
        self.steal_answers = {}
        self.phase_deadline = None

    def handle_action(self, player_id: str, is_host: bool, action: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        self.tick()

        if action == "pick_tile":
            if self.phase != "board":
                return {"ok": False, "error": "Kan bare velge rute fra brettet."}
            picker_id = self.get_active_picker_id()
            if player_id != picker_id and not is_host:
                return {"ok": False, "error": "Det er ikke din tur til å velge kategori."}

            cat_id = payload.get("catId")
            row = int(payload.get("row", -1))
            tiles = self.board.get(cat_id)
            if not tiles or row < 0 or row >= len(tiles):
                return {"ok": False, "error": "Ugyldig rute."}
            tile = tiles[row]
            if tile["answered"] or not tile["question"]:
                return {"ok": False, "error": "Denne ruten er allerede spilt."}

            self.active_tile = tile
            self.active_question = tile["question"]
            self.answers = {}
            self.steal_answers = {}
            self.active_wager = tile["value"]
            self.phase_started_at = time.time()

            if tile["isDailyDouble"]:
                self.phase = "wager"
                self.phase_deadline = None
                self.last_event = "DOBBEL SJANSE!"
            else:
                self.phase = "question"
                self.phase_deadline = (time.time() + self.timer_sec) if self.timer_sec > 0 else None
                self.last_event = ""
            return {"ok": True}

        if action == "submit_wager":
            if self.phase != "wager" or not self.active_tile:
                return {"ok": False, "error": "Ikke i innsatsfase."}
            picker_id = self.get_active_picker_id()
            if player_id != picker_id and not is_host:
                return {"ok": False, "error": "Kun spilleren som valgte ruten kan sette innsats."}

            p_score = self.players.get(picker_id, {}).get("score", 0)
            max_wager = max(p_score, self.board_size * 100)
            wager = int(payload.get("wager", self.active_tile["value"]))
            wager = max(100, min(max_wager, wager))

            self.active_wager = wager
            self.phase = "question"
            self.phase_started_at = time.time()
            self.phase_deadline = (time.time() + self.timer_sec) if self.timer_sec > 0 else None
            return {"ok": True}

        if action == "submit_answer":
            if self.phase not in ("question", "steal"):
                return {"ok": False, "error": "Ingen aktivt spørsmål å svare på."}

            opt_idx = int(payload.get("optionIndex", -1))
            if opt_idx < 0 or opt_idx > 3:
                return {"ok": False, "error": "Ugyldig svaralternativ."}

            picker_id = self.get_active_picker_id()
            is_dd = bool(self.active_tile and self.active_tile["isDailyDouble"])

            if self.phase == "question":
                if (is_dd or self.answer_mode == "turn") and player_id != picker_id:
                    return {"ok": False, "error": "Bare den aktive spilleren svarer på dette spørsmålet."}
                if player_id in self.answers:
                    return {"ok": True}

                elapsed = round(time.time() - self.phase_started_at, 2)
                is_correct = (opt_idx == self.active_question["correctIndex"])
                self.answers[player_id] = {
                    "optionIndex": opt_idx,
                    "correct": is_correct,
                    "timeTaken": elapsed,
                    "delta": 0,
                }

                # Check if everyone eligible has answered
                if is_dd or self.answer_mode == "turn":
                    self._finalize_question()
                elif all(pid in self.answers for pid in self.player_order):
                    self._finalize_question()
                return {"ok": True}

            elif self.phase == "steal":
                if player_id == picker_id:
                    return {"ok": False, "error": "Du kan ikke stjele ditt eget spørsmål."}
                if player_id in self.steal_answers:
                    return {"ok": True}

                elapsed = round(time.time() - self.phase_started_at, 2)
                is_correct = (opt_idx == self.active_question["correctIndex"])
                self.steal_answers[player_id] = {
                    "optionIndex": opt_idx,
                    "correct": is_correct,
                    "timeTaken": elapsed,
                    "delta": 0,
                }
                eligible = [pid for pid in self.player_order if pid != picker_id]
                if all(pid in self.steal_answers for pid in eligible):
                    self._finalize_steal()
                return {"ok": True}

        if action == "reveal_now":
            if not is_host:
                return {"ok": False, "error": "Kun verten kan avslutte spørsmålet tidlig."}
            if self.phase == "question":
                self._finalize_question()
            elif self.phase == "steal":
                self._finalize_steal()
            elif self.phase == "final_question":
                self._finalize_final_jeopardy()
            return {"ok": True}

        if action == "next_step":
            if self.phase == "reveal":
                self._advance_after_reveal()
                return {"ok": True}
            elif self.phase == "final_reveal":
                self.phase = "finished"
                self.phase_deadline = None
                return {"ok": True}
            return {"ok": False, "error": "Kan ikke gå videre fra denne fasen."}

        if action == "submit_final_wager":
            if self.phase != "final_wager":
                return {"ok": False, "error": "Ikke i finale-innsats."}
            p_score = self.players.get(player_id, {}).get("score", 0)
            max_w = max(p_score, 500)
            w = max(0, min(max_w, int(payload.get("wager", 0))))
            self.final_wagers[player_id] = w
            if all(pid in self.final_wagers for pid in self.player_order):
                self.phase = "final_question"
                self.phase_started_at = time.time()
                self.phase_deadline = (time.time() + max(self.timer_sec, 30)) if self.timer_sec > 0 else None
            return {"ok": True}

        if action == "submit_final_answer":
            if self.phase != "final_question":
                return {"ok": False, "error": "Ikke i finalespørsmålet."}
            opt_idx = int(payload.get("optionIndex", -1))
            if opt_idx < 0 or opt_idx > 3:
                return {"ok": False, "error": "Ugyldig svar."}
            if player_id not in self.final_answers:
                is_correct = (opt_idx == self.final_question["correctIndex"])
                self.final_answers[player_id] = {
                    "optionIndex": opt_idx,
                    "correct": is_correct,
                    "delta": 0,
                }
            if all(pid in self.final_answers for pid in self.player_order):
                self._finalize_final_jeopardy()
            return {"ok": True}

        return {"ok": False, "error": f"Ukjent Jeopardy-handling: {action}"}

    def _finalize_question(self) -> None:
        if not self.active_tile or not self.active_question:
            return
        picker_id = self.get_active_picker_id()
        is_dd = bool(self.active_tile["isDailyDouble"])
        value = self.active_wager if is_dd else self.active_tile["value"]

        # Turn mode: if picker got it wrong and not DD and other players exist, enter steal phase!
        if self.answer_mode == "turn" and not is_dd and len(self.player_order) > 1:
            picker_ans = self.answers.get(picker_id)
            picker_right = bool(picker_ans and picker_ans["correct"])
            if not picker_right:
                if picker_ans:
                    delta = -value if self.negative_points else 0
                    picker_ans["delta"] = delta
                    if picker_id in self.players:
                        self.players[picker_id]["score"] += delta
                self.phase = "steal"
                self.phase_started_at = time.time()
                self.phase_deadline = time.time() + 12
                self.last_event = "Stjel-mulighet for motspillerne!"
                return

        # Award points
        fastest_winner = None
        fastest_time = 1e9
        for pid, ans in self.answers.items():
            if ans["correct"]:
                delta = value
                if ans["timeTaken"] < fastest_time:
                    fastest_time = ans["timeTaken"]
                    fastest_winner = pid
            else:
                delta = -value if (self.negative_points or is_dd) else 0
            ans["delta"] = delta
            if pid in self.players:
                self.players[pid]["score"] += delta
                if ans["correct"]:
                    self.players[pid]["correctCount"] = self.players[pid].get("correctCount", 0) + 1
                self.players[pid]["answeredCount"] = self.players[pid].get("answeredCount", 0) + 1

        # If DD and picker timed out without answering
        if is_dd and picker_id not in self.answers and picker_id in self.players:
            self.players[picker_id]["score"] -= value
            self.answers[picker_id] = {"optionIndex": -1, "correct": False, "timeTaken": self.timer_sec, "delta": -value}

        self.active_tile["answered"] = True
        self.active_tile["winnerId"] = fastest_winner

        if fastest_winner and fastest_winner in self.player_order:
            self.picker_index = self.player_order.index(fastest_winner)
        elif len(self.player_order) > 1:
            self.picker_index = (self.picker_index + 1) % len(self.player_order)

        self._record_history(self.answers)
        self.phase = "reveal"
        self.phase_deadline = time.time() + 6.0

    def _finalize_steal(self) -> None:
        if not self.active_tile or not self.active_question:
            return
        steal_value = max(50, (self.active_tile["value"] // 2))
        fastest_winner = None
        fastest_time = 1e9

        for pid, ans in self.steal_answers.items():
            if ans["correct"]:
                delta = steal_value
                if ans["timeTaken"] < fastest_time:
                    fastest_time = ans["timeTaken"]
                    fastest_winner = pid
            else:
                delta = -steal_value if self.negative_points else 0
            ans["delta"] = delta
            if pid in self.players:
                self.players[pid]["score"] += delta
                if ans["correct"]:
                    self.players[pid]["correctCount"] = self.players[pid].get("correctCount", 0) + 1
                self.players[pid]["answeredCount"] = self.players[pid].get("answeredCount", 0) + 1
            self.answers[pid] = ans

        self.active_tile["answered"] = True
        self.active_tile["winnerId"] = fastest_winner

        if fastest_winner and fastest_winner in self.player_order:
            self.picker_index = self.player_order.index(fastest_winner)
        elif len(self.player_order) > 1:
            self.picker_index = (self.picker_index + 1) % len(self.player_order)

        self._record_history(self.answers)
        self.phase = "reveal"
        self.phase_deadline = time.time() + 6.0

    def _setup_final_jeopardy(self) -> bool:
        all_questions = self.subject_data.get("questions", [])
        selected_ids = {c["id"] for c in self.categories}
        pool = [
            q for q in all_questions
            if q["category"] in selected_ids and q["tier"] >= 4 and q["id"] not in self.used_question_ids
        ]
        if not pool:
            pool = [q for q in all_questions if q["id"] not in self.used_question_ids]
        if not pool:
            return False

        chosen = random.choice(pool)
        self.used_question_ids.add(chosen["id"])
        self.final_question = shuffle_question(chosen)
        cat_map = {c["id"]: c for c in self.subject_data.get("categories", [])}
        self.final_category = cat_map.get(chosen["category"], {"id": chosen["category"], "name": chosen["category"]})
        self.final_wagers = {}
        self.final_answers = {}
        self.phase = "final_wager"
        self.phase_deadline = None
        return True

    def _finalize_final_jeopardy(self) -> None:
        if not self.final_question:
            self.phase = "finished"
            return
        for pid in self.player_order:
            w = self.final_wagers.get(pid, 0)
            ans = self.final_answers.get(pid)
            if ans and ans["correct"]:
                delta = w
                ans["delta"] = delta
                self.players[pid]["correctCount"] = self.players[pid].get("correctCount", 0) + 1
            else:
                delta = -w
                if ans:
                    ans["delta"] = delta
                else:
                    self.final_answers[pid] = {"optionIndex": -1, "correct": False, "delta": delta}
            self.players[pid]["score"] += delta
            self.players[pid]["answeredCount"] = self.players[pid].get("answeredCount", 0) + 1

        self.history.append({
            "question": self.final_question["question"],
            "category": self.final_category["name"] if self.final_category else "",
            "source": self.final_question.get("source", ""),
            "correctAnswer": self.final_question["options"][self.final_question["correctIndex"]],
            "explanation": self.final_question.get("explanation", ""),
            "value": "Finale",
            "results": {pid: bool(a.get("correct")) for pid, a in self.final_answers.items()},
        })
        self.phase = "final_reveal"
        self.phase_deadline = time.time() + 7.0

    def _record_history(self, answers: Dict[str, Dict[str, Any]]) -> None:
        if not self.active_question or not self.active_tile:
            return
        cat_map = {c["id"]: c["name"] for c in self.categories}
        self.history.append({
            "question": self.active_question["question"],
            "category": cat_map.get(self.active_tile["catId"], self.active_tile["catId"]),
            "source": self.active_question.get("source", ""),
            "correctAnswer": self.active_question["options"][self.active_question["correctIndex"]],
            "explanation": self.active_question.get("explanation", ""),
            "value": self.active_wager,
            "results": {pid: bool(a.get("correct")) for pid, a in answers.items()},
        })

    def get_public_state(self, viewer_id: Optional[str] = None) -> Dict[str, Any]:
        self.tick()
        reveal_answers = self.phase in ("reveal", "final_reveal", "finished")

        # Sanitized board (hide question text & DD flags until selected)
        pub_board = {}
        for cid, tiles in self.board.items():
            pub_board[cid] = [
                {
                    "catId": t["catId"],
                    "row": t["row"],
                    "tier": t["tier"],
                    "value": t["value"],
                    "answered": t["answered"],
                    "winnerId": t["winnerId"],
                }
                for t in tiles
            ]

        pub_question = None
        if self.active_question and self.phase in ("question", "steal", "reveal"):
            pub_question = {
                "id": self.active_question["id"],
                "category": self.active_question["category"],
                "source": self.active_question["source"],
                "question": self.active_question["question"],
                "options": self.active_question["options"],
            }
            if reveal_answers:
                pub_question["correctIndex"] = self.active_question["correctIndex"]
                pub_question["explanation"] = self.active_question["explanation"]

        pub_final_q = None
        if self.final_question and self.phase in ("final_question", "final_reveal"):
            pub_final_q = {
                "id": self.final_question["id"],
                "source": self.final_question["source"],
                "question": self.final_question["question"],
                "options": self.final_question["options"],
            }
            if self.phase == "final_reveal":
                pub_final_q["correctIndex"] = self.final_question["correctIndex"]
                pub_final_q["explanation"] = self.final_question["explanation"]

        # Hide other players' answers until reveal
        if reveal_answers:
            pub_answers = self.answers
        else:
            pub_answers = {
                pid: {"submitted": True, "optionIndex": a["optionIndex"] if pid == viewer_id else None}
                for pid, a in self.answers.items()
            }

        pub_steal = {
            pid: {"submitted": True, "optionIndex": a["optionIndex"] if pid == viewer_id else None}
            for pid, a in self.steal_answers.items()
        }

        pub_final_answers = self.final_answers if self.phase == "final_reveal" else {
            pid: {"submitted": True, "optionIndex": a["optionIndex"] if pid == viewer_id else None}
            for pid, a in self.final_answers.items()
        }

        now = time.time()
        remaining = max(0, round(self.phase_deadline - now, 1)) if self.phase_deadline else None

        return {
            "gamemode": "jeopardy",
            "phase": self.phase,
            "pickerId": self.get_active_picker_id(),
            "categories": self.categories,
            "board": pub_board,
            "boardSize": self.board_size,
            "remainingTiles": self._remaining_tiles(),
            "activeTile": {
                "catId": self.active_tile["catId"],
                "row": self.active_tile["row"],
                "value": self.active_tile["value"],
                "isDailyDouble": self.active_tile["isDailyDouble"],
            } if self.active_tile else None,
            "activeWager": self.active_wager,
            "activeQuestion": pub_question,
            "answers": pub_answers,
            "stealAnswers": pub_steal,
            "finalCategory": self.final_category,
            "finalQuestion": pub_final_q,
            "finalWagers": {
                pid: (w if (pid == viewer_id or self.phase == "final_reveal") else True)
                for pid, w in self.final_wagers.items()
            },
            "finalAnswers": pub_final_answers,
            "timeRemaining": remaining,
            "timerTotal": self.timer_sec,
            "answerMode": self.answer_mode,
            "lastEvent": self.last_event,
            "history": self.history if self.phase == "finished" else [],
        }

