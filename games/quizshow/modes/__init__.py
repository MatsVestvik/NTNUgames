"""
Gamemode registry for Quizshow.
Add future gamemodes by subclassing `BaseQuizMode` and adding them to `MODES`.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Type

from games.quizshow.modes.base import BaseQuizMode
from games.quizshow.modes.bezzerwizzer import BezzerwizzerMode
from games.quizshow.modes.bowling import BowlingMode
from games.quizshow.modes.jeopardy import JeopardyMode
from games.quizshow.modes.pappskalle import PappskalleMode
from games.quizshow.modes.tegne import TegneMode
from games.quizshow.modes.tennis import TennisMode

MODES: Dict[str, Type[BaseQuizMode]] = {
    JeopardyMode.mode_id: JeopardyMode,
    BezzerwizzerMode.mode_id: BezzerwizzerMode,
    PappskalleMode.mode_id: PappskalleMode,
    TegneMode.mode_id: TegneMode,
    BowlingMode.mode_id: BowlingMode,
    TennisMode.mode_id: TennisMode,
}


def list_modes() -> List[Dict[str, Any]]:
    return [cls.metadata() for cls in MODES.values()]


def get_mode_class(mode_id: str) -> Optional[Type[BaseQuizMode]]:
    return MODES.get((mode_id or "").strip().lower())


def create_mode(mode_id: str) -> Optional[BaseQuizMode]:
    cls = get_mode_class(mode_id)
    return cls() if cls else None

