from __future__ import annotations
from dataclasses import dataclass, field
from .cards import Card


@dataclass(frozen=True)
class HandResult:
    reason: str
    payouts_cents: dict[str, int]
    pot_cents: int
    maxima: tuple[str, ...] = ()
    minima: tuple[str, ...] = ()
    # Solo per lo showdown: carte residue dei giocatori non passati, rese pubbliche,
    # e relativo punteggio. I giocatori che hanno fatto fold non compaiono.
    revealed_hands: dict[str, tuple[Card, ...]] = field(default_factory=dict)
    totals: dict[str, int] = field(default_factory=dict)

    @property
    def winners(self) -> tuple[str, ...]:
        return tuple(pid for pid, amount in self.payouts_cents.items() if amount > 0)
