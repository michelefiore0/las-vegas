from __future__ import annotations
from dataclasses import dataclass, field
from typing import Any


@dataclass(frozen=True)
class TableSnapshot:
    """Stato pubblico del tavolo subito dopo un evento: nessuna carta privata."""
    pot_cents: int
    board_count: int
    chips_cents: dict[str, int]
    cards_count: dict[str, int]
    folded: tuple[str, ...]


@dataclass(frozen=True)
class HandEvent:
    """Evento pubblico della mano, in ordine cronologico (seq parte da 1 a ogni mano).

    kind: 'hand_start' | 'reveal' | 'match' | 'action' | 'result'.
    data contiene solo informazioni osservabili da tutti i giocatori.
    """
    seq: int
    kind: str
    player_id: str | None
    data: dict[str, Any] = field(default_factory=dict)
    snapshot: TableSnapshot | None = None
