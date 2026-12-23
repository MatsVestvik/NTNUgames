"""
Shared Category & Question Library for Quizshow.
Auto-discovers every `*.json` category file in `games/quizshow/categories/` with
mtime-based caching so new categories added later immediately work across all
gamemodes (Jeopardy, Bezzerwizzer, and future modes).
"""

from __future__ import annotations

import difflib
import json
import os
import random
import re
import threading
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

CATEGORIES_DIR = Path(__file__).resolve().parent / "categories"

VALID_TIERS = ("easy", "medium", "hard")
VALID_DIFFICULTY_MODES = ("easy", "medium", "hard", "mixed")

_cache_lock = threading.RLock()
_cache_sig: Optional[Tuple[Tuple[str, float], ...]] = None
_cache_map: Dict[str, Dict[str, Any]] = {}
_cache_list: List[Dict[str, Any]] = []


def _scan_signature() -> Tuple[Tuple[str, float], ...]:
    if not CATEGORIES_DIR.is_dir():
        return ()
    entries: List[Tuple[str, float]] = []
    for p in sorted(CATEGORIES_DIR.glob("*.json")):
        try:
            entries.append((p.name, p.stat().st_mtime))
        except OSError:
            continue
    return tuple(entries)


def _load_all_locked() -> None:
    global _cache_sig, _cache_map, _cache_list
    sig = _scan_signature()
    if _cache_sig == sig and _cache_map:
        return
    cat_map: Dict[str, Dict[str, Any]] = {}
    cat_list: List[Dict[str, Any]] = []
    for p in sorted(CATEGORIES_DIR.glob("*.json")):
        try:
            raw = json.loads(p.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        cat_id = str(raw.get("id") or p.stem).strip()
        if not cat_id:
            continue
        questions_raw = raw.get("questions") or []
        questions: List[Dict[str, Any]] = []
        for idx, q in enumerate(questions_raw):
            if not isinstance(q, dict) or not q.get("question") or not q.get("answer"):
                continue
            qid = str(q.get("id") or f"{cat_id}_{idx + 1}")
            diff = int(q.get("difficulty") or 3)
            diff = max(1, min(5, diff))
            raw_tier = str(q.get("tier") or "").strip().lower()
            if raw_tier in VALID_TIERS:
                tier = raw_tier
            elif diff <= 2:
                tier = "easy"
            elif diff == 3:
                tier = "medium"
            else:
                tier = "hard"
            answer = str(q["answer"]).strip()
            accepted = [str(a).strip() for a in (q.get("accepted") or []) if str(a).strip()]
            if answer not in accepted:
                accepted.insert(0, answer)
            choices = [str(c).strip() for c in (q.get("choices") or []) if str(c).strip()]
            if answer not in choices and len(choices) < 4:
                choices.append(answer)
            questions.append({
                "id": qid,
                "categoryId": cat_id,
                "categoryName": str(raw.get("name") or cat_id),
                "categoryColor": str(raw.get("color") or "#6366f1"),
                "difficulty": diff,
                "tier": tier,
                "question": str(q["question"]).strip(),
                "answer": answer,
                "accepted": accepted,
                "choices": choices,
                "fact": str(q.get("fact") or "").strip(),
            })
        if not questions:
            continue
        tier_counts = {t: sum(1 for q in questions if q["tier"] == t) for t in VALID_TIERS}
        cat_obj = {
            "id": cat_id,
            "name": str(raw.get("name") or cat_id),
            "shortName": str(raw.get("shortName") or raw.get("name") or cat_id),
            "icon": str(raw.get("icon") or "sparkles"),
            "color": str(raw.get("color") or "#6366f1"),
            "description": str(raw.get("description") or "").strip(),
            "questionCount": len(questions),
            "tierCounts": tier_counts,
            "questions": questions,
        }
        cat_map[cat_id] = cat_obj
        cat_list.append(cat_obj)
    _cache_sig = sig
    _cache_map = cat_map
    _cache_list = cat_list


def list_categories() -> List[Dict[str, Any]]:
    """Return metadata list for all discovered shared categories (no answers)."""
    with _cache_lock:
        _load_all_locked()
        return [
            {
                "id": c["id"],
                "name": c["name"],
                "shortName": c["shortName"],
                "icon": c["icon"],
                "color": c["color"],
                "description": c["description"],
                "questionCount": c["questionCount"],
                "tierCounts": dict(c["tierCounts"]),
            }
            for c in _cache_list
        ]


def get_categories_map() -> Dict[str, Dict[str, Any]]:
    with _cache_lock:
        _load_all_locked()
        return dict(_cache_map)


def get_category(cat_id: str) -> Optional[Dict[str, Any]]:
    with _cache_lock:
        _load_all_locked()
        return _cache_map.get(cat_id)


def shuffle_choices(choices: List[str], seed_key: Optional[str] = None) -> List[str]:
    out = list(choices or [])
    rng = random.Random(seed_key) if seed_key is not None else random
    rng.shuffle(out)
    return out


def pick_jeopardy_column(
    cat_id: str,
    used_ids: Optional[Set[str]] = None,
    difficulty_mode: str = "mixed",
) -> List[Dict[str, Any]]:
    """Return 5 questions for a Jeopardy column respecting difficulty_mode."""
    cat = get_category(cat_id)
    if not cat:
        return []
    used = used_ids if used_ids is not None else set()
    all_qs = cat["questions"]
    mode = difficulty_mode if difficulty_mode in VALID_DIFFICULTY_MODES else "mixed"

    column: List[Dict[str, Any]] = []
    chosen_ids: Set[str] = set()

    if mode in VALID_TIERS:
        tier_qs = [q for q in all_qs if q["tier"] == mode] or all_qs
        for row_diff in range(1, 6):
            pool = [q for q in tier_qs if q["difficulty"] == row_diff and q["id"] not in used and q["id"] not in chosen_ids]
            if not pool:
                pool = [q for q in tier_qs if q["difficulty"] == row_diff and q["id"] not in chosen_ids]
            if not pool:
                unused_rem = [q for q in tier_qs if q["id"] not in used and q["id"] not in chosen_ids]
                if unused_rem:
                    min_dist = min(abs(q["difficulty"] - row_diff) for q in unused_rem)
                    pool = [q for q in unused_rem if abs(q["difficulty"] - row_diff) == min_dist]
            if not pool:
                pool = [q for q in tier_qs if q["id"] not in chosen_ids]
            if not pool:
                pool = [q for q in all_qs if q["id"] not in chosen_ids]
            if not pool:
                pool = list(all_qs)
            pick = dict(random.choice(pool))
            pick["choices"] = shuffle_choices(pick.get("choices", []))
            chosen_ids.add(pick["id"])
            column.append(pick)
        return column

    # Mixed mode: climb across tiers from 100p (row 0) to 500p (row 4)
    row_specs = [
        (lambda q: q["tier"] == "easy" and q["difficulty"] in (1, 2, 3), lambda q: q["tier"] == "easy"),
        (lambda q: (q["tier"] == "easy" and q["difficulty"] in (4, 5)) or (q["tier"] == "medium" and q["difficulty"] in (1, 2)), lambda q: q["tier"] in ("easy", "medium")),
        (lambda q: q["tier"] == "medium" and q["difficulty"] in (2, 3, 4), lambda q: q["tier"] == "medium"),
        (lambda q: (q["tier"] == "medium" and q["difficulty"] in (4, 5)) or (q["tier"] == "hard" and q["difficulty"] in (1, 2)), lambda q: q["tier"] in ("medium", "hard")),
        (lambda q: q["tier"] == "hard" and q["difficulty"] in (3, 4, 5), lambda q: q["tier"] == "hard"),
    ]
    for primary_fn, secondary_fn in row_specs:
        primary = [q for q in all_qs if primary_fn(q) and q["id"] not in chosen_ids]
        secondary = [q for q in all_qs if secondary_fn(q) and q["id"] not in chosen_ids]
        pool = [q for q in primary if q["id"] not in used]
        if not pool:
            pool = [q for q in secondary if q["id"] not in used]
        if not pool:
            pool = primary
        if not pool:
            pool = secondary
        if not pool:
            pool = [q for q in all_qs if q["id"] not in used and q["id"] not in chosen_ids]
        if not pool:
            pool = [q for q in all_qs if q["id"] not in chosen_ids]
        if not pool:
            pool = list(all_qs)
        pick = dict(random.choice(pool))
        pick["choices"] = shuffle_choices(pick.get("choices", []))
        chosen_ids.add(pick["id"])
        column.append(pick)
    return column


def pick_question(
    cat_id: str,
    used_ids: Optional[Set[str]] = None,
    preferred_difficulty: Optional[int] = None,
    difficulty_mode: str = "mixed",
    preferred_tier: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """Draw a question from a shared category, respecting difficulty_mode and tier."""
    cat = get_category(cat_id)
    if not cat or not cat["questions"]:
        return None
    used = used_ids if used_ids is not None else set()
    all_qs = cat["questions"]
    mode = difficulty_mode if difficulty_mode in VALID_DIFFICULTY_MODES else "mixed"

    if mode in VALID_TIERS:
        tier_qs = [q for q in all_qs if q["tier"] == mode] or all_qs
        unused_tier = [q for q in tier_qs if q["id"] not in used]
        pool = unused_tier if unused_tier else tier_qs
    elif preferred_tier in VALID_TIERS:
        tier_qs = [q for q in all_qs if q["tier"] == preferred_tier]
        unused_tier = [q for q in tier_qs if q["id"] not in used]
        unused_all = [q for q in all_qs if q["id"] not in used]
        if unused_tier:
            pool = unused_tier
        elif unused_all:
            pool = unused_all
        elif tier_qs:
            pool = tier_qs
        else:
            pool = all_qs
    else:
        unused = [q for q in all_qs if q["id"] not in used]
        pool = unused if unused else all_qs

    if preferred_difficulty is not None:
        exact = [q for q in pool if q["difficulty"] == preferred_difficulty]
        if exact:
            pool = exact
        else:
            near = [q for q in pool if abs(q["difficulty"] - preferred_difficulty) <= 1]
            if near:
                pool = near

    pick = dict(random.choice(pool))
    pick["choices"] = shuffle_choices(pick.get("choices", []))
    return pick


_LEADING_PHRASES = (
    "hva er ",
    "hvem er ",
    "hvor er ",
    "hvilken er ",
    "hvilket er ",
    "det er ",
    "what is ",
    "who is ",
    "where is ",
    "what are ",
    "who are ",
)

_LEADING_ARTICLES = (
    "en ", "et ", "ei ", "den ", "det ", "de ", "the ", "a ", "an ",
)


def normalize_answer(text: str) -> str:
    """Normalize player answer for fair Norwegian & English matching."""
    s = (text or "").strip().lower()
    # Replace dashes/punctuation with spaces, keep Norwegian letters and digits
    s = re.sub(r"[?!.,;:\"'()\[\]{}«»„“”’‘/\\–—-]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    changed = True
    while changed:
        changed = False
        for prefix in _LEADING_PHRASES:
            if s.startswith(prefix) and len(s) > len(prefix):
                s = s[len(prefix):].strip()
                changed = True
                break
    for art in _LEADING_ARTICLES:
        if s.startswith(art) and len(s) > len(art):
            s = s[len(art):].strip()
            break
    return s


def _is_pure_numeric(s: str) -> bool:
    compact = re.sub(r"[\s,.]+", "", s)
    return bool(compact) and compact.isdigit()


def check_answer(question: Dict[str, Any], submitted: str) -> Dict[str, Any]:
    """
    Evaluate a submitted answer (either multiple-choice or free text).
    Returns {"correct": bool, "matchType": "exact"|"fuzzy"|"none", "similarity": float}.
    """
    raw = (submitted or "").strip()
    if not raw:
        return {"correct": False, "matchType": "none", "similarity": 0.0}

    norm_sub = normalize_answer(raw)
    if not norm_sub:
        return {"correct": False, "matchType": "none", "similarity": 0.0}

    candidates: List[str] = []
    ans = str(question.get("answer") or "").strip()
    if ans:
        candidates.append(ans)
    for acc in question.get("accepted") or []:
        s = str(acc).strip()
        if s and s not in candidates:
            candidates.append(s)

    # 1. Exact case-insensitive raw match (handles exact choices including punctuation)
    raw_low = raw.lower()
    for cand in candidates:
        if raw_low == cand.lower():
            return {"correct": True, "matchType": "exact", "similarity": 1.0}

    # 1b. Reject exact matches to known wrong multiple-choice distractors before fuzzy matching
    for ch in question.get("choices") or []:
        ch_low = str(ch).strip().lower()
        if ch_low and raw_low == ch_low and all(ch_low != c.lower() for c in candidates):
            return {"correct": False, "matchType": "none", "similarity": 0.0}

    # 2. Normalized exact match
    best_sim = 0.0
    sub_is_num = _is_pure_numeric(norm_sub)
    for cand in candidates:
        norm_cand = normalize_answer(cand)
        if not norm_cand:
            continue
        if norm_sub == norm_cand:
            return {"correct": True, "matchType": "exact", "similarity": 1.0}
        # Compact match for spaced numbers like "300 000" vs "300000"
        if sub_is_num and _is_pure_numeric(norm_cand):
            if re.sub(r"\s+", "", norm_sub) == re.sub(r"\s+", "", norm_cand):
                return {"correct": True, "matchType": "exact", "similarity": 1.0}
            continue
        if len(norm_cand) >= 4 and len(norm_sub) >= 4:
            sim = difflib.SequenceMatcher(None, norm_sub, norm_cand).ratio()
            if sim > best_sim:
                best_sim = sim

    if best_sim >= 0.84:
        return {"correct": True, "matchType": "fuzzy", "similarity": round(best_sim, 3)}

    return {"correct": False, "matchType": "none", "similarity": round(best_sim, 3)}

