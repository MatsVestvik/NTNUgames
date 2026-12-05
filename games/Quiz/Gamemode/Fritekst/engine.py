"""
Unified Study Engine for NTNU Games "Studere"
Supports 3 gamemodes on the same auto-discovered syllabus subjects (Exphil, AlgDat, ...):
  1. fritekst  – Quiz (10s read -> write essay -> AI grades 0..1000 -> reveal)
  2. typeracer – Skriverace (10s read -> TypeRace modelAnswer -> WPM/acc score -> reveal)
  3. kombo     – Kombo (10s read -> TypeRace the question -> answer it -> AI grades with
                 minus points for poor answers + TypeRace speed bonus -> reveal)
"""

import json
import random
import re
import threading
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from games.Quiz.Gamemode.Fritekst.grader import grade_answers, is_gemini_configured


INFO_DIR = Path(__file__).resolve().parents[2] / "Info"
READING_SECONDS = 10.0
MAX_TYPERACER_SECONDS = 240.0
KOMBO_TYPING_GRACE_SECONDS = 90.0
KOMBO_PASS_THRESHOLD = 400  # AI score < 400 yields minus points (-400..0)


def normalize_typing_text(raw: str) -> str:
    """Convert syllabus text into clean Norwegian keyboard-typable text."""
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
    return re.sub(r"\s+", " ", text).strip()


def load_essay_questions(subject_id: str, subject_data: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Load dedicated open-ended questions if present, otherwise synthesize from multiple-choice bank."""
    essay_path = INFO_DIR / subject_id.upper() / "essay_questions.json"
    if essay_path.is_file():
        try:
            data = json.loads(essay_path.read_text(encoding="utf-8"))
            qs = data.get("questions", [])
            if isinstance(qs, list) and qs:
                return qs
        except Exception:
            pass

    synthesized: List[Dict[str, Any]] = []
    for q in subject_data.get("questions", []):
        tier = int(q.get("tier", 3))
        diff = "easy" if tier <= 2 else ("medium" if tier == 3 else "hard")
        correct_opt = ""
        opts = q.get("options") or []
        cidx = int(q.get("correctIndex", 0))
        if 0 <= cidx < len(opts):
            correct_opt = opts[cidx]
        explanation = q.get("explanation", "")
        synthesized.append({
            "id": f"syn_{q.get('id', len(synthesized))}",
            "category": q.get("category", ""),
            "difficulty": diff,
            "source": q.get("source", ""),
            "prompt": f"{q.get('question', '')} Begrunn og forklar kort.",
            "modelAnswer": f"{correct_opt}. {explanation}".strip(),
            "keyPoints": [kp.strip() for kp in explanation.split(".") if len(kp.strip()) > 12][:4],
        })
    return synthesized


def compute_kombo_quiz_points(ai_score: int) -> int:
    """
    Convert 0..1000 AI answer quality into signed Kombo points:
    - ai_score < 400: minus points from -400 (blank/terrible) up to -1 (399)
    - ai_score >= 400: positive points from 0 (400) up to +1000 (1000)
    """
    clamped = max(0, min(1000, int(ai_score)))
    if clamped < KOMBO_PASS_THRESHOLD:
        return -(KOMBO_PASS_THRESHOLD - clamped)
    return int(round(((clamped - KOMBO_PASS_THRESHOLD) / (1000 - KOMBO_PASS_THRESHOLD)) * 1000))


class FritekstEngine:
    def __init__(
        self,
        subject_data: Dict[str, Any],
        players: Dict[str, Dict[str, Any]],
        player_order: List[str],
        settings: Dict[str, Any],
        on_async_update: Optional[Callable[[], None]] = None,
    ) -> None:
        self.subject_data = subject_data
        self.players = players
        self.player_order = list(player_order)
        self.settings = settings
        self.on_async_update = on_async_update
        self._grade_lock = threading.Lock()

        gm = str(settings.get("gamemode", "fritekst")).lower().strip()
        if gm not in ("fritekst", "typeracer", "kombo"):
            gm = "fritekst"
        self.gamemode = gm

        self.total_rounds = max(1, min(10, int(settings.get("essayRounds", 3))))
        self.difficulty = str(settings.get("difficulty", "medium")).lower()
        if self.difficulty not in ("easy", "medium", "hard", "mixed"):
            self.difficulty = "medium"
        qt = str(settings.get("questionType", "all")).lower().strip()
        self.question_type = qt if qt in ("all", "begrep", "kort", "drofting", "flervalg", "eksempel_kortsvar") else "all"
        self.timer_sec = max(30, min(600, int(settings.get("timer", 120))))

        all_cats = self.subject_data.get("categories", [])
        selected_ids = settings.get("categories") or [c["id"] for c in all_cats]
        self.categories = [c for c in all_cats if c["id"] in selected_ids]
        if not self.categories:
            self.categories = list(all_cats)
        self.cat_by_id = {c["id"]: c for c in self.categories}

        subj_id = str(settings.get("subject", "EXPHIL")).upper()
        self.essay_pool = load_essay_questions(subj_id, subject_data)
        self.used_ids: set = set()

        self.current_round = 0
        self.phase = "reading"  # reading | writing | racing | grading | reveal | finished
        self.active_question: Optional[Dict[str, Any]] = None
        self.active_race_text: str = ""
        self.active_options: List[str] = []
        self.active_correct_index: Optional[int] = None
        self.mc_choices: Dict[str, int] = {}
        self.submissions: Dict[str, str] = {}
        self.locked_ids: set = set()
        self.ready_read_ids: set = set()
        self.ready_next_ids: set = set()
        self.race_progress: Dict[str, Dict[str, Any]] = {}
        self.finish_order: List[str] = []
        self.race_started_at: float = 0.0

        self.round_grades: Dict[str, Dict[str, Any]] = {}
        self.grader_label: str = "Gemini KI" if is_gemini_configured() else "Lokal vurdering"
        self.grading_round_token: int = 0

        self.phase_started_at: float = time.time()
        self.phase_deadline: Optional[float] = None
        self.last_event: str = ""
        self.history: List[Dict[str, Any]] = []

        self._start_next_round()

    def _pick_question(self) -> Optional[Dict[str, Any]]:
        base_pool = list(self.essay_pool)
        if self.gamemode in ("typeracer", "kombo"):
            # TypeRacer & Kombo require prose passages rather than multiple-choice options
            prose_pool = [q for q in base_pool if (q.get("type") or "kort") != "flervalg"]
            if prose_pool:
                base_pool = prose_pool
            if self.question_type in ("begrep", "kort", "drofting", "eksempel_kortsvar"):
                typed = [q for q in base_pool if (q.get("type") or "kort") == self.question_type]
                if typed:
                    base_pool = typed
        elif self.question_type in ("begrep", "kort", "drofting", "flervalg", "eksempel_kortsvar"):
            typed = [q for q in base_pool if (q.get("type") or "kort") == self.question_type]
            if typed:
                base_pool = typed

        selected_cat_ids = {c["id"] for c in self.categories}
        in_cats = [q for q in base_pool if q.get("category") in selected_cat_ids]
        if not in_cats:
            in_cats = base_pool
        if not in_cats:
            return None

        if self.difficulty != "mixed":
            pool = [q for q in in_cats if q.get("difficulty") == self.difficulty and q["id"] not in self.used_ids]
            if not pool:
                pool = [q for q in in_cats if q["id"] not in self.used_ids]
            if not pool:
                pool = [q for q in in_cats if q.get("difficulty") == self.difficulty]
        else:
            pool = [q for q in in_cats if q["id"] not in self.used_ids]

        if not pool:
            pool = in_cats

        chosen = random.choice(pool)
        self.used_ids.add(chosen["id"])
        return chosen

    def _init_race_progress(self) -> None:
        self.finish_order = []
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
                "racePoints": 0,
            }
            for pid in self.player_order
        }

    def _start_next_round(self) -> None:
        self.current_round += 1
        if self.current_round > self.total_rounds:
            self.phase = "finished"
            self.phase_deadline = None
            return

        q = self._pick_question()
        if not q:
            self.phase = "finished"
            self.phase_deadline = None
            return

        self.active_question = q
        self.active_options = []
        self.active_correct_index = None
        self.mc_choices = {}

        if self.gamemode in ("typeracer", "kombo"):
            self.active_race_text = normalize_typing_text(q.get("modelAnswer") or "")
        else:
            self.active_race_text = ""

        self.submissions = {pid: "" for pid in self.player_order}
        self.locked_ids = set()
        self.ready_read_ids = set()
        self.ready_next_ids = set()
        self.round_grades = {}
        self._init_race_progress()

        now = time.time()
        if (q.get("type") or "kort") == "flervalg" and self.gamemode == "fritekst":
            raw_opts = list(q.get("options") or [])
            orig_correct = int(q.get("correctIndex", 0))
            indexed = list(enumerate(raw_opts))
            random.shuffle(indexed)
            self.active_options = [txt for _, txt in indexed]
            self.active_correct_index = next(
                (i for i, (orig_i, _) in enumerate(indexed) if orig_i == orig_correct),
                0,
            )
            self.phase = "writing"
            self.phase_started_at = now
            self.phase_deadline = now + self.timer_sec
            self.race_started_at = 0.0
            self.last_event = f"Runde {self.current_round}/{self.total_rounds} – analyser koden og velg riktig kompleksitet!"
            return

        self.phase = "reading"
        self.phase_started_at = now
        self.phase_deadline = now + READING_SECONDS
        self.race_started_at = 0.0
        self.last_event = f"Runde {self.current_round}/{self.total_rounds} – les oppgaven ({int(READING_SECONDS)}s)!"

    def _begin_active_phase(self) -> None:
        if self.phase != "reading":
            return
        now = time.time()
        self.phase_started_at = now
        self.ready_read_ids.clear()

        if self.gamemode == "fritekst":
            self.phase = "writing"
            self.phase_deadline = now + self.timer_sec
            self.last_event = f"Runde {self.current_round}/{self.total_rounds} – skriv svaret ditt!"
        elif self.gamemode == "typeracer":
            self.phase = "racing"
            self.race_started_at = now
            self.phase_deadline = now + MAX_TYPERACER_SECONDS
            self.last_event = f"Runde {self.current_round}/{self.total_rounds} – skriv teksten så raskt du kan!"
        else:  # kombo
            self.phase = "racing"
            self.race_started_at = now
            self.phase_deadline = now + self.timer_sec + KOMBO_TYPING_GRACE_SECONDS
            self.last_event = f"Runde {self.current_round}/{self.total_rounds} – typerace fasiten og svar fra hukommelsen!"

    def _finish_typeracer_round(self) -> None:
        if self.phase != "racing" or self.gamemode != "typeracer":
            return
        question = dict(self.active_question or {})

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
        rank_counter = len(self.finish_order)
        for pid in unfinished:
            rank_counter += 1
            pr = self.race_progress.get(pid)
            if pr:
                pr["finishRank"] = rank_counter
                pr["racePoints"] = int(round(pr.get("wpm", 0) * 6.0 * (pr.get("progressPct", 0.0) / 100.0)))

        self.round_grades = {}
        results_map: Dict[str, bool] = {}
        for pid in self.player_order:
            pr = self.race_progress.get(pid) or {}
            pts = int(pr.get("racePoints", 0))
            wpm = int(pr.get("wpm", 0))
            acc = int(pr.get("accuracy", 100))
            if pid in self.players:
                self.players[pid]["score"] += pts
                self.players[pid]["answeredCount"] = self.players[pid].get("answeredCount", 0) + 1
                if pr.get("finished"):
                    self.players[pid]["correctCount"] = self.players[pid].get("correctCount", 0) + 1
            results_map[pid] = bool(pr.get("finished"))

            t_str = f" på {pr['finishTime']:.1f}s" if pr.get("finishTime") is not None else ""
            fb = f"{wpm} WPM • {acc}% presisjon{t_str}" if pr.get("finished") else f"Ikke fullført ({pr.get('progressPct', 0):.0f}%)"
            self.round_grades[pid] = {
                "score": pts,
                "racePoints": pts,
                "raceWpm": wpm,
                "raceAccuracy": acc,
                "raceRank": pr.get("finishRank"),
                "finishTime": pr.get("finishTime"),
                "mistakes": pr.get("mistakes", 0),
                "finished": bool(pr.get("finished")),
                "feedback": fb,
                "strengths": [],
                "missing": [],
            }

        c_name = self.cat_by_id.get(question.get("category", ""), {}).get("name", question.get("category", ""))
        self.history.append({
            "round": self.current_round,
            "type": question.get("type", "kort"),
            "question": question.get("prompt", ""),
            "code": question.get("code", ""),
            "category": c_name,
            "source": question.get("source", ""),
            "correctAnswer": "Skriverace-tekst",
            "explanation": self.active_race_text or question.get("modelAnswer", ""),
            "value": f"Løp {self.current_round}",
            "results": results_map,
        })

        self.grader_label = "Skriverace"
        self.phase = "reveal"
        self.ready_next_ids = set()
        self.phase_started_at = time.time()
        self.phase_deadline = None
        self.last_event = f"Løp {self.current_round} fullført!"

    def _grade_mc_round(self) -> None:
        if self.phase != "writing" or not self.active_question:
            return
        question = dict(self.active_question)
        cidx = self.active_correct_index if self.active_correct_index is not None else 0
        correct_text = (
            self.active_options[cidx]
            if 0 <= cidx < len(self.active_options)
            else ""
        )

        self.round_grades = {}
        results_map: Dict[str, bool] = {}
        for pid in self.player_order:
            choice = self.mc_choices.get(pid)
            is_correct = choice is not None and choice == cidx
            score = 1000 if is_correct else 0
            choice_text = (
                self.active_options[choice]
                if (choice is not None and 0 <= choice < len(self.active_options))
                else ""
            )

            if pid in self.players:
                self.players[pid]["score"] += score
                self.players[pid]["answeredCount"] = self.players[pid].get("answeredCount", 0) + 1
                if is_correct:
                    self.players[pid]["correctCount"] = self.players[pid].get("correctCount", 0) + 1
            results_map[pid] = is_correct

            if is_correct:
                fb = f"Riktig! Kjøretiden er {correct_text}."
            elif choice_text:
                fb = f"Ikke helt. Du valgte {choice_text}, riktig svar er {correct_text}."
            else:
                fb = f"Ingen svar avgitt. Riktig svar er {correct_text}."

            self.round_grades[pid] = {
                "score": score,
                "isCorrect": is_correct,
                "choiceIndex": choice,
                "choiceText": choice_text,
                "correctIndex": cidx,
                "correctText": correct_text,
                "feedback": fb,
                "strengths": [],
                "missing": [],
                "errors": [],
            }

        c_name = self.cat_by_id.get(question.get("category", ""), {}).get("name", question.get("category", ""))
        self.history.append({
            "round": self.current_round,
            "type": "flervalg",
            "category": c_name,
            "difficulty": question.get("difficulty", "medium"),
            "source": question.get("source", ""),
            "question": question.get("prompt", ""),
            "code": question.get("code", ""),
            "correctAnswer": correct_text,
            "explanation": question.get("modelAnswer", ""),
            "value": f"Runde {self.current_round}",
            "results": results_map,
        })

        self.grader_label = "Flervalg (fasit)"
        self.phase = "reveal"
        self.ready_next_ids = set()
        self.phase_started_at = time.time()
        self.phase_deadline = None
        self.last_event = f"Fasit klar – riktig svar: {correct_text}"

    def _start_grading(self) -> None:
        with self._grade_lock:
            if self.phase not in ("writing", "racing"):
                return
            self.phase = "grading"
            self.phase_deadline = None
            self.grading_round_token += 1
            token = self.grading_round_token
            question_snapshot = dict(self.active_question or {})
            subs_snapshot = {pid: self.submissions.get(pid, "") for pid in self.player_order}
            names_snapshot = {pid: self.players.get(pid, {}).get("name", "Spiller") for pid in self.player_order}
            diff_snapshot = question_snapshot.get("difficulty", self.difficulty)
            race_snapshot = {pid: dict(self.race_progress.get(pid) or {}) for pid in self.player_order}
            self.last_event = "KI-agent vurderer svarene..."

        t = threading.Thread(
            target=self._run_grading_worker,
            args=(token, question_snapshot, subs_snapshot, names_snapshot, diff_snapshot, race_snapshot),
            daemon=True,
        )
        t.start()

    def _run_grading_worker(
        self,
        token: int,
        question: Dict[str, Any],
        subs: Dict[str, str],
        names: Dict[str, str],
        difficulty: str,
        race_snapshot: Dict[str, Dict[str, Any]],
    ) -> None:
        grades, label = grade_answers(question, subs, names, difficulty)
        with self._grade_lock:
            if token != self.grading_round_token or self.phase != "grading":
                return

            enriched: Dict[str, Dict[str, Any]] = {}
            results_map: Dict[str, bool] = {}

            for pid in self.player_order:
                g = dict(grades.get(pid) or {"score": 0, "feedback": "Ingen vurdering.", "strengths": [], "missing": []})
                ai_score = max(0, min(1000, int(g.get("score", 0))))

                if self.gamemode == "kombo":
                    pr = race_snapshot.get(pid) or {}
                    race_pts = int(pr.get("racePoints", 0)) if pr.get("finished") else 0
                    quiz_pts = compute_kombo_quiz_points(ai_score)
                    total_pts = race_pts + quiz_pts
                    g["aiScore"] = ai_score
                    g["quizPoints"] = quiz_pts
                    g["racePoints"] = race_pts
                    g["raceWpm"] = int(pr.get("wpm", 0))
                    g["raceAccuracy"] = int(pr.get("accuracy", 100))
                    g["raceRank"] = pr.get("finishRank")
                    g["raceFinished"] = bool(pr.get("finished"))
                    g["score"] = total_pts
                    pts_to_add = total_pts
                    passed = ai_score >= KOMBO_PASS_THRESHOLD
                else:
                    g["aiScore"] = ai_score
                    g["quizPoints"] = ai_score
                    g["score"] = ai_score
                    pts_to_add = ai_score
                    passed = ai_score >= 500

                enriched[pid] = g
                if pid in self.players:
                    self.players[pid]["score"] += pts_to_add
                    self.players[pid]["answeredCount"] = self.players[pid].get("answeredCount", 0) + 1
                    if passed:
                        self.players[pid]["correctCount"] = self.players[pid].get("correctCount", 0) + 1
                results_map[pid] = passed

            self.round_grades = enriched
            self.grader_label = label

            c_name = self.cat_by_id.get(question.get("category", ""), {}).get("name", question.get("category", ""))
            self.history.append({
                "round": self.current_round,
                "type": question.get("type", "kort"),
                "question": question.get("prompt", ""),
                "code": question.get("code", ""),
                "category": c_name,
                "source": question.get("source", ""),
                "correctAnswer": f"Løsningsforslag ({question.get('difficulty', 'medium')})",
                "explanation": question.get("modelAnswer", ""),
                "value": f"Runde {self.current_round}",
                "results": results_map,
            })

            self.phase = "reveal"
            self.ready_next_ids = set()
            self.phase_started_at = time.time()
            self.phase_deadline = None
            self.last_event = f"Vurdering ferdig – {label}"

        if self.on_async_update:
            try:
                self.on_async_update()
            except Exception:
                pass

    def tick(self) -> bool:
        now = time.time()
        if self.phase_deadline and now >= self.phase_deadline:
            if self.phase == "reading":
                self._begin_active_phase()
                return True
            if self.phase == "writing":
                if (self.active_question or {}).get("type") == "flervalg":
                    self._grade_mc_round()
                else:
                    self._start_grading()
                return True
            if self.phase == "racing":
                if self.gamemode == "typeracer":
                    self._finish_typeracer_round()
                else:
                    self._start_grading()
                return True
        return False

    def handle_action(self, player_id: str, is_host: bool, action: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        self.tick()

        if action == "ready_read":
            if self.phase != "reading" or player_id not in self.players:
                return {"ok": True}
            if player_id in self.ready_read_ids:
                self.ready_read_ids.discard(player_id)
            else:
                self.ready_read_ids.add(player_id)
            if self.player_order and all(pid in self.ready_read_ids for pid in self.player_order):
                self._begin_active_phase()
            return {"ok": True}

        if action == "race_progress":
            if self.phase != "racing" or self.gamemode not in ("typeracer", "kombo") or player_id not in self.players:
                return {"ok": True}
            pr = self.race_progress.setdefault(player_id, {
                "charIndex": 0, "progressPct": 0.0, "wpm": 0, "accuracy": 100,
                "mistakes": 0, "finished": False, "finishRank": None, "finishTime": None, "racePoints": 0,
            })
            if pr["finished"]:
                return {"ok": True}

            total_chars = max(1, len(self.active_race_text))
            char_idx = max(0, min(total_chars, int(payload.get("charIndex", 0) or 0)))
            mistakes = max(0, int(payload.get("mistakes", 0) or 0))
            accuracy = max(0, min(100, int(round(float(payload.get("accuracy", 100) or 100)))))
            elapsed = max(0.5, time.time() - (self.race_started_at or self.phase_started_at))
            wpm = max(0, min(260, int(round((char_idx / 5.0) / (elapsed / 60.0)))))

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

                n_players = len(self.player_order)
                if self.gamemode == "typeracer":
                    place_bonus = max(0, (4 - rank) * 30) if n_players > 1 and rank <= 3 else 0
                    pr["racePoints"] = int(round(wpm * 8.0 * (accuracy / 100.0))) + place_bonus
                    if all((self.race_progress.get(pid) or {}).get("finished") for pid in self.player_order):
                        self._finish_typeracer_round()
                        return {"ok": True}
                else:  # kombo
                    place_bonus = max(0, (4 - rank) * 20) if n_players > 1 and rank <= 3 else 0
                    pr["racePoints"] = min(400, int(round(wpm * 3.5 * (accuracy / 100.0)))) + place_bonus

            return {"ok": True}

        if action == "save_draft":
            can_write = (self.phase == "writing") or (
                self.phase == "racing"
                and self.gamemode == "kombo"
                and (self.race_progress.get(player_id) or {}).get("finished")
            )
            if not can_write or player_id not in self.players:
                return {"ok": False, "error": "Kan bare lagre utkast i skrivefasen."}
            if player_id in self.locked_ids:
                return {"ok": True}
            text = str(payload.get("text", ""))[:3000]
            self.submissions[player_id] = text
            return {"ok": True, "silent": True}

        if action == "submit_choice":
            if self.phase != "writing" or (self.active_question or {}).get("type") != "flervalg":
                return {"ok": False, "error": "Kan bare velge alternativ i flervalgsrunden."}
            if player_id not in self.players:
                return {"ok": False, "error": "Ugyldig spiller."}
            choice_idx = payload.get("choiceIndex")
            if isinstance(choice_idx, bool) or not isinstance(choice_idx, int) or not (0 <= choice_idx < len(self.active_options)):
                return {"ok": False, "error": "Ugyldig svaralternativ."}
            self.mc_choices[player_id] = choice_idx
            self.locked_ids.add(player_id)
            if self.player_order and all(pid in self.locked_ids for pid in self.player_order):
                self._grade_mc_round()
            return {"ok": True}

        if action == "submit_answer":
            if (self.active_question or {}).get("type") == "flervalg" and self.phase == "writing":
                choice_idx = payload.get("choiceIndex")
                if not isinstance(choice_idx, bool) and isinstance(choice_idx, int) and 0 <= choice_idx < len(self.active_options):
                    self.mc_choices[player_id] = choice_idx
                    self.locked_ids.add(player_id)
                    if self.player_order and all(pid in self.locked_ids for pid in self.player_order):
                        self._grade_mc_round()
                    return {"ok": True}
            can_write = (self.phase == "writing") or (
                self.phase == "racing"
                and self.gamemode == "kombo"
                and (self.race_progress.get(player_id) or {}).get("finished")
            )
            if not can_write or player_id not in self.players:
                return {"ok": False, "error": "Fullfør typerace før du sender inn svar."}
            text = str(payload.get("text", ""))[:3000]
            self.submissions[player_id] = text
            self.locked_ids.add(player_id)
            if self.player_order and all(pid in self.locked_ids for pid in self.player_order):
                self._start_grading()
            return {"ok": True}

        if action == "unlock_answer":
            can_unlock = self.phase == "writing" or (self.phase == "racing" and self.gamemode == "kombo")
            if not can_unlock or player_id not in self.players:
                return {"ok": False, "error": "Skrivefasen er avsluttet."}
            self.locked_ids.discard(player_id)
            return {"ok": True}

        if action in ("force_grade", "force_finish_writing"):
            if not is_host:
                return {"ok": False, "error": "Bare verten kan avslutte runden tidlig."}
            if self.phase == "writing":
                if (self.active_question or {}).get("type") == "flervalg":
                    self._grade_mc_round()
                else:
                    self._start_grading()
            elif self.phase == "racing" and self.gamemode == "kombo":
                self._start_grading()
            elif self.phase == "racing" and self.gamemode == "typeracer":
                self._finish_typeracer_round()
            return {"ok": True}

        if action == "ready_next":
            if self.phase != "reveal" or player_id not in self.players:
                return {"ok": False, "error": "Kan bare markere klar etter vurdering."}
            if player_id in self.ready_next_ids:
                self.ready_next_ids.discard(player_id)
            else:
                self.ready_next_ids.add(player_id)
            if self.player_order and all(pid in self.ready_next_ids for pid in self.player_order):
                self._start_next_round()
            return {"ok": True}

        if action == "next_step":
            if not is_host:
                return {"ok": False, "error": "Bare verten kan gå videre."}
            if self.phase == "reveal":
                self._start_next_round()
                return {"ok": True}
            return {"ok": False, "error": "Kan ikke gå videre nå."}

        return {"ok": False, "error": f"Ukjent handling: {action}"}

    def get_public_state(self, viewer_id: Optional[str] = None) -> Dict[str, Any]:
        self.tick()
        q = self.active_question
        reveal = self.phase in ("reveal", "finished")
        cat_obj = self.cat_by_id.get((q or {}).get("category", ""), {})

        my_race = self.race_progress.get(viewer_id) if viewer_id else None

        pub_question = None
        if q and self.phase in ("reading", "writing", "racing", "grading", "reveal"):
            pub_question = {
                "id": q.get("id"),
                "type": q.get("type", "kort"),
                "category": q.get("category"),
                "categoryName": cat_obj.get("name", q.get("category", "")),
                "difficulty": q.get("difficulty", "medium"),
                "source": q.get("source", ""),
                "prompt": q.get("prompt", ""),
                "code": q.get("code", ""),
            }
            if q.get("type") == "flervalg":
                pub_question["options"] = list(self.active_options)
                if reveal and self.active_correct_index is not None:
                    pub_question["correctIndex"] = self.active_correct_index
                    if 0 <= self.active_correct_index < len(self.active_options):
                        pub_question["correctText"] = self.active_options[self.active_correct_index]
            if self.gamemode == "typeracer":
                pub_question["raceText"] = self.active_race_text
                pub_question["raceWordCount"] = len(self.active_race_text.split())
            elif self.gamemode == "kombo":
                # Show fasit while reading or typing it; hide it immediately once finished so player recalls from memory!
                if self.phase == "reading" or (self.phase == "racing" and not (my_race and my_race.get("finished"))):
                    pub_question["raceText"] = self.active_race_text
                    pub_question["raceWordCount"] = len(self.active_race_text.split())
            if reveal:
                pub_question["modelAnswer"] = q.get("modelAnswer", "")
                pub_question["keyPoints"] = q.get("keyPoints", [])

        race_lanes = []
        if self.gamemode in ("typeracer", "kombo"):
            for pid in self.player_order:
                p = self.players.get(pid, {})
                pr = self.race_progress.get(pid) or {}
                race_lanes.append({
                    "playerId": pid,
                    "name": p.get("name", "Spiller"),
                    "color": p.get("color", "#38bdf8"),
                    "progressPct": pr.get("progressPct", 0.0),
                    "wpm": pr.get("wpm", 0),
                    "accuracy": pr.get("accuracy", 100),
                    "mistakes": pr.get("mistakes", 0),
                    "finished": bool(pr.get("finished", False)),
                    "finishRank": pr.get("finishRank"),
                    "finishTime": pr.get("finishTime"),
                    "racePoints": pr.get("racePoints", 0),
                    "locked": pid in self.locked_ids,
                })

        round_results = []
        if reveal:
            for pid in self.player_order:
                p = self.players.get(pid, {})
                g = self.round_grades.get(pid) or {"score": 0, "feedback": "", "strengths": [], "missing": []}
                round_results.append({
                    "playerId": pid,
                    "name": p.get("name", "Spiller"),
                    "color": p.get("color", "#38bdf8"),
                    "totalScore": p.get("score", 0),
                    "answer": self.submissions.get(pid, ""),
                    "score": g.get("score", 0),
                    "aiScore": g.get("aiScore"),
                    "quizPoints": g.get("quizPoints"),
                    "racePoints": g.get("racePoints"),
                    "raceWpm": g.get("raceWpm"),
                    "raceAccuracy": g.get("raceAccuracy"),
                    "raceRank": g.get("raceRank"),
                    "finishTime": g.get("finishTime"),
                    "mistakes": g.get("mistakes", 0),
                    "isCorrect": g.get("isCorrect"),
                    "choiceIndex": g.get("choiceIndex"),
                    "choiceText": g.get("choiceText"),
                    "correctIndex": g.get("correctIndex"),
                    "correctText": g.get("correctText"),
                    "feedback": g.get("feedback", ""),
                    "strengths": g.get("strengths", []),
                    "missing": g.get("missing", []),
                    "errors": g.get("errors", []),
                })
            round_results.sort(key=lambda r: (-r["score"], -r["totalScore"]))

        now = time.time()
        remaining = max(0.0, round(self.phase_deadline - now, 1)) if self.phase_deadline else None
        if self.phase == "reading":
            timer_total = READING_SECONDS
        elif self.phase == "writing":
            timer_total = self.timer_sec
        elif self.phase == "racing" and self.gamemode == "kombo":
            timer_total = self.timer_sec + KOMBO_TYPING_GRACE_SECONDS
        else:
            timer_total = 0

        return {
            "gamemode": self.gamemode,
            "phase": self.phase,
            "currentRound": self.current_round,
            "totalRounds": self.total_rounds,
            "difficulty": self.difficulty,
            "readingTotal": READING_SECONDS,
            "timerTotal": timer_total,
            "timeRemaining": remaining,
            "question": pub_question,
            "raceLanes": race_lanes,
            "myRaceFinished": bool(my_race and my_race.get("finished")),
            "myRacePoints": int(my_race.get("racePoints", 0)) if my_race else 0,
            "myRaceWpm": int(my_race.get("wpm", 0)) if my_race else 0,
            "myRaceAccuracy": int(my_race.get("accuracy", 100)) if my_race else 100,
            "lockedIds": list(self.locked_ids),
            "readyReadIds": list(self.ready_read_ids),
            "myReadyRead": bool(viewer_id and viewer_id in self.ready_read_ids),
            "readyNextIds": list(self.ready_next_ids),
            "myReadyNext": bool(viewer_id and viewer_id in self.ready_next_ids),
            "mySubmission": self.submissions.get(viewer_id, "") if viewer_id else "",
            "myChoice": self.mc_choices.get(viewer_id) if viewer_id else None,
            "myLocked": bool(viewer_id and viewer_id in self.locked_ids),
            "roundResults": round_results,
            "graderLabel": self.grader_label,
            "geminiConfigured": is_gemini_configured(),
            "lastEvent": self.last_event,
            "history": self.history if self.phase == "finished" else [],
        }
