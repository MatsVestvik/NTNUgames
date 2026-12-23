"""
Tegn & Gjett (skribbl.io-style) gamemode for Quizshow.
One player picks a word and draws live on their phone; the strokes stream in
real time to the shared big screen while everyone else guesses on their phones.
"""

from __future__ import annotations

import difflib
import json
import random
import re
import threading
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

from games.quizshow.modes.base import BaseQuizMode

WORDS_PATH = Path(__file__).resolve().parent.parent / "tegne_words.json"

_HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
_words_lock = threading.RLock()
_words_mtime: Optional[float] = None
_words_map: Dict[str, Dict[str, Any]] = {}
_words_list: List[Dict[str, Any]] = []

MAX_OPS_POINTS = 6000
MAX_GUESSES_FEED = 40
CHOOSE_SECONDS = 15.0
REVEAL_SECONDS = 8.0


def _load_decks_locked() -> None:
    global _words_mtime, _words_map, _words_list
    try:
        mtime = WORDS_PATH.stat().st_mtime
    except OSError:
        mtime = None
    if _words_mtime == mtime and _words_list:
        return
    try:
        raw = json.loads(WORDS_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        raw = {}

    dmap: Dict[str, Dict[str, Any]] = {}
    dlist: List[Dict[str, Any]] = []
    for entry in raw.get("decks") or []:
        if not isinstance(entry, dict):
            continue
        did = str(entry.get("id") or "").strip()
        if not did:
            continue
        seen: Set[str] = set()
        items: List[str] = []
        for w in entry.get("items") or []:
            clean = str(w).strip()
            if clean and clean.lower() not in seen:
                seen.add(clean.lower())
                items.append(clean)
        if not items:
            continue
        deck = {
            "id": did,
            "name": str(entry.get("name") or did).strip(),
            "icon": str(entry.get("icon") or "brush").strip(),
            "color": str(entry.get("color") or "#10b981").strip(),
            "description": str(entry.get("description") or "").strip(),
            "itemCount": len(items),
            "items": items,
        }
        dmap[did] = deck
        dlist.append(deck)

    _words_mtime = mtime
    _words_map = dmap
    _words_list = dlist


def list_tegne_decks() -> List[Dict[str, Any]]:
    with _words_lock:
        _load_decks_locked()
        return [
            {
                "id": d["id"],
                "name": d["name"],
                "icon": d["icon"],
                "color": d["color"],
                "description": d["description"],
                "itemCount": d["itemCount"],
            }
            for d in _words_list
        ]


def get_tegne_decks_map() -> Dict[str, Dict[str, Any]]:
    with _words_lock:
        _load_decks_locked()
        return dict(_words_map)


def _normalize_guess(text: str) -> str:
    s = (text or "").strip().lower()
    s = re.sub(r"[?!.,;:\"'()\[\]{}«»„“”’‘/\\–—-]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    for art in ("en ", "et ", "ei ", "the ", "a ", "an "):
        if s.startswith(art) and len(s) > len(art):
            s = s[len(art):].strip()
            break
    return s


def _safe_hex(val: Any, fallback: str = "#14151a") -> str:
    s = str(val or "").strip()
    return s if _HEX_RE.match(s) else fallback


class TegneMode(BaseQuizMode):
    mode_id = "tegne"
    name = "Tegn & Gjett"
    tagline = "Tegn på mobilen, vis live på storskjermen!"
    description = "Én spiller tegner ordet på mobilen mens tegningen vises direkte på storskjermen – de andre gjetter så raskt de kan!"
    min_players = 1
    recommended_players = "2–12"
    max_players = 12
    accent_color = "#10b981"
    icon = "brush"

    def __init__(self) -> None:
        self.players: List[Dict[str, Any]] = []
        self.player_map: Dict[str, Dict[str, Any]] = {}
        self.scores: Dict[str, int] = {}
        self.stats: Dict[str, Dict[str, int]] = {}
        self.settings: Dict[str, Any] = self.default_settings()

        self.phase: str = "choosing"  # choosing | drawing | turn_reveal | finished
        self.turn_order: List[str] = []
        self.round_num: int = 1
        self.drawer_idx: int = 0
        self.turn_seq: int = 0

        self.active_deck_ids: List[str] = []
        self.decks_snapshot: Dict[str, Dict[str, Any]] = {}
        self.used_words: Set[str] = set()

        self.word_choices: List[Dict[str, str]] = []
        self.current_word: str = ""
        self.current_deck_name: str = ""
        self.revealed_indices: Set[int] = set()
        self.hints_given: int = 0

        self.canvas_ops: List[Dict[str, Any]] = []
        self.canvas_bg: str = "#ffffff"
        self.canvas_rev: int = 0
        self.total_points: int = 0

        self.guesses: List[Dict[str, Any]] = []
        self.guess_seq: int = 0
        self.guessed_ids: List[str] = []
        self.turn_deltas: Dict[str, int] = {}

        self.phase_ends_at: float = 0.0
        self.phase_duration: float = 0.0
        self.toast: Optional[str] = None
        self.toast_seq: int = 0
        self.sound_event: Optional[Dict[str, Any]] = None
        self.sound_seq: int = 0

    @classmethod
    def default_settings(cls) -> Dict[str, Any]:
        decks = [d["id"] for d in list_tegne_decks() if d["id"] != "kjent_folk"]
        return {
            "rounds": 2,
            "drawSeconds": 80,
            "hints": True,
            "decks": decks or ["dyr"],
        }

    @classmethod
    def settings_schema(cls) -> List[Dict[str, Any]]:
        return [
            {
                "key": "rounds",
                "label": "Runder per spiller",
                "type": "select",
                "options": [
                    {"value": 1, "label": "1 runde"},
                    {"value": 2, "label": "2 runder"},
                    {"value": 3, "label": "3 runder"},
                ],
            },
            {
                "key": "drawSeconds",
                "label": "Tegnetid",
                "type": "select",
                "options": [
                    {"value": 60, "label": "60 sek"},
                    {"value": 80, "label": "80 sek"},
                    {"value": 100, "label": "100 sek"},
                ],
            },
            {
                "key": "hints",
                "label": "Bokstavhint underveis",
                "type": "toggle",
            },
        ]

    @classmethod
    def sanitize_settings(cls, raw: Optional[Dict[str, Any]]) -> Dict[str, Any]:
        s = cls.default_settings()
        if not isinstance(raw, dict):
            return s
        if raw.get("rounds") in (1, 2, 3, "1", "2", "3"):
            s["rounds"] = int(raw["rounds"])
        if raw.get("drawSeconds") in (60, 80, 100, "60", "80", "100"):
            s["drawSeconds"] = int(raw["drawSeconds"])
        if "hints" in raw:
            s["hints"] = bool(raw["hints"])
        valid_ids = {d["id"] for d in list_tegne_decks()}
        if isinstance(raw.get("decks"), list):
            seen: Set[str] = set()
            chosen: List[str] = []
            for did in raw["decks"]:
                clean = str(did).strip()
                if clean in valid_ids and clean not in seen:
                    seen.add(clean)
                    chosen.append(clean)
            if chosen:
                s["decks"] = chosen
        return s

    def _emit_sound(self, kind: str) -> None:
        self.sound_seq += 1
        self.sound_event = {"seq": self.sound_seq, "kind": kind}

    def _emit_toast(self, msg: str) -> None:
        self.toast_seq += 1
        self.toast = msg

    def _set_timer(self, now: float, seconds: float) -> None:
        self.phase_duration = float(seconds)
        self.phase_ends_at = now + float(seconds) if seconds > 0 else 0.0

    def _drawer_id(self) -> Optional[str]:
        if not self.turn_order:
            return None
        return self.turn_order[self.drawer_idx % len(self.turn_order)]

    def _pick_word_choices(self, count: int = 3) -> List[Dict[str, str]]:
        pool: List[Dict[str, str]] = []
        for did in self.active_deck_ids:
            deck = self.decks_snapshot.get(did)
            if not deck:
                continue
            for w in deck["items"]:
                pool.append({"word": w, "deckId": did, "deckName": deck["name"]})
        if not pool:
            return [{"word": "Katt", "deckId": "dyr", "deckName": "Dyr"}]

        unused = [c for c in pool if c["word"].lower() not in self.used_words]
        if len(unused) < count:
            self.used_words.clear()
            unused = list(pool)

        random.shuffle(unused)
        picked: List[Dict[str, str]] = []
        seen_low: Set[str] = set()
        for item in unused:
            wl = item["word"].lower()
            if wl in seen_low:
                continue
            seen_low.add(wl)
            picked.append(item)
            if len(picked) >= count:
                break
        return picked

    def _reset_canvas(self) -> None:
        self.canvas_ops = []
        self.canvas_bg = "#ffffff"
        self.canvas_rev += 1
        self.total_points = 0

    def _start_choosing_turn(self, now: float) -> None:
        self.turn_seq += 1
        self.phase = "choosing"
        self.current_word = ""
        self.current_deck_name = ""
        self.revealed_indices = set()
        self.hints_given = 0
        self.guesses = []
        self.guessed_ids = []
        self.turn_deltas = {}
        self._reset_canvas()
        self.word_choices = self._pick_word_choices(3)
        self._set_timer(now, CHOOSE_SECONDS)
        drawer_name = self.player_map.get(self._drawer_id() or "", {}).get("name", "Spiller")
        self._emit_toast(f"{drawer_name} velger et ord!")

    def _begin_drawing(self, choice: Dict[str, str], now: float) -> None:
        self.current_word = choice["word"]
        self.current_deck_name = choice.get("deckName", "")
        self.used_words.add(self.current_word.lower())
        self.revealed_indices = set()
        self.hints_given = 0
        self.guesses = []
        self.guessed_ids = []
        self.turn_deltas = {}
        self._reset_canvas()
        self.phase = "drawing"
        self._set_timer(now, float(self.settings["drawSeconds"]))
        self._emit_sound("tile_open")

    def _enter_reveal(self, now: float, sound: str = "timeout") -> None:
        self.phase = "turn_reveal"
        self._set_timer(now, REVEAL_SECONDS)
        self._emit_sound(sound)

    def _advance_after_reveal(self, now: float) -> None:
        self.drawer_idx += 1
        if self.drawer_idx >= len(self.turn_order):
            self.drawer_idx = 0
            self.round_num += 1
        if self.round_num > int(self.settings["rounds"]):
            self.phase = "finished"
            self._set_timer(now, 0.0)
            self._emit_sound("finish")
            return
        self._start_choosing_turn(now)

    def _letter_indices(self) -> List[int]:
        return [i for i, ch in enumerate(self.current_word) if ch.isalnum()]

    def _masked_word(self) -> str:
        if not self.current_word:
            return ""
        out = []
        for i, ch in enumerate(self.current_word):
            if not ch.isalnum():
                out.append(ch)
            elif i in self.revealed_indices:
                out.append(ch)
            else:
                out.append("_")
        return "".join(out)

    def _word_length(self) -> int:
        return sum(1 for ch in self.current_word if ch.isalnum())

    def _maybe_reveal_hint(self, now: float) -> bool:
        if not self.settings.get("hints", True) or not self.current_word:
            return False
        draw_sec = float(self.settings["drawSeconds"])
        time_left = max(0.0, self.phase_ends_at - now)
        letter_idxs = self._letter_indices()
        max_reveal = max(1, len(letter_idxs) // 3)
        changed = False

        if self.hints_given == 0 and len(letter_idxs) >= 4 and time_left <= draw_sec * 0.50:
            unrevealed = [i for i in letter_idxs if i not in self.revealed_indices]
            if unrevealed and len(self.revealed_indices) < max_reveal:
                self.revealed_indices.add(random.choice(unrevealed))
                self.hints_given = 1
                changed = True
        elif self.hints_given == 1 and len(letter_idxs) >= 7 and time_left <= draw_sec * 0.25:
            unrevealed = [i for i in letter_idxs if i not in self.revealed_indices]
            if unrevealed and len(self.revealed_indices) < max_reveal:
                self.revealed_indices.add(random.choice(unrevealed))
                self.hints_given = 2
                changed = True
        return changed

    def _evaluate_guess(self, submitted: str) -> str:
        norm_sub = _normalize_guess(submitted)
        norm_word = _normalize_guess(self.current_word)
        if not norm_sub or not norm_word:
            return "wrong"
        if norm_sub == norm_word:
            return "correct"
        ratio = difflib.SequenceMatcher(None, norm_sub, norm_word).ratio()
        if len(norm_word) >= 6 and ratio >= 0.90:
            return "correct"
        if len(norm_word) >= 4 and ratio >= 0.72:
            return "close"
        return "wrong"

    def _push_guess(self, player_id: str, text: str, kind: str) -> None:
        p = self.player_map.get(player_id, {})
        self.guess_seq += 1
        self.guesses.append({
            "seq": self.guess_seq,
            "playerId": player_id,
            "playerName": p.get("name", "Spiller"),
            "playerColor": p.get("color", "#38bdf8"),
            "text": text,
            "kind": kind,
        })
        if len(self.guesses) > MAX_GUESSES_FEED:
            self.guesses = self.guesses[-MAX_GUESSES_FEED:]

    def start(
        self,
        players: List[Dict[str, Any]],
        selected_categories: List[str],
        settings: Dict[str, Any],
        used_ids: Set[str],
        now: float,
    ) -> None:
        self.settings = self.sanitize_settings(settings)
        self.decks_snapshot = get_tegne_decks_map()
        valid_ids = [did for did in self.settings["decks"] if did in self.decks_snapshot]
        if not valid_ids:
            valid_ids = list(self.decks_snapshot.keys())
        self.active_deck_ids = valid_ids

        self.players = [dict(p) for p in players]
        self.player_map = {p["id"]: p for p in self.players}
        self.scores = {p["id"]: 0 for p in self.players}
        self.stats = {p["id"]: {"correct": 0} for p in self.players}
        self.turn_order = [p["id"] for p in self.players]
        self.round_num = 1
        self.drawer_idx = 0
        self.turn_seq = 0
        self.used_words = set()
        self.guess_seq = 0

        self._emit_sound("start")
        self._start_choosing_turn(now)

    def tick(self, now: float) -> bool:
        if self.phase == "finished":
            return False

        if self.phase == "drawing":
            hint_changed = self._maybe_reveal_hint(now)
            if self.phase_ends_at > 0 and now >= self.phase_ends_at:
                self._enter_reveal(now, "timeout")
                return True
            return hint_changed

        if self.phase_ends_at <= 0 or now < self.phase_ends_at:
            return False

        if self.phase == "choosing":
            if self.word_choices:
                self._begin_drawing(self.word_choices[0], now)
            else:
                self._enter_reveal(now, "timeout")
            return True

        if self.phase == "turn_reveal":
            self._advance_after_reveal(now)
            return True

        return False

    def _apply_draw_ops(self, ops: List[Any]) -> bool:
        changed = False
        for raw_op in ops[:40]:
            if not isinstance(raw_op, dict):
                continue
            op_type = str(raw_op.get("t") or "")
            if op_type == "clear":
                self.canvas_ops = []
                self.canvas_bg = "#ffffff"
                self.total_points = 0
                changed = True
            elif op_type == "undo":
                if self.canvas_ops:
                    popped = self.canvas_ops.pop()
                    if popped.get("t") == "s":
                        self.total_points = max(0, self.total_points - len(popped.get("pts") or []))
                    # Recompute bg from remaining fill ops
                    bg = "#ffffff"
                    for prev in self.canvas_ops:
                        if prev.get("t") == "f":
                            bg = prev["c"]
                    self.canvas_bg = bg
                    changed = True
            elif op_type == "f":
                color = _safe_hex(raw_op.get("c"), "#ffffff")
                oid = str(raw_op.get("id") or f"f_{self.canvas_rev}")[:24]
                self.canvas_ops.append({"id": oid, "t": "f", "c": color})
                self.canvas_bg = color
                changed = True
            elif op_type == "s":
                if self.total_points >= MAX_OPS_POINTS:
                    continue
                raw_pts = raw_op.get("pts")
                if not isinstance(raw_pts, list) or not raw_pts:
                    continue
                clean_pts: List[List[float]] = []
                for pt in raw_pts[:120]:
                    if not isinstance(pt, (list, tuple)) or len(pt) < 2:
                        continue
                    try:
                        x = max(0.0, min(1.0, float(pt[0])))
                        y = max(0.0, min(1.0, float(pt[1])))
                    except (TypeError, ValueError):
                        continue
                    clean_pts.append([round(x, 4), round(y, 4)])
                if not clean_pts:
                    continue
                oid = str(raw_op.get("id") or "")[:24]
                color = _safe_hex(raw_op.get("c"), "#14151a")
                try:
                    width = max(0.002, min(0.06, float(raw_op.get("w", 0.011))))
                except (TypeError, ValueError):
                    width = 0.011
                if oid and self.canvas_ops and self.canvas_ops[-1].get("t") == "s" and self.canvas_ops[-1].get("id") == oid:
                    self.canvas_ops[-1]["pts"].extend(clean_pts)
                else:
                    self.canvas_ops.append({
                        "id": oid or f"s_{self.canvas_rev}",
                        "t": "s",
                        "c": color,
                        "w": round(width, 4),
                        "pts": clean_pts,
                    })
                self.total_points += len(clean_pts)
                changed = True
        if changed:
            self.canvas_rev += 1
        return changed

    def handle_player_action(
        self,
        player_id: str,
        action: str,
        payload: Dict[str, Any],
        now: float,
    ) -> Tuple[bool, Optional[str]]:
        if player_id not in self.player_map:
            return False, "Ukjent spiller."
        drawer_id = self._drawer_id()

        if action == "choose_word":
            if self.phase != "choosing":
                return False, "Kan ikke velge ord nå."
            if player_id != drawer_id:
                return False, "Det er ikke din tur til å tegne."
            chosen = None
            idx = payload.get("index")
            if isinstance(idx, int) and 0 <= idx < len(self.word_choices):
                chosen = self.word_choices[idx]
            else:
                want = str(payload.get("word") or "").strip().lower()
                chosen = next((c for c in self.word_choices if c["word"].lower() == want), None)
            if not chosen:
                chosen = self.word_choices[0] if self.word_choices else None
            if not chosen:
                return False, "Ingen ord tilgjengelig."
            self._begin_drawing(chosen, now)
            return True, None

        if action == "draw_ops":
            if self.phase != "drawing":
                return False, "Ikke tegnefase nå."
            if player_id != drawer_id:
                return False, "Bare tegneren kan tegne."
            ops = payload.get("ops")
            if not isinstance(ops, list):
                return False, "Ugyldige tegnedata."
            self._apply_draw_ops(ops)
            return True, None

        if action == "guess":
            if self.phase != "drawing":
                return False, "Ikke gjetterunde nå."
            if player_id == drawer_id:
                return False, "Tegneren kan ikke gjette."
            if player_id in self.guessed_ids:
                return False, "Du har allerede gjettet riktig!"
            raw_text = str(payload.get("text") or "").strip()
            if not raw_text:
                return False, "Skriv inn et gjett først."
            raw_text = raw_text[:60]

            verdict = self._evaluate_guess(raw_text)
            if verdict == "correct":
                draw_sec = max(1.0, float(self.settings["drawSeconds"]))
                time_left = max(0.0, self.phase_ends_at - now)
                pts = max(100, int(150 + 350 * (time_left / draw_sec)) - len(self.guessed_ids) * 25)
                self.guessed_ids.append(player_id)
                self.scores[player_id] = self.scores.get(player_id, 0) + pts
                self.stats[player_id]["correct"] = self.stats[player_id].get("correct", 0) + 1
                self.turn_deltas[player_id] = self.turn_deltas.get(player_id, 0) + pts

                if drawer_id and drawer_id in self.scores:
                    self.scores[drawer_id] = self.scores.get(drawer_id, 0) + 100
                    self.turn_deltas[drawer_id] = self.turn_deltas.get(drawer_id, 0) + 100

                # Never put the secret word in the public guess feed!
                self._push_guess(player_id, f"Gjettet ordet! (+{pts}p)", "correct")
                self._emit_sound("correct")
                pname = self.player_map[player_id]["name"]
                self._emit_toast(f"{pname} gjettet ordet!")

                total_guessers = max(0, len(self.players) - 1)
                if total_guessers > 0 and len(self.guessed_ids) >= total_guessers:
                    if drawer_id and drawer_id in self.scores:
                        self.scores[drawer_id] += 50
                        self.turn_deltas[drawer_id] = self.turn_deltas.get(drawer_id, 0) + 50
                    self._enter_reveal(now, "correct")
                return True, None

            if verdict == "close":
                self._push_guess(player_id, f"{raw_text} (nesten!)", "close")
                return True, None

            self._push_guess(player_id, raw_text, "guess")
            return True, None

        return False, "Ukjent handling."

    def handle_host_action(
        self,
        action: str,
        payload: Dict[str, Any],
        now: float,
    ) -> Tuple[bool, Optional[str]]:
        if action in ("next", "skip_turn"):
            if self.phase == "choosing":
                if self.word_choices:
                    self._begin_drawing(self.word_choices[0], now)
                else:
                    self._enter_reveal(now, "timeout")
                return True, None
            if self.phase == "drawing":
                self._enter_reveal(now, "timeout")
                return True, None
            if self.phase == "turn_reveal":
                self._advance_after_reveal(now)
                return True, None
            return False, "Kan ikke gå videre nå."

        if action == "finish":
            self.phase = "finished"
            self._set_timer(now, 0.0)
            self._emit_sound("finish")
            return True, None

        return False, "Ukjent host-handling."

    def _leaderboard(self) -> List[Dict[str, Any]]:
        rows = []
        for p in self.players:
            pid = p["id"]
            rows.append({
                "id": pid,
                "name": p["name"],
                "color": p["color"],
                "avatar": p.get("avatar"),
                "score": self.scores.get(pid, 0),
                "correct": self.stats.get(pid, {}).get("correct", 0),
            })
        rows.sort(key=lambda r: (r["score"], r["correct"]), reverse=True)
        return rows

    def serialize_host(self, now: float) -> Dict[str, Any]:
        drawer_id = self._drawer_id()
        drawer = self.player_map.get(drawer_id or "", {})
        return {
            "modeId": self.mode_id,
            "phase": self.phase,
            "settings": self.settings,
            "roundNum": self.round_num,
            "totalRounds": int(self.settings["rounds"]),
            "turnSeq": self.turn_seq,
            "drawerId": drawer_id,
            "drawerName": drawer.get("name"),
            "drawerAvatar": drawer.get("avatar"),
            "deckName": self.current_deck_name,
            "wordHint": self._masked_word() if self.phase == "drawing" else "",
            "wordLength": self._word_length() if self.phase in ("drawing", "turn_reveal") else 0,
            "revealedWord": self.current_word if self.phase == "turn_reveal" else None,
            "canvasOps": self.canvas_ops if self.phase in ("drawing", "turn_reveal") else [],
            "canvasBg": self.canvas_bg,
            "canvasRev": self.canvas_rev,
            "guesses": list(self.guesses),
            "guessSeq": self.guess_seq,
            "guessedIds": list(self.guessed_ids),
            "totalGuessers": max(0, len(self.players) - 1),
            "turnDeltas": dict(self.turn_deltas),
            "timeLeft": max(0.0, round(self.phase_ends_at - now, 2)) if self.phase_ends_at > 0 else 0.0,
            "phaseDuration": self.phase_duration,
            "scores": dict(self.scores),
            "leaderboard": self._leaderboard(),
            "toast": self.toast,
            "toastSeq": self.toast_seq,
            "soundEvent": self.sound_event,
        }

    def serialize_player(self, player_id: str, now: float) -> Dict[str, Any]:
        drawer_id = self._drawer_id()
        is_drawer = player_id == drawer_id
        has_guessed = player_id in self.guessed_ids
        show_word = (
            (self.phase == "drawing" and (is_drawer or has_guessed))
            or self.phase == "turn_reveal"
        )
        return {
            "modeId": self.mode_id,
            "phase": self.phase,
            "roundNum": self.round_num,
            "totalRounds": int(self.settings["rounds"]),
            "turnSeq": self.turn_seq,
            "drawerId": drawer_id,
            "drawerName": self.player_map.get(drawer_id or "", {}).get("name"),
            "isDrawer": is_drawer,
            "deckName": self.current_deck_name,
            "wordChoices": list(self.word_choices) if (self.phase == "choosing" and is_drawer) else [],
            "word": self.current_word if show_word else "",
            "wordHint": self._masked_word() if self.phase == "drawing" else "",
            "wordLength": self._word_length() if self.phase in ("drawing", "turn_reveal") else 0,
            "revealedWord": self.current_word if self.phase == "turn_reveal" else None,
            "hasGuessed": has_guessed,
            "guessedCount": len(self.guessed_ids),
            "totalGuessers": max(0, len(self.players) - 1),
            "guesses": list(self.guesses[-12:]),
            "guessSeq": self.guess_seq,
            "turnDelta": self.turn_deltas.get(player_id, 0),
            "timeLeft": max(0.0, round(self.phase_ends_at - now, 2)) if self.phase_ends_at > 0 else 0.0,
            "phaseDuration": self.phase_duration,
            "myScore": self.scores.get(player_id, 0),
            "leaderboard": self._leaderboard() if self.phase == "finished" else [],
        }

    def get_scores(self) -> Dict[str, int]:
        return dict(self.scores)

    def is_finished(self) -> bool:
        return self.phase == "finished"

