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
from typing import Any, Callable, Dict, List, Optional, Tuple

from games.Quiz.Gamemode.Fritekst.grader import grade_answers, is_gemini_configured


INFO_DIR = Path(__file__).resolve().parents[2] / "Info"
VALID_ORIGINS = ("eksamen", "pensum", "ai")
READING_SECONDS = 10.0
MAX_TYPERACER_SECONDS = 240.0
KOMBO_TYPING_GRACE_SECONDS = 90.0
KOMBO_PASS_THRESHOLD = 400  # AI score < 400 yields minus points (-400..0)
WEAK_SCORE_THRESHOLD = 700


def infer_question_origin(question: Dict[str, Any]) -> str:
    """
    Classify a question's origin into 'eksamen', 'pensum', or 'ai'.
    Honors an explicit valid 'origin' field first, then infers deterministically from source/type.
    """
    raw_origin = str((question or {}).get("origin") or "").strip().lower()
    if raw_origin in VALID_ORIGINS:
        return raw_origin

    qtype = str((question or {}).get("type") or "kort").strip().lower()
    src = str((question or {}).get("source") or "").strip().lower()

    if qtype == "eksempel_kortsvar" or any(
        tok in src for tok in ("eksempeloppgave", "pensumquiz", "quiz ", "studiespørsmål", "ordforklaring")
    ) or src.startswith("flervalg –"):
        return "pensum"

    if "eksamen" in src and not any(tok in src for tok in ("modellert", "eksamensøving", "eksempeloppgave")):
        return "eksamen"

    return "ai"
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


def infer_question_source_groups(question: Dict[str, Any]) -> List[Tuple[str, str, str]]:
    """
    Classify a question into one or more fine-grained source groups:
    returns [(group_id, label, origin), ...].
    """
    origin = infer_question_origin(question)
    src = str((question or {}).get("source") or "").strip()
    low = src.lower()

    if origin == "eksamen":
        tags: List[str] = []
        for m in re.findall(r"\b([HV]?20\d{2})\b", src, re.IGNORECASE):
            tag = m.upper()
            if tag not in tags:
                tags.append(tag)
        if tags:
            return [(f"eksamen_{t}", f"Eksamen {t}", "eksamen") for t in tags]
        return [("eksamen_annet", "Øvrige eksamen", "eksamen")]

    if origin == "pensum":
        m_quiz = re.search(r"quiz\s+(\d+)(?:\.(\d+))?\s*[–-]\s*(.+)", src, re.IGNORECASE)
        if m_quiz:
            major = int(m_quiz.group(1))
            minor = int(m_quiz.group(2)) if m_quiz.group(2) is not None else 0
            num_str = f"{major:02d}" + (f".{minor}" if m_quiz.group(2) is not None else "")
            title = m_quiz.group(3).strip()
            return [(f"pensum_quiz_{major:02d}_{minor:02d}", f"Quiz {num_str} – {title}", "pensum")]
        m_mod = re.search(r"pensumquiz\s*[–-]\s*modul\s*(\d+)", low)
        if m_mod:
            n = int(m_mod.group(1))
            return [(f"pensum_modul_{n:02d}", f"Pensumquiz Modul {n}", "pensum")]
        if "eksempeloppgave" in low or str((question or {}).get("type") or "").strip().lower() == "eksempel_kortsvar":
            return [("pensum_eksempel", "Eksempeloppgaver (kortsvar)", "pensum")]
        if "ordforklaring" in low:
            return [("pensum_ordforklaring", "Tenk! Ordforklaringer", "pensum")]
        if low.startswith("flervalg"):
            return [("pensum_flervalg", "Pensum flervalg", "pensum")]
        if str((question or {}).get("type") or "").strip().lower() == "c_prog":
            return [("pensum_c_prog", "Pensum C-programmering", "pensum")]
        return [("pensum_annet", "Øvrig pensum", "pensum")]

    if str((question or {}).get("type") or "").strip().lower() == "c_prog":
        return [("ai_c_prog", "KI-generert C-programmering", "ai")]
    if "modellert" in low or "eksamensøving" in low:
        return [("ai_modellert", "Modellert etter eksamen", "ai")]
    if "hafting" in low or "ljosland" in low:
        return [("ai_laerebok", "Hafting & Ljosland", "ai")]
    if "tenk!" in low:
        return [("ai_tenk", "Tenk! (lærebok)", "ai")]
    if any(tok in low for tok in ("kompendium", "fjelland", "poel", "royakkers", "carson", "skauge", "martin", "schinzinger", "bøhn")):
        return [("ai_kompendium", "Kompendium", "ai")]
    return [("ai_annet", "KI-generert pensum", "ai")]


def _exam_sort_key(question: Dict[str, Any]) -> Tuple[int, str, str]:
    src = str((question or {}).get("source") or "")
    m = re.search(r"oppg\.?\s*(\d+)\s*([a-z]?)", src, re.IGNORECASE)
    if m:
        return (int(m.group(1)), m.group(2).lower(), str((question or {}).get("id") or ""))
    return (999999, "", str((question or {}).get("id") or ""))


def normalize_timer_preset(raw: Any) -> str:
    """Normalize timer setting to 'kort', 'normal', 'lang', or 'ingen' (supporting legacy seconds)."""
    if raw is None:
        return "normal"
    s = str(raw).strip().lower()
    if s in ("ingen", "none", "off", "unlimited", "0"):
        return "ingen"
    if s in ("kort", "normal", "lang"):
        return s
    try:
        sec = int(float(raw))
        if sec <= 0:
            return "ingen"
        if sec <= 90:
            return "kort"
        if sec <= 180:
            return "normal"
        return "lang"
    except (TypeError, ValueError):
        return "normal"


TIMER_SECONDS_BY_TYPE: Dict[str, Dict[str, int]] = {
    "flervalg_text": {"kort": 25, "normal": 45, "lang": 75},
    "flervalg_code": {"kort": 40, "normal": 65, "lang": 105},
    "begrep": {"kort": 60, "normal": 90, "lang": 150},
    "kort": {"kort": 90, "normal": 150, "lang": 240},
    "eksempel_kortsvar": {"kort": 120, "normal": 180, "lang": 300},
    "kode": {"kort": 120, "normal": 210, "lang": 330},
    "beregning": {"kort": 120, "normal": 210, "lang": 330},
    "kort_graph": {"kort": 120, "normal": 210, "lang": 330},
    "drofting": {"kort": 180, "normal": 300, "lang": 480},
    "c_prog": {"kort": 300, "normal": 600, "lang": 900},
}


def compute_question_timer_sec(question: Dict[str, Any], preset: str) -> int:
    """Pick round timer seconds based on question type (and code/graph presence) and preset."""
    p = normalize_timer_preset(preset)
    if p == "ingen":
        return 0
    qtype = str((question or {}).get("type") or "kort").lower().strip()
    if qtype == "flervalg":
        has_media = bool(str((question or {}).get("code") or "").strip() or (question or {}).get("graph"))
        key = "flervalg_code" if has_media else "flervalg_text"
    elif qtype == "kort" and (question or {}).get("graph"):
        key = "kort_graph"
    elif qtype in TIMER_SECONDS_BY_TYPE:
        key = qtype
    else:
        key = "kort"
    return TIMER_SECONDS_BY_TYPE[key][p]


def compute_reading_seconds(question: Dict[str, Any], gamemode: str) -> float:
    """Compute pre-question reading time in seconds based on question type and length."""
    if (question.get("type") or "kort") == "flervalg" and gamemode == "fritekst":
        word_count = len(str(question.get("prompt") or "").split())
        code_bonus = 3.0 if str(question.get("code") or "").strip() else 0.0
        graph_bonus = 4.0 if question.get("graph") else 0.0
        sec = 5.0 + (word_count / 12.0) + code_bonus + graph_bonus
        return float(max(6, min(22, int(round(sec)))))
    return READING_SECONDS


def _parse_json_lenient(text: str) -> Optional[Dict[str, Any]]:
    """Parse JSON object cleanly, recovering complete questions even if truncated mid-file."""
    start = text.find("{")
    if start < 0:
        return None
    decoder = json.JSONDecoder()
    try:
        obj, _ = decoder.raw_decode(text, start)
        if isinstance(obj, dict):
            return obj
    except Exception:
        pass

    # Fallback: recover complete question objects if trailing file was truncated
    q_match = re.search(r'"questions"\s*:\s*\[', text)
    if not q_match:
        return None
    title_m = re.search(r'"quizTitle"\s*:\s*"([^"]*)"', text)
    cat_m = re.search(r'"category"\s*:\s*"([^"]*)"', text)
    recovered: List[Dict[str, Any]] = []
    pos = q_match.end()
    length = len(text)
    while pos < length:
        while pos < length and text[pos] in " \t\r\n,":
            pos += 1
        if pos >= length or text[pos] != "{":
            break
        try:
            q_obj, next_pos = decoder.raw_decode(text, pos)
            if isinstance(q_obj, dict):
                recovered.append(q_obj)
            pos = next_pos
        except Exception:
            break
    if not recovered:
        return None
    return {
        "quizTitle": title_m.group(1) if title_m else "",
        "category": cat_m.group(1) if cat_m else "",
        "questions": recovered,
    }


def _infer_mc_category(stem: str, data: Dict[str, Any], subject_data: Dict[str, Any]) -> str:
    """Resolve module category matching filename stem first, then quizTitle."""
    cats = subject_data.get("categories", []) or []
    cat_ids = [c["id"] for c in cats if c.get("id")]
    raw_cat = str(data.get("category") or "").strip().lower()
    if raw_cat in cat_ids:
        return raw_cat

    aliases = {
        "argumentasjon": "argumentasjon",
        "logikk": "argumentasjon",
        "modul1": "argumentasjon",
        "etikk": "etikk",
        "moral": "etikk",
        "modul2": "etikk",
        "natur": "natur_teknologi",
        "teknologi": "natur_teknologi",
        "menneske": "natur_teknologi",
        "modul3": "natur_teknologi",
        "vitenskap": "vitenskap",
        "modul4": "vitenskap",
        "politikk": "politikk",
        "politisk": "politikk",
        "politsik": "politikk",
        "modul5": "politikk",
        "kompendium": "kompendium",
        "ingenior": "kompendium",
        "ingeniør": "kompendium",
        "baerekraft": "kompendium",
        "bærekraft": "kompendium",
    }

    for source_text in (stem.lower(), str(data.get("quizTitle") or "").lower()):
        for cid in cat_ids:
            if cid.lower() in source_text:
                return cid
        for kw, target in aliases.items():
            if kw in source_text and target in cat_ids:
                return target
    return cat_ids[0] if cat_ids else ""


def load_multiple_choice_files(subject_id: str, subject_data: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Auto-load multiple-choice module JSON files from Info/<SUBJECT>/mulitple choice/ (or multiple choice/)."""
    subj_dir = INFO_DIR / subject_id.upper()
    if not subj_dir.is_dir():
        return []

    items: List[Dict[str, Any]] = []
    seen_dirs = set()
    for dirname in ("mulitple choice", "multiple choice", "multiple_choice"):
        mc_dir = subj_dir / dirname
        if not mc_dir.is_dir() or mc_dir in seen_dirs:
            continue
        seen_dirs.add(mc_dir)

        for path in sorted(mc_dir.glob("*.json")):
            try:
                raw_text = path.read_text(encoding="utf-8")
            except Exception:
                continue
            data = _parse_json_lenient(raw_text)
            if not data:
                continue

            stem = re.sub(r"[^a-z0-9]+", "_", path.stem.lower()).strip("_") or "mc"
            quiz_title = str(data.get("quizTitle") or "").strip()
            default_cat = _infer_mc_category(path.stem, data, subject_data)
            valid_cats = {c.get("id") for c in (subject_data.get("categories") or [])}

            for idx, q in enumerate(data.get("questions") or []):
                if not isinstance(q, dict):
                    continue
                raw_opts = q.get("options") or []
                options: List[str] = []
                correct_index: Optional[int] = None

                if raw_opts and isinstance(raw_opts[0], dict):
                    corr_id = str(q.get("correctAnswerId") or "").strip().lower()
                    for opt_i, opt in enumerate(raw_opts):
                        if not isinstance(opt, dict):
                            continue
                        txt = str(opt.get("text") or "").strip()
                        oid = str(opt.get("id") or "").strip().lower()
                        if txt:
                            if corr_id and oid == corr_id:
                                correct_index = len(options)
                            options.append(txt)
                else:
                    options = [str(o).strip() for o in raw_opts if str(o).strip()]
                    try:
                        cidx = int(q.get("correctIndex"))
                        if 0 <= cidx < len(options):
                            correct_index = cidx
                    except (TypeError, ValueError):
                        correct_index = None

                if len(options) < 2 or correct_index is None:
                    continue

                ctx = str(q.get("context") or "").strip()
                q_text = str(q.get("question") or q.get("prompt") or "").strip()
                if not q_text:
                    continue
                prompt = f"{ctx}\n\n{q_text}" if ctx else q_text

                q_cat = str(q.get("category") or "").strip()
                if q_cat not in valid_cats:
                    q_cat = default_cat

                diff = str(q.get("difficulty") or "medium").lower().strip()
                if diff not in ("easy", "medium", "hard"):
                    diff = "medium"

                source = str(q.get("source") or "").strip()
                if not source:
                    source = f"Flervalg – {quiz_title}" if quiz_title else f"Flervalg – {path.stem}"

                explanation = str(q.get("explanation") or q.get("modelAnswer") or "").strip()
                raw_kps = q.get("keyPoints") or []
                key_points = [str(kp).strip() for kp in raw_kps if str(kp).strip()]

                items.append({
                    "id": f"mc_{subject_id.lower()}_{stem}_{q.get('id', idx + 1)}",
                    "type": "flervalg",
                    "category": q_cat,
                    "difficulty": diff,
                    "source": source,
                    "prompt": prompt,
                    "code": str(q.get("code") or ""),
                    "options": options,
                    "correctIndex": correct_index,
                    "modelAnswer": explanation,
                    "keyPoints": key_points,
                })
    return items


def load_essay_questions(subject_id: str, subject_data: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Load dedicated open-ended questions and multiple-choice module banks, or synthesize fallback."""
    loaded: List[Dict[str, Any]] = []
    seen_ids = set()

    essay_path = INFO_DIR / subject_id.upper() / "essay_questions.json"
    if essay_path.is_file():
        try:
            data = json.loads(essay_path.read_text(encoding="utf-8"))
            qs = data.get("questions", [])
            if isinstance(qs, list):
                for q in qs:
                    if isinstance(q, dict) and q.get("id") not in seen_ids:
                        seen_ids.add(q.get("id"))
                        loaded.append(q)
        except Exception:
            pass

    for mcq in load_multiple_choice_files(subject_id, subject_data):
        if mcq["id"] not in seen_ids:
            seen_ids.add(mcq["id"])
            loaded.append(mcq)

    if loaded:
        return loaded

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
        on_round_recorded: Optional[Callable[..., None]] = None,
        excluded_question_ids: Optional[set] = None,
        question_best_scores: Optional[Dict[str, int]] = None,
    ) -> None:
        self.subject_data = subject_data
        self.players = players
        self.player_order = list(player_order)
        self.settings = settings
        self.on_async_update = on_async_update
        self.on_round_recorded = on_round_recorded
        self._grade_lock = threading.Lock()

        gm = str(settings.get("gamemode", "fritekst")).lower().strip()
        if gm not in ("fritekst", "typeracer", "kombo"):
            gm = "fritekst"
        self.gamemode = gm

        raw_rounds = settings.get("essayRounds", 3)
        self.play_all_eligible = False
        if str(raw_rounds).strip().lower() in ("-1", "all", "alle") or raw_rounds == -1:
            self.play_all_eligible = True
            self.total_rounds = 1
        elif str(raw_rounds).strip().lower() in ("0", "infinite", "uendelig") or raw_rounds == 0:
            self.total_rounds = 0
        else:
            try:
                er_val = int(raw_rounds)
                if er_val < 0:
                    self.play_all_eligible = True
                    self.total_rounds = 1
                else:
                    self.total_rounds = 0 if er_val == 0 else max(1, min(20, er_val))
            except (TypeError, ValueError):
                self.total_rounds = 3
        self.difficulty = str(settings.get("difficulty", "medium")).lower()
        if self.difficulty not in ("easy", "medium", "hard", "mixed"):
            self.difficulty = "medium"
        valid_qtypes = ("begrep", "kort", "drofting", "flervalg", "eksempel_kortsvar", "kode", "beregning", "c_prog")
        raw_qtypes = settings.get("questionTypes")
        selected_qtypes: set = set()
        if isinstance(raw_qtypes, list) and raw_qtypes:
            selected_qtypes = {str(x).lower().strip() for x in raw_qtypes if str(x).lower().strip() in valid_qtypes}
        if not selected_qtypes:
            qt = str(settings.get("questionType", "all")).lower().strip()
            if qt in valid_qtypes:
                selected_qtypes = {qt}
        self.question_types = selected_qtypes
        self.question_type = next(iter(selected_qtypes)) if len(selected_qtypes) == 1 else "all"

        raw_origins = settings.get("origins")
        selected_origins: set = set()
        if isinstance(raw_origins, list) and raw_origins:
            selected_origins = {str(x).lower().strip() for x in raw_origins if str(x).lower().strip() in VALID_ORIGINS}
        self.origins = selected_origins

        raw_sg = settings.get("sourceGroups")
        selected_sg: set = set()
        if isinstance(raw_sg, list) and raw_sg:
            selected_sg = {str(x).strip() for x in raw_sg if str(x).strip()}
        self.source_groups = selected_sg

        self.timer_preset = normalize_timer_preset(settings.get("timer", "normal"))
        self.active_timer_sec: int = 120
        self.active_reading_sec: float = READING_SECONDS

        all_cats = self.subject_data.get("categories", [])
        selected_ids = settings.get("categories") or [c["id"] for c in all_cats]
        self.categories = [c for c in all_cats if c["id"] in selected_ids]
        if not self.categories:
            self.categories = list(all_cats)
        self.cat_by_id = {c["id"]: c for c in self.categories}

        subj_id = str(settings.get("subject", "EXPHIL")).upper()
        self.subject_id = subj_id
        self.essay_pool = load_essay_questions(subj_id, subject_data)
        self.only_unanswered: bool = bool(settings.get("onlyUnanswered"))
        self.prioritize_weak: bool = bool(settings.get("prioritizeWeak")) and not self.only_unanswered
        self.excluded_ids: set = set(excluded_question_ids or ())
        self.question_best_scores: Dict[str, int] = dict(question_best_scores or {})
        self.no_unanswered_left: bool = False
        self.no_matching_questions: bool = False
        self.used_ids: set = set()

        self.current_round = 0
        self.phase = "reading"  # reading | writing | racing | grading | reveal | finished
        self.active_question: Optional[Dict[str, Any]] = None
        self.active_race_text: str = ""
        self.active_options: List[str] = []
        self.active_correct_index: Optional[int] = None
        self.mc_choices: Dict[str, int] = {}
        self.mc_answer_times: Dict[str, float] = {}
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
        self.used_local_fallback: bool = False
        self._last_grade_ctx: Optional[Dict[str, Any]] = None
        self._last_round_applied: Dict[str, Tuple[int, bool]] = {}

        self.phase_started_at: float = time.time()
        self.phase_deadline: Optional[float] = None
        self.last_event: str = ""
        self.history: List[Dict[str, Any]] = []

        eligible = self._get_eligible_pool()
        if not eligible:
            self.no_matching_questions = True
            self.no_unanswered_left = bool(self.only_unanswered)
            self.phase = "finished"
            return
        if self.play_all_eligible:
            self.total_rounds = len(eligible)
        elif self.only_unanswered:
            self.total_rounds = len(eligible) if self.total_rounds == 0 else min(self.total_rounds, len(eligible))

        self._start_next_round()

    def _get_eligible_pool(self) -> List[Dict[str, Any]]:
        base_pool = list(self.essay_pool)
        if self.origins:
            base_pool = [q for q in base_pool if infer_question_origin(q) in self.origins]
            if not base_pool:
                return []

        if self.source_groups:
            base_pool = [
                q for q in base_pool
                if any(gid in self.source_groups for gid, _, _ in infer_question_source_groups(q))
            ]
            if not base_pool:
                return []

        if self.gamemode in ("typeracer", "kombo"):
            # TypeRacer & Kombo require prose passages rather than multiple-choice, code, math, or visual graph tracing
            prose_pool = [
                q for q in base_pool
                if (q.get("type") or "kort") not in ("flervalg", "kode", "beregning", "c_prog") and not q.get("graph")
            ]
            base_pool = prose_pool
            allowed = {qt for qt in self.question_types if qt not in ("flervalg", "kode", "beregning", "c_prog")}
            if allowed:
                base_pool = [q for q in base_pool if (q.get("type") or "kort") in allowed]
        elif self.question_types:
            base_pool = [q for q in base_pool if (q.get("type") or "kort") in self.question_types]

        if not base_pool:
            return []

        selected_cat_ids = {c["id"] for c in self.categories}
        in_cats = [q for q in base_pool if q.get("category") in selected_cat_ids]
        if not in_cats:
            return []

        if self.only_unanswered and self.excluded_ids:
            in_cats = [q for q in in_cats if q.get("id") not in self.excluded_ids]
        return in_cats

    def _pick_question(self) -> Optional[Dict[str, Any]]:
        in_cats = self._get_eligible_pool()
        if not in_cats:
            return None

        if self.prioritize_weak:
            unused = [q for q in in_cats if q["id"] not in self.used_ids]
            if not unused:
                if self.only_unanswered:
                    return None
                prev_id = (self.active_question or {}).get("id")
                self.used_ids = {prev_id} if (prev_id and len(in_cats) > 1) else set()
                unused = [q for q in in_cats if q["id"] not in self.used_ids] or list(in_cats)
            priority_pool = [
                q for q in unused
                if (q["id"] not in self.question_best_scores)
                or (self.question_best_scores[q["id"]] < WEAK_SCORE_THRESHOLD)
            ]
            if priority_pool:
                cand = (
                    [q for q in priority_pool if q.get("difficulty") == self.difficulty]
                    if self.difficulty != "mixed"
                    else []
                )
                chosen = random.choice(cand or priority_pool)
            else:
                cand = (
                    [q for q in unused if q.get("difficulty") == self.difficulty]
                    if self.difficulty != "mixed"
                    else []
                )
                mastered = cand or unused
                mastered.sort(key=lambda q: self.question_best_scores.get(q["id"], 0))
                slice_n = max(1, min(5, len(mastered)))
                chosen = random.choice(mastered[:slice_n])
            self.used_ids.add(chosen["id"])
            return chosen

        if self.difficulty != "mixed":
            pool = [q for q in in_cats if q.get("difficulty") == self.difficulty and q["id"] not in self.used_ids]
            if not pool:
                pool = [q for q in in_cats if q["id"] not in self.used_ids]
            if not pool and not self.only_unanswered:
                prev_id = (self.active_question or {}).get("id")
                self.used_ids = {prev_id} if (prev_id and len(in_cats) > 1) else set()
                pool = [q for q in in_cats if q.get("difficulty") == self.difficulty and q["id"] not in self.used_ids]
                if not pool:
                    pool = [q for q in in_cats if q["id"] not in self.used_ids]
        else:
            pool = [q for q in in_cats if q["id"] not in self.used_ids]
            if not pool and not self.only_unanswered:
                prev_id = (self.active_question or {}).get("id")
                self.used_ids = {prev_id} if (prev_id and len(in_cats) > 1) else set()
                pool = [q for q in in_cats if q["id"] not in self.used_ids]

        if not pool:
            if self.only_unanswered:
                return None
            pool = in_cats

        if self.play_all_eligible and len(self.source_groups) == 1:
            unused = [q for q in in_cats if q["id"] not in self.used_ids] or list(pool)
            chosen = min(unused, key=_exam_sort_key)
        else:
            chosen = random.choice(pool)
        self.used_ids.add(chosen["id"])
        return chosen

    def _round_label(self) -> str:
        return f"Runde {self.current_round}" if self.total_rounds == 0 else f"Runde {self.current_round}/{self.total_rounds}"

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
        if self.total_rounds > 0 and self.current_round > self.total_rounds:
            self.phase = "finished"
            self.phase_deadline = None
            return

        q = self._pick_question()
        if not q:
            self.phase = "finished"
            self.phase_deadline = None
            return

        self.active_question = q
        self.active_timer_sec = compute_question_timer_sec(q, self.timer_preset)
        self.active_reading_sec = compute_reading_seconds(q, self.gamemode)
        self.active_options = []
        self.active_correct_index = None
        self.mc_choices = {}
        self.mc_answer_times = {}

        if self.gamemode in ("typeracer", "kombo"):
            self.active_race_text = normalize_typing_text(q.get("modelAnswer") or "")
        else:
            self.active_race_text = ""

        self.submissions = {pid: "" for pid in self.player_order}
        self.locked_ids = set()
        self.ready_read_ids = set()
        self.ready_next_ids = set()
        self.round_grades = {}
        self.used_local_fallback = False
        self._last_grade_ctx = None
        self._last_round_applied = {}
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

        self.phase = "reading"
        self.phase_started_at = now
        self.phase_deadline = now + self.active_reading_sec
        self.race_started_at = 0.0
        self.last_event = f"{self._round_label()} – les oppgaven ({int(self.active_reading_sec)}s)!"

    def _begin_active_phase(self) -> None:
        if self.phase != "reading":
            return
        now = time.time()
        self.phase_started_at = now
        self.ready_read_ids.clear()

        if self.gamemode == "fritekst":
            self.phase = "writing"
            self.phase_deadline = (now + self.active_timer_sec) if self.active_timer_sec > 0 else None
            if (self.active_question or {}).get("type") == "flervalg":
                self.last_event = f"{self._round_label()} – velg riktig svaralternativ!"
            else:
                self.last_event = f"{self._round_label()} – skriv svaret ditt!"
        elif self.gamemode == "typeracer":
            self.phase = "racing"
            self.race_started_at = now
            self.phase_deadline = now + MAX_TYPERACER_SECONDS
            self.last_event = f"{self._round_label()} – skriv teksten så raskt du kan!"
        else:  # kombo
            self.phase = "racing"
            self.race_started_at = now
            self.phase_deadline = (
                (now + self.active_timer_sec + KOMBO_TYPING_GRACE_SECONDS)
                if self.active_timer_sec > 0
                else None
            )
            self.last_event = f"{self._round_label()} – typerace fasiten og svar fra hukommelsen!"

    def _notify_round_recorded(
        self,
        question: Dict[str, Any],
        grades_map: Dict[str, Dict[str, Any]],
        grader_label: str,
        replace_latest: bool = False,
    ) -> None:
        if not self.on_round_recorded:
            return
        try:
            self.on_round_recorded(
                self.subject_id,
                question,
                self.gamemode,
                grades_map,
                grader_label,
                replace_latest=replace_latest,
            )
        except TypeError:
            try:
                self.on_round_recorded(self.subject_id, question, self.gamemode, grades_map, grader_label)
            except Exception:
                pass
        except Exception:
            pass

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
            "graph": question.get("graph"),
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
        self._notify_round_recorded(question, self.round_grades, self.grader_label)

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

        has_timer = self.active_timer_sec > 0
        total_time = max(1.0, float(self.active_timer_sec)) if has_timer else 0.0
        self.round_grades = {}
        results_map: Dict[str, bool] = {}
        for pid in self.player_order:
            choice = self.mc_choices.get(pid)
            is_correct = choice is not None and choice == cidx
            elapsed = self.mc_answer_times.get(pid)
            if is_correct:
                if not has_timer:
                    score = 1000
                else:
                    used = elapsed if elapsed is not None else total_time
                    effective = max(0.0, used - 0.5)
                    ratio = min(1.0, effective / total_time)
                    score = max(500, min(1000, int(round(1000.0 * (1.0 - 0.5 * ratio)))))
            else:
                score = 0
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
                t_txt = f" på {elapsed:.1f}s" if elapsed is not None else ""
                fb = f"Riktig{t_txt}! Svaret er {correct_text}."
            elif choice_text:
                t_txt = f" ({elapsed:.1f}s)" if elapsed is not None else ""
                fb = f"Ikke helt{t_txt}. Du valgte {choice_text}, riktig svar er {correct_text}."
            else:
                fb = f"Tiden rant ut. Riktig svar er {correct_text}."

            self.round_grades[pid] = {
                "score": score,
                "isCorrect": is_correct,
                "responseTime": elapsed,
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
            "graph": question.get("graph"),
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
        self._notify_round_recorded(question, self.round_grades, self.grader_label)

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
            self.used_local_fallback = False
            self._last_round_applied = {}
            self._last_grade_ctx = {
                "question": question_snapshot,
                "subs": subs_snapshot,
                "names": names_snapshot,
                "difficulty": diff_snapshot,
                "race_snapshot": race_snapshot,
            }
            self.last_event = "KI-agent vurderer svarene..."

        t = threading.Thread(
            target=self._run_grading_worker,
            args=(token, question_snapshot, subs_snapshot, names_snapshot, diff_snapshot, race_snapshot, False),
            daemon=True,
        )
        t.start()

    def _retry_grading(self) -> Dict[str, Any]:
        with self._grade_lock:
            if self.phase != "reveal" or not self.used_local_fallback or not is_gemini_configured() or not self._last_grade_ctx:
                return {"ok": False, "error": "Kan ikke prøve KI-vurdering på nytt nå."}
            ctx = self._last_grade_ctx
            self.phase = "grading"
            self.phase_deadline = None
            self.ready_next_ids = set()
            self.grading_round_token += 1
            token = self.grading_round_token
            self.last_event = "Prøver KI-vurdering på nytt..."

        t = threading.Thread(
            target=self._run_grading_worker,
            args=(
                token,
                ctx["question"],
                ctx["subs"],
                ctx["names"],
                ctx["difficulty"],
                ctx["race_snapshot"],
                True,
            ),
            daemon=True,
        )
        t.start()
        return {"ok": True}

    def _run_grading_worker(
        self,
        token: int,
        question: Dict[str, Any],
        subs: Dict[str, str],
        names: Dict[str, str],
        difficulty: str,
        race_snapshot: Dict[str, Dict[str, Any]],
        is_retry: bool = False,
    ) -> None:
        grades, label = grade_answers(question, subs, names, difficulty)
        with self._grade_lock:
            if token != self.grading_round_token or self.phase != "grading":
                return

            enriched: Dict[str, Dict[str, Any]] = {}
            results_map: Dict[str, bool] = {}

            for pid in self.player_order:
                if is_retry and pid in self._last_round_applied and pid in self.players:
                    prev_pts, prev_passed = self._last_round_applied[pid]
                    self.players[pid]["score"] -= prev_pts
                    if prev_passed:
                        self.players[pid]["correctCount"] = max(0, self.players[pid].get("correctCount", 0) - 1)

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
                self._last_round_applied[pid] = (pts_to_add, passed)
                if pid in self.players:
                    self.players[pid]["score"] += pts_to_add
                    if not is_retry:
                        self.players[pid]["answeredCount"] = self.players[pid].get("answeredCount", 0) + 1
                    if passed:
                        self.players[pid]["correctCount"] = self.players[pid].get("correctCount", 0) + 1
                results_map[pid] = passed

            self.round_grades = enriched
            self.grader_label = label
            self.used_local_fallback = bool(is_gemini_configured() and str(label or "").startswith("Lokal vurdering"))

            if is_retry and self.history and self.history[-1].get("round") == self.current_round:
                self.history[-1]["results"] = results_map
            else:
                c_name = self.cat_by_id.get(question.get("category", ""), {}).get("name", question.get("category", ""))
                self.history.append({
                    "round": self.current_round,
                    "type": question.get("type", "kort"),
                    "question": question.get("prompt", ""),
                    "code": question.get("code", ""),
                    "graph": question.get("graph"),
                    "category": c_name,
                    "source": question.get("source", ""),
                    "correctAnswer": f"Løsningsforslag ({question.get('difficulty', 'medium')})",
                    "explanation": question.get("modelAnswer", ""),
                    "value": f"Runde {self.current_round}",
                    "results": results_map,
                })

            recorded_grades = dict(enriched)

        self._notify_round_recorded(question, recorded_grades, label, replace_latest=is_retry)

        with self._grade_lock:
            if token != self.grading_round_token or self.phase != "grading":
                return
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
            max_chars = 8000 if (self.active_question or {}).get("type") == "c_prog" else 3000
            text = str(payload.get("text", ""))[:max_chars]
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
            self.mc_answer_times[player_id] = round(max(0.0, time.time() - self.phase_started_at), 2)
            self.locked_ids.add(player_id)
            if self.player_order and all(pid in self.locked_ids for pid in self.player_order):
                self._grade_mc_round()
            return {"ok": True}

        if action == "submit_answer":
            if (self.active_question or {}).get("type") == "flervalg" and self.phase == "writing":
                choice_idx = payload.get("choiceIndex")
                if not isinstance(choice_idx, bool) and isinstance(choice_idx, int) and 0 <= choice_idx < len(self.active_options):
                    self.mc_choices[player_id] = choice_idx
                    self.mc_answer_times[player_id] = round(max(0.0, time.time() - self.phase_started_at), 2)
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
            max_chars = 8000 if (self.active_question or {}).get("type") == "c_prog" else 3000
            text = str(payload.get("text", ""))[:max_chars]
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

        if action == "retry_grading":
            if not (is_host or len(self.player_order) <= 1):
                return {"ok": False, "error": "Bare verten kan prøve KI-vurdering på nytt."}
            return self._retry_grading()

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

        if action == "finish_game":
            if not is_host:
                return {"ok": False, "error": "Bare verten kan avslutte økten."}
            self.phase = "finished"
            self.phase_deadline = None
            self.last_event = "Økten avsluttet!"
            return {"ok": True}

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
                "origin": infer_question_origin(q),
                "category": q.get("category"),
                "categoryName": cat_obj.get("name", q.get("category", "")),
                "difficulty": q.get("difficulty", "medium"),
                "source": q.get("source", ""),
                "prompt": q.get("prompt", ""),
                "code": q.get("code", ""),
            }
            if q.get("graph"):
                g_copy = dict(q["graph"])
                if not reveal:
                    g_copy.pop("solution", None)
                pub_question["graph"] = g_copy
            if q.get("type") == "flervalg":
                if self.phase != "reading":
                    pub_question["options"] = list(self.active_options)
                if reveal and self.active_correct_index is not None:
                    pub_question["correctIndex"] = self.active_correct_index
                    if 0 <= self.active_correct_index < len(self.active_options):
                        pub_question["correctText"] = self.active_options[self.active_correct_index]
            if q.get("type") == "c_prog":
                pub_question["starterCode"] = q.get("starterCode", "")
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
                    "responseTime": g.get("responseTime"),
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
            timer_total = self.active_reading_sec
        elif self.phase == "writing":
            timer_total = self.active_timer_sec
        elif self.phase == "racing" and self.gamemode == "kombo":
            timer_total = (self.active_timer_sec + KOMBO_TYPING_GRACE_SECONDS) if self.active_timer_sec > 0 else 0
        else:
            timer_total = 0

        return {
            "gamemode": self.gamemode,
            "phase": self.phase,
            "currentRound": self.current_round,
            "totalRounds": self.total_rounds,
            "difficulty": self.difficulty,
            "timerPreset": self.timer_preset,
            "readingTotal": self.active_reading_sec,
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
            "canRetryAi": bool(
                self.phase == "reveal"
                and self.used_local_fallback
                and is_gemini_configured()
                and self._last_grade_ctx is not None
            ),
            "isLocalFallback": bool(self.used_local_fallback),
            "lastEvent": self.last_event,
            "history": self.history if self.phase == "finished" else [],
        }
