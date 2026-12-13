from __future__ import annotations
from dataclasses import dataclass, field
from .cards import Card

@dataclass
class PlayerStats:
    hands_won: int = 0
    las_vegas_count: int = 0
    total_winnings_cents: int = 0

@dataclass
class Player:
    id: str
    name: str
    chips_cents: int = 2500
    is_human: bool = False
    hand: list[Card] = field(default_factory=list, repr=False)
    folded: bool = False
    eliminated: bool = False
    stats: PlayerStats = field(default_factory=PlayerStats)
    def __post_init__(self):
        if self.chips_cents < 0:
            raise ValueError('Il saldo non può essere negativo.')
    @property
    def is_active(self) -> bool:
        return not self.eliminated
    @property
    def can_act(self) -> bool:
        return self.is_active and not self.folded and self.chips_cents > 0
    def debit(self, amount: int) -> None:
        if amount < 0 or amount > self.chips_cents:
            raise ValueError('Saldo insufficiente.')
        self.chips_cents -= amount
    def credit(self, amount: int) -> None:
        if amount < 0:
            raise ValueError('Importo non valido.')
        self.chips_cents += amount
        self.stats.total_winnings_cents += amount
    def clear_hand(self) -> None:
        self.hand.clear()
