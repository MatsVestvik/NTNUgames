"""
AI Grader for Fagquiz Fritekst mode.
Uses Google Gemini API (via GEMINI_API_KEY in environment or project .env)
with zero external dependencies, plus an automatic local rubric fallback
when no API key is configured.
"""

import json
import os
import re
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


PROJECT_ROOT = Path(__file__).resolve().parents[4]
ENV_PATH = PROJECT_ROOT / ".env"

DIFFICULTY_LABELS = {
    "easy": "Lett",
    "medium": "Middels",
    "hard": "Vanskelig",
    "mixed": "Blandet",
}

NO_STOPWORDS = {
    "og", "i", "jeg", "det", "at", "en", "et", "den", "til", "er", "som", "på",
    "de", "med", "han", "av", "ikke", "der", "så", "var", "meg", "seg", "men",
    "har", "om", "vi", "min", "mitt", "ha", "hadde", "hun", "nå", "over", "da",
    "ved", "fra", "du", "ut", "sin", "dem", "oss", "opp", "man", "kan", "hans",
    "hvor", "eller", "hva", "skal", "selv", "sjøl", "her", "alle", "vil", "bli",
    "ble", "blitt", "kunne", "inn", "når", "være", "kom", "noen", "noe", "ville",
    "dere", "som", "deres", "kun", "ja", "etter", "ned", "skulle", "denne", "for",
    "deg", "si", "sine", "sitt", "mot", "å", "meget", "hvorfor", "dette", "disse",
    "uten", "hvordan", "ingen", "din", "ditt", "blir", "samme", "hvilken", "hvilke",
    "sånn", "inni", "mellom", "vår", "hver", "hvem", "vors", "hvis", "både", "bare",
    "enn", "fordi", "før", "mange", "også", "slik", "vært", "være", "båe", "begge",
    "siden", "dykk", "dykkar", "dei", "deira", "deires", "deim", "di", "då", "eg",
    "ein", "eit", "eitt", "elles", "honom", "hjå", "ho", "hoe", "henne", "hennar",
    "hennes", "hoss", "hossen", "ikkje", "ingi", "inkje", "korleis", "korso", "kva",
    "kvar", "kvarhelst", "kven", "kvi", "kvifor", "me", "medan", "mi", "mine", "mykje",
    "no", "nokon", "noka", "nokor", "noko", "nokre", "si", "sia", "sidan", "so",
    "somt", "somme", "um", "upp", "vere", "vore", "verte", "vort", "varte", "vart",
    "feks", "eks", "f", "eks", "slikt", "andre", "annen", "annet", "ulike", "ulik",
}


_env_cache_mtime: Optional[float] = None
_env_cache_vals: Dict[str, str] = {}


def _read_env_file() -> Dict[str, str]:
    global _env_cache_mtime, _env_cache_vals
    try:
        st = ENV_PATH.stat()
        if _env_cache_mtime == st.st_mtime:
            return _env_cache_vals
        vals: Dict[str, str] = {}
        for raw_line in ENV_PATH.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k = k.strip()
            v = v.strip().strip('"').strip("'")
            if k:
                vals[k] = v
        _env_cache_mtime = st.st_mtime
        _env_cache_vals = vals
        return vals
    except OSError:
        _env_cache_mtime = None
        _env_cache_vals = {}
        return {}


DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
FALLBACK_GEMINI_MODELS = ("gemini-3.5-flash-lite", "gemini-2.5-flash")


def get_gemini_config() -> Tuple[Optional[str], str]:
    env_file = _read_env_file()
    api_key = (os.environ.get("GEMINI_API_KEY") or env_file.get("GEMINI_API_KEY") or "").strip()
    model = (os.environ.get("GEMINI_MODEL") or env_file.get("GEMINI_MODEL") or DEFAULT_GEMINI_MODEL).strip()
    return (api_key or None), (model or DEFAULT_GEMINI_MODEL)


def is_gemini_configured() -> bool:
    key, _ = get_gemini_config()
    return bool(key)


def _tokenize(text: str) -> List[str]:
    words = re.findall(r"[a-zæøå0-9]+", (text or "").lower())
    out = []
    for w in words:
        if len(w) <= 2 or w in NO_STOPWORDS:
            continue
        # Light stem for Norwegian inflections so related terms match
        out.append(w[:7] if len(w) > 7 else w)
    return out


def _grade_single_local(question: Dict[str, Any], answer_text: str) -> Dict[str, Any]:
    clean = (answer_text or "").strip()
    if len(clean) < 5:
        return {
            "score": 0,
            "feedback": "Ingen besvarelse levert.",
            "strengths": [],
            "missing": list(question.get("keyPoints", [])[:2]),
        }

    words_raw = re.findall(r"[a-zæøå0-9]+", clean.lower())
    word_count = len(words_raw)
    ans_tokens = set(_tokenize(clean))

    key_points = question.get("keyPoints") or []
    covered: List[str] = []
    missed: List[str] = []

    for kp in key_points:
        kp_tokens = set(_tokenize(kp))
        if not kp_tokens:
            continue
        overlap = len(ans_tokens & kp_tokens)
        ratio = overlap / max(1, min(len(kp_tokens), 4))
        if ratio >= 0.25 or overlap >= 2:
            covered.append(kp)
        else:
            missed.append(kp)

    kp_ratio = (len(covered) / len(key_points)) if key_points else 0.0

    # Also measure overlap against modelAnswer vocabulary
    model_tokens = set(_tokenize(question.get("modelAnswer", "")))
    model_ratio = (len(ans_tokens & model_tokens) / max(1, min(len(model_tokens), 16))) if model_tokens else 0.0
    model_ratio = min(1.0, model_ratio)

    # Length & elaboration factor (reasonable 2-minute answer is ~30-90 words)
    len_factor = min(1.0, word_count / 35.0)

    # Weighted 0..1000 score
    raw_score = (0.55 * kp_ratio + 0.30 * model_ratio + 0.15 * len_factor) * 970.0
    if kp_ratio == 0 and model_ratio < 0.12:
        raw_score = min(raw_score, 120.0)
    elif word_count < 12:
        raw_score = min(raw_score, 320.0)
    elif kp_ratio >= 0.99 and word_count >= 30:
        raw_score = min(985.0, raw_score + 40.0)

    score = max(0, min(1000, int(round(raw_score))))

    if score >= 800:
        fb = "Sterk og presis besvarelse som treffer de sentrale begrepene i pensum."
    elif score >= 550:
        fb = "God forståelse av hovedpoengene, men svaret kan utdypes med flere sentrale momenter."
    elif score >= 250:
        fb = "Noe relevant innhold, men besvarelsen er kort eller mangler flere kjernepunkter fra pensum."
    else:
        fb = "Besvarelsen treffer i liten grad de sentrale begrepene i oppgaven."

    return {
        "score": score,
        "feedback": fb,
        "strengths": covered[:3],
        "missing": missed[:3],
    }


def _extract_json_block(text: str) -> Optional[Dict[str, Any]]:
    raw = (text or "").strip()
    if not raw:
        return None
    if raw.startswith("```"):
        raw = re.sub(r"^```(?:json)?\s*", "", raw)
        raw = re.sub(r"\s*```$", "", raw)
    try:
        return json.loads(raw)
    except Exception:
        m = re.search(r"\{.*\}", raw, re.DOTALL)
        if m:
            try:
                return json.loads(m.group(0))
            except Exception:
                return None
    return None


def _call_gemini_batch(
    api_key: str,
    model: str,
    question: Dict[str, Any],
    non_empty_submissions: Dict[str, str],
    player_names: Dict[str, str],
    difficulty: str,
) -> Optional[Dict[str, Dict[str, Any]]]:
    diff_label = DIFFICULTY_LABELS.get(difficulty, "Middels")
    kp_text = "\n".join(f"- {kp}" for kp in (question.get("keyPoints") or []))
    answers_payload = [
        {
            "playerId": pid,
            "playerName": player_names.get(pid, "Spiller"),
            "answer": text[:2500],
        }
        for pid, text in non_empty_submissions.items()
    ]

    prompt = (
        "Du er en rettferdig, presis og konstruktiv sensor ved NTNU som vurderer "
        "studenters fritekstbesvarelser i en 2-minutters skrivekonkurranse.\n\n"
        f"OPPGAVE ({question.get('source', 'Pensum')}, vanskelighetsgrad: {diff_label}):\n"
        f"{question.get('prompt', '')}\n\n"
        f"MØNSTERSVAR:\n{question.get('modelAnswer', '')}\n\n"
        f"SENTRALE VURDERINGSPUNKTER:\n{kp_text}\n\n"
        "POENGSKALA (0 til 1000 poeng per svar, tilpasset at studenten hadde 2 minutter):\n"
        "- 0–150: Bommer på oppgaven, feil begreper eller nesten tomt.\n"
        "- 151–400: Litt relevant, men overfladisk, upresist eller mangler kjernen.\n"
        "- 401–650: God grunnforståelse, treffer hovedidéen men mangler nyanser, begreper eller eksempler.\n"
        "- 651–850: Svært godt svar med riktige fagbegreper, tydelig forklaring og god dekning.\n"
        "- 851–1000: Fremragende 2-minutters besvarelse som treffer nesten alle kjernepunkter presist med gode eksempler/drøfting.\n\n"
        "BESVARELSER Å VURDERE:\n"
        f"{json.dumps(answers_payload, ensure_ascii=False)}\n\n"
        "Returner KUN gyldig JSON i dette eksakte formatet (norsk språk, ingen emoji):\n"
        "{\n"
        '  "grades": {\n'
        '    "<playerId>": {\n'
        '      "score": 0,\n'
        '      "feedback": "2 korte, presise setninger om kvaliteten på svaret.",\n'
        '      "strengths": ["kort styrke 1", "kort styrke 2"],\n'
        '      "missing": ["kort forbedringspunkt 1"]\n'
        "    }\n"
        "  }\n"
        "}\n"
    )

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    body = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.25,
            "responseMimeType": "application/json",
        },
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "x-goog-api-key": api_key,
        },
        method="POST",
    )

    with urllib.request.urlopen(req, timeout=22) as resp:
        data = json.loads(resp.read().decode("utf-8"))

    candidates = data.get("candidates") or []
    if not candidates:
        return None
    parts = (candidates[0].get("content") or {}).get("parts") or []
    if not parts:
        return None
    raw_text = "".join(str(p.get("text", "")) for p in parts)
    parsed = _extract_json_block(raw_text)
    if not isinstance(parsed, dict):
        return None
    grades_map = parsed.get("grades")
    if not isinstance(grades_map, dict):
        return None

    cleaned: Dict[str, Dict[str, Any]] = {}
    for pid in non_empty_submissions:
        entry = grades_map.get(pid)
        if not isinstance(entry, dict):
            continue
        try:
            score = int(round(float(entry.get("score", 0))))
        except (TypeError, ValueError):
            score = 0
        score = max(0, min(1000, score))
        fb = str(entry.get("feedback") or "").strip()[:420]
        strengths = [str(s).strip()[:120] for s in (entry.get("strengths") or []) if str(s).strip()][:3]
        missing = [str(m).strip()[:120] for m in (entry.get("missing") or []) if str(m).strip()][:3]
        cleaned[pid] = {
            "score": score,
            "feedback": fb or "Vurdert av Gemini KI.",
            "strengths": strengths,
            "missing": missing,
        }
    return cleaned if cleaned else None


def grade_answers(
    question: Dict[str, Any],
    submissions: Dict[str, str],
    player_names: Dict[str, str],
    difficulty: str = "medium",
) -> Tuple[Dict[str, Dict[str, Any]], str]:
    """
    Grade all player submissions for a question from 0 to 1000.
    Returns (grades_by_player_id, grader_label).
    """
    results: Dict[str, Dict[str, Any]] = {}
    non_empty: Dict[str, str] = {}

    for pid, text in submissions.items():
        clean = (text or "").strip()
        if len(clean) < 5:
            results[pid] = {
                "score": 0,
                "feedback": "Ingen besvarelse levert.",
                "strengths": [],
                "missing": list((question.get("keyPoints") or [])[:2]),
            }
        else:
            non_empty[pid] = clean

    if not non_empty:
        return results, "Gemini KI" if is_gemini_configured() else "Lokal vurdering"

    api_key, model = get_gemini_config()
    if api_key:
        models_to_try = [model] + [m for m in FALLBACK_GEMINI_MODELS if m != model]
        for cand_model in models_to_try:
            try:
                ai_grades = _call_gemini_batch(api_key, cand_model, question, non_empty, player_names, difficulty)
                if ai_grades:
                    for pid, text in non_empty.items():
                        if pid in ai_grades:
                            results[pid] = ai_grades[pid]
                        else:
                            results[pid] = _grade_single_local(question, text)
                    return results, f"Gemini KI ({cand_model})"
            except urllib.error.HTTPError as exc:
                print(f"[Fritekst Grader] Gemini HTTP {exc.code} for {cand_model}: {exc}")
                if exc.code == 404:
                    continue
                break
            except (urllib.error.URLError, TimeoutError, Exception) as exc:
                print(f"[Fritekst Grader] Gemini API fallback ({type(exc).__name__}): {exc}")
                break

    # Local rubric fallback
    for pid, text in non_empty.items():
        results[pid] = _grade_single_local(question, text)
    label = "Lokal vurdering (legg til GEMINI_API_KEY i .env for KI-agent)" if not api_key else "Lokal vurdering (KI midlertidig utilgjengelig)"
    return results, label
