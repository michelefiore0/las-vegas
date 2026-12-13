from __future__ import annotations
from dataclasses import dataclass
from enum import Enum
from collections import Counter
import random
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
        unseen=[Card(s,r) for s in Suit for r in range(1,11) if Card(s,r) not in known]
        played=Counter(pid for pid,_ in obs.played_cards)
        share=vegas=highs=lows=valid=0
        for _ in range(samples):
            pool=unseen.copy(); self.rng.shuffle(pool)
            hands={obs.player_id:list(obs.own_hand)}
            for op in opponents:
                n=max(0,3-played[op.id]); hands[op.id]=[pool.pop() for _ in range(n)]
            board=list(obs.board); ranks={c.rank for c in board}
            while len(board)<4 and pool:
                c=pool.pop()
                if c.rank in ranks: continue
                board.append(c); ranks.add(c.rank)
                for h in hands.values(): h[:]=[x for x in h if x.rank!=c.rank]
            winners=[pid for pid,h in hands.items() if not h]
            if winners:
                if obs.player_id in winners: share+=1/len(winners); vegas+=1
            else:
                totals={pid:sum(c.rank for c in h) for pid,h in hands.items()}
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
    def __post_init__(self): self.rng=self.rng or random.Random(); self.evaluator=MonteCarloEvaluator(self.rng)
    def evaluate(self,obs): return self.evaluator.estimate(obs,PROFILES[self.difficulty].rollouts)
    def choose_action(self,obs:GameObservation,betting:BettingView)->BettingAction:
        if obs.player_id!=self.player_id or betting.player_id!=self.player_id: raise ValueError('Osservazione non appartenente alla CPU')
        profile=PROFILES[self.difficulty]; eq=self.evaluate(obs)
        legal=betting.legal
        owed=betting.current_bet_cents-betting.own_contribution_cents
        stage=len(obs.board)
        # La quota attesa media vale 1/N con N giocatori in mano: le soglie assolute
        # precedenti (es. 64%) non si raggiungevano quasi mai e le CPU non puntavano.
        live=sum(1 for p in obs.public_players if not p.folded and not p.eliminated)
        strength=eq.expected_share*max(2,live)
        can_aggress=betting.raises_count<profile.max_raises

        if owed==0:
            if legal.get('can_bet') and can_aggress and strength>=profile.bet_strength:
                # Più la mano è forte, più è probabile la puntata di valore.
                if self.rng.random()<min(.95,profile.aggression+(strength-profile.bet_strength)*.5):
                    return self._aggress(ActionType.BET,betting,strength,profile)
            # Bluff: più credibile con il board avanzato e una mano non disperata.
            if legal.get('can_bet') and can_aggress and stage>=1 and strength>=.55:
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
        if legal.get('can_raise') and can_aggress and stage>=2 and strength>=.7:
            if self.rng.random()<profile.bluff*(1+.2*stage):
                return self._aggress(ActionType.RAISE,betting,1.3,profile)
        return BettingAction(self.player_id,ActionType.FOLD)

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
