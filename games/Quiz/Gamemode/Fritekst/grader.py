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
            "errors": [],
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
        "errors": [],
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


def _compute_decomposed_score(entry: Dict[str, Any], num_key_points: int) -> Optional[int]:
    """
    Deterministically compute 0..1000 from Gemini's decomposed rubric sub-scores.
    Eliminates LLM midpoint anchoring (such as repeatedly outputting 750).
    """
    raw_kp = entry.get("pointScores")
    has_kp = isinstance(raw_kp, list) and len(raw_kp) > 0
    has_dims = any(k in entry for k in ("accuracy", "depth", "clarity"))
    if not has_kp and not has_dims:
        return None

    if has_kp:
        clamped_kp = []
        for val in raw_kp[: max(1, num_key_points or len(raw_kp))]:
            try:
                clamped_kp.append(max(0.0, min(10.0, float(val))))
            except (TypeError, ValueError):
                clamped_kp.append(0.0)
        denom = max(1, num_key_points) * 10.0
        # If model returned fewer items than keyPoints, missing ones count as 0
        kp_ratio = sum(clamped_kp) / denom
        kp_ratio = max(0.0, min(1.0, kp_ratio))
    else:
        kp_ratio = 0.0

    def _pct(key: str, default: float = 0.0) -> float:
        try:
            return max(0.0, min(100.0, float(entry.get(key, default)))) / 100.0
        except (TypeError, ValueError):
            return default / 100.0

    acc = _pct("accuracy", kp_ratio * 100.0)
    dep = _pct("depth", kp_ratio * 100.0)
    cla = _pct("clarity", kp_ratio * 100.0)

    try:
        penalty = max(0.0, min(300.0, float(entry.get("factErrorPenalty", 0) or 0)))
    except (TypeError, ValueError):
        penalty = 0.0

    if has_kp:
        weighted = (0.55 * kp_ratio + 0.20 * acc + 0.15 * dep + 0.10 * cla) * 1000.0
    else:
        weighted = (0.45 * acc + 0.35 * dep + 0.20 * cla) * 1000.0

    total = weighted - penalty
    # Guard against inflated clarity/depth when zero key points were actually covered
    if has_kp and kp_ratio < 0.08 and acc < 0.25:
        total = min(total, 140.0)
    return max(0, min(1000, int(round(total))))


def _format_graph_for_grader(graph: Any) -> str:
    """Format visual graph metadata (nodes, edges, weights, heuristics) as text for AI grading."""
    if not isinstance(graph, dict):
        return ""
    nodes = graph.get("nodes") or []
    edges = graph.get("edges") or []
    directed = bool(graph.get("directed"))
    weighted = graph.get("weighted", True)

    node_parts: List[str] = []
    for n in nodes:
        if not isinstance(n, dict):
            continue
        nid = str(n.get("label") or n.get("id") or "").strip()
        if not nid:
            continue
        meta: List[str] = []
        if n.get("heuristic") is not None:
            meta.append(f"h={n['heuristic']}")
        role = str(n.get("role") or "").lower().strip()
        if role == "start":
            meta.append("start")
        elif role == "end":
            meta.append("slutt")
        node_parts.append(f"{nid} ({', '.join(meta)})" if meta else nid)

    conn = "->" if directed else "--"
    edge_parts: List[str] = []
    for e in edges:
        if not isinstance(e, dict):
            continue
        u = str(e.get("from") or "").strip()
        v = str(e.get("to") or "").strip()
        if not u or not v:
            continue
        lbl = e.get("label")
        w = e.get("weight")
        if lbl is not None and str(lbl).strip():
            edge_parts.append(f"{u} {conn} {v} [{lbl}]")
        elif weighted and w is not None:
            edge_parts.append(f"{u} {conn} {v} (vekt {w})")
        else:
            edge_parts.append(f"{u} {conn} {v}")

    kind = "Rettet graf" if directed else "Urettet graf"
    kind += ", vektet" if weighted else ", uvektet"
    lines = [f"Type: {kind}"]
    if node_parts:
        lines.append("Noder: " + ", ".join(node_parts))
    if edge_parts:
        lines.append("Kanter: " + "; ".join(edge_parts))
    return "\n".join(lines)


def _call_gemini_batch(
    api_key: str,
    model: str,
    question: Dict[str, Any],
    non_empty_submissions: Dict[str, str],
    player_names: Dict[str, str],
    difficulty: str,
) -> Optional[Dict[str, Dict[str, Any]]]:
    diff_label = DIFFICULTY_LABELS.get(difficulty, "Middels")
    q_type = (question.get("type") or "kort").lower()
    is_drofting = q_type == "drofting"
    is_begrep = q_type == "begrep"
    has_graph = bool(question.get("graph"))
    key_points = list(question.get("keyPoints") or [])
    kp_text = "\n".join(f"{i + 1}. {kp}" for i, kp in enumerate(key_points))
    answers_payload = [
        {
            "playerId": pid,
            "playerName": player_names.get(pid, "Spiller"),
            "answer": text[:2500],
        }
        for pid, text in non_empty_submissions.items()
    ]

    if is_drofting:
        type_extra = (
            "DETTE ER EN DRØFTINGSOPPGAVE: Et sterkt svar må belyse flere perspektiver/motargumenter, "
            "bruke relevante pensumbegreper/filosofer aktivt på problemstillingen og trekke en begrunnet, nyansert konklusjon. "
            "Ensidige svar uten motargumenter eller ren begrepsdefinisjon uten drøfting skal trekkes tydelig i depth og pointScores.\n\n"
        )
        type_tag = ", DRØFTINGSOPPGAVE"
    elif is_begrep:
        type_extra = (
            "DETTE ER EN BEGREPSOPPGAVE: Et sterkt svar gir en presis, faglig korrekt definisjon av begrepet "
            "med kjerneegenskapene, og gjerne et kort eksempel eller plassering i pensum. "
            "Vage hverdagssvar eller forveksling med beslektede begreper skal trekkes tydelig.\n\n"
        )
        type_tag = ", BEGREPSOPPGAVE"
    elif has_graph:
        type_extra = (
            "DETTE ER EN GRAFOPPGAVE (IDATT2101): Vurder om algoritmesporingen, kantvalgene, "
            "vekter/kapasiteter, avstander eller rekkefølgen er faglig korrekt ut fra grafen under. "
            "Godta fullt ut alternative gyldige optimale løsninger når oppgaven tillater flere "
            "(f.eks. ulike minimale spenntrær med samme totalvekt, alternative gyldige topologiske sorteringer, "
            "eller ulike gyldige forøkende stier som gir samme maksflyt), så lenge svaret følger algoritmens regler og begrunner stegene riktig.\n\n"
        )
        type_tag = ", GRAFOPPGAVE"
    else:
        type_extra = ""
        type_tag = ""

    graph_desc = _format_graph_for_grader(question.get("graph"))
    graph_block = f"GRAF:\n{graph_desc}\n\n" if graph_desc else ""

    prompt = (
        "Du er en streng, rettferdig og presis sensor ved NTNU som vurderer "
        "studenters fritekstbesvarelser i en kort eksamensøving.\n\n"
        f"{type_extra}"
        f"OPPGAVE ({question.get('source', 'Pensum')}, vanskelighetsgrad: {diff_label}{type_tag}):\n"
        f"{question.get('prompt', '')}\n\n"
        f"{graph_block}"
        f"MØNSTERSVAR:\n{question.get('modelAnswer', '')}\n\n"
        f"SENTRALE VURDERINGSPUNKTER ({len(key_points)} punkter):\n{kp_text}\n\n"
        "VURDERINGSREGLER (VIKTIG – IKKE GI RUNDE STANDARDPOENG):\n"
        f"1. pointScores: En liste med nøyaktig {len(key_points)} heltall fra 0 til 10 (ett per vurderingspunkt i rekkefølge):\n"
        "   - 0 = ikke nevnt eller feil\n"
        "   - 1–3 = bare vagt antydet eller sterkt mangelfullt\n"
        "   - 4–6 = delvis dekket, men mangler presisjon eller viktige detaljer\n"
        "   - 7–8 = godt og riktig forklart med fagbegreper\n"
        "   - 9–10 = presist, fullstendig og tydelig på eksamensnivå\n"
        "2. accuracy (0–100): Faglig riktighet og korrekt begrepsbruk (bruk nøyaktige tall som 34, 63, 78, 91 – ikke bare 50/75/80).\n"
        "3. depth (0–100): Forklaringsdybde, nyanser, sammenheng og eksempler/drøfting.\n"
        "4. clarity (0–100): Hvor klart, strukturert og direkte svaret besvarer oppgaven.\n"
        "5. factErrorPenalty (0–250): Poengtrekk ved direkte faktafeil, begrepsforveksling eller selvmotsigelser (0 hvis ingen feil).\n"
        "6. errors: Liste med 0–3 korte, konkrete faktafeil, begrepsforvekslinger eller feilaktige påstander studenten skrev i svaret (tom liste [] hvis ingenting var direkte feil).\n"
        "Skill tydelig mellom svake, middels, gode og fremragende svar – bruk hele skalaen aktivt.\n\n"
        "BESVARELSER Å VURDERE:\n"
        f"{json.dumps(answers_payload, ensure_ascii=False)}\n\n"
        "Returner KUN gyldig JSON i dette eksakte formatet (norsk språk, ingen emoji):\n"
        "{\n"
        '  "grades": {\n'
        '    "<playerId>": {\n'
        f'      "pointScores": {[0] * max(1, len(key_points))},\n'
        '      "accuracy": 0,\n'
        '      "depth": 0,\n'
        '      "clarity": 0,\n'
        '      "factErrorPenalty": 0,\n'
        '      "feedback": "2 korte, presise setninger om hva som var bra og hva som mangler.",\n'
        '      "strengths": ["kort styrke 1", "kort styrke 2"],\n'
        '      "missing": ["kort forbedringspunkt 1"],\n'
        '      "errors": ["kort konkret feil i svaret (eller tom liste hvis ingen feil)"]\n'
        "    }\n"
        "  }\n"
        "}\n"
    )

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    body = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.2,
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
        score = _compute_decomposed_score(entry, len(key_points))
        if score is None:
            try:
                score = int(round(float(entry.get("score", 0))))
            except (TypeError, ValueError):
                score = 0
            score = max(0, min(1000, score))
        fb = str(entry.get("feedback") or "").strip()[:420]
        strengths = [str(s).strip()[:120] for s in (entry.get("strengths") or []) if str(s).strip()][:3]
        missing = [str(m).strip()[:120] for m in (entry.get("missing") or []) if str(m).strip()][:3]
        errors = [str(err).strip()[:140] for err in (entry.get("errors") or []) if str(err).strip()][:3]
        cleaned[pid] = {
            "score": score,
            "feedback": fb or "Vurdert av Gemini KI.",
            "strengths": strengths,
            "missing": missing,
            "errors": errors,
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
                "errors": [],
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
