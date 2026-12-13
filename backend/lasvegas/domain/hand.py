from __future__ import annotations
from dataclasses import dataclass, field
from .cards import Card, Deck
from .player import Player
from .pot import Pot
from .results import HandResult
from .events import HandEvent, TableSnapshot

@dataclass
class Hand:
    players: list[Player]
    deck: Deck
    pot: Pot = field(default_factory=Pot)
    board: list[Card] = field(default_factory=list)
    played_cards: list[tuple[str, Card]] = field(default_factory=list)
    finished: bool = False
    result: HandResult | None = None
    ante_cents: int = 20
    events: list[HandEvent] = field(default_factory=list)

    def record(self, kind: str, player_id: str | None = None, **data) -> HandEvent:
        """Registra un evento pubblico con la fotografia del tavolo subito dopo."""
        snapshot = TableSnapshot(
            pot_cents=self.pot.amount_cents,
            board_count=len(self.board),
            chips_cents={p.id: p.chips_cents for p in self.players},
            cards_count={p.id: len(p.hand) for p in self.players},
            folded=tuple(p.id for p in self.players if p.folded and not p.eliminated),
        )
        event = HandEvent(len(self.events) + 1, kind, player_id, data, snapshot)
        self.events.append(event)
        return event

    def deal(self) -> None:
        self.deck.reset()
        self.board.clear()
        self.played_cards.clear()
        self.events.clear()
        self.pot = Pot()
        for p in self.players:
            p.clear_hand()
            p.folded = p.eliminated
        contenders = [p for p in self.players if p.is_active]
        if len(contenders) < 4:
            raise RuntimeError('La partita è già terminata: restano meno di quattro giocatori al tavolo iniziale.')
        for p in contenders:
            if p.chips_cents < self.ante_cents:
                p.eliminated = True
                p.folded = True
        contenders = [p for p in contenders if p.is_active]
        for p in contenders:
            p.debit(self.ante_cents)
            self.pot.add(p.id, self.ante_cents)
            if p.chips_cents == 0:
                p.eliminated = True
                p.folded = True
        for _ in range(3):
            for p in contenders:
                if p.is_active:
                    p.hand.append(self.deck.draw())
        self.record('hand_start', ante_cents=self.ante_cents,
                    players=[p.id for p in contenders if p.is_active])
    def reveal(self, count: int) -> list[Card]:
        if self.finished:
            raise RuntimeError('La mano è già terminata.')
        if count < 1 or len(self.board) + count > 4:
            raise ValueError('È possibile avere al massimo quattro carte comuni.')
        new_cards = []
        while len(new_cards) < count:
            card = self.deck.draw()
            if any(c.rank == card.rank for c in self.board):
                continue  # carta duplicata scartata definitivamente per questa mano
            self.board.append(card)
            new_cards.append(card)
        self.record('reveal', cards=list(new_cards))
        self._match_all()
        return new_cards
    def _match_all(self) -> None:
        las_vegas = []
        # Si valutano tutti i giocatori sulla stessa rivelazione, senza vantaggi d'ordine.
        for p in self.players:
            if not p.is_active or p.folded:
                continue
            board_ranks = {c.rank for c in self.board}
            matched = [c for c in p.hand if c.rank in board_ranks]
            if matched:
                self.played_cards.extend((p.id, c) for c in matched)
                p.hand = [c for c in p.hand if c.rank not in board_ranks]
                self.record('match', p.id, cards=matched)
            if not p.hand:
                las_vegas.append(p)
        if las_vegas:
            self._award_las_vegas(las_vegas)
    def _award_las_vegas(self, winners: list[Player]) -> None:
        pot_amount = self.pot.amount_cents
        payouts = self._split(pot_amount, [p.id for p in winners])
        self._pay(payouts)
        for p in winners:
            p.stats.hands_won += 1
            p.stats.las_vegas_count += 1
        self.pot.award(payouts)
        self._finish(HandResult('las_vegas', payouts, pot_amount))
    def award_uncontested(self) -> HandResult:
        """Award the pot when every opponent has folded (standard poker resolution)."""
        contenders = [p for p in self.players if p.is_active and not p.folded]
        if len(contenders) != 1:
            raise RuntimeError('La vincita senza showdown richiede un solo giocatore attivo nella mano.')
        winner = contenders[0]
        amount = self.pot.amount_cents
        payouts = {winner.id: amount}
        winner.credit(amount)
        winner.stats.hands_won += 1
        self.pot.award(payouts)
        self._finish(HandResult('uncontested', payouts, amount))
        return self.result

    def showdown(self) -> HandResult:
        if self.finished:
            if self.result is None:
                raise RuntimeError('Risultato mancante.')
            return self.result
        if len(self.board) != 4:
            raise RuntimeError('Per lo showdown servono quattro carte comuni.')
        players = [p for p in self.players if p.is_active and not p.folded]
        if len(players) < 2:
            raise RuntimeError('Lo showdown richiede almeno due giocatori non passati.')
        totals = {p.id: sum(c.rank for c in p.hand) for p in players}
        # Fotografia delle carte residue prima di eventuali eliminazioni, che svuotano la mano.
        revealed = {p.id: tuple(p.hand) for p in players}
        high = max(totals.values())
        low = min(totals.values())
        maxima = [pid for pid, total in totals.items() if total == high]
        minima = [pid for pid, total in totals.items() if total == low]
        half_high = self.pot.amount_cents // 2
        half_low = self.pot.amount_cents - half_high
        payouts = {p.id: 0 for p in players}
        self._merge(payouts, self._split(half_high, maxima))
        self._merge(payouts, self._split(half_low, minima))
        pot_amount = self.pot.amount_cents
        self._pay(payouts)
        for p in players:
            if payouts[p.id] > 0:
                p.stats.hands_won += 1
        self.pot.award(payouts)
        self._finish(HandResult('showdown', payouts, pot_amount, tuple(maxima), tuple(minima),
                                revealed, totals))
        return self.result
    def _finish(self, result: HandResult) -> None:
        self.result = result
        self.finished = True
        self._eliminate_broke_players()
        self.record('result', reason=result.reason, payouts_cents=dict(result.payouts_cents))
    def _pay(self, payouts: dict[str, int]) -> None:
        for p in self.players:
            if payouts.get(p.id, 0):
                p.credit(payouts[p.id])
    def _eliminate_broke_players(self) -> None:
        # Chi non può più pagare l'ante esce appena termina la mano: così il podio è
        # noto subito, invece di emergere solo al tentativo di avviare la mano dopo.
        for p in self.players:
            if p.is_active and p.chips_cents < self.ante_cents:
                p.eliminated = True
                p.folded = True
                p.clear_hand()
    @staticmethod
    def _split(amount: int, ids: list[str]) -> dict[str, int]:
        if not ids:
            return {}
        q, r = divmod(amount, len(ids))
        # Cent. residui distribuiti in ordine stabile, non casuale.
        return {pid: q + (1 if i < r else 0) for i, pid in enumerate(sorted(ids))}
    @staticmethod
    def _merge(target: dict[str, int], source: dict[str, int]) -> None:
        for pid, amount in source.items():
            target[pid] = target.get(pid, 0) + amount

    def observation_for(self, player_id: str):
        """Return only information that the selected player is allowed to know."""
        from dataclasses import dataclass
        from .player import Player
        me = next((p for p in self.players if p.id == player_id), None)
        if me is None:
            raise KeyError(player_id)
        @dataclass(frozen=True)
        class PublicPlayer:
            id: str
            name: str
            chips_cents: int
            folded: bool
            eliminated: bool
        @dataclass(frozen=True)
        class Observation:
            player_id: str
            own_hand: tuple[Card, ...]
            board: tuple[Card, ...]
            played_cards: tuple[tuple[str, Card], ...]
            public_players: tuple[PublicPlayer, ...]
            pot_cents: int
        return Observation(
            player_id=player_id,
            own_hand=tuple(me.hand),
            board=tuple(self.board),
            played_cards=tuple(self.played_cards),
            public_players=tuple(PublicPlayer(p.id, p.name, p.chips_cents, p.folded, p.eliminated)
                                 for p in self.players),
            pot_cents=self.pot.amount_cents,
        )
