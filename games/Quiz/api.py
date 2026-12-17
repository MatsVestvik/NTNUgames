"""
Quiz API – Backend for NTNU Games Quiz (Fritekst med KI-vurdering).
Auto-discovers subjects inside games/Quiz/Info/<SUBJECT>/.
Everyone connects to the same room on their computer, answers the same
open-ended syllabus questions, and receives 0-1000 AI-graded scores & feedback.
"""

import json
import os
import random
import re
import threading
import time
import uuid
from collections import Counter
from typing import Any, Dict, List, Optional, Tuple

from games.Quiz.Gamemode.Fritekst.engine import (
    FritekstEngine,
    VALID_ORIGINS,
    infer_question_origin,
    infer_question_source_groups,
    load_essay_questions,
    normalize_timer_preset,
)
from games.Quiz.progress_store import (
    get_answered_question_ids,
    get_user_attempt_history,
    get_user_attempts_map,
    get_user_by_token,
    get_user_question_best_scores,
    login_user,
    logout_token,
    record_attempt,
    register_user,
)


def _extract_auth_token(headers: Any = None, body: Optional[Dict[str, Any]] = None) -> Optional[str]:
    """Read Bearer token from Authorization header or POST body (never URL query)."""
    auth_header = ""
    if headers is not None:
        if hasattr(headers, "get"):
            auth_header = headers.get("Authorization") or headers.get("authorization") or ""
            if not auth_header and isinstance(headers, dict):
                for k, v in headers.items():
                    if str(k).lower() == "authorization":
                        auth_header = v or ""
                        break
    auth_header = str(auth_header).strip()
    if auth_header.lower().startswith("bearer "):
        tok = auth_header[7:].strip()
        if tok:
            return tok
    if isinstance(body, dict):
        tok = str(body.get("authToken") or "").strip()
        if tok:
            return tok
    return None

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
INFO_DIR = os.path.join(BASE_DIR, "Info")

PLAYER_COLORS = [
    "#38bdf8", "#f59e0b", "#10b981", "#ef4444",
    "#a855f7", "#06b6d4", "#ec4899", "#84cc16",
    "#fb923c", "#6366f1", "#14b8a6", "#f43f5e",
]

QUIZ_ROOM_CODES = [
    "KANT", "MILL", "KUHN", "HUME", "ETIK", "TENK", "QUIZ", "EXPH",
    "NORM", "LOGI", "KRIT", "DYDD", "PLIK", "VITA", "SANN", "BEVI",
    "TEST", "NTNU", "GLOS", "FAGQ", "KODE", "SPIL", "LERE", "STUD",
]

KNOWN_SUBJECT_META: Dict[str, Dict[str, str]] = {
    "ALGDAT": {
        "code": "IDATT2101",
        "name": "IDATT2101",
        "fullName": "Algoritmer og datastrukturer (IDATT2101)",
        "description": "Kompleksitet, sortering, trær & heaper, hashtabeller, grafer, kompresjon og NP-teori.",
    },
    "EXPHIL": {
        "code": "EXPH0600",
        "name": "EXPH0600",
        "fullName": "Examen Philosophicum (NTNU)",
        "description": "Argumentasjon, etikk, natur & teknologi, vitenskapsfilosofi, politikk og ingeniøretikk.",
    },
    "OS": {
        "code": "IDATT2202",
        "name": "IDATT2202",
        "fullName": "Operativsystemer (IDATT2202)",
        "description": "Kjerne & prosesser, tråder & synkronisering, virtuelt minne & paging, CPU-planlegging, filsystemer og sikkerhet (H2023–H2025).",
    },
}

_subject_cache: Dict[str, Dict[str, Any]] = {}
_rooms: Dict[str, "QuizRoom"] = {}
_rooms_lock = threading.RLock()
_last_cleanup_ts: float = 0.0


def load_subject(subject_id: str) -> Optional[Dict[str, Any]]:
    sid = (subject_id or "EXPHIL").strip().upper()
    subj_dir = os.path.join(INFO_DIR, sid)
    if not os.path.isdir(subj_dir) and os.path.isdir(INFO_DIR):
        for entry in os.listdir(INFO_DIR):
            if entry.upper() == sid and os.path.isdir(os.path.join(INFO_DIR, entry)):
                subj_dir = os.path.join(INFO_DIR, entry)
                break
    if not os.path.isdir(subj_dir):
        return None

    essay_path = os.path.join(subj_dir, "essay_questions.json")
    q_path = os.path.join(subj_dir, "questions.json")

    source_path = None
    if os.path.isfile(essay_path):
        source_path = essay_path
    elif os.path.isfile(q_path):
        source_path = q_path
    if not source_path:
        return None

    mtime = os.path.getmtime(source_path)
    if os.path.isfile(q_path):
        mtime = max(mtime, os.path.getmtime(q_path))

    cached = _subject_cache.get(sid)
    if cached and cached.get("_mtime") == mtime:
        return cached

    data: Dict[str, Any] = {}
    if os.path.isfile(q_path):
        with open(q_path, "r", encoding="utf-8") as f:
            data = json.load(f)

    if os.path.isfile(essay_path):
        with open(essay_path, "r", encoding="utf-8") as f:
            edata = json.load(f)
        for key in ("id", "code", "name", "fullName", "description", "categories"):
            if edata.get(key) and not data.get(key):
                data[key] = edata[key]
        if not data.get("questions") and edata.get("questions"):
            data["questions"] = edata["questions"]

    meta = KNOWN_SUBJECT_META.get(sid, {})
    data.setdefault("id", sid)
    data.setdefault("code", meta.get("code", sid))
    data.setdefault("name", meta.get("name", sid))
    data.setdefault("fullName", meta.get("fullName", sid))
    data.setdefault("description", meta.get("description", ""))
    data.setdefault("categories", [])
    data["_mtime"] = mtime
    _subject_cache[sid] = data
    return data


def list_subjects() -> List[Dict[str, Any]]:
    results: List[Dict[str, Any]] = []
    if not os.path.isdir(INFO_DIR):
        return results

    for entry in sorted(os.listdir(INFO_DIR)):
        full = os.path.join(INFO_DIR, entry)
        if not os.path.isdir(full):
            continue
        sid = entry.upper()
        data = load_subject(sid)
        if data:
            essay_qs = load_essay_questions(sid, data)
            begrep_cnt = sum(1 for q in essay_qs if (q.get("type") or "kort") == "begrep")
            drofting_cnt = sum(1 for q in essay_qs if (q.get("type") or "kort") == "drofting")
            flervalg_cnt = sum(1 for q in essay_qs if (q.get("type") or "kort") == "flervalg")
            eksempel_kortsvar_cnt = sum(1 for q in essay_qs if (q.get("type") or "kort") == "eksempel_kortsvar")
            kode_cnt = sum(1 for q in essay_qs if (q.get("type") or "kort") == "kode")
            c_prog_cnt = sum(1 for q in essay_qs if (q.get("type") or "kort") == "c_prog")
            beregning_cnt = sum(1 for q in essay_qs if (q.get("type") or "kort") == "beregning")
            short_cnt = sum(1 for q in essay_qs if (q.get("type") or "kort") == "kort")
            origin_counts = {o: 0 for o in VALID_ORIGINS}
            sg_counts: Counter = Counter()
            sg_meta: Dict[str, Tuple[str, str]] = {}
            bucket_counts: Counter = Counter()
            for q in essay_qs:
                origin = infer_question_origin(q)
                origin_counts[origin] += 1
                s_groups = infer_question_source_groups(q)
                sg_ids = tuple(gid for gid, _, _ in s_groups)
                for gid, lbl, g_orig in s_groups:
                    sg_counts[gid] += 1
                    sg_meta[gid] = (lbl, g_orig)
                cat = str(q.get("category") or "")
                qt = str(q.get("type") or "kort").strip().lower()
                hg = 1 if q.get("graph") else 0
                bucket_counts[(cat, qt, origin, hg, sg_ids)] += 1

            def _sg_sort_key(gid: str) -> Tuple[int, int, int, str]:
                lbl, g_orig = sg_meta[gid]
                if g_orig == "eksamen":
                    m_y = re.search(r"20\d{2}", gid)
                    yr = -int(m_y.group(0)) if m_y else 0
                    return (0, 1 if gid == "eksamen_annet" else 0, yr, gid)
                if g_orig == "pensum":
                    return (1, 0, 0, gid)
                return (2, 0, 0, lbl.lower())

            source_groups = [
                {
                    "id": gid,
                    "label": sg_meta[gid][0],
                    "origin": sg_meta[gid][1],
                    "count": sg_counts[gid],
                }
                for gid in sorted(sg_counts.keys(), key=_sg_sort_key)
            ]
            facet_buckets = [
                {"c": cat, "t": qt, "o": origin, "g": hg, "s": list(sg_ids), "n": cnt}
                for (cat, qt, origin, hg, sg_ids), cnt in sorted(bucket_counts.items())
            ]
            results.append({
                "id": data.get("id", sid),
                "code": data.get("code", sid),
                "name": data.get("name", sid),
                "fullName": data.get("fullName", sid),
                "description": data.get("description", ""),
                "ready": bool(essay_qs),
                "questionCount": len(essay_qs),
                "begrepCount": begrep_cnt,
                "shortCount": short_cnt,
                "droftingCount": drofting_cnt,
                "flervalgCount": flervalg_cnt,
                "eksempelKortsvarCount": eksempel_kortsvar_cnt,
                "kodeCount": kode_cnt,
                "cProgCount": c_prog_cnt,
                "beregningCount": beregning_cnt,
                "originCounts": origin_counts,
                "sourceGroups": source_groups,
                "facetBuckets": facet_buckets,
                "categories": data.get("categories", []),
            })
        else:
            meta = KNOWN_SUBJECT_META.get(sid, {})
            results.append({
                "id": sid,
                "code": meta.get("code", sid),
                "name": meta.get("name", entry),
                "fullName": meta.get("fullName", entry),
                "description": meta.get("description", "Ingen oppgaver lagt til enda."),
                "ready": False,
                "questionCount": 0,
                "begrepCount": 0,
                "shortCount": 0,
                "droftingCount": 0,
                "flervalgCount": 0,
                "eksempelKortsvarCount": 0,
                "kodeCount": 0,
                "cProgCount": 0,
                "beregningCount": 0,
                "originCounts": {o: 0 for o in VALID_ORIGINS},
                "sourceGroups": [],
                "facetBuckets": [],
                "categories": [],
            })

    results.sort(key=lambda s: (0 if s["ready"] else 1, 0 if s["id"] == "EXPHIL" else 1, s["name"]))
    return results


VALID_QUESTION_TYPES = ("begrep", "kort", "drofting", "flervalg", "eksempel_kortsvar", "kode", "c_prog", "beregning")


def default_settings(subject_id: str = "EXPHIL") -> Dict[str, Any]:
    subj = load_subject(subject_id)
    cats = [c["id"] for c in subj.get("categories", [])] if subj else []
    return {
        "subject": subject_id,
        "gamemode": "fritekst",
        "questionType": "all",
        "questionTypes": [],
        "origins": [],
        "sourceGroups": [],
        "categories": cats,
        "essayRounds": 3,
        "difficulty": "medium",
        "timer": "normal",
        "onlyUnanswered": False,
        "prioritizeWeak": False,
    }


def _generate_room_code() -> str:
    available = [w for w in QUIZ_ROOM_CODES if w not in _rooms]
    if available:
        return random.choice(available)
    letters = "ABCDEFGHJKLMNPQRSTUVWXYZ"
    for _ in range(100):
        code = "".join(random.choice(letters) for _ in range(4))
        if code not in _rooms:
            return code
    return uuid.uuid4().hex[:4].upper()


class QuizRoom:
    def __init__(self, code: str) -> None:
        self.code = code.upper()
        self.host_token = uuid.uuid4().hex
        self.lock = threading.RLock()
        self.version = 1
        self.created_at = time.time()
        self.last_active = time.time()

        self.status = "lobby"  # lobby | playing | finished
        self.settings: Dict[str, Any] = default_settings("EXPHIL")
        self.players: Dict[str, Dict[str, Any]] = {}
        self.player_order: List[str] = []
        self.host_player_id: Optional[str] = None
        self.ready_start_ids: set = set()
        self.returned_to_lobby: set = set()
        self.player_user_ids: Dict[str, int] = {}
        self.round_prev_best: Dict[Tuple[int, str], Optional[int]] = {}
        self.session_round_outcomes: Dict[Tuple[int, str], Dict[str, bool]] = {}
        self.engine: Optional[FritekstEngine] = None

    def bind_player_user(self, player_id: Optional[str], user_id: Optional[int]) -> None:
        if not player_id or not user_id:
            return
        with self.lock:
            if player_id in self.players:
                self.player_user_ids[player_id] = int(user_id)

    def _on_round_recorded(
        self,
        subject_id: str,
        question: Dict[str, Any],
        gamemode: str,
        round_grades: Dict[str, Dict[str, Any]],
        grader_label: str,
        replace_latest: bool = False,
    ) -> None:
        with self.lock:
            user_map = dict(self.player_user_ids)
            round_num = int(getattr(self.engine, "current_round", 0) or 0)
        qid = str((question or {}).get("id") or "").strip()
        if not qid or not user_map:
            return
        qtype = str((question or {}).get("type") or "kort").strip().lower()
        cat_id = str((question or {}).get("category") or "").strip()

        for pid, g in (round_grades or {}).items():
            uid = user_map.get(pid)
            if not uid or not isinstance(g, dict):
                continue
            if gamemode == "kombo":
                score_val = int(g.get("aiScore", 0) or 0)
            else:
                score_val = int(g.get("score", 0) or 0)
            if g.get("isCorrect") is not None:
                is_corr: Optional[bool] = bool(g.get("isCorrect"))
            elif gamemode == "typeracer":
                is_corr = bool(g.get("finished"))
            else:
                is_corr = score_val >= 500
            resp_t = g.get("responseTime") if g.get("responseTime") is not None else g.get("finishTime")

            key = (round_num, pid)
            with self.lock:
                has_cached_prev = key in self.round_prev_best
                cached_prev = self.round_prev_best.get(key)

            if replace_latest and has_cached_prev:
                prev_best = cached_prev
            else:
                try:
                    best_before = get_user_question_best_scores(uid, subject_id)
                    prev_best = best_before.get(qid)
                except Exception:
                    prev_best = None
                with self.lock:
                    self.round_prev_best[key] = prev_best

            with self.lock:
                self.session_round_outcomes[key] = {
                    "wasNew": prev_best is None,
                    "improved": prev_best is not None and score_val > prev_best,
                    "newlyMastered": (prev_best is None or prev_best < 700) and score_val >= 700,
                }

            try:
                record_attempt(
                    user_id=uid,
                    subject_id=subject_id,
                    question_id=qid,
                    question_type=qtype,
                    category_id=cat_id,
                    gamemode=gamemode,
                    score=score_val,
                    is_correct=is_corr,
                    response_time=resp_t,
                    grader_label=grader_label,
                    feedback=str(g.get("feedback") or ""),
                    replace_latest=replace_latest,
                )
            except Exception:
                pass

    def is_host_viewer(self, player_id: Optional[str] = None, host_token: Optional[str] = None) -> bool:
        if host_token and host_token == self.host_token:
            return True
        if player_id and self.host_player_id and player_id == self.host_player_id:
            return True
        return False

    def bump(self) -> None:
        self.version += 1
        self.last_active = time.time()

    def add_player(self, name: str, player_id: Optional[str] = None) -> Dict[str, Any]:
        with self.lock:
            clean_name = (name or "").strip()[:18]
            if player_id and player_id in self.players:
                if clean_name:
                    self.players[player_id]["name"] = clean_name
                self.bump()
                return self.players[player_id]

            idx = len(self.player_order)
            pid = player_id or f"qp_{uuid.uuid4().hex[:8]}"
            if not clean_name:
                clean_name = f"Spiller {idx + 1}"

            existing_names = {p["name"].lower() for p in self.players.values()}
            if clean_name.lower() in existing_names:
                suffix = 2
                while f"{clean_name} {suffix}".lower() in existing_names:
                    suffix += 1
                clean_name = f"{clean_name} {suffix}"[:18]

            used_colors = {p["color"] for p in self.players.values()}
            picked_color = None
            for c in PLAYER_COLORS:
                if c not in used_colors:
                    picked_color = c
                    break
            if not picked_color:
                picked_color = PLAYER_COLORS[idx % len(PLAYER_COLORS)]

            pdata = {
                "id": pid,
                "name": clean_name,
                "color": picked_color,
                "score": 0,
                "correctCount": 0,
                "answeredCount": 0,
            }
            self.players[pid] = pdata
            self.player_order.append(pid)
            self.bump()
            return pdata

    def remove_player(self, pid: str) -> None:
        with self.lock:
            if pid in self.players:
                del self.players[pid]
            if pid in self.player_order:
                self.player_order.remove(pid)
            self.ready_start_ids.discard(pid)
            self.returned_to_lobby.discard(pid)
            self.player_user_ids.pop(pid, None)

            if self.host_player_id == pid:
                self.host_player_id = self.player_order[0] if self.player_order else None

            if self.engine:
                if pid in self.engine.player_order:
                    self.engine.player_order.remove(pid)
                self.engine.locked_ids.discard(pid)
                self.engine.ready_read_ids.discard(pid)
                self.engine.ready_next_ids.discard(pid)
                self.engine.race_progress.pop(pid, None)
                if pid in self.engine.finish_order:
                    self.engine.finish_order.remove(pid)

            if self.status == "finished" and self.player_order and all(
                p in self.returned_to_lobby for p in self.player_order
            ):
                self.ready_start_ids.clear()
                self._finish_return_to_lobby()
                return

            if self.status == "lobby":
                # Avoid surprise auto-start when someone leaves
                self.ready_start_ids.clear()

            self.bump()

    def update_settings(self, new_settings: Dict[str, Any]) -> Dict[str, Any]:
        with self.lock:
            can_edit = self.status == "lobby" or (
                self.status == "finished" and self.host_player_id in self.returned_to_lobby
            )
            if not can_edit:
                return {"ok": False, "error": "Innstillinger kan bare endres før spillet starter."}

            subj_id = str(new_settings.get("subject", self.settings["subject"])).strip().upper()
            subj = load_subject(subj_id)
            if not subj:
                return {"ok": False, "error": f"Faget '{subj_id}' har ingen oppgaver enda."}

            if subj_id != self.settings["subject"]:
                self.settings["subject"] = subj_id
                self.settings["categories"] = [c["id"] for c in subj.get("categories", [])]
                self.settings["questionType"] = "all"
                self.settings["questionTypes"] = []
                self.settings["origins"] = []
                self.settings["sourceGroups"] = []

            gm = str(new_settings.get("gamemode", self.settings.get("gamemode", "fritekst"))).strip().lower()
            if gm in ("fritekst", "typeracer", "kombo"):
                self.settings["gamemode"] = gm

            if "questionTypes" in new_settings and isinstance(new_settings["questionTypes"], list):
                filtered_qt = []
                for qt in new_settings["questionTypes"]:
                    norm = str(qt).strip().lower()
                    if norm in VALID_QUESTION_TYPES and norm not in filtered_qt:
                        filtered_qt.append(norm)
                self.settings["questionTypes"] = filtered_qt
                self.settings["questionType"] = filtered_qt[0] if len(filtered_qt) == 1 else "all"
            elif "questionType" in new_settings:
                qtype = str(new_settings.get("questionType", "all")).strip().lower()
                if qtype == "all":
                    self.settings["questionType"] = "all"
                    self.settings["questionTypes"] = []
                elif qtype in VALID_QUESTION_TYPES:
                    self.settings["questionType"] = qtype
                    self.settings["questionTypes"] = [qtype]

            if "origins" in new_settings and isinstance(new_settings["origins"], list):
                filtered_orig = []
                for orig in new_settings["origins"]:
                    norm = str(orig).strip().lower()
                    if norm in VALID_ORIGINS and norm not in filtered_orig:
                        filtered_orig.append(norm)
                self.settings["origins"] = filtered_orig

            if "sourceGroups" in new_settings and isinstance(new_settings["sourceGroups"], list):
                filtered_sg = []
                for sg in new_settings["sourceGroups"]:
                    s_clean = str(sg).strip()
                    if s_clean and s_clean not in filtered_sg:
                        filtered_sg.append(s_clean)
                self.settings["sourceGroups"] = filtered_sg

            if "categories" in new_settings and isinstance(new_settings["categories"], list):
                valid_ids = {c["id"] for c in subj.get("categories", [])}
                filtered = [cid for cid in new_settings["categories"] if cid in valid_ids]
                if filtered:
                    self.settings["categories"] = filtered

            if new_settings.get("timer") is not None:
                self.settings["timer"] = normalize_timer_preset(new_settings.get("timer"))

            if new_settings.get("essayRounds") is not None:
                raw_er = new_settings["essayRounds"]
                raw_str = str(raw_er).strip().lower()
                if raw_str in ("-1", "all", "alle") or raw_er == -1:
                    self.settings["essayRounds"] = -1
                elif raw_str in ("0", "infinite", "uendelig") or raw_er == 0:
                    self.settings["essayRounds"] = 0
                else:
                    try:
                        er = int(raw_er)
                        if er < 0:
                            self.settings["essayRounds"] = -1
                        else:
                            self.settings["essayRounds"] = 0 if er == 0 else max(1, min(20, er))
                    except (TypeError, ValueError):
                        pass

            if new_settings.get("difficulty") in ("easy", "medium", "hard", "mixed"):
                self.settings["difficulty"] = new_settings["difficulty"]

            if "onlyUnanswered" in new_settings:
                self.settings["onlyUnanswered"] = bool(new_settings["onlyUnanswered"])

            if "prioritizeWeak" in new_settings:
                self.settings["prioritizeWeak"] = bool(new_settings["prioritizeWeak"])

            self.ready_start_ids.clear()
            self.bump()
            return {"ok": True, "settings": self.settings}

    def _on_engine_async_update(self) -> None:
        with self.lock:
            if self.engine and self.engine.phase == "finished":
                self.status = "finished"
            self.bump()

    def start_game(self, override_settings: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        with self.lock:
            if override_settings:
                res = self.update_settings(override_settings)
                if not res.get("ok"):
                    return res

            if not self.player_order:
                return {"ok": False, "error": "Minst én spiller må være i rommet."}

            subj = load_subject(self.settings["subject"])
            if not subj:
                return {"ok": False, "error": "Fant ikke valgt fag."}

            is_solo = len(self.player_order) == 1
            only_unanswered = bool(self.settings.get("onlyUnanswered")) and is_solo
            prioritize_weak = bool(self.settings.get("prioritizeWeak")) and is_solo and not only_unanswered
            if only_unanswered:
                uid = self.player_user_ids.get(self.player_order[0])
                if not uid:
                    return {"ok": False, "error": "Logg inn for å bruke «Kun ubesvarte spørsmål»."}
                best_scores = get_user_question_best_scores(uid, self.settings["subject"])
                excluded_ids = set(best_scores.keys())
            elif prioritize_weak:
                uid = self.player_user_ids.get(self.player_order[0])
                if uid:
                    best_scores = get_user_question_best_scores(uid, self.settings["subject"])
                else:
                    prioritize_weak = False
                    best_scores = {}
                excluded_ids = set()
            else:
                excluded_ids = set()
                best_scores = {}

            engine_settings = dict(self.settings)
            engine_settings["onlyUnanswered"] = only_unanswered
            engine_settings["prioritizeWeak"] = prioritize_weak

            candidate_engine = FritekstEngine(
                subj,
                self.players,
                self.player_order,
                engine_settings,
                on_async_update=self._on_engine_async_update,
                on_round_recorded=self._on_round_recorded,
                excluded_question_ids=excluded_ids,
                question_best_scores=best_scores,
            )
            if getattr(candidate_engine, "no_unanswered_left", False):
                return {
                    "ok": False,
                    "error": "Du har allerede besvart alle oppgavene som matcher valgte filtre!",
                }
            if getattr(candidate_engine, "no_matching_questions", False):
                return {
                    "ok": False,
                    "error": "Ingen oppgaver matcher kombinasjonen av valgte kategorier, oppgavetyper og kilder. Prøv å velge flere filtre.",
                }

            for p in self.players.values():
                p["score"] = 0
                p["correctCount"] = 0
                p["answeredCount"] = 0

            self.ready_start_ids.clear()
            self.returned_to_lobby.clear()
            self.round_prev_best.clear()
            self.session_round_outcomes.clear()
            self.engine = candidate_engine
            self.status = "playing"
            self.bump()
            return {"ok": True}

    def _finish_return_to_lobby(self) -> None:
        self.status = "lobby"
        self.engine = None
        self.returned_to_lobby.clear()
        self.ready_start_ids = {pid for pid in self.ready_start_ids if pid in self.players}
        for p in self.players.values():
            p["score"] = 0
            p["correctCount"] = 0
            p["answeredCount"] = 0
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
            is_host = self.is_host_viewer(player_id=player_id, host_token=host_token)

            if action == "play_again":
                if not is_host:
                    return {"ok": False, "error": "Kun verten kan avslutte runden."}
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
                    return self.start_game()

                self.bump()
                return {"ok": True}

            if self.status != "playing" or not self.engine:
                return {"ok": False, "error": "Spillet har ikke startet enda."}

            res = self.engine.handle_action(player_id, is_host, action, payload)
            if res.get("ok"):
                if self.engine.phase == "finished":
                    self.status = "finished"
                if not res.get("silent"):
                    self.bump()
            return res

    def _build_live_subject_progress(
        self,
        viewer_id: Optional[str],
        subj: Optional[Dict[str, Any]],
    ) -> Optional[Dict[str, Any]]:
        if not viewer_id or not subj:
            return None
        uid = self.player_user_ids.get(viewer_id)
        if not uid:
            return None

        sid = str(subj.get("id") or "").upper()
        try:
            best_map = get_user_question_best_scores(uid, sid)
        except Exception:
            best_map = {}

        if self.engine and self.engine.subject_id == sid:
            questions = self.engine.essay_pool
        else:
            questions = load_essay_questions(sid, subj)

        total_qs = len(questions)
        answered_scores: List[int] = []
        mastered_cnt = 0

        active_q = self.engine.active_question if self.engine else None
        active_cat_id = str((active_q or {}).get("category") or "") if active_q else ""
        cat_total = 0
        cat_answered = 0
        cat_mastered = 0

        for q in questions:
            qid = str(q.get("id") or "")
            qcat = str(q.get("category") or "")
            b = best_map.get(qid)
            is_active_cat = bool(active_cat_id and qcat == active_cat_id)
            if is_active_cat:
                cat_total += 1
            if b is not None:
                b_val = int(b)
                answered_scores.append(b_val)
                if b_val >= 700:
                    mastered_cnt += 1
                if is_active_cat:
                    cat_answered += 1
                    if b_val >= 700:
                        cat_mastered += 1

        answered_cnt = len(answered_scores)
        avg_best = int(round(sum(answered_scores) / answered_cnt)) if answered_cnt > 0 else None

        current_cat_obj = None
        if active_cat_id and cat_total > 0:
            cat_meta = next((c for c in (subj.get("categories") or []) if c.get("id") == active_cat_id), None)
            cat_name = (cat_meta.get("shortName") or cat_meta.get("name") or active_cat_id) if cat_meta else active_cat_id
            current_cat_obj = {
                "id": active_cat_id,
                "name": cat_name,
                "total": cat_total,
                "answered": cat_answered,
                "mastered": cat_mastered,
            }

        new_answered = 0
        improved_cnt = 0
        newly_mastered = 0
        for ( _rnum, pid ), outcome in self.session_round_outcomes.items():
            if pid != viewer_id:
                continue
            if outcome.get("wasNew"):
                new_answered += 1
            if outcome.get("improved"):
                improved_cnt += 1
            if outcome.get("newlyMastered"):
                newly_mastered += 1

        return {
            "subjectId": sid,
            "subjectName": subj.get("name", sid),
            "totalQuestions": total_qs,
            "answeredCount": answered_cnt,
            "masteredCount": mastered_cnt,
            "avgBestScore": avg_best,
            "currentCategory": current_cat_obj,
            "session": {
                "newAnswered": new_answered,
                "improvedCount": improved_cnt,
                "newlyMastered": newly_mastered,
            },
        }

    def get_public_state(self, viewer_id: Optional[str] = None, host_token: Optional[str] = None) -> Dict[str, Any]:
        with self.lock:
            if self.engine and self.status == "playing":
                changed = self.engine.tick()
                if self.engine.phase == "finished":
                    self.status = "finished"
                    changed = True
                if changed:
                    self.bump()

            is_host = self.is_host_viewer(player_id=viewer_id, host_token=host_token)
            role = "host_player" if is_host else "player"

            effective_status = self.status
            if self.status == "finished" and viewer_id and viewer_id in self.returned_to_lobby:
                effective_status = "lobby"

            players_list = [
                self.players[pid] for pid in self.player_order if pid in self.players
            ]
            sorted_leaderboard = sorted(
                players_list,
                key=lambda p: (-p["score"], -p.get("correctCount", 0), p["name"]),
            )

            subj = load_subject(self.settings["subject"])
            subject_info = {
                "id": subj["id"],
                "code": subj.get("code", subj["id"]),
                "name": subj.get("name", subj["id"]),
                "fullName": subj.get("fullName", subj["id"]),
            } if subj else None

            in_results_ids = (
                [pid for pid in self.player_order if pid not in self.returned_to_lobby]
                if self.status == "finished"
                else []
            )

            game_pub = self.engine.get_public_state(viewer_id) if self.engine else None
            if game_pub and game_pub.get("phase") == "reveal":
                cur_round = int(game_pub.get("currentRound") or 0)
                for rr in (game_pub.get("roundResults") or []):
                    rpid = rr.get("playerId")
                    rkey = (cur_round, rpid)
                    rr["hasProgressAccount"] = bool(rpid and rpid in self.player_user_ids)
                    rr["prevBestScore"] = self.round_prev_best.get(rkey) if rkey in self.round_prev_best else None

            return {
                "ok": True,
                "roomCode": self.code,
                "role": role,
                "isHost": is_host,
                "status": effective_status,
                "roomStatus": self.status,
                "version": self.version,
                "settings": self.settings,
                "subjectInfo": subject_info,
                "subjectProgress": self._build_live_subject_progress(viewer_id, subj),
                "players": players_list,
                "leaderboard": sorted_leaderboard,
                "readyStartIds": [pid for pid in self.player_order if pid in self.ready_start_ids],
                "myReadyStart": bool(viewer_id and viewer_id in self.ready_start_ids),
                "inResultsIds": in_results_ids,
                "me": self.players.get(viewer_id) if viewer_id else None,
                "game": game_pub,
                "serverTime": time.time(),
            }


class QuizAPI:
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
    def _build_user_progress(user_id: int, requested_subject: str = "") -> Dict[str, Any]:
        attempts_by_subj = get_user_attempts_map(user_id)
        ready_subjects = [s for s in list_subjects() if s.get("ready")]

        subject_summaries: List[Dict[str, Any]] = []
        subject_questions_cache: Dict[str, Tuple[Dict[str, Any], List[Dict[str, Any]]]] = {}
        subject_name_map: Dict[str, str] = {}
        subject_categories_map: Dict[str, List[Dict[str, str]]] = {}
        cat_name_lookup: Dict[Tuple[str, str], str] = {}
        question_lookup: Dict[Tuple[str, str], Dict[str, str]] = {}

        for s_meta in ready_subjects:
            sid = s_meta["id"]
            subj_data = load_subject(sid)
            if not subj_data:
                continue
            qs = load_essay_questions(sid, subj_data)
            subject_questions_cache[sid] = (subj_data, qs)
            subject_name_map[sid] = s_meta.get("name", sid)
            cats_meta_s = subj_data.get("categories") or []
            subject_categories_map[sid] = [
                {
                    "id": c["id"],
                    "name": c.get("name", c["id"]),
                    "shortName": c.get("shortName", c.get("name", c["id"])),
                }
                for c in cats_meta_s
                if c.get("id")
            ]
            for c in cats_meta_s:
                if c.get("id"):
                    cat_name_lookup[(sid, c["id"])] = c.get("shortName") or c.get("name") or c["id"]

            subj_attempts = attempts_by_subj.get(sid, {})

            answered_cnt = 0
            mastered_cnt = 0
            best_scores: List[int] = []
            total_attempts = 0
            for q in qs:
                qid = str(q.get("id") or "")
                qcid = str(q.get("category") or "")
                if qid:
                    question_lookup[(sid, qid)] = {
                        "prompt": str(q.get("prompt") or "")[:110],
                        "categoryName": cat_name_lookup.get((sid, qcid), qcid),
                    }
                agg = subj_attempts.get(qid)
                if agg:
                    answered_cnt += 1
                    best = int(agg.get("bestScore", 0))
                    best_scores.append(best)
                    total_attempts += int(agg.get("attempts", 0))
                    if best >= 700:
                        mastered_cnt += 1

            avg_best = int(round(sum(best_scores) / len(best_scores))) if best_scores else None
            subject_summaries.append({
                "id": sid,
                "name": s_meta.get("name", sid),
                "fullName": s_meta.get("fullName", sid),
                "totalQuestions": len(qs),
                "answeredQuestions": answered_cnt,
                "masteredQuestions": mastered_cnt,
                "avgBestScore": avg_best,
                "totalAttempts": total_attempts,
            })

        req_sid = (requested_subject or "").strip().upper()
        selected_sid = req_sid if req_sid in subject_questions_cache else (
            ready_subjects[0]["id"] if ready_subjects else ""
        )

        selected_subject_obj: Optional[Dict[str, Any]] = None
        question_rows: List[Dict[str, Any]] = []

        if selected_sid and selected_sid in subject_questions_cache:
            subj_data, qs = subject_questions_cache[selected_sid]
            subj_attempts = attempts_by_subj.get(selected_sid, {})
            cats_meta = subj_data.get("categories") or []
            cat_name_map = {c["id"]: c.get("name", c["id"]) for c in cats_meta if c.get("id")}
            cat_stats: Dict[str, Dict[str, Any]] = {
                c["id"]: {
                    "id": c["id"],
                    "name": c.get("name", c["id"]),
                    "shortName": c.get("shortName", c.get("name", c["id"])),
                    "total": 0,
                    "answered": 0,
                    "mastered": 0,
                    "_scores": [],
                }
                for c in cats_meta
                if c.get("id")
            }

            type_stats: Dict[str, Dict[str, Any]] = {}

            for q in qs:
                qid = str(q.get("id") or "")
                cid = str(q.get("category") or "")
                qtype = str(q.get("type") or "kort")
                cname = cat_name_map.get(cid, cid)
                agg = subj_attempts.get(qid)

                if cid and cid not in cat_stats:
                    cat_stats[cid] = {
                        "id": cid,
                        "name": cname or cid,
                        "shortName": cname or cid,
                        "total": 0,
                        "answered": 0,
                        "mastered": 0,
                        "_scores": [],
                    }
                if cid in cat_stats:
                    cat_stats[cid]["total"] += 1
                    if agg:
                        best = int(agg.get("bestScore", 0))
                        cat_stats[cid]["answered"] += 1
                        cat_stats[cid]["_scores"].append(best)
                        if best >= 700:
                            cat_stats[cid]["mastered"] += 1

                if qtype not in type_stats:
                    type_stats[qtype] = {
                        "id": qtype,
                        "total": 0,
                        "answered": 0,
                        "mastered": 0,
                        "_scores": [],
                    }
                type_stats[qtype]["total"] += 1
                if agg:
                    best_t = int(agg.get("bestScore", 0))
                    type_stats[qtype]["answered"] += 1
                    type_stats[qtype]["_scores"].append(best_t)
                    if best_t >= 700:
                        type_stats[qtype]["mastered"] += 1

                question_rows.append({
                    "id": qid,
                    "type": qtype,
                    "origin": infer_question_origin(q),
                    "category": cid,
                    "categoryName": cname,
                    "difficulty": str(q.get("difficulty") or "medium"),
                    "source": str(q.get("source") or ""),
                    "prompt": str(q.get("prompt") or ""),
                    "answered": bool(agg),
                    "attempts": int(agg.get("attempts", 0)) if agg else 0,
                    "bestScore": agg.get("bestScore") if agg else None,
                    "lastScore": agg.get("lastScore") if agg else None,
                    "lastGamemode": agg.get("lastGamemode") if agg else None,
                    "lastIsCorrect": agg.get("lastIsCorrect") if agg else None,
                    "lastFeedback": agg.get("lastFeedback", "") if agg else "",
                    "lastAnsweredAt": agg.get("lastAnsweredAt") if agg else None,
                    "recentAttempts": agg.get("recentAttempts", []) if agg else [],
                })

            formatted_cats: List[Dict[str, Any]] = []
            for cs in cat_stats.values():
                scores = cs.pop("_scores")
                cs["avgBestScore"] = int(round(sum(scores) / len(scores))) if scores else None
                formatted_cats.append(cs)

            canonical_type_order = ["flervalg", "eksempel_kortsvar", "begrep", "kort", "kode", "c_prog", "beregning", "drofting"]
            ordered_types = [t for t in canonical_type_order if t in type_stats] + [
                t for t in type_stats if t not in canonical_type_order
            ]
            formatted_types: List[Dict[str, Any]] = []
            for tid in ordered_types:
                ts = type_stats[tid]
                if ts["total"] <= 0:
                    continue
                tscores = ts.pop("_scores")
                ts["avgBestScore"] = int(round(sum(tscores) / len(tscores))) if tscores else None
                formatted_types.append(ts)

            selected_subject_obj = {
                "id": selected_sid,
                "name": subj_data.get("name", selected_sid),
                "fullName": subj_data.get("fullName", selected_sid),
                "categories": formatted_cats,
                "questionTypes": formatted_types,
            }

        raw_history = get_user_attempt_history(user_id, limit=500)
        enriched_history: List[Dict[str, Any]] = []
        for item in raw_history:
            sid = item["subjectId"]
            qid = item["questionId"]
            cid = item["category"]
            q_info = question_lookup.get((sid, qid), {})
            enriched_history.append({
                **item,
                "subjectName": subject_name_map.get(sid, sid),
                "categoryName": q_info.get("categoryName") or cat_name_lookup.get((sid, cid), cid),
                "prompt": q_info.get("prompt", ""),
            })

        return {
            "ok": True,
            "subjectSummaries": subject_summaries,
            "subject": selected_subject_obj,
            "questions": question_rows,
            "attemptHistory": enriched_history,
            "subjectCategories": subject_categories_map,
        }

    @staticmethod
    def handle_get(path: str, query: Dict[str, Any], headers: Any = None) -> Optional[Tuple[int, Any]]:
        QuizAPI._clean_expired_rooms()

        if path == "/api/quiz/auth/me":
            token = _extract_auth_token(headers=headers)
            user = get_user_by_token(token)
            if not user:
                return 401, {"ok": False, "error": "Ikke innlogget."}
            return 200, {"ok": True, "user": user}

        if path == "/api/quiz/progress":
            token = _extract_auth_token(headers=headers)
            user = get_user_by_token(token)
            if not user:
                return 401, {"ok": False, "error": "Logg inn for å se progresjon."}
            req_subj = (query.get("subject", [""])[0] or "").strip().upper()
            payload = QuizAPI._build_user_progress(user["id"], req_subj)
            payload["user"] = user
            return 200, payload

        if path == "/api/quiz/subjects":
            return 200, {
                "ok": True,
                "subjects": list_subjects(),
            }

        if path == "/api/quiz/state":
            code = (query.get("room", [""])[0] or query.get("code", [""])[0] or "").strip().upper()
            pid = (query.get("player", [""])[0] or query.get("playerId", [""])[0] or "").strip()
            htoken = (query.get("hostToken", [""])[0] or "").strip()
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke eller er utløpt."}
            if pid and pid not in room.player_user_ids:
                user = get_user_by_token(_extract_auth_token(headers=headers))
                if user:
                    room.bind_player_user(pid, user["id"])
            return 200, room.get_public_state(viewer_id=pid, host_token=htoken)

        return None

    @staticmethod
    def handle_post(path: str, body: Dict[str, Any], headers: Any = None) -> Optional[Tuple[int, Any]]:
        QuizAPI._clean_expired_rooms()

        if path == "/api/quiz/auth/register":
            _, payload, status = register_user(
                str(body.get("username") or ""),
                str(body.get("password") or ""),
            )
            return status, payload

        if path == "/api/quiz/auth/login":
            _, payload, status = login_user(
                str(body.get("username") or ""),
                str(body.get("password") or ""),
            )
            return status, payload

        if path == "/api/quiz/auth/logout":
            token = _extract_auth_token(headers=headers, body=body)
            logout_token(token)
            return 200, {"ok": True}

        if path == "/api/quiz/create-host":
            settings = body.get("settings") or {}
            origin = str(body.get("origin") or "").strip().rstrip("/")
            host_player_name = (body.get("playerName") or "").strip() or "Vert"
            auto_start = bool(body.get("autoStart"))
            user = get_user_by_token(_extract_auth_token(headers=headers, body=body))
            with _rooms_lock:
                code = _generate_room_code()
                room = QuizRoom(code=code)
                if settings:
                    res = room.update_settings(settings)
                    if not res.get("ok"):
                        return 400, res
                host_pdata = room.add_player(name=host_player_name)
                room.host_player_id = host_pdata["id"]
                if user:
                    room.bind_player_user(host_pdata["id"], user["id"])
                if auto_start:
                    start_res = room.start_game()
                    if not start_res.get("ok"):
                        return 400, start_res
                _rooms[code] = room

            join_url = f"{origin}/studere/?join={code}" if origin else f"/studere/?join={code}"
            return 200, {
                "ok": True,
                "roomCode": code,
                "hostToken": room.host_token,
                "playerId": host_pdata["id"],
                "joinUrl": join_url,
                "state": room.get_public_state(viewer_id=host_pdata["id"], host_token=room.host_token),
            }

        if path == "/api/quiz/join":
            code = (body.get("roomCode") or "").strip().upper()
            name = (body.get("playerName") or "").strip()
            existing_pid = (body.get("playerId") or "").strip() or None
            user = get_user_by_token(_extract_auth_token(headers=headers, body=body))
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": f"Fant ikke rom med kode '{code}'."}
            if room.status != "lobby" and not (existing_pid and existing_pid in room.players):
                msg = (
                    "Venter på at alle spillerne går tilbake til lobbyen."
                    if room.status == "finished"
                    else "Spillet er allerede i gang."
                )
                return 400, {"ok": False, "error": msg}

            pdata = room.add_player(name=name, player_id=existing_pid)
            if user:
                room.bind_player_user(pdata["id"], user["id"])
            return 200, {
                "ok": True,
                "roomCode": room.code,
                "playerId": pdata["id"],
                "playerName": pdata["name"],
                "state": room.get_public_state(viewer_id=pdata["id"]),
            }

        if path == "/api/quiz/kick":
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

        if path == "/api/quiz/update-settings":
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

        if path == "/api/quiz/start":
            code = (body.get("roomCode") or "").strip().upper()
            htoken = (body.get("hostToken") or "").strip()
            pid = (body.get("playerId") or "").strip() or None
            settings = body.get("settings")
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            if not room.is_host_viewer(player_id=pid, host_token=htoken):
                return 403, {"ok": False, "error": "Kun verten kan starte spillet."}
            if pid and pid not in room.player_user_ids:
                user = get_user_by_token(_extract_auth_token(headers=headers, body=body))
                if user:
                    room.bind_player_user(pid, user["id"])
            res = room.start_game(settings)
            if not res.get("ok"):
                return 400, res
            return 200, {"ok": True, "state": room.get_public_state(viewer_id=pid, host_token=htoken)}

        if path == "/api/quiz/action":
            code = (body.get("roomCode") or "").strip().upper()
            pid = (body.get("playerId") or "").strip()
            htoken = (body.get("hostToken") or "").strip()
            action = (body.get("action") or "").strip()
            payload = body.get("payload") or {}
            with _rooms_lock:
                room = _rooms.get(code)
            if not room:
                return 404, {"ok": False, "error": "Rommet finnes ikke."}
            if pid and pid not in room.player_user_ids:
                user = get_user_by_token(_extract_auth_token(headers=headers, body=body))
                if user:
                    room.bind_player_user(pid, user["id"])
            res = room.handle_action(pid, htoken, action, payload)
            if not res.get("ok"):
                return 400, res
            return 200, {"ok": True, "state": room.get_public_state(viewer_id=pid, host_token=htoken)}

        if path == "/api/quiz/leave":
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
