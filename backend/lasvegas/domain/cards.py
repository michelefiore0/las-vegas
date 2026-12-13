from __future__ import annotations
from dataclasses import dataclass
from enum import Enum
import random

class Suit(str, Enum):
    COPPE = 'coppe'
    DENARI = 'denari'
    SPADE = 'spade'
    BASTONI = 'bastoni'

@dataclass(frozen=True, slots=True)
class Card:
    suit: Suit
    rank: int
    def __post_init__(self):
        if not 1 <= self.rank <= 10:
            raise ValueError('Il valore deve essere compreso tra 1 e 10.')
    @property
    def name(self) -> str:
        return {8: 'Fante', 9: 'Cavallo', 10: 'Re'}.get(self.rank, str(self.rank))
    def __str__(self):
        return f'{self.name} di {self.suit.value}'

class Deck:
    def __init__(self, rng: random.Random | None = None):
        self._rng = rng or random.Random()
        self._cards: list[Card] = []
        self.reset()
    def reset(self) -> None:
        self._cards = [Card(s, r) for s in Suit for r in range(1, 11)]
        self._rng.shuffle(self._cards)
    def draw(self) -> Card:
        if not self._cards:
            raise RuntimeError('Il mazzo è esaurito.')
        return self._cards.pop()
    @property
    def remaining(self) -> int:
        return len(self._cards)
