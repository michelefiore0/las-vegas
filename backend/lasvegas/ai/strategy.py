from __future__ import annotations
from dataclasses import dataclass, replace
from enum import Enum
from collections import Counter
import random
from .preflop_model import estimate_share
from ..domain.cards import Card, Suit
from ..domain.betting import ActionType, BettingAction, BettingView

class Difficulty(str, Enum):
    EASY="easy"; MEDIUM="medium"; HARD="hard"

@dataclass(frozen=True)
class CpuProfile:
    rollouts:int; risk:float; aggression:float; bluff:float
    # Soglie di forza *relativa*: quota attesa / quota equa (1 / giocatori in mano).
    # 1.0 = mano nella media; 1.5 = il 50% in più della quota equa.
    bet_strength:float=1.4
    raise_strength:float=1.65
    call_margin:float=.045
    # Oltre questo numero di bet/raise nel giro la CPU si limita a call o fold.
    max_raises:int=2
PROFILES={
    Difficulty.EASY:CpuProfile(24,.24,.35,.04,bet_strength=1.6,raise_strength=1.75,call_margin=.10,max_raises=2),
    Difficulty.MEDIUM:CpuProfile(80,.36,.55,.08,bet_strength=1.35,raise_strength=1.4,call_margin=.045,max_raises=3),
    Difficulty.HARD:CpuProfile(250,.48,.70,.11,bet_strength=1.25,raise_strength=1.3,call_margin=.015,max_raises=3),
}

class Style(str, Enum):
    BALANCED = 'equilibrato'
    CAUTIOUS = 'prudente'
    BOLD = 'aggressivo'
    TRICKY = 'bluffatore'


def profile_for(difficulty: Difficulty, style: Style) -> CpuProfile:
    base = PROFILES[difficulty]
    if style == Style.CAUTIOUS:
        return replace(base, aggression=base.aggression * .7, bluff=base.bluff * .3,
                       bet_strength=base.bet_strength + .12, raise_strength=base.raise_strength + .15,
                       call_margin=base.call_margin * .5)
    if style == Style.BOLD:
        return replace(base, aggression=min(.9, base.aggression * 1.3),
                       bet_strength=base.bet_strength - .1, raise_strength=base.raise_strength - .1)
    if style == Style.TRICKY:
        return replace(base, bluff=base.bluff * 1.8)
    return base


@dataclass(frozen=True)
class GameObservation:
    player_id:str
    own_hand:tuple[Card,...]
    board:tuple[Card,...]
    played_cards:tuple[tuple[str,Card],...]
    public_players:tuple[object,...]
    pot_cents:int

@dataclass(frozen=True)
class EquityEstimate:
    expected_share:float
    las_vegas_probability:float
    maxima_probability:float
    minima_probability:float
    samples:int

class MonteCarloEvaluator:
    """Campiona carte sconosciute; non riceve mai mani private avversarie."""
    def __init__(self,rng=None): self.rng=rng or random.Random()
    def estimate(self,obs:GameObservation,samples:int)->EquityEstimate:
        opponents=[p for p in obs.public_players if p.id!=obs.player_id and not p.folded and not p.eliminated]
        known=set(obs.own_hand)|set(obs.board)|{c for _,c in obs.played_cards}
        # Ogni carta con un valore già sul tavolo è stata abbinata o
        # verrà scartata dal mazzo. Non può essere in una mano residua.
        exposed = {card.rank for card in obs.board}
        unseen = [card.rank for card in (Card(s, r) for s in Suit for r in range(1, 11))
                  if card not in known and card.rank not in exposed]
        played = Counter(pid for pid, _ in obs.played_cards)
        counts = {op.id: 3 - played[op.id] for op in opponents}
        own = [card.rank for card in obs.own_hand]
        stages = {0: (2, 1, 1), 2: (1, 1), 3: (1,), 4: ()}[len(obs.board)]
        share = vegas = highs = lows = valid = 0
        for _ in range(samples):
            pool = unseen.copy()
            self.rng.shuffle(pool)
            hands = {obs.player_id: own}
            for pid, count in counts.items():
                hands[pid] = [pool.pop() for _ in range(count)]
            winners = []
            revealed = set()
            for count in stages:
                target = len(revealed) + count
                while len(revealed) < target:
                    revealed.add(pool.pop())
                # Si risolve la prima coppia insieme e poi una carta alla volta.
                winners = [pid for pid, hand in hands.items() if revealed.issuperset(hand)]
                if winners:
                    break
            if winners:
                if obs.player_id in winners: share+=1/len(winners); vegas+=1
            else:
                totals = {pid: sum(rank for rank in hand if rank not in revealed)
                          for pid, hand in hands.items()}
                mx=max(totals.values()); mn=min(totals.values())
                top=[p for p,v in totals.items() if v==mx]; low=[p for p,v in totals.items() if v==mn]
                if obs.player_id in top: share+=.5/len(top); highs+=1
                if obs.player_id in low: share+=.5/len(low); lows+=1
            valid+=1
        d=max(1,valid)
        return EquityEstimate(share/d,vegas/d,highs/d,lows/d,valid)

@dataclass
class CpuAgent:
    player_id:str
    difficulty:Difficulty=Difficulty.MEDIUM
    rng:random.Random|None=None
    style: Style = Style.BALANCED
    strategy_version: int = 1

    def __post_init__(self):
        self.rng = self.rng or random.Random()
        self.evaluator = MonteCarloEvaluator(self.rng)

    def evaluate(self,obs): return self.evaluator.estimate(obs,PROFILES[self.difficulty].rollouts)
    def choose_action(self,obs:GameObservation,betting:BettingView)->BettingAction:
        if obs.player_id!=self.player_id or betting.player_id!=self.player_id: raise ValueError('Osservazione non appartenente alla CPU')
        profile = profile_for(self.difficulty, self.style)
        legal=betting.legal
        owed=betting.current_bet_cents-betting.own_contribution_cents
        stage=len(obs.board)
        if stage == 0:
            if self.strategy_version >= 2 and self.difficulty == Difficulty.HARD:
                return self._preflop_hard(obs, betting, profile, owed)
            return self._preflop_action(obs, betting, profile, owed)
        # La quota attesa media vale 1/N con N giocatori in mano: le soglie assolute
        # precedenti (es. 64%) non si raggiungevano quasi mai e le CPU non puntavano.
        live=sum(1 for p in obs.public_players if not p.folded and not p.eliminated)
        heads_up = live == 2
        if heads_up and stage == 4:
            # Una metà a testa, anche a parità di punti. Evita rilanci inutili.
            if owed == 0:
                return BettingAction(self.player_id, ActionType.CHECK)
            return BettingAction(self.player_id, ActionType.CALL if legal['can_call'] else ActionType.FOLD)

        eq = self.evaluate(obs)
        strength = eq.expected_share * live
        can_aggress = betting.raises_count < profile.max_raises
        if heads_up:
            # Un aumento ha valore solo se possiamo ancora chiudere Las Vegas.
            needed = len({card.rank for card in obs.own_hand})
            can_aggress = (can_aggress and needed <= 4 - stage
                           and eq.las_vegas_probability > 0 and eq.expected_share >= .60)
        can_bluff = can_aggress and not heads_up and live <= 4

        if owed==0:
            if legal.get('can_bet') and can_aggress and strength>=profile.bet_strength:
                # Più la mano è forte, più è probabile la puntata di valore.
                if self.rng.random()<min(.95,profile.aggression+(strength-profile.bet_strength)*.5):
                    return self._aggress(ActionType.BET,betting,strength,profile)
            # Bluff: più credibile con il board avanzato e una mano non disperata.
            if legal.get('can_bet') and can_bluff and stage>=1 and strength>=.55:
                if self.rng.random()<profile.bluff*(1+.3*stage):
                    return self._aggress(ActionType.BET,betting,1.2,profile)
            return BettingAction(self.player_id,ActionType.CHECK)

        price=owed/max(1,betting.pot_cents+owed)
        edge=eq.expected_share-price
        if legal.get('can_call') and edge>=-profile.call_margin:
            if legal.get('can_raise') and can_aggress and strength>=profile.raise_strength:
                if self.rng.random()<min(.9,profile.aggression+(strength-profile.raise_strength)*.4):
                    return self._aggress(ActionType.RAISE,betting,strength,profile)
            return BettingAction(self.player_id,ActionType.CALL)

        # Bluff-raise contro una puntata: raro, solo con board avanzato ed equity non nulla.
        if legal.get('can_raise') and can_bluff and stage>=2 and strength>=.7:
            if self.rng.random()<profile.bluff*(1+.2*stage):
                return self._aggress(ActionType.RAISE,betting,1.3,profile)
        return BettingAction(self.player_id,ActionType.FOLD)

    def _preflop_hard(
        self, obs: GameObservation, betting: BettingView, profile: CpuProfile, owed: int,
    ) -> BettingAction:
        ranks = sorted(card.rank for card in obs.own_hand)
        players = sum(not p.folded and not p.eliminated for p in obs.public_players)
        share = (estimate_share(ranks, players) if len(ranks) == 3 and 2 <= players <= 8
                 else self.evaluate(obs).expected_share)
        strength = share * players
        legal = betting.legal
        behind = betting.players_to_act_after
        # Players still to act can reopen the round. Re-raises also carry
        # more weight than an opening bet.
        position_cost = min(behind, 4) * .007
        pressure = min(max(betting.raises_count - 1, 0), 3) * .015
        if owed == 0:
            if players >= 3 and legal['can_bet']:
                value_threshold = profile.bet_strength + position_cost * players
                if strength >= value_threshold and self.rng.random() < profile.aggression:
                    return self._aggress(ActionType.BET, betting, strength, profile)
                if behind <= 1 and 0.85 <= strength < value_threshold and self.rng.random() < profile.bluff * .35:
                    return self._aggress(ActionType.BET, betting, 1.05, profile)
            return BettingAction(self.player_id, ActionType.CHECK)

        if not legal['can_call']:
            return BettingAction(self.player_id, ActionType.FOLD)
        price = owed / (betting.pot_cents + owed)
        style_margin = {
            Style.BALANCED: 0.0, Style.CAUTIOUS: -.01, Style.BOLD: .012, Style.TRICKY: .005,
        }[self.style]
        margin = min(profile.call_margin + style_margin, price * .25)
        edge = share - price + margin - position_cost - pressure

        # Only the marginal band mixes calls and folds. The session RNG
        # keeps decisions reproducible from the same state and seed.
        band = min(.045, price * .4)
        call_probability = max(0., min(1., .5 + edge / (2 * band)))
        if call_probability == 0 or (call_probability < 1 and self.rng.random() >= call_probability):
            return BettingAction(self.player_id, ActionType.FOLD)
        if players >= 3 and legal['can_raise'] and betting.raises_count < profile.max_raises:
            if (edge >= band and strength >= profile.raise_strength + position_cost * players
                    and self.rng.random() < profile.aggression * .6):
                return self._aggress(ActionType.RAISE, betting, strength, profile)
            if (behind <= 1 and betting.raises_count == 1 and 0 <= edge < band and strength >= .95
                    and self.rng.random() < profile.bluff * .4):
                return self._aggress(ActionType.RAISE, betting, 1.05, profile)
        return BettingAction(self.player_id, ActionType.CALL)

    def _preflop_action(
        self, obs: GameObservation, betting: BettingView, profile: CpuProfile, owed: int,
    ) -> BettingAction:
        ranks = sorted(card.rank for card in obs.own_hand)
        # Valuta il totale iniziale e le coppie che possono restare dopo un abbinamento.
        total = sum(ranks)
        near_extreme = (
            len(ranks) == 3
            and (total >= 28 or total <= 5 or sum(ranks[:2]) <= 3 or sum(ranks[-2:]) >= 19)
        )
        legal = betting.legal
        if owed == 0:
            if (
                near_extreme
                and betting.current_bet_cents == 0
                and legal.get('can_bet')
                and self.rng.random() < profile.aggression
            ):
                return BettingAction(self.player_id, ActionType.BET, legal['min_raise_to_cents'])
            return BettingAction(self.player_id, ActionType.CHECK)

        if legal.get('can_call'):
            price = owed / max(1, betting.pot_cents + owed)
            # Una chiamata economica può valere la pena anche se la stima
            # Monte Carlo oscilla. La tolleranza resta proporzionale al prezzo.
            margin = min(profile.call_margin, price * 0.25)
            required_share = price - margin
            players = sum(not p.folded and not p.eliminated for p in obs.public_players)
            if len(ranks) == 3 and 2 <= players <= 8:
                share = estimate_share(ranks, players)
            else:
                share = self.evaluate(obs).expected_share
            if share >= required_share:
                return BettingAction(self.player_id, ActionType.CALL)
        return BettingAction(self.player_id, ActionType.FOLD)

    def _aggress(self,kind:ActionType,betting:BettingView,strength:float,profile:CpuProfile)->BettingAction:
        """BET o RAISE con incremento proporzionale alla forza, entro i limiti legali (max 2 € per azione)."""
        legal=betting.legal
        lo=legal['min_raise_to_cents']-betting.current_bet_cents
        hi=legal['max_raise_to_cents']-betting.current_bet_cents
        scale=min(1.0,max(0.0,(strength-1.0)/1.5))
        raw=20+180*scale*(.6+.4*profile.aggression)
        raw*=self.rng.uniform(.8,1.2)  # varietà: dimensioni non prevedibili
        increment=max(lo,min(hi,int(round(raw/10.0))*10))
        return BettingAction(self.player_id,kind,betting.current_bet_cents+increment)
