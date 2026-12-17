import random
from types import SimpleNamespace

from lasvegas.ai.strategy import CpuAgent, Difficulty, GameObservation, Style
from lasvegas.domain.betting import ActionType, BettingAction, BettingRound
from lasvegas.domain.cards import Card, Suit
from lasvegas.domain.player import Player
from lasvegas.domain.pot import Pot


def opening_bet(ranks, amount):
    players = [Player(str(i), str(i)) for i in range(4)]
    pot = Pot()
    for player in players:
        pot.add(player.id, 20)
    betting = BettingRound(players, pot)
    betting.act(BettingAction('0', ActionType.BET, amount))
    own_hand = tuple(Card(suit, rank) for suit, rank in zip(Suit, ranks))
    public = tuple(SimpleNamespace(id=p.id, folded=p.folded, eliminated=p.eliminated) for p in players)
    return betting, GameObservation('1', own_hand, (), (), public, pot.amount_cents)


def test_hard_v2_mixes_marginal_decisions_with_reproducible_style():
    betting, obs = opening_bet((6, 8, 10), 50)
    view = betting.view_for('1')

    def decisions(style):
        cpu = CpuAgent('1', Difficulty.HARD, random.Random(42), style, strategy_version=2)
        return [cpu.choose_action(obs, view) for _ in range(80)]

    bold = decisions(Style.BOLD)
    cautious = decisions(Style.CAUTIOUS)
    assert bold == decisions(Style.BOLD)
    assert {move.action for move in bold} == {ActionType.CALL, ActionType.FOLD}
    assert sum(move.action == ActionType.CALL for move in bold) > sum(
        move.action == ActionType.CALL for move in cautious
    )


def test_hard_v2_raises_a_strong_hand_legally_without_changing_v1():
    betting, obs = opening_bet((9, 10, 10), 50)
    view = betting.view_for('1')
    legacy = CpuAgent('1', Difficulty.HARD, random.Random(1))
    rng_before = legacy.rng.getstate()
    assert legacy.choose_action(obs, view).action == ActionType.CALL
    assert legacy.rng.getstate() == rng_before

    v2 = CpuAgent('1', Difficulty.HARD, random.Random(1), strategy_version=2)
    action = v2.choose_action(obs, view)
    assert action.action == ActionType.RAISE
    betting.act(action)
    assert betting.current_bet_cents == action.amount_cents


def test_hard_v2_respects_clear_price_differences():
    cheap, obs = opening_bet((3, 5, 8), 20)
    expensive, costly_obs = opening_bet((3, 5, 8), 100)
    cpu = CpuAgent('1', Difficulty.HARD, random.Random(1), strategy_version=2)
    assert cpu.choose_action(obs, cheap.view_for('1')).action == ActionType.CALL
    assert cpu.choose_action(costly_obs, expensive.view_for('1')).action == ActionType.FOLD
