"""
Pappskalle (forehead guessing) gamemode for Quizshow.
Players pick one or more decks of people or things, hold their phone to their
forehead so everyone else can read the word, ask questions in the room, and
tap a discreet button + confirm once they guess it right.
"""

from __future__ import annotations

import json
import random
import threading
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

from games.quizshow.modes.base import BaseQuizMode

DECKS_PATH = Path(__file__).resolve().parent.parent / "pappskalle_decks.json"

_decks_lock = threading.RLock()
_decks_mtime: Optional[float] = None
_decks_map: Dict[str, Dict[str, Any]] = {}
_decks_list: List[Dict[str, Any]] = []


def _load_decks_locked() -> None:
    global _decks_mtime, _decks_map, _decks_list
    try:
        mtime = DECKS_PATH.stat().st_mtime
    except OSError:
        mtime = None
    if _decks_mtime == mtime and _decks_list:
        return
    try:
        raw = json.loads(DECKS_PATH.read_text(encoding="utf-8"))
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
        seen_words: Set[str] = set()
        items: List[str] = []
        for w in entry.get("items") or []:
            clean = str(w).strip()
            if clean and clean.lower() not in seen_words:
                seen_words.add(clean.lower())
                items.append(clean)
        if not items:
            continue
        deck = {
            "id": did,
            "name": str(entry.get("name") or did).strip(),
            "icon": str(entry.get("icon") or "sparkles").strip(),
            "color": str(entry.get("color") or "#ec4899").strip(),
            "description": str(entry.get("description") or "").strip(),
            "itemCount": len(items),
            "items": items,
        }
        dmap[did] = deck
        dlist.append(deck)

    _decks_mtime = mtime
    _decks_map = dmap
    _decks_list = dlist


def list_pappskalle_decks() -> List[Dict[str, Any]]:
    with _decks_lock:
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
            for d in _decks_list
        ]


def get_pappskalle_decks_map() -> Dict[str, Dict[str, Any]]:
    with _decks_lock:
        _load_decks_locked()
        return dict(_decks_map)


class PappskalleMode(BaseQuizMode):
    mode_id = "pappskalle"
    name = "Pappskalle"
    tagline = "Hold mobilen mot pannen og gjett!"
    description = "Hold mobilen mot pannen så de andre ser hvem eller hva du er. Still spørsmål i rommet og bekreft når du klarer den!"
    min_players = 1
    recommended_players = "2–12"
    max_players = 12
    accent_color = "#ec4899"
    icon = "forehead"

    def __init__(self) -> None:
        self.players: List[Dict[str, Any]] = []
        self.player_map: Dict[str, Dict[str, Any]] = {}
        self.scores: Dict[str, int] = {}
        self.settings: Dict[str, Any] = self.default_settings()
        self.phase: str = "playing"  # playing | finished

        self.active_deck_ids: List[str] = []
        self.decks_snapshot: Dict[str, Dict[str, Any]] = {}
        self.player_cards: Dict[str, Dict[str, str]] = {}
        self.player_status: Dict[str, str] = {}  # hidden | showing | solved
        self.player_card_seq: Dict[str, int] = {}
        self.player_last_solved: Dict[str, Optional[str]] = {}
        self.player_history: Dict[str, List[str]] = {}
        self.used_pairs: Set[Tuple[str, str]] = set()

        self.toast: Optional[str] = None
        self.toast_seq: int = 0
        self.sound_event: Optional[Dict[str, Any]] = None
        self.sound_seq: int = 0

    @classmethod
    def default_settings(cls) -> Dict[str, Any]:
        return {
            "decks": [d["id"] for d in list_pappskalle_decks()] or ["kjent_folk"],
            "hideBeforeShow": True,
        }

    @classmethod
    def settings_schema(cls) -> List[Dict[str, Any]]:
        return [
            {
                "key": "hideBeforeShow",
                "label": "Skjul kort til du trykker",
                "type": "toggle",
            },
        ]

    @classmethod
    def sanitize_settings(cls, raw: Optional[Dict[str, Any]]) -> Dict[str, Any]:
        s = cls.default_settings()
        if not isinstance(raw, dict):
            return s
        valid_ids = {d["id"] for d in list_pappskalle_decks()}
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
        if "hideBeforeShow" in raw:
            s["hideBeforeShow"] = bool(raw["hideBeforeShow"])
        return s

    def _emit_sound(self, kind: str) -> None:
        self.sound_seq += 1
        self.sound_event = {"seq": self.sound_seq, "kind": kind}

    def _emit_toast(self, msg: str) -> None:
        self.toast_seq += 1
        self.toast = msg

    def _full_pool(self) -> List[Tuple[Dict[str, Any], str]]:
        pool: List[Tuple[Dict[str, Any], str]] = []
        for did in self.active_deck_ids:
            deck = self.decks_snapshot.get(did)
            if not deck:
                continue
            for word in deck["items"]:
                pool.append((deck, word))
        return pool

    def _draw_card_for(self, pid: str) -> Optional[Dict[str, str]]:
        pool = self._full_pool()
        if not pool:
            return None

        my_name_low = (self.player_map.get(pid, {}).get("name") or "").strip().lower()
        other_active_words = {
            c["word"].lower()
            for opid, c in self.player_cards.items()
            if opid != pid and self.player_status.get(opid) in ("hidden", "showing") and c.get("word")
        }

        def filter_candidates(candidates: List[Tuple[Dict[str, Any], str]], avoid_others: bool, avoid_self: bool) -> List[Tuple[Dict[str, Any], str]]:
            out = []
            for deck, word in candidates:
                wl = word.lower()
                if avoid_others and wl in other_active_words:
                    continue
                if avoid_self and my_name_low and wl == my_name_low:
                    continue
                out.append((deck, word))
            return out

        unused = [(d, w) for d, w in pool if (d["id"], w) not in self.used_pairs]
        # Priority 1: unused, not held by another player, not matching own name
        choices = filter_candidates(unused, avoid_others=True, avoid_self=True)
        # Priority 2: unused, not matching own name
        if not choices:
            choices = filter_candidates(unused, avoid_others=False, avoid_self=True)
        # Priority 3: unused (any)
        if not choices:
            choices = list(unused)
        # All cards have been used -> recycle used_pairs
        if not choices:
            self.used_pairs.clear()
            choices = filter_candidates(pool, avoid_others=True, avoid_self=True)
            if not choices:
                choices = filter_candidates(pool, avoid_others=False, avoid_self=True)
            if not choices:
                choices = list(pool)

        deck, word = random.choice(choices)
        self.used_pairs.add((deck["id"], word))
        card = {
            "word": word,
            "deckId": deck["id"],
            "deckName": deck["name"],
            "deckColor": deck["color"],
        }
        self.player_cards[pid] = card
        self.player_card_seq[pid] = self.player_card_seq.get(pid, 0) + 1
        return card

    def _initial_card_status(self) -> str:
        return "hidden" if self.settings.get("hideBeforeShow", True) else "showing"

    def start(
        self,
        players: List[Dict[str, Any]],
        selected_categories: List[str],
        settings: Dict[str, Any],
        used_ids: Set[str],
        now: float,
    ) -> None:
        self.settings = self.sanitize_settings(settings)
        self.decks_snapshot = get_pappskalle_decks_map()
        valid_ids = [did for did in self.settings["decks"] if did in self.decks_snapshot]
        if not valid_ids:
            valid_ids = list(self.decks_snapshot.keys())
        self.active_deck_ids = valid_ids

        self.players = [dict(p) for p in players]
        self.player_map = {p["id"]: p for p in self.players}
        self.scores = {p["id"]: 0 for p in self.players}
        self.player_cards = {}
        self.player_status = {}
        self.player_card_seq = {}
        self.player_last_solved = {p["id"]: None for p in self.players}
        self.player_history = {p["id"]: [] for p in self.players}
        self.used_pairs = set()
        self.phase = "playing"

        init_status = self._initial_card_status()
        for p in self.players:
            pid = p["id"]
            self._draw_card_for(pid)
            self.player_status[pid] = init_status

        self._emit_sound("start")

    def tick(self, now: float) -> bool:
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
        if self.phase != "playing":
            return False, "Runden er avsluttet."

        status = self.player_status.get(player_id, "hidden")

        if action == "reveal_card":
            if status == "hidden":
                self.player_status[player_id] = "showing"
                self._emit_sound("tile_open")
            return True, None

        if action == "confirm_correct":
            if status != "showing":
                return False, "Kortet må vises først."
            card = self.player_cards.get(player_id)
            if not card:
                return False, "Ingen aktivt kort."
            word = card["word"]
            self.scores[player_id] = self.scores.get(player_id, 0) + 1
            self.player_last_solved[player_id] = word
            self.player_history.setdefault(player_id, []).append(word)
            self.player_status[player_id] = "solved"
            self._emit_sound("correct")
            pname = self.player_map[player_id]["name"]
            self._emit_toast(f"{pname} klarte «{word}»!")
            return True, None

        if action == "next_card":
            self._draw_card_for(player_id)
            self.player_status[player_id] = self._initial_card_status()
            self._emit_sound("tile_open")
            return True, None

        if action == "skip_card":
            self._draw_card_for(player_id)
            self.player_status[player_id] = self._initial_card_status()
            self._emit_sound("tile_open")
            return True, None

        return False, "Ukjent handling."

    def handle_host_action(
        self,
        action: str,
        payload: Dict[str, Any],
        now: float,
    ) -> Tuple[bool, Optional[str]]:
        if action == "new_cards_all":
            if self.phase != "playing":
                return False, "Spillet er allerede avsluttet."
            init_status = self._initial_card_status()
            for p in self.players:
                pid = p["id"]
                self._draw_card_for(pid)
                self.player_status[pid] = init_status
            self._emit_sound("tile_open")
            self._emit_toast("Nye kort delt ut til alle!")
            return True, None

        if action == "finish":
            self.phase = "finished"
            self._emit_sound("finish")
            return True, None

        return False, "Ukjent host-handling."

    def _leaderboard(self) -> List[Dict[str, Any]]:
        rows = []
        for p in self.players:
            pid = p["id"]
            sc = self.scores.get(pid, 0)
            rows.append({
                "id": pid,
                "name": p["name"],
                "color": p["color"],
                "avatar": p.get("avatar"),
                "score": sc,
                "correct": sc,
            })
        rows.sort(key=lambda r: (r["score"], r["name"].lower()), reverse=False)
        rows.sort(key=lambda r: r["score"], reverse=True)
        return rows

    def serialize_host(self, now: float) -> Dict[str, Any]:
        active_decks = []
        deck_total = 0
        for did in self.active_deck_ids:
            d = self.decks_snapshot.get(did)
            if not d:
                continue
            deck_total += d["itemCount"]
            active_decks.append({
                "id": d["id"],
                "name": d["name"],
                "color": d["color"],
                "itemCount": d["itemCount"],
            })

        players_pub = []
        for p in self.players:
            pid = p["id"]
            card = self.player_cards.get(pid) or {}
            # NEVER expose active secret word to host big screen!
            players_pub.append({
                "id": pid,
                "name": p["name"],
                "color": p["color"],
                "avatar": p.get("avatar"),
                "score": self.scores.get(pid, 0),
                "status": self.player_status.get(pid, "hidden"),
                "deckName": card.get("deckName", ""),
                "deckColor": card.get("deckColor", "#ec4899"),
                "lastSolved": self.player_last_solved.get(pid),
            })

        return {
            "modeId": self.mode_id,
            "phase": self.phase,
            "settings": self.settings,
            "activeDecks": active_decks,
            "deckRemaining": max(0, deck_total - len(self.used_pairs)),
            "deckTotal": deck_total,
            "players": players_pub,
            "leaderboard": self._leaderboard(),
            "toast": self.toast,
            "toastSeq": self.toast_seq,
            "soundEvent": self.sound_event,
        }

    def serialize_player(self, player_id: str, now: float) -> Dict[str, Any]:
        status = self.player_status.get(player_id, "hidden")
        card = self.player_cards.get(player_id) or {}
        # NEVER send secret word while card is still hidden
        pub_card = {
            "deckId": card.get("deckId", ""),
            "deckName": card.get("deckName", ""),
            "deckColor": card.get("deckColor", "#ec4899"),
            "word": card.get("word", "") if status == "showing" else "",
        }
        return {
            "modeId": self.mode_id,
            "phase": self.phase,
            "myStatus": status,
            "cardSeq": self.player_card_seq.get(player_id, 0),
            "myCard": pub_card,
            "myScore": self.scores.get(player_id, 0),
            "lastSolved": self.player_last_solved.get(player_id),
            "myHistory": list(self.player_history.get(player_id) or []),
            "hideBeforeShow": bool(self.settings.get("hideBeforeShow", True)),
            "leaderboard": self._leaderboard() if self.phase == "finished" else [],
        }

    def get_scores(self) -> Dict[str, int]:
        return dict(self.scores)

    def is_finished(self) -> bool:
        return self.phase == "finished"

