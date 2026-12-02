"""
Fritekst (AI-Graded Essay Duel) Gamemode Engine for NTNU Games Fagquiz.
- Everyone joins the same room on their computer
- All players receive the exact same open-ended question and write for 2 minutes (configurable)
- An AI agent (Gemini API, with local rubric fallback) grades every answer from 0 to 1000
- Configurable rounds and difficulty (easy | medium | hard | mixed)
"""

import json
import random
import threading
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from games.Quiz.Gamemode.Fritekst.grader import grade_answers, is_gemini_configured


INFO_DIR = Path(__file__).resolve().parents[2] / "Info"
REVEAL_SECONDS = 22.0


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

    # Fallback synthesis from standard questions.json if a subject lacks essay_questions.json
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

        self.total_rounds = max(1, min(10, int(settings.get("essayRounds", 3))))
        self.difficulty = str(settings.get("difficulty", "medium")).lower()
        if self.difficulty not in ("easy", "medium", "hard", "mixed"):
            self.difficulty = "medium"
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
        self.phase = "writing"  # writing | grading | reveal | finished
        self.active_question: Optional[Dict[str, Any]] = None
        self.submissions: Dict[str, str] = {}   # pid -> latest text
        self.locked_ids: set = set()            # pids who clicked "Send inn"
        self.ready_next_ids: set = set()        # pids who clicked "Klar" on reveal
        self.round_grades: Dict[str, Dict[str, Any]] = {}
        self.grader_label: str = "Gemini KI" if is_gemini_configured() else "Lokal vurdering"
        self.grading_round_token: int = 0

        self.phase_started_at: float = time.time()
        self.phase_deadline: Optional[float] = None
        self.last_event: str = ""
        self.history: List[Dict[str, Any]] = []

        self._start_next_round()

    def _pick_question(self) -> Optional[Dict[str, Any]]:
        selected_cat_ids = {c["id"] for c in self.categories}
        in_cats = [q for q in self.essay_pool if q.get("category") in selected_cat_ids]
        if not in_cats:
            in_cats = list(self.essay_pool)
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
        self.submissions = {pid: "" for pid in self.player_order}
        self.locked_ids = set()
        self.ready_next_ids = set()
        self.round_grades = {}
        self.phase = "writing"
        self.phase_started_at = time.time()
        self.phase_deadline = time.time() + self.timer_sec
        self.last_event = f"Runde {self.current_round}/{self.total_rounds} – skriv svaret ditt!"

    def _start_grading(self) -> None:
        with self._grade_lock:
            if self.phase != "writing":
                return
            self.phase = "grading"
            self.phase_deadline = None
            self.grading_round_token += 1
            token = self.grading_round_token
            question_snapshot = dict(self.active_question or {})
            subs_snapshot = {pid: self.submissions.get(pid, "") for pid in self.player_order}
            names_snapshot = {pid: self.players.get(pid, {}).get("name", "Spiller") for pid in self.player_order}
            diff_snapshot = question_snapshot.get("difficulty", self.difficulty)
            self.last_event = "KI-agent vurderer svarene..."

        t = threading.Thread(
            target=self._run_grading_worker,
            args=(token, question_snapshot, subs_snapshot, names_snapshot, diff_snapshot),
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
    ) -> None:
        grades, label = grade_answers(question, subs, names, difficulty)
        with self._grade_lock:
            if token != self.grading_round_token or self.phase != "grading":
                return
            self.round_grades = grades
            self.grader_label = label

            results_map: Dict[str, bool] = {}
            for pid in self.player_order:
                g = grades.get(pid) or {"score": 0, "feedback": "Ingen vurdering.", "strengths": [], "missing": []}
                pts = int(g.get("score", 0))
                if pid in self.players:
                    self.players[pid]["score"] += pts
                    self.players[pid]["answeredCount"] = self.players[pid].get("answeredCount", 0) + 1
                    if pts >= 500:
                        self.players[pid]["correctCount"] = self.players[pid].get("correctCount", 0) + 1
                results_map[pid] = pts >= 500

            c_name = self.cat_by_id.get(question.get("category", ""), {}).get("name", question.get("category", ""))
            self.history.append({
                "question": question.get("prompt", ""),
                "category": c_name,
                "source": question.get("source", ""),
                "correctAnswer": f"Mønstersvar ({question.get('difficulty', 'medium')})",
                "explanation": question.get("modelAnswer", ""),
                "value": f"Runde {self.current_round} (0–1000p)",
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
            if self.phase == "writing":
                self._start_grading()
                return True
        return False

    def handle_action(self, player_id: str, is_host: bool, action: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        self.tick()

        if action == "save_draft":
            if self.phase != "writing" or player_id not in self.players:
                return {"ok": False, "error": "Kan bare lagre utkast i skrivefasen."}
            if player_id in self.locked_ids:
                return {"ok": True}
            text = str(payload.get("text", ""))[:3000]
            self.submissions[player_id] = text
            return {"ok": True, "silent": True}

        if action == "submit_answer":
            if self.phase != "writing" or player_id not in self.players:
                return {"ok": False, "error": "Kan bare levere i skrivefasen."}
            text = str(payload.get("text", ""))[:3000]
            self.submissions[player_id] = text
            self.locked_ids.add(player_id)
            if self.player_order and all(pid in self.locked_ids for pid in self.player_order):
                self._start_grading()
            return {"ok": True}

        if action == "unlock_answer":
            if self.phase != "writing" or player_id not in self.players:
                return {"ok": False, "error": "Skrivefasen er avsluttet."}
            self.locked_ids.discard(player_id)
            return {"ok": True}

        if action == "force_grade":
            if not is_host:
                return {"ok": False, "error": "Bare verten kan avslutte skrivingen tidlig."}
            if self.phase == "writing":
                self._start_grading()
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

        pub_question = None
        if q and self.phase in ("writing", "grading", "reveal"):
            pub_question = {
                "id": q.get("id"),
                "category": q.get("category"),
                "categoryName": cat_obj.get("name", q.get("category", "")),
                "difficulty": q.get("difficulty", "medium"),
                "source": q.get("source", ""),
                "prompt": q.get("prompt", ""),
            }
            if reveal:
                pub_question["modelAnswer"] = q.get("modelAnswer", "")
                pub_question["keyPoints"] = q.get("keyPoints", [])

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
                    "feedback": g.get("feedback", ""),
                    "strengths": g.get("strengths", []),
                    "missing": g.get("missing", []),
                })
            round_results.sort(key=lambda r: (-r["score"], -r["totalScore"]))

        now = time.time()
        remaining = max(0, round(self.phase_deadline - now, 1)) if self.phase_deadline else None

        return {
            "gamemode": "fritekst",
            "phase": self.phase,
            "currentRound": self.current_round,
            "totalRounds": self.total_rounds,
            "difficulty": self.difficulty,
            "timerTotal": self.timer_sec if self.phase == "writing" else 0,
            "timeRemaining": remaining,
            "question": pub_question,
            "lockedIds": list(self.locked_ids),
            "readyNextIds": list(self.ready_next_ids),
            "myReadyNext": bool(viewer_id and viewer_id in self.ready_next_ids),
            "mySubmission": self.submissions.get(viewer_id, "") if viewer_id else "",
            "myLocked": bool(viewer_id and viewer_id in self.locked_ids),
            "roundResults": round_results,
            "graderLabel": self.grader_label,
            "geminiConfigured": is_gemini_configured(),
            "lastEvent": self.last_event,
            "history": self.history if self.phase == "finished" else [],
        }

