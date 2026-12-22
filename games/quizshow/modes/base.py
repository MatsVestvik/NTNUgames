"""
Base contract for pluggable Quizshow gamemodes.
Every gamemode reads from the shared category library in `games/quizshow/categories.py`.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, Dict, List, Optional, Set, Tuple


class BaseQuizMode(ABC):
    mode_id: str = "base"
    name: str = "Base Mode"
    tagline: str = ""
    description: str = ""
    min_players: int = 1
    recommended_players: str = "2–12"
    max_players: int = 12
    accent_color: str = "#6366f1"
    icon: str = "sparkles"

    @classmethod
    def metadata(cls) -> Dict[str, Any]:
        return {
            "id": cls.mode_id,
            "name": cls.name,
            "tagline": cls.tagline,
            "description": cls.description,
            "minPlayers": cls.min_players,
            "recommendedPlayers": cls.recommended_players,
            "maxPlayers": cls.max_players,
            "accentColor": cls.accent_color,
            "icon": cls.icon,
            "defaultSettings": cls.default_settings(),
            "settingsSchema": cls.settings_schema(),
        }

    @classmethod
    def default_settings(cls) -> Dict[str, Any]:
        return {}

    @classmethod
    def settings_schema(cls) -> List[Dict[str, Any]]:
        return []

    @classmethod
    def sanitize_settings(cls, raw: Optional[Dict[str, Any]]) -> Dict[str, Any]:
        return cls.default_settings()

    @abstractmethod
    def start(
        self,
        players: List[Dict[str, Any]],
        selected_categories: List[str],
        settings: Dict[str, Any],
        used_ids: Set[str],
        now: float,
    ) -> None:
        ...

    @abstractmethod
    def tick(self, now: float) -> bool:
        """Advance timers/auto-transitions. Returns True if state mutated."""
        ...

    @abstractmethod
    def handle_player_action(
        self,
        player_id: str,
        action: str,
        payload: Dict[str, Any],
        now: float,
    ) -> Tuple[bool, Optional[str]]:
        """Process an action from a player phone. Returns (ok, error_message)."""
        ...

    @abstractmethod
    def handle_host_action(
        self,
        action: str,
        payload: Dict[str, Any],
        now: float,
    ) -> Tuple[bool, Optional[str]]:
        """Process an action from the host big screen (or VIP). Returns (ok, error_message)."""
        ...

    @abstractmethod
    def serialize_host(self, now: float) -> Dict[str, Any]:
        ...

    @abstractmethod
    def serialize_player(self, player_id: str, now: float) -> Dict[str, Any]:
        ...

    @abstractmethod
    def get_scores(self) -> Dict[str, int]:
        ...

    @abstractmethod
    def is_finished(self) -> bool:
        ...

