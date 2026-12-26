"""
Living Room Games adapter for Resort Tennis (Wii-style motion tennis).
Live room state and scoring live in `games/tennis/api.py` and are bridged by `QuizshowRoom`.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Set, Tuple

from games.quizshow.modes.base import BaseQuizMode


class TennisMode(BaseQuizMode):
    mode_id: str = "tennis"
    name: str = "Tennis"
    tagline: str = "Wii-stil tennis med mobilracket"
    description: str = "Sving mobilen som tennisracket i 1v1 eller 2v2 dobbel med serve, lob og smash."
    min_players: int = 1
    recommended_players: str = "1–4"
    max_players: int = 4
    accent_color: str = "#10b981"
    icon: str = "tennis"

    def __init__(self) -> None:
        self._scores: Dict[str, int] = {}

    @classmethod
    def default_settings(cls) -> Dict[str, Any]:
        return {
            "gamesToWin": 2,
            "matchFormat": "auto",
            "botDifficulty": "medium",
        }

    @classmethod
    def settings_schema(cls) -> List[Dict[str, Any]]:
        return [
            {
                "key": "gamesToWin",
                "label": "Kamplengde",
                "type": "select",
                "options": [
                    {"value": 1, "label": "1 game"},
                    {"value": 2, "label": "Best av 3"},
                    {"value": 3, "label": "Best av 5"},
                ],
            },
            {
                "key": "matchFormat",
                "label": "Format",
                "type": "select",
                "options": [
                    {"value": "auto", "label": "Auto"},
                    {"value": "singles", "label": "1v1"},
                    {"value": "doubles", "label": "2v2"},
                ],
            },
            {
                "key": "botDifficulty",
                "label": "Bot-nivå",
                "type": "select",
                "options": [
                    {"value": "easy", "label": "Lett"},
                    {"value": "medium", "label": "Middels"},
                    {"value": "hard", "label": "Vanskelig"},
                ],
            },
        ]

    @classmethod
    def sanitize_settings(cls, raw: Optional[Dict[str, Any]]) -> Dict[str, Any]:
        d = cls.default_settings()
        if not isinstance(raw, dict):
            return d
        try:
            g = int(raw.get("gamesToWin", d["gamesToWin"]))
            if g in (1, 2, 3):
                d["gamesToWin"] = g
        except (TypeError, ValueError):
            pass
        fmt = str(raw.get("matchFormat", d["matchFormat"])).strip().lower()
        if fmt in ("auto", "singles", "doubles"):
            d["matchFormat"] = fmt
        diff = str(raw.get("botDifficulty", d["botDifficulty"])).strip().lower()
        if diff in ("easy", "medium", "hard"):
            d["botDifficulty"] = diff
        return d

    def start(
        self,
        players: List[Dict[str, Any]],
        selected_categories: List[str],
        settings: Dict[str, Any],
        used_ids: Set[str],
        now: float,
    ) -> None:
        self._scores = {p["id"]: 0 for p in players}

    def tick(self, now: float) -> bool:
        return False

    def handle_player_action(
        self,
        player_id: str,
        action: str,
        payload: Dict[str, Any],
        now: float,
    ) -> Tuple[bool, Optional[str]]:
        return False, "Spillet kjøres på tennisbanen."

    def handle_host_action(
        self,
        action: str,
        payload: Dict[str, Any],
        now: float,
    ) -> Tuple[bool, Optional[str]]:
        return False, "Bruk storskjermkontrollen i Tennis."

    def serialize_host(self, now: float) -> Dict[str, Any]:
        return {"phase": "external", "modeId": self.mode_id}

    def serialize_player(self, player_id: str, now: float) -> Dict[str, Any]:
        return {"phase": "controller", "modeId": self.mode_id}

    def get_scores(self) -> Dict[str, int]:
        return dict(self._scores)

    def is_finished(self) -> bool:
        return False

