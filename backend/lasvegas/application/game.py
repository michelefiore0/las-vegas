from __future__ import annotations
import random
from dataclasses import dataclass
from ..domain.cards import Deck
from ..domain.player import Player
from ..domain.hand import Hand
from ..domain.betting import BettingRound

@dataclass(frozen=True)
class GameConfig:
    min_players: int = 4
    max_players: int = 8
    starting_chips_cents: int = 2500
    ante_cents: int = 20
    max_bet_increment_cents: int = 200
    min_bet_cents: int = 20
    end_survivors: int = 3

class Game:
    """Application service coordinating hands, turns and betting rounds."""
    def __init__(self, players: list[Player], config: GameConfig | None = None, seed: int | None = None):
        self.config = config or GameConfig()
        if not self.config.min_players <= len(players) <= self.config.max_players:
            raise ValueError('La partita richiede da 4 a 8 giocatori.')
        if len({p.id for p in players}) != len(players):
            raise ValueError('Gli ID dei giocatori devono essere univoci.')
        self.players = players
        self.rng = random.Random(seed)
        self.deck = Deck(self.rng)
        self.hand: Hand | None = None
        self.betting_round: BettingRound | None = None
        self.hand_number = 0
        self.button_index = -1
        self.community_stages = (2, 1, 1)
        self.stage_index = -1
    @property
    def survivors(self) -> list[Player]:
        return [p for p in self.players if p.is_active]
    @property
    def is_over(self) -> bool:
        return len(self.survivors) <= self.config.end_survivors
    def start_hand(self) -> Hand:
        if self.is_over:
            raise RuntimeError('Partita terminata: sono rimasti tre o meno superstiti.')
        # Chi non può pagare l'ante obbligatorio senza azzerare il saldo è eliminato
        # prima della distribuzione; evita di trattarlo come un all-in.
        for p in self.players:
            if p.is_active and p.chips_cents < self.config.ante_cents:
                p.eliminated = True
                p.folded = True
                p.clear_hand()
        if self.is_over:
            raise RuntimeError('Partita terminata: dopo l’ante resterebbero tre o meno superstiti.')
        active_indices = [i for i, p in enumerate(self.players) if p.is_active]
        if self.button_index not in active_indices:
            self.button_index = active_indices[0] - 1
        self.button_index = next(i for i in active_indices if i > self.button_index) if any(i > self.button_index for i in active_indices) else active_indices[0]
        self.hand_number += 1
        self.hand = Hand(self.players, self.deck, ante_cents=self.config.ante_cents)
        self.hand.deal()
        self.stage_index = -1
        self.betting_round = None
        return self.hand
    def start_next_betting_stage(self) -> BettingRound | None:
        if self.hand is None or self.hand.finished:
            raise RuntimeError('Non c’è una mano attiva.')
        if self.betting_round is not None and not self.betting_round.closed:
            raise RuntimeError('Il giro di puntata precedente deve essere completato.')
        self.stage_index += 1
        if self.stage_index >= len(self.community_stages):
            raise RuntimeError('Tutti i giri di puntata sono già stati completati.')
        count = self.community_stages[self.stage_index]
        self.hand.reveal(count)
        if self.hand.finished:
            return None
        return self._open_betting_round()
    def start_preflop_betting(self) -> BettingRound:
        """Giro di puntata dopo la distribuzione, prima delle prime due carte comuni."""
        if self.hand is None or self.hand.finished:
            raise RuntimeError('Non c’è una mano attiva.')
        if self.stage_index != -1 or self.betting_round is not None:
            raise RuntimeError('Il giro pre-flop è già stato aperto.')
        return self._open_betting_round()
    def _open_betting_round(self) -> BettingRound:
        first = (self.button_index + 1) % len(self.players)
        self.betting_round = BettingRound(
            players=self.players,
            pot=self.hand.pot,
            first_actor_index=first,
            max_raise_increment_cents=self.config.max_bet_increment_cents,
            min_bet_cents=self.config.min_bet_cents,
            on_event=self.hand.record,
        )
        return self.betting_round
    def finish_hand(self):
        if self.hand is None:
            raise RuntimeError('Nessuna mano attiva.')
        if self.hand.finished:
            return self.hand.result
        if self.stage_index != 2:
            raise RuntimeError('Prima di chiudere la mano devono essere rivelate tutte e quattro le carte comuni.')
        if self.betting_round is not None and not self.betting_round.closed:
            raise RuntimeError('Il giro di puntata finale deve essere completato.')
        return self.hand.showdown()
    def get_info(self) -> list[dict]:
        return [{
            'id': p.id, 'name': p.name, 'chips_cents': p.chips_cents,
            'eliminated': p.eliminated, 'hands_won': p.stats.hands_won,
            'las_vegas': p.stats.las_vegas_count,
            'total_winnings_cents': p.stats.total_winnings_cents,
        } for p in self.players]
