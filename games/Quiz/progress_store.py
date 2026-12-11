"""
User authentication and metaprogression storage for Studere (games/Quiz).
Stores user accounts, 30-day session tokens, and per-question attempt history
in a local SQLite database at games/Quiz/data/progress.db.
"""

from __future__ import annotations

import hashlib
import hmac
import re
import secrets
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


DB_PATH = Path(__file__).resolve().parent / "data" / "progress.db"
SESSION_TTL_SECONDS = 30 * 24 * 3600
USERNAME_RE = re.compile(r"^[A-Za-zÆØÅæøå0-9_.-]+$")

LOGIN_FAIL_WINDOW_SEC = 60.0
LOGIN_FAIL_MAX = 10

_db_lock = threading.RLock()
_schema_initialized = False
_failed_logins: Dict[str, List[float]] = {}


def _get_conn() -> sqlite3.Connection:
    global _schema_initialized
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH), timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    if not _schema_initialized:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT UNIQUE NOT NULL,
                username_norm TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                created_at REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at REAL NOT NULL,
                expires_at REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS question_attempts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                subject_id TEXT NOT NULL,
                question_id TEXT NOT NULL,
                question_type TEXT NOT NULL,
                category_id TEXT NOT NULL,
                gamemode TEXT NOT NULL,
                score INTEGER NOT NULL,
                is_correct INTEGER,
                response_time REAL,
                grader_label TEXT,
                feedback TEXT,
                answered_at REAL NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_attempts_user_subj_q
                ON question_attempts(user_id, subject_id, question_id, answered_at DESC);
            """
        )
        conn.commit()
        _schema_initialized = True
    return conn


def _hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    n, r, p = 16384, 8, 1
    dk = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=n, r=r, p=p, dklen=32)
    return f"scrypt${n}${r}${p}${salt.hex()}${dk.hex()}"


def _verify_password(password: str, stored: str) -> bool:
    try:
        parts = (stored or "").split("$")
        if len(parts) != 6 or parts[0] != "scrypt":
            return False
        n = int(parts[1])
        r = int(parts[2])
        p = int(parts[3])
        salt = bytes.fromhex(parts[4])
        expected = bytes.fromhex(parts[5])
        dk = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=n, r=r, p=p, dklen=len(expected))
        return hmac.compare_digest(dk, expected)
    except Exception:
        return False


def _validate_credentials(username: str, password: str) -> Tuple[Optional[str], Optional[str]]:
    clean_user = (username or "").strip()
    if len(clean_user) < 2 or len(clean_user) > 24 or not USERNAME_RE.match(clean_user):
        return None, "Brukernavn må være 2–24 tegn (bokstaver, tall, _, ., -)."
    if not isinstance(password, str) or len(password) < 4 or len(password) > 128:
        return None, "Passord må være mellom 4 og 128 tegn."
    return clean_user, None


def _is_rate_limited(username_norm: str, now: float) -> bool:
    recent = [ts for ts in _failed_logins.get(username_norm, []) if now - ts < LOGIN_FAIL_WINDOW_SEC]
    _failed_logins[username_norm] = recent
    return len(recent) >= LOGIN_FAIL_MAX


def _record_login_failure(username_norm: str, now: float) -> None:
    recent = [ts for ts in _failed_logins.get(username_norm, []) if now - ts < LOGIN_FAIL_WINDOW_SEC]
    recent.append(now)
    _failed_logins[username_norm] = recent


def register_user(username: str, password: str) -> Tuple[bool, Dict[str, Any], int]:
    """Create a new user account and return a 30-day session token."""
    clean_user, err = _validate_credentials(username, password)
    if err or not clean_user:
        return False, {"ok": False, "error": err or "Ugyldig brukernavn eller passord."}, 400

    norm = clean_user.lower()
    pw_hash = _hash_password(password)
    now = time.time()
    token = secrets.token_urlsafe(32)

    with _db_lock:
        conn = _get_conn()
        try:
            existing = conn.execute(
                "SELECT id FROM users WHERE username_norm = ?",
                (norm,),
            ).fetchone()
            if existing:
                return False, {"ok": False, "error": "Brukernavnet er allerede i bruk."}, 409

            cur = conn.execute(
                "INSERT INTO users (username, username_norm, password_hash, created_at) VALUES (?, ?, ?, ?)",
                (clean_user, norm, pw_hash, now),
            )
            uid = int(cur.lastrowid)
            conn.execute(
                "INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
                (token, uid, now, now + SESSION_TTL_SECONDS),
            )
            conn.commit()
            return True, {"ok": True, "token": token, "user": {"id": uid, "username": clean_user}}, 200
        except sqlite3.IntegrityError:
            return False, {"ok": False, "error": "Brukernavnet er allerede i bruk."}, 409
        finally:
            conn.close()


def login_user(username: str, password: str) -> Tuple[bool, Dict[str, Any], int]:
    """Authenticate an existing user and issue a fresh 30-day session token."""
    clean_user = (username or "").strip()
    norm = clean_user.lower()
    now = time.time()

    with _db_lock:
        if _is_rate_limited(norm, now):
            return (
                False,
                {"ok": False, "error": "For mange mislykkede innloggingsforsøk. Vent litt og prøv igjen."},
                429,
            )

        if not clean_user or not isinstance(password, str) or not password:
            _record_login_failure(norm, now)
            return False, {"ok": False, "error": "Feil brukernavn eller passord."}, 401

        conn = _get_conn()
        try:
            row = conn.execute(
                "SELECT id, username, password_hash FROM users WHERE username_norm = ?",
                (norm,),
            ).fetchone()
            if not row or not _verify_password(password, row["password_hash"]):
                _record_login_failure(norm, now)
                return False, {"ok": False, "error": "Feil brukernavn eller passord."}, 401

            _failed_logins.pop(norm, None)
            uid = int(row["id"])
            token = secrets.token_urlsafe(32)
            conn.execute("DELETE FROM sessions WHERE expires_at <= ?", (now,))
            conn.execute(
                "INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
                (token, uid, now, now + SESSION_TTL_SECONDS),
            )
            conn.commit()
            return True, {"ok": True, "token": token, "user": {"id": uid, "username": row["username"]}}, 200
        finally:
            conn.close()


def logout_token(token: Optional[str]) -> None:
    """Invalidate a session token if present."""
    clean = (token or "").strip()
    if not clean:
        return
    with _db_lock:
        conn = _get_conn()
        try:
            conn.execute("DELETE FROM sessions WHERE token = ?", (clean,))
            conn.commit()
        finally:
            conn.close()


def get_user_by_token(token: Optional[str]) -> Optional[Dict[str, Any]]:
    """Resolve an active, non-expired user from a bearer token."""
    clean = (token or "").strip()
    if not clean:
        return None
    now = time.time()
    with _db_lock:
        conn = _get_conn()
        try:
            row = conn.execute(
                """
                SELECT u.id, u.username, s.expires_at
                FROM sessions s
                JOIN users u ON u.id = s.user_id
                WHERE s.token = ?
                """,
                (clean,),
            ).fetchone()
            if not row:
                return None
            if float(row["expires_at"]) <= now:
                conn.execute("DELETE FROM sessions WHERE token = ?", (clean,))
                conn.commit()
                return None
            return {"id": int(row["id"]), "username": row["username"]}
        finally:
            conn.close()


def record_attempt(
    user_id: int,
    subject_id: str,
    question_id: str,
    question_type: str,
    category_id: str,
    gamemode: str,
    score: int,
    is_correct: Optional[bool] = None,
    response_time: Optional[float] = None,
    grader_label: str = "",
    feedback: str = "",
    replace_latest: bool = False,
) -> None:
    """Persist a single graded question attempt for a logged-in user."""
    if not user_id or not question_id:
        return
    now = time.time()
    is_corr_val: Optional[int] = None
    if is_correct is not None:
        is_corr_val = 1 if is_correct else 0
    resp_val: Optional[float] = None
    if response_time is not None:
        try:
            resp_val = float(response_time)
        except (TypeError, ValueError):
            resp_val = None

    subj_clean = str(subject_id or "").strip().upper()
    qid_clean = str(question_id).strip()
    label_clean = str(grader_label or "")[:80]
    fb_clean = str(feedback or "")[:400]

    with _db_lock:
        conn = _get_conn()
        try:
            if replace_latest:
                existing = conn.execute(
                    """
                    SELECT id
                    FROM question_attempts
                    WHERE user_id = ? AND subject_id = ? AND question_id = ? AND answered_at >= ?
                    ORDER BY answered_at DESC, id DESC
                    LIMIT 1
                    """,
                    (int(user_id), subj_clean, qid_clean, now - 900.0),
                ).fetchone()
                if existing:
                    conn.execute(
                        """
                        UPDATE question_attempts
                        SET score = ?, is_correct = ?, response_time = ?,
                            grader_label = ?, feedback = ?, answered_at = ?
                        WHERE id = ?
                        """,
                        (
                            int(score),
                            is_corr_val,
                            resp_val,
                            label_clean,
                            fb_clean,
                            now,
                            int(existing["id"]),
                        ),
                    )
                    conn.commit()
                    return

            conn.execute(
                """
                INSERT INTO question_attempts (
                    user_id, subject_id, question_id, question_type, category_id,
                    gamemode, score, is_correct, response_time, grader_label, feedback, answered_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    int(user_id),
                    subj_clean,
                    qid_clean,
                    str(question_type or "kort").strip().lower(),
                    str(category_id or "").strip(),
                    str(gamemode or "fritekst").strip().lower(),
                    int(score),
                    is_corr_val,
                    resp_val,
                    label_clean,
                    fb_clean,
                    now,
                ),
            )
            conn.commit()
        finally:
            conn.close()


def get_user_attempts_map(
    user_id: int,
    subject_id: Optional[str] = None,
) -> Dict[str, Dict[str, Dict[str, Any]]]:
    """Return aggregated per-question attempt summaries keyed by subject_id -> question_id."""
    with _db_lock:
        conn = _get_conn()
        try:
            if subject_id:
                rows = conn.execute(
                    """
                    SELECT subject_id, question_id, gamemode, score, is_correct,
                           response_time, grader_label, feedback, answered_at
                    FROM question_attempts
                    WHERE user_id = ? AND subject_id = ?
                    ORDER BY answered_at DESC, id DESC
                    """,
                    (int(user_id), str(subject_id).strip().upper()),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT subject_id, question_id, gamemode, score, is_correct,
                           response_time, grader_label, feedback, answered_at
                    FROM question_attempts
                    WHERE user_id = ?
                    ORDER BY answered_at DESC, id DESC
                    """,
                    (int(user_id),),
                ).fetchall()
        finally:
            conn.close()

    by_subj: Dict[str, Dict[str, Dict[str, Any]]] = {}
    for row in rows:
        sid = row["subject_id"]
        qid = row["question_id"]
        subj_map = by_subj.setdefault(sid, {})
        score = int(row["score"])
        is_corr = None if row["is_correct"] is None else bool(row["is_correct"])
        attempt_entry = {
            "score": score,
            "gamemode": row["gamemode"],
            "isCorrect": is_corr,
            "responseTime": row["response_time"],
            "graderLabel": row["grader_label"] or "",
            "feedback": row["feedback"] or "",
            "answeredAt": row["answered_at"],
        }

        if qid not in subj_map:
            subj_map[qid] = {
                "attempts": 1,
                "bestScore": score,
                "lastScore": score,
                "lastGamemode": row["gamemode"],
                "lastIsCorrect": is_corr,
                "lastFeedback": row["feedback"] or "",
                "lastAnsweredAt": row["answered_at"],
                "recentAttempts": [attempt_entry],
            }
        else:
            agg = subj_map[qid]
            agg["attempts"] += 1
            if score > agg["bestScore"]:
                agg["bestScore"] = score
            if len(agg["recentAttempts"]) < 5:
                agg["recentAttempts"].append(attempt_entry)

    return by_subj


def get_answered_question_ids(user_id: int, subject_id: str) -> set[str]:
    """Return the set of distinct question IDs answered by user_id in subject_id."""
    if not user_id:
        return set()
    with _db_lock:
        conn = _get_conn()
        try:
            rows = conn.execute(
                """
                SELECT DISTINCT question_id
                FROM question_attempts
                WHERE user_id = ? AND subject_id = ?
                """,
                (int(user_id), str(subject_id or "").strip().upper()),
            ).fetchall()
            return {str(r["question_id"]) for r in rows if r["question_id"]}
        finally:
            conn.close()


def get_user_question_best_scores(user_id: int, subject_id: str) -> Dict[str, int]:
    """Return {question_id: max_score} for all questions answered by user_id in subject_id."""
    if not user_id:
        return {}
    with _db_lock:
        conn = _get_conn()
        try:
            rows = conn.execute(
                """
                SELECT question_id, MAX(score) AS best_score
                FROM question_attempts
                WHERE user_id = ? AND subject_id = ?
                GROUP BY question_id
                """,
                (int(user_id), str(subject_id or "").strip().upper()),
            ).fetchall()
            return {str(r["question_id"]): int(r["best_score"]) for r in rows if r["question_id"]}
        finally:
            conn.close()


def get_user_attempt_history(user_id: int, limit: int = 500) -> List[Dict[str, Any]]:
    """Return chronological (oldest-to-newest) list of individual attempts for user_id."""
    if not user_id:
        return []
    lim = max(1, min(2000, int(limit or 500)))
    with _db_lock:
        conn = _get_conn()
        try:
            rows = conn.execute(
                """
                SELECT id, subject_id, question_id, question_type, category_id,
                       gamemode, score, is_correct, answered_at
                FROM question_attempts
                WHERE user_id = ?
                ORDER BY answered_at DESC, id DESC
                LIMIT ?
                """,
                (int(user_id), lim),
            ).fetchall()
        finally:
            conn.close()

    rows_asc = list(reversed(rows))
    return [
        {
            "id": int(r["id"]),
            "subjectId": str(r["subject_id"] or ""),
            "questionId": str(r["question_id"] or ""),
            "type": str(r["question_type"] or "kort"),
            "category": str(r["category_id"] or ""),
            "gamemode": str(r["gamemode"] or "fritekst"),
            "score": int(r["score"] or 0),
            "isCorrect": None if r["is_correct"] is None else bool(r["is_correct"]),
            "answeredAt": r["answered_at"],
        }
        for r in rows_asc
    ]

