"""
Living Room Games adapter for Resort Bowling (10-pin Wii-style motion bowling).
Live room simulation and scoring live in `games/bowling/api.py` and are bridged by `QuizshowRoom`.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Set, Tuple

from games.quizshow.modes.base import BaseQuizMode


class BowlingMode(BaseQuizMode):
    mode_id: str = "bowling"
    name: str = "Bowling"
    tagline: str = "Wii-stil 10-pin bowling"
    description: str = "Sving mobilen som en bowlingkule på storskjermen! 3, 5 eller 10 runder med skru, strike og spare."
    min_players: int = 1
    recommended_players: str = "1–8"
    max_players: int = 8
    accent_color: str = "#0ea5e9"
    icon: str = "bowling"

    def __init__(self) -> None:
        self._scores: Dict[str, int] = {}

    @classmethod
    def default_settings(cls) -> Dict[str, Any]:
        return {"totalFrames": 5}

    @classmethod
    def settings_schema(cls) -> List[Dict[str, Any]]:
        return [
            {
                "key": "totalFrames",
                "label": "Antall runder",
                "type": "select",
                "options": [
                    {"value": 3, "label": "3"},
                    {"value": 5, "label": "5"},
                    {"value": 10, "label": "10"},
                ],
            }
        ]

    @classmethod
    def sanitize_settings(cls, raw: Optional[Dict[str, Any]]) -> Dict[str, Any]:
        d = cls.default_settings()
        if not isinstance(raw, dict):
            return d
        try:
            frames = int(raw.get("totalFrames", d["totalFrames"]))
            if frames in (3, 5, 10):
                d["totalFrames"] = frames
        except (TypeError, ValueError):
            pass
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
        return False, "Spillet kjøres på bowlingbanen."

    def handle_host_action(
        self,
        action: str,
        payload: Dict[str, Any],
        now: float,
    ) -> Tuple[bool, Optional[str]]:
        return False, "Bruk storskjermkontrollen i Bowling."

    def serialize_host(self, now: float) -> Dict[str, Any]:
        return {"phase": "external", "modeId": self.mode_id}

    def serialize_player(self, player_id: str, now: float) -> Dict[str, Any]:
        return {"phase": "controller", "modeId": self.mode_id}

    def get_scores(self) -> Dict[str, int]:
        return dict(self._scores)

    def is_finished(self) -> bool:
        return False

