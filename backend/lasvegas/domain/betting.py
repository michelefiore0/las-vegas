from __future__ import annotations
from collections.abc import Callable
from dataclasses import dataclass, field
from enum import Enum
from ..domain.player import Player
from ..domain.pot import Pot

class ActionType(str, Enum):
    CHECK = 'check'
    FOLD = 'fold'
    CALL = 'call'
    BET = 'bet'
    RAISE = 'raise'

@dataclass(frozen=True)
class BettingAction:
    player_id: str
    action: ActionType
    amount_cents: int = 0  # BET/RAISE: importo totale a cui portare il contributo nel giro

@dataclass
class BettingRound:
    players: list[Player]
    pot: Pot
    first_actor_index: int = 0
    max_raise_increment_cents: int = 200
    min_bet_cents: int = 20
    contributions: dict[str, int] = field(default_factory=dict)
    current_bet_cents: int = 0
    pending: list[str] = field(default_factory=list)
    last_raiser_id: str | None = None
    closed: bool = False
    # Numero di BET/RAISE nel giro: pubblico, usato dalle CPU per non innescare
    # guerre di rilanci infinite. Il giocatore umano non ha limiti oltre i 2 € per azione.
    raises_count: int = 0
    # Callback opzionale per registrare ogni azione (es. Hand.record).
    on_event: Callable[..., object] | None = field(default=None, repr=False)
    def __post_init__(self):
        self.contributions = {p.id: 0 for p in self.players if p.can_act}
        self.pending = [p.id for p in self._ordered_players() if p.can_act]
        if not self.pending:
            self.closed = True
    def _ordered_players(self) -> list[Player]:
        if not self.players:
            return []
        i = self.first_actor_index % len(self.players)
        return self.players[i:] + self.players[:i]
    @property
    def current_player_id(self) -> str | None:
        return self.pending[0] if self.pending else None
    def view_for(self, player_id: str) -> 'BettingView':
        player = self._player(player_id)
        return BettingView(
            player_id=player_id,
            chips_cents=player.chips_cents,
            current_bet_cents=self.current_bet_cents,
            own_contribution_cents=self.contributions.get(player_id, 0),
            pot_cents=self.pot.amount_cents,
            legal=self.legal_actions(player_id),
            raises_count=self.raises_count,
            players_to_act_after=len(self.pending) - 1,
        )

    def legal_actions(self, player_id: str) -> dict:
        self._assert_turn(player_id)
        p = self._player(player_id)
        own = self.contributions[player_id]
        owed = self.current_bet_cents - own
        # Bet/raise: il totale nel giro va da (puntata corrente + 0,20 €) a
        # (puntata corrente + 2,00 €) e deve lasciare almeno 0,01 € (niente all-in).
        min_raise_to = self.current_bet_cents + self.min_bet_cents
        max_raise_to = min(self.current_bet_cents + self.max_raise_increment_cents,
                           own + max(0, p.chips_cents - 1))
        can_raise_any = max_raise_to >= min_raise_to
        return {
            'can_check': owed == 0,
            'call_amount_cents': min(owed, p.chips_cents),
            'can_call': owed > 0 and p.chips_cents >= owed,
            'can_fold': True,
            'can_bet': self.current_bet_cents == 0 and can_raise_any,
            'can_raise': self.current_bet_cents > 0 and can_raise_any,
            'current_bet_cents': self.current_bet_cents,
            'own_contribution_cents': own,
            'min_bet_cents': self.min_bet_cents,
            'max_raise_increment_cents': self.max_raise_increment_cents,
            'min_raise_to_cents': min_raise_to,
            'max_raise_to_cents': max_raise_to,
        }
    def act(self, action: BettingAction) -> None:
        self._assert_turn(action.player_id)
        p = self._player(action.player_id)
        owed = self.current_bet_cents - self.contributions[p.id]
        paid = 0
        if action.action == ActionType.FOLD:
            p.folded = True
            p.clear_hand()
            self.pending.pop(0)
        elif action.action == ActionType.CHECK:
            if owed != 0:
                raise ValueError('Non puoi fare check: devi pareggiare la puntata.')
            self.pending.pop(0)
        elif action.action == ActionType.CALL:
            if owed <= 0 or p.chips_cents < owed:
                raise ValueError('Call non disponibile: saldo insufficiente o nessuna puntata da pareggiare.')
            self._contribute(p, owed)
            paid = owed
            self.pending.pop(0)
        elif action.action in (ActionType.BET, ActionType.RAISE):
            target = action.amount_cents
            if target <= self.current_bet_cents:
                raise ValueError('La nuova puntata deve superare quella corrente.')
            if self.current_bet_cents == 0 and action.action != ActionType.BET:
                raise ValueError('Con puntata corrente a zero devi usare BET.')
            if self.current_bet_cents > 0 and action.action != ActionType.RAISE:
                raise ValueError('Con una puntata già aperta devi usare RAISE.')
            increment = target - self.current_bet_cents
            if self.current_bet_cents > 0 and increment < self.min_bet_cents:
                raise ValueError('Il rilancio minimo è di 0,20 €.')
            if increment > self.max_raise_increment_cents:
                raise ValueError('Il rilancio non può superare 2,00 € per singola azione.')
            if self.current_bet_cents == 0 and target < self.min_bet_cents:
                raise ValueError('La puntata minima è 0,20 €.')
            additional = target - self.contributions[p.id]
            if additional >= p.chips_cents:
                raise ValueError('L’azione deve lasciare almeno 0,01 €: l’all-in non è previsto.')
            self._contribute(p, additional)
            paid = additional
            self.current_bet_cents = target
            self.last_raiser_id = p.id
            self.raises_count += 1
            # Tutti gli altri giocatori ancora in mano devono rispondere al rilancio.
            self.pending = [x.id for x in self._ordered_from_after(p.id)
                            if x.can_act and x.id != p.id]
        else:
            raise ValueError('Azione non riconosciuta.')
        self._refresh()
        if self.on_event is not None:
            self.on_event('action', p.id, action=action.action.value, paid_cents=paid,
                          total_cents=self.contributions[p.id],
                          current_bet_cents=self.current_bet_cents)
    def _contribute(self, player: Player, amount: int):
        player.debit(amount)
        self.contributions[player.id] += amount
        self.pot.add(player.id, amount)
    def _ordered_from_after(self, player_id: str) -> list[Player]:
        ids = [p.id for p in self.players]
        idx = ids.index(player_id)
        return self.players[idx + 1:] + self.players[:idx + 1]
    def _refresh(self):
        live = [p for p in self.players if not p.folded and not p.eliminated]
        if len(live) <= 1:
            self.closed = True
            self.pending.clear()
        elif not self.pending:
            self.closed = True
    def _player(self, pid: str) -> Player:
        for p in self.players:
            if p.id == pid:
                return p
        raise KeyError(pid)
    def _assert_turn(self, pid: str):
        if self.closed or not self.pending or self.pending[0] != pid:
            raise RuntimeError('Non è il turno di questo giocatore.')

@dataclass(frozen=True)
class BettingView:
    """Filtered betting state for one participant; contains no Player objects."""
    player_id: str
    chips_cents: int
    current_bet_cents: int
    own_contribution_cents: int
    pot_cents: int
    legal: dict
    raises_count: int = 0
    players_to_act_after: int = 0
