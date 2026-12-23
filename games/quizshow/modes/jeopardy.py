"""
Jeopardy gamemode for Quizshow.
Uses shared categories from `games/quizshow/categories.py`.
Supports automated TV-screen play (players pick tiles, buzz in, wager, and answer
on their phones) plus optional host controls and free-text override.
"""

from __future__ import annotations

import random
from typing import Any, Dict, List, Optional, Set, Tuple

from games.quizshow.categories import (
    check_answer,
    get_category,
    list_categories,
    pick_jeopardy_column,
    pick_question,
)
from games.quizshow.modes.base import BaseQuizMode

ROW_VALUES = [100, 200, 300, 400, 500]


class JeopardyMode(BaseQuizMode):
    mode_id = "jeopardy"
    name = "Jeopardy"
    tagline = "Turbasert poengbrett og stjele-buzzer"
    description = "Fast turrekkefølge på brettet: den som velger rute svarer først, og bommer de åpnes buzzeren for de andre!"
    min_players = 1
    recommended_players = "2–12"
    max_players = 12
    accent_color = "#3b82f6"
    icon = "grid"

    def __init__(self) -> None:
        self.players: List[Dict[str, Any]] = []
        self.player_map: Dict[str, Dict[str, Any]] = {}
        self.scores: Dict[str, int] = {}
        self.settings: Dict[str, Any] = self.default_settings()
        self.used_ids: Set[str] = set()

        self.phase: str = "board"
        # board | daily_double_wager | clue_reading | buzzing | answering | judging | reveal | final_wager | final_answer | final_reveal | finished
        self.columns: List[Dict[str, Any]] = []
        self.tiles: Dict[str, Dict[str, Any]] = {}  # key: f"{col}_{row}"
        self.controller_id: Optional[str] = None
        self.turn_order: List[str] = []
        self.turn_idx: int = 0
        self.is_picker_turn: bool = False
        self.active_tile_key: Optional[str] = None
        self.buzzed_player_id: Optional[str] = None
        self.attempted_ids: List[str] = []
        self.is_daily_double: bool = False
        self.current_wager: int = 0
        self.phase_ends_at: float = 0.0
        self.phase_duration: float = 0.0
        self.pending_judging: Optional[Dict[str, Any]] = None
        self.last_reveal: Optional[Dict[str, Any]] = None
        self.toast: Optional[str] = None
        self.toast_seq: int = 0
        self.sound_event: Optional[Dict[str, Any]] = None
        self.sound_seq: int = 0

        # Final Jeopardy
        self.final_category: Optional[Dict[str, Any]] = None
        self.final_question: Optional[Dict[str, Any]] = None
        self.final_wagers: Dict[str, int] = {}
        self.final_answers: Dict[str, str] = {}
        self.final_results: List[Dict[str, Any]] = []
        self.board_category_ids: List[str] = []
        self.selected_categories: List[str] = []

        # Stats
        self.stats: Dict[str, Dict[str, int]] = {}

    @classmethod
    def default_settings(cls) -> Dict[str, Any]:
        return {
            "difficulty": "mixed",
            "categoryCount": 5,
            "answerMode": "choice",
            "wrongPenalty": "minus",
            "dailyDouble": True,
            "finalJeopardy": True,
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
                "key": "categoryCount",
                "label": "Kategorier på brettet",
                "type": "select",
                "options": [
                    {"value": 4, "label": "4 kategorier (20 ruter)"},
                    {"value": 5, "label": "5 kategorier (25 ruter)"},
                    {"value": 6, "label": "6 kategorier (30 ruter)"},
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
                "key": "wrongPenalty",
                "label": "Feil svar",
                "type": "select",
                "options": [
                    {"value": "minus", "label": "Minuspoeng"},
                    {"value": "zero", "label": "0 poeng (ingen trekk)"},
                ],
            },
            {
                "key": "answerSeconds",
                "label": "Svartid",
                "type": "select",
                "options": [
                    {"value": 20, "label": "20 sek"},
                    {"value": 25, "label": "25 sek"},
                    {"value": 35, "label": "35 sek"},
                ],
            },
            {
                "key": "dailyDouble",
                "label": "Daily Double",
                "type": "toggle",
            },
            {
                "key": "finalJeopardy",
                "label": "Final Jeopardy",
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
        if raw.get("categoryCount") in (4, 5, 6, "4", "5", "6"):
            s["categoryCount"] = int(raw["categoryCount"])
        if raw.get("answerMode") in ("choice", "text"):
            s["answerMode"] = raw["answerMode"]
        if raw.get("wrongPenalty") in ("minus", "zero"):
            s["wrongPenalty"] = raw["wrongPenalty"]
        if raw.get("answerSeconds") in (15, 20, 25, 30, 35, "15", "20", "25", "30", "35"):
            s["answerSeconds"] = int(raw["answerSeconds"])
        if "dailyDouble" in raw:
            s["dailyDouble"] = bool(raw["dailyDouble"])
        if "finalJeopardy" in raw:
            s["finalJeopardy"] = bool(raw["finalJeopardy"])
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

    def _pick_board_categories(self, selected: List[str], count: int) -> List[str]:
        all_ids = [c["id"] for c in list_categories()]
        valid = [cid for cid in selected if get_category(cid)]
        chosen: List[str] = []
        pool = list(valid)
        random.shuffle(pool)
        chosen.extend(pool[:count])
        if len(chosen) < count:
            rest = [cid for cid in all_ids if cid not in chosen]
            random.shuffle(rest)
            chosen.extend(rest[: count - len(chosen)])
        return chosen[:count]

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
        self.stats = {p["id"]: {"correct": 0, "wrong": 0, "buzzWins": 0} for p in self.players}
        self.used_ids = used_ids
        self.selected_categories = list(selected_categories)

        cat_ids = self._pick_board_categories(selected_categories, self.settings["categoryCount"])
        self.board_category_ids = cat_ids
        self.columns = []
        self.tiles = {}

        dd_candidates: List[str] = []
        for col_idx, cid in enumerate(cat_ids):
            cat = get_category(cid)
            if not cat:
                continue
            qs = pick_jeopardy_column(cid, self.used_ids, difficulty_mode=self.settings["difficulty"])
            col_tiles = []
            for row_idx, q in enumerate(qs):
                self.used_ids.add(q["id"])
                key = f"{col_idx}_{row_idx}"
                value = ROW_VALUES[row_idx]
                tile = {
                    "key": key,
                    "col": col_idx,
                    "row": row_idx,
                    "value": value,
                    "categoryId": cat["id"],
                    "categoryName": cat["name"],
                    "categoryShortName": cat["shortName"],
                    "categoryColor": cat["color"],
                    "categoryIcon": cat["icon"],
                    "question": q,
                    "used": False,
                    "dailyDouble": False,
                    "winnerId": None,
                }
                self.tiles[key] = tile
                col_tiles.append(key)
                if row_idx >= 1:  # Rows 2..5 eligible for Daily Double
                    dd_candidates.append(key)
            self.columns.append({
                "col": col_idx,
                "id": cat["id"],
                "name": cat["name"],
                "shortName": cat["shortName"],
                "color": cat["color"],
                "icon": cat["icon"],
                "tileKeys": col_tiles,
            })

        if self.settings["dailyDouble"] and dd_candidates:
            dd_key = random.choice(dd_candidates)
            self.tiles[dd_key]["dailyDouble"] = True

        # Predictable round-robin turn order based on player join/podium order
        self.turn_order = [p["id"] for p in self.players]
        self.turn_idx = 0
        self.controller_id = self.turn_order[0] if self.turn_order else None
        self.is_picker_turn = False

        self.phase = "board"
        self.active_tile_key = None
        self.buzzed_player_id = None
        self.attempted_ids = []
        self.is_daily_double = False
        self.current_wager = 0
        self.pending_judging = None
        self.last_reveal = None
        self.final_category = None
        self.final_question = None
        self.final_wagers = {}
        self.final_answers = {}
        self.final_results = []
        self._set_timer(now, 0.0)
        self._emit_sound("start")

    def _active_tile(self) -> Optional[Dict[str, Any]]:
        if not self.active_tile_key:
            return None
        return self.tiles.get(self.active_tile_key)

    def _remaining_tiles(self) -> int:
        return sum(1 for t in self.tiles.values() if not t["used"])

    def _next_controller_id(self) -> Optional[str]:
        if len(self.turn_order) <= 1:
            return None
        return self.turn_order[(self.turn_idx + 1) % len(self.turn_order)]

    def _start_picker_answering(self, now: float) -> None:
        picker_id = self.controller_id or (self.players[0]["id"] if self.players else None)
        self.buzzed_player_id = picker_id
        self.is_picker_turn = True
        self.phase = "answering"
        self._set_timer(now, float(self.settings["answerSeconds"]))
        self._emit_sound("buzzer_open")

    def _max_wager_for(self, player_id: str) -> int:
        return max(500, self.scores.get(player_id, 0))

    def _select_tile(self, key: str, now: float) -> Tuple[bool, Optional[str]]:
        tile = self.tiles.get(key)
        if not tile:
            return False, "Ugyldig rute."
        if tile["used"]:
            return False, "Denne ruten er allerede spilt."
        self.active_tile_key = key
        self.attempted_ids = []
        self.buzzed_player_id = None
        self.pending_judging = None
        self.last_reveal = None
        self.is_daily_double = bool(tile["dailyDouble"])

        if self.is_daily_double:
            self.buzzed_player_id = self.controller_id or (self.players[0]["id"] if self.players else None)
            self.is_picker_turn = True
            self.current_wager = min(tile["value"], self._max_wager_for(self.buzzed_player_id or ""))
            self.phase = "daily_double_wager"
            self._set_timer(now, 25.0)
            self._emit_sound("daily_double")
            pname = self.player_map.get(self.buzzed_player_id or "", {}).get("name", "Spiller")
            self._emit_toast(f"Daily Double til {pname}!")
        else:
            self.buzzed_player_id = self.controller_id or (self.players[0]["id"] if self.players else None)
            self.is_picker_turn = True
            self.current_wager = tile["value"]
            self.phase = "clue_reading"
            self._set_timer(now, 5.5)
            self._emit_sound("tile_open")
        return True, None

    def _open_final_jeopardy(self, now: float) -> None:
        self.active_tile_key = None
        self.buzzed_player_id = None
        self.pending_judging = None
        self.is_daily_double = False
        all_cats = [c["id"] for c in list_categories()]
        pool = [cid for cid in self.selected_categories if get_category(cid) and cid not in self.board_category_ids]
        if not pool:
            pool = [cid for cid in all_cats if cid not in self.board_category_ids]
        if not pool:
            pool = list(self.board_category_ids) or all_cats
        random.shuffle(pool)
        picked_q = None
        picked_cat = None
        for cid in pool:
            q = pick_question(
                cid,
                self.used_ids,
                preferred_difficulty=5,
                difficulty_mode=self.settings["difficulty"],
                preferred_tier="hard" if self.settings["difficulty"] == "mixed" else self.settings["difficulty"],
            )
            if q:
                picked_q = q
                picked_cat = get_category(cid)
                break
        if not picked_q or not picked_cat:
            self.phase = "finished"
            self._emit_sound("finish")
            return
        self.used_ids.add(picked_q["id"])
        self.final_category = {
            "id": picked_cat["id"],
            "name": picked_cat["name"],
            "shortName": picked_cat["shortName"],
            "color": picked_cat["color"],
            "icon": picked_cat["icon"],
        }
        self.final_question = picked_q
        self.final_wagers = {}
        self.final_answers = {}
        self.final_results = []
        self.phase = "final_wager"
        self._set_timer(now, 30.0)
        self._emit_sound("final")
        self._emit_toast("Final Jeopardy! Sett innsatsen din.")

    def _advance_from_reveal(self, now: float) -> None:
        tile = self._active_tile()
        if tile:
            tile["used"] = True
        self.active_tile_key = None
        self.buzzed_player_id = None
        self.is_picker_turn = False
        self.pending_judging = None
        self.is_daily_double = False
        if self._remaining_tiles() <= 0:
            if self.settings["finalJeopardy"]:
                self._open_final_jeopardy(now)
            else:
                self.phase = "finished"
                self._set_timer(now, 0.0)
                self._emit_sound("finish")
        else:
            if self.turn_order:
                self.turn_idx = (self.turn_idx + 1) % len(self.turn_order)
                self.controller_id = self.turn_order[self.turn_idx]
            self.phase = "board"
            self._set_timer(now, 0.0)

    def _apply_verdict(
        self,
        player_id: str,
        submitted: str,
        correct: bool,
        match_type: str,
        now: float,
    ) -> None:
        tile = self._active_tile()
        if not tile:
            return
        value = self.current_wager if self.is_daily_double else tile["value"]
        delta = 0
        if correct:
            delta = value
            self.scores[player_id] = self.scores.get(player_id, 0) + delta
            self.stats[player_id]["correct"] += 1
            tile["used"] = True
            tile["winnerId"] = player_id
            self.last_reveal = {
                "tileKey": tile["key"],
                "categoryName": tile["categoryName"],
                "categoryColor": tile["categoryColor"],
                "value": value,
                "dailyDouble": self.is_daily_double,
                "question": tile["question"]["question"],
                "answer": tile["question"]["answer"],
                "fact": tile["question"]["fact"],
                "winnerId": player_id,
                "winnerName": self.player_map.get(player_id, {}).get("name", "Spiller"),
                "submitted": submitted,
                "correct": True,
                "matchType": match_type,
                "delta": delta,
                "lastPlayerId": player_id,
                "canOverride": self.settings["answerMode"] == "text",
                "attempts": list(self.last_reveal["attempts"]) + [{
                    "playerId": player_id,
                    "playerName": self.player_map.get(player_id, {}).get("name", "Spiller"),
                    "submitted": submitted,
                    "correct": True,
                    "delta": delta,
                }] if self.last_reveal and self.last_reveal.get("tileKey") == tile["key"] else [{
                    "playerId": player_id,
                    "playerName": self.player_map.get(player_id, {}).get("name", "Spiller"),
                    "submitted": submitted,
                    "correct": True,
                    "delta": delta,
                }],
            }
            self.phase = "reveal"
            self.pending_judging = None
            self._set_timer(now, 10.0)
            self._emit_sound("correct")
        else:
            if self.settings["wrongPenalty"] == "minus" or self.is_daily_double:
                delta = -value
                self.scores[player_id] = self.scores.get(player_id, 0) + delta
            self.stats[player_id]["wrong"] += 1
            if player_id not in self.attempted_ids:
                self.attempted_ids.append(player_id)

            prev_attempts = (
                list(self.last_reveal["attempts"])
                if self.last_reveal and self.last_reveal.get("tileKey") == tile["key"]
                else []
            )
            prev_attempts.append({
                "playerId": player_id,
                "playerName": self.player_map.get(player_id, {}).get("name", "Spiller"),
                "submitted": submitted,
                "correct": False,
                "delta": delta,
            })

            eligible_left = [p["id"] for p in self.players if p["id"] not in self.attempted_ids]
            self.pending_judging = None
            self._emit_sound("wrong")

            if (not self.is_daily_double) and eligible_left:
                # Store interim attempts on last_reveal? Keep separate until reveal
                self.last_reveal = {
                    "tileKey": tile["key"],
                    "categoryName": tile["categoryName"],
                    "categoryColor": tile["categoryColor"],
                    "value": value,
                    "dailyDouble": self.is_daily_double,
                    "question": tile["question"]["question"],
                    "answer": tile["question"]["answer"],
                    "fact": tile["question"]["fact"],
                    "winnerId": None,
                    "winnerName": None,
                    "submitted": submitted,
                    "correct": False,
                    "matchType": match_type,
                    "delta": delta,
                    "lastPlayerId": player_id,
                    "canOverride": False,
                    "attempts": prev_attempts,
                }
                self.is_picker_turn = False
                self.buzzed_player_id = None
                self.phase = "buzzing"
                self._set_timer(now, 12.0)
                pname = self.player_map.get(player_id, {}).get("name", "Spiller")
                penalty_txt = f" ({delta}p)" if delta < 0 else ""
                self._emit_toast(f"Feil av {pname}{penalty_txt}! Buzzeren er åpen – første som buzzer kan stjele!")
            else:
                tile["used"] = True
                self.last_reveal = {
                    "tileKey": tile["key"],
                    "categoryName": tile["categoryName"],
                    "categoryColor": tile["categoryColor"],
                    "value": value,
                    "dailyDouble": self.is_daily_double,
                    "question": tile["question"]["question"],
                    "answer": tile["question"]["answer"],
                    "fact": tile["question"]["fact"],
                    "winnerId": None,
                    "winnerName": None,
                    "submitted": submitted,
                    "correct": False,
                    "matchType": match_type,
                    "delta": delta,
                    "lastPlayerId": player_id,
                    "canOverride": self.settings["answerMode"] == "text",
                    "attempts": prev_attempts,
                }
                self.phase = "reveal"
                self._set_timer(now, 10.0)

    def _finish_final_answers(self, now: float) -> None:
        if not self.final_question:
            self.phase = "finished"
            return
        results: List[Dict[str, Any]] = []
        for p in self.players:
            pid = p["id"]
            wager = self.final_wagers.get(pid, 0)
            submitted = self.final_answers.get(pid, "")
            check = check_answer(self.final_question, submitted) if submitted else {"correct": False, "matchType": "none"}
            correct = bool(check["correct"])
            delta = wager if correct else -wager
            self.scores[pid] = self.scores.get(pid, 0) + delta
            if correct:
                self.stats[pid]["correct"] += 1
            else:
                self.stats[pid]["wrong"] += 1
            results.append({
                "playerId": pid,
                "name": p["name"],
                "color": p["color"],
                "avatar": p.get("avatar"),
                "wager": wager,
                "submitted": submitted,
                "correct": correct,
                "delta": delta,
                "newScore": self.scores[pid],
            })
        results.sort(key=lambda r: r["newScore"], reverse=True)
        self.final_results = results
        self.phase = "final_reveal"
        self._set_timer(now, 18.0)
        self._emit_sound("finish")

    def tick(self, now: float) -> bool:
        if self.phase in ("board", "finished"):
            return False
        if self.phase_ends_at <= 0 or now < self.phase_ends_at:
            return False

        if self.phase == "daily_double_wager":
            self.phase = "clue_reading"
            self._set_timer(now, 4.5)
            self._emit_sound("tile_open")
            return True

        if self.phase == "clue_reading":
            self._start_picker_answering(now)
            return True

        if self.phase == "buzzing":
            tile = self._active_tile()
            if tile:
                tile["used"] = True
                prev_attempts = (
                    list(self.last_reveal["attempts"])
                    if self.last_reveal and self.last_reveal.get("tileKey") == tile["key"]
                    else []
                )
                self.last_reveal = {
                    "tileKey": tile["key"],
                    "categoryName": tile["categoryName"],
                    "categoryColor": tile["categoryColor"],
                    "value": tile["value"],
                    "dailyDouble": False,
                    "question": tile["question"]["question"],
                    "answer": tile["question"]["answer"],
                    "fact": tile["question"]["fact"],
                    "winnerId": None,
                    "winnerName": None,
                    "submitted": "",
                    "correct": False,
                    "matchType": "timeout",
                    "delta": 0,
                    "lastPlayerId": None,
                    "canOverride": False,
                    "attempts": prev_attempts,
                }
            self.phase = "reveal"
            self._set_timer(now, 10.0)
            self._emit_sound("timeout")
            return True

        if self.phase == "answering":
            pid = self.buzzed_player_id
            if pid:
                self._apply_verdict(pid, "(tiden gikk ut)", False, "timeout", now)
            else:
                self._advance_from_reveal(now)
            return True

        if self.phase == "judging":
            pj = self.pending_judging
            if pj:
                self._apply_verdict(pj["playerId"], pj["submitted"], False, "rejected", now)
                return True
            self.phase = "reveal"
            return True

        if self.phase == "reveal":
            self._advance_from_reveal(now)
            return True

        if self.phase == "final_wager":
            for p in self.players:
                if p["id"] not in self.final_wagers:
                    self.final_wagers[p["id"]] = 0
            self.phase = "final_answer"
            self._set_timer(now, 40.0)
            self._emit_sound("buzzer_open")
            return True

        if self.phase == "final_answer":
            self._finish_final_answers(now)
            return True

        if self.phase == "final_reveal":
            self.phase = "finished"
            self._set_timer(now, 0.0)
            self._emit_sound("finish")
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

        if action == "pick_tile":
            if self.phase != "board":
                return False, "Kan ikke velge rute nå."
            if self.controller_id and player_id != self.controller_id:
                return False, "Det er ikke din tur til å velge rute."
            return self._select_tile(str(payload.get("tileKey") or ""), now)

        if action == "submit_wager":
            if self.phase == "daily_double_wager":
                if player_id != self.buzzed_player_id:
                    return False, "Ikke din Daily Double."
                max_w = self._max_wager_for(player_id)
                try:
                    w = int(payload.get("wager", 100))
                except (TypeError, ValueError):
                    w = 100
                self.current_wager = max(100, min(max_w, w))
                self.phase = "clue_reading"
                self._set_timer(now, 4.5)
                self._emit_sound("tile_open")
                return True, None
            if self.phase == "final_wager":
                if player_id in self.final_wagers:
                    return False, "Du har allerede låst innsatsen."
                max_w = self._max_wager_for(player_id)
                try:
                    w = int(payload.get("wager", 0))
                except (TypeError, ValueError):
                    w = 0
                self.final_wagers[player_id] = max(0, min(max_w, w))
                if len(self.final_wagers) >= len(self.players):
                    self.phase = "final_answer"
                    self._set_timer(now, 40.0)
                    self._emit_sound("buzzer_open")
                return True, None
            return False, "Kan ikke satse nå."

        if action == "buzz":
            if self.phase != "buzzing":
                return False, "Buzzeren er ikke åpen."
            if player_id in self.attempted_ids:
                return False, "Du har allerede prøvd denne ruten."
            self.is_picker_turn = False
            self.buzzed_player_id = player_id
            self.stats[player_id]["buzzWins"] += 1
            self.phase = "answering"
            self._set_timer(now, float(self.settings["answerSeconds"]))
            self._emit_sound("buzz")
            pname = self.player_map[player_id]["name"]
            self._emit_toast(f"{pname} buzzet inn for å stjele!")
            return True, None

        if action == "submit_answer":
            answer_text = str(payload.get("answer") or "").strip()
            if self.phase == "final_answer":
                if player_id in self.final_answers:
                    return False, "Du har allerede sendt svar."
                self.final_answers[player_id] = answer_text
                if len(self.final_answers) >= len(self.players):
                    self._finish_final_answers(now)
                return True, None

            if self.phase != "answering":
                return False, "Ikke svarfase nå."
            if player_id != self.buzzed_player_id:
                return False, "Det er ikke din tur til å svare."
            tile = self._active_tile()
            if not tile:
                return False, "Ingen aktiv rute."

            check = check_answer(tile["question"], answer_text)
            if check["correct"]:
                self._apply_verdict(player_id, answer_text, True, check["matchType"], now)
            elif self.settings["answerMode"] == "text" and answer_text:
                # Brief host-approval window before marking wrong; hide expected answer if rebounds remain
                has_rebound = (not self.is_daily_double) and any(
                    p["id"] not in self.attempted_ids and p["id"] != player_id
                    for p in self.players
                )
                self.pending_judging = {
                    "playerId": player_id,
                    "playerName": self.player_map[player_id]["name"],
                    "submitted": answer_text,
                    "expected": tile["question"]["answer"],
                    "hideExpected": has_rebound,
                    "similarity": check["similarity"],
                }
                self.phase = "judging"
                self._set_timer(now, 10.0)
                self._emit_sound("judge")
            else:
                self._apply_verdict(player_id, answer_text, False, check["matchType"], now)
            return True, None

        return False, "Ukjent handling."

    def handle_host_action(
        self,
        action: str,
        payload: Dict[str, Any],
        now: float,
    ) -> Tuple[bool, Optional[str]]:
        if action == "pick_tile":
            if self.phase != "board":
                return False, "Kan ikke velge rute nå."
            return self._select_tile(str(payload.get("tileKey") or ""), now)

        if action == "open_buzzer":
            if self.phase == "clue_reading":
                self._start_picker_answering(now)
                return True, None
            return False, "Ikke i lesefase."

        if action == "judge":
            if self.phase != "judging" or not self.pending_judging:
                return False, "Ingenting å vurdere."
            approve = bool(payload.get("approve"))
            pj = self.pending_judging
            self._apply_verdict(
                pj["playerId"],
                pj["submitted"],
                approve,
                "host_approved" if approve else "host_rejected",
                now,
            )
            return True, None

        if action == "override_reveal":
            if self.phase != "reveal" or not self.last_reveal:
                return False, "Kan ikke overstyre nå."
            pid = self.last_reveal.get("lastPlayerId")
            if not pid or pid not in self.scores:
                return False, "Ingen spiller å overstyre."
            was_correct = bool(self.last_reveal["correct"])
            val = int(self.last_reveal["value"])
            old_delta = int(self.last_reveal["delta"])
            if was_correct:
                new_delta = -val if (self.settings["wrongPenalty"] == "minus" or self.last_reveal["dailyDouble"]) else 0
                self.scores[pid] += (new_delta - old_delta)
                self.stats[pid]["correct"] = max(0, self.stats[pid]["correct"] - 1)
                self.stats[pid]["wrong"] += 1
                self.last_reveal["correct"] = False
                self.last_reveal["winnerId"] = None
                self.last_reveal["winnerName"] = None
                self.last_reveal["delta"] = new_delta
                t = self.tiles.get(self.last_reveal.get("tileKey") or "")
                if t and t.get("winnerId") == pid:
                    t["winnerId"] = None
                self._emit_sound("wrong")
            else:
                new_delta = val
                self.scores[pid] += (new_delta - old_delta)
                self.stats[pid]["wrong"] = max(0, self.stats[pid]["wrong"] - 1)
                self.stats[pid]["correct"] += 1
                self.last_reveal["correct"] = True
                self.last_reveal["winnerId"] = pid
                self.last_reveal["winnerName"] = self.player_map.get(pid, {}).get("name", "Spiller")
                self.last_reveal["delta"] = new_delta
                t = self.tiles.get(self.last_reveal.get("tileKey") or "")
                if t:
                    t["winnerId"] = pid
                self._emit_sound("correct")
            if self.last_reveal["attempts"]:
                self.last_reveal["attempts"][-1]["correct"] = self.last_reveal["correct"]
                self.last_reveal["attempts"][-1]["delta"] = self.last_reveal["delta"]
            self._set_timer(now, 8.0)
            return True, None

        if action == "override_final":
            if self.phase != "final_reveal" or self.settings["answerMode"] != "text":
                return False, "Kan ikke overstyre finalesvar nå."
            target_id = str(payload.get("playerId") or "")
            row = next((r for r in self.final_results if r["playerId"] == target_id), None)
            if not row or target_id not in self.scores:
                return False, "Fant ikke spilleren i finaleresultatet."
            wager = int(row.get("wager", 0))
            old_delta = int(row.get("delta", 0))
            if row["correct"]:
                new_delta = -wager
                row["correct"] = False
                self.stats[target_id]["correct"] = max(0, self.stats[target_id]["correct"] - 1)
                self.stats[target_id]["wrong"] += 1
                self._emit_sound("wrong")
            else:
                new_delta = wager
                row["correct"] = True
                self.stats[target_id]["wrong"] = max(0, self.stats[target_id]["wrong"] - 1)
                self.stats[target_id]["correct"] += 1
                self._emit_sound("correct")
            self.scores[target_id] = self.scores.get(target_id, 0) + (new_delta - old_delta)
            row["delta"] = new_delta
            row["newScore"] = self.scores[target_id]
            self.final_results.sort(key=lambda r: r["newScore"], reverse=True)
            self._set_timer(now, 10.0)
            return True, None

        if action == "next":
            if self.phase == "reveal":
                self._advance_from_reveal(now)
                return True, None
            if self.phase == "clue_reading":
                self._start_picker_answering(now)
                return True, None
            if self.phase == "final_reveal":
                self.phase = "finished"
                self._set_timer(now, 0.0)
                self._emit_sound("finish")
                return True, None
            return False, "Kan ikke gå videre nå."

        if action == "skip_to_final":
            if self.phase in ("board", "reveal"):
                self._open_final_jeopardy(now)
                return True, None
            return False, "Kan ikke hoppe til finale nå."

        return False, "Ukjent host-handling."

    def _serialize_board(self) -> List[Dict[str, Any]]:
        out = []
        for col in self.columns:
            out.append({
                "col": col["col"],
                "id": col["id"],
                "name": col["name"],
                "shortName": col["shortName"],
                "color": col["color"],
                "icon": col["icon"],
                "tiles": [
                    {
                        "key": k,
                        "value": self.tiles[k]["value"],
                        "used": self.tiles[k]["used"],
                        "winnerId": self.tiles[k]["winnerId"],
                    }
                    for k in col["tileKeys"]
                ],
            })
        return out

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
                "correct": st.get("correct", 0),
                "wrong": st.get("wrong", 0),
                "buzzWins": st.get("buzzWins", 0),
            })
        rows.sort(key=lambda r: (r["score"], r["correct"]), reverse=True)
        return rows

    def serialize_host(self, now: float) -> Dict[str, Any]:
        tile = self._active_tile()
        active_clue = None
        if tile and self.phase in ("daily_double_wager", "clue_reading", "buzzing", "answering", "judging"):
            active_clue = {
                "tileKey": tile["key"],
                "categoryId": tile["categoryId"],
                "categoryName": tile["categoryName"],
                "categoryColor": tile["categoryColor"],
                "categoryIcon": tile["categoryIcon"],
                "value": self.current_wager if self.is_daily_double else tile["value"],
                "baseValue": tile["value"],
                "dailyDouble": self.is_daily_double,
                "tier": tile["question"].get("tier"),
                "question": "" if self.phase == "daily_double_wager" else tile["question"]["question"],
                "choices": (
                    tile["question"]["choices"]
                    if (self.settings["answerMode"] == "choice" and self.phase in ("buzzing", "answering"))
                    else []
                ),
            }

        final_data = None
        if self.phase in ("final_wager", "final_answer", "final_reveal"):
            final_data = {
                "category": self.final_category,
                "tier": self.final_question.get("tier") if self.final_question else None,
                "question": self.final_question["question"] if (self.final_question and self.phase in ("final_answer", "final_reveal")) else "",
                "choices": (
                    self.final_question["choices"]
                    if (self.final_question and self.settings["answerMode"] == "choice" and self.phase == "final_answer")
                    else []
                ),
                "answer": self.final_question["answer"] if (self.final_question and self.phase == "final_reveal") else None,
                "fact": self.final_question["fact"] if (self.final_question and self.phase == "final_reveal") else None,
                "wageredIds": list(self.final_wagers.keys()),
                "answeredIds": list(self.final_answers.keys()),
                "results": self.final_results if self.phase == "final_reveal" else [],
                "canOverride": self.settings["answerMode"] == "text" if self.phase == "final_reveal" else False,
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
            "board": self._serialize_board(),
            "remainingTiles": self._remaining_tiles(),
            "controllerId": self.controller_id,
            "controllerName": self.player_map.get(self.controller_id or "", {}).get("name"),
            "controllerAvatar": self.player_map.get(self.controller_id or "", {}).get("avatar"),
            "nextControllerId": self._next_controller_id(),
            "nextControllerName": self.player_map.get(self._next_controller_id() or "", {}).get("name"),
            "turnOrder": [
                {
                    "id": pid,
                    "name": self.player_map[pid]["name"],
                    "color": self.player_map[pid]["color"],
                    "isCurrent": pid == self.controller_id,
                }
                for pid in self.turn_order
                if pid in self.player_map
            ],
            "buzzedPlayerId": self.buzzed_player_id,
            "buzzedPlayerName": self.player_map.get(self.buzzed_player_id or "", {}).get("name"),
            "buzzedPlayerAvatar": self.player_map.get(self.buzzed_player_id or "", {}).get("avatar"),
            "isPickerTurn": self.is_picker_turn,
            "attemptedIds": list(self.attempted_ids),
            "activeClue": active_clue,
            "pendingJudging": pending_judging_pub,
            "reveal": self.last_reveal if self.phase == "reveal" else None,
            "final": final_data,
            "timeLeft": max(0.0, round(self.phase_ends_at - now, 2)) if self.phase_ends_at > 0 else 0.0,
            "phaseDuration": self.phase_duration,
            "scores": dict(self.scores),
            "leaderboard": self._leaderboard(),
            "toast": self.toast,
            "toastSeq": self.toast_seq,
            "soundEvent": self.sound_event,
        }

    def serialize_player(self, player_id: str, now: float) -> Dict[str, Any]:
        tile = self._active_tile()
        active_clue = None
        if tile and self.phase in ("daily_double_wager", "clue_reading", "buzzing", "answering", "judging"):
            show_choices = (
                self.settings["answerMode"] == "choice"
                and self.phase == "answering"
                and self.buzzed_player_id == player_id
            )
            active_clue = {
                "tileKey": tile["key"],
                "categoryName": tile["categoryName"],
                "categoryColor": tile["categoryColor"],
                "value": self.current_wager if self.is_daily_double else tile["value"],
                "dailyDouble": self.is_daily_double,
                "tier": tile["question"].get("tier"),
                "question": "" if self.phase == "daily_double_wager" else tile["question"]["question"],
                "choices": tile["question"]["choices"] if show_choices else [],
            }

        final_data = None
        if self.phase in ("final_wager", "final_answer", "final_reveal"):
            my_result = next((r for r in self.final_results if r["playerId"] == player_id), None)
            final_data = {
                "category": self.final_category,
                "tier": self.final_question.get("tier") if self.final_question else None,
                "question": self.final_question["question"] if (self.final_question and self.phase in ("final_answer", "final_reveal")) else "",
                "choices": (
                    self.final_question["choices"]
                    if (self.final_question and self.settings["answerMode"] == "choice" and self.phase == "final_answer")
                    else []
                ),
                "hasWagered": player_id in self.final_wagers,
                "myWager": self.final_wagers.get(player_id),
                "hasAnswered": player_id in self.final_answers,
                "maxWager": self._max_wager_for(player_id),
                "answer": self.final_question["answer"] if (self.final_question and self.phase == "final_reveal") else None,
                "myResult": my_result if self.phase == "final_reveal" else None,
            }

        return {
            "modeId": self.mode_id,
            "phase": self.phase,
            "answerMode": self.settings["answerMode"],
            "board": self._serialize_board() if (self.phase == "board" and self.controller_id == player_id) else [],
            "controllerId": self.controller_id,
            "controllerName": self.player_map.get(self.controller_id or "", {}).get("name"),
            "isController": self.controller_id == player_id,
            "nextControllerId": self._next_controller_id(),
            "nextControllerName": self.player_map.get(self._next_controller_id() or "", {}).get("name"),
            "remainingTiles": self._remaining_tiles(),
            "buzzedPlayerId": self.buzzed_player_id,
            "buzzedPlayerName": self.player_map.get(self.buzzed_player_id or "", {}).get("name"),
            "isBuzzed": self.buzzed_player_id == player_id,
            "isPickerTurn": self.is_picker_turn,
            "hasAttempted": player_id in self.attempted_ids,
            "canBuzz": self.phase == "buzzing" and (player_id not in self.attempted_ids),
            "maxWager": self._max_wager_for(player_id),
            "activeClue": active_clue,
            "reveal": {
                "categoryName": self.last_reveal["categoryName"],
                "value": self.last_reveal["value"],
                "answer": self.last_reveal["answer"],
                "correct": self.last_reveal["correct"],
                "winnerId": self.last_reveal["winnerId"],
                "winnerName": self.last_reveal["winnerName"],
                "delta": next(
                    (a["delta"] for a in reversed(self.last_reveal["attempts"]) if a["playerId"] == player_id),
                    None,
                ),
            } if (self.phase == "reveal" and self.last_reveal) else None,
            "final": final_data,
            "timeLeft": max(0.0, round(self.phase_ends_at - now, 2)) if self.phase_ends_at > 0 else 0.0,
            "phaseDuration": self.phase_duration,
            "myScore": self.scores.get(player_id, 0),
            "leaderboard": self._leaderboard() if self.phase in ("finished", "final_reveal") else [],
        }

    def get_scores(self) -> Dict[str, int]:
        return dict(self.scores)

    def is_finished(self) -> bool:
        return self.phase == "finished"

