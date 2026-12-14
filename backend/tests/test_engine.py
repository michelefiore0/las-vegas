import pytest
from lasvegas import (ActionType, BettingAction, BettingRound, Card, CpuAgent,
                      Difficulty, Game, Hand, Player, Pot, Suit)
from lasvegas.domain.cards import Deck


def make_players(n=4):
    return [Player(str(i), f'P{i}') for i in range(n)]


def test_deck_has_40_unique_cards():
    deck = Deck()
    cards = [deck.draw() for _ in range(40)]
    assert len(set(cards)) == 40
    assert deck.remaining == 0


def test_hand_deal_ante_and_three_private_cards():
    ps = make_players()
    hand = Hand(ps, Deck())
    hand.deal()
    assert hand.pot.amount_cents == 80
    assert all(len(p.hand) == 3 for p in ps)
    assert all(p.chips_cents == 2480 for p in ps)


def test_board_has_four_distinct_ranks():
    ps = make_players()
    hand = Hand(ps, Deck())
    hand.deal()
    for player in ps:
        player.folded = True  # il test riguarda solo la regola dei valori comuni
        player.clear_hand()
    hand.reveal(2)
    hand.reveal(1)
    hand.reveal(1)
    assert len(hand.board) == 4
    assert len({c.rank for c in hand.board}) == 4


def test_fold_clears_private_cards():
    ps = make_players()
    ps[0].hand = [Card(Suit.COPPE, 2)]
    from lasvegas.domain.betting import BettingRound, BettingAction, ActionType
    round_ = BettingRound(ps, Pot(), first_actor_index=0)
    round_.act(BettingAction('0', ActionType.FOLD))
    assert ps[0].folded and ps[0].hand == []


def test_betting_cycle_check_then_bet_raise_and_call():
    ps = make_players()
    pot = Pot()
    br = BettingRound(ps, pot, first_actor_index=0)
    br.act(BettingAction('0', ActionType.BET, 100))
    assert br.current_bet_cents == 100
    br.act(BettingAction('1', ActionType.RAISE, 250))
    assert br.current_bet_cents == 250
    br.act(BettingAction('2', ActionType.CALL))
    br.act(BettingAction('3', ActionType.CALL))
    br.act(BettingAction('0', ActionType.CALL))
    assert br.closed
    assert pot.amount_cents == 1000


def test_raise_increment_cannot_exceed_two_euros():
    ps = make_players()
    br = BettingRound(ps, Pot())
    with pytest.raises(ValueError):
        br.act(BettingAction('0', ActionType.BET, 201))


def test_call_not_possible_if_balance_is_insufficient_no_all_in():
    ps = make_players()
    ps[1].chips_cents = 50
    br = BettingRound(ps, Pot())
    br.act(BettingAction('0', ActionType.BET, 100))
    with pytest.raises(ValueError):
        br.act(BettingAction('1', ActionType.CALL))


def test_cpu_uses_only_own_hand_and_public_board():
    ps = make_players()
    hand = Hand(ps, Deck())
    hand.deal()
    br = BettingRound(ps, hand.pot)
    agent = CpuAgent('0', Difficulty.EASY)
    action = agent.choose_action(hand.observation_for('0'), br.view_for('0'))
    assert action.player_id == '0'


def test_game_starts_and_has_three_community_stages():
    game = Game(make_players(), seed=42)
    game.start_hand()
    assert game.hand_number == 1
    assert len(game.hand.board) == 0
    r1 = game.start_next_betting_stage()
    assert len(game.hand.board) == 2
    assert r1 is not None
    # La fase di puntata va chiusa prima della successiva rivelazione.
    for pid in list(r1.pending):
        if r1.current_player_id:
            r1.act(BettingAction(r1.current_player_id, ActionType.CHECK))
    r2 = game.start_next_betting_stage()
    assert len(game.hand.board) == 3
    assert r2 is not None


def test_las_vegas_awards_whole_pot_and_stops_hand():
    ps = make_players()
    hand = Hand(ps, Deck())
    hand.deal()
    hand.pot.add('0', 400)
    hand.board = [Card(Suit.COPPE, 7)]
    ps[0].hand = [Card(Suit.DENARI, 7)]
    # Le altre carte rimangono non abbinate: nessun altro Las Vegas.
    hand._match_all()
    assert hand.finished
    assert hand.result.reason == 'las_vegas'
    assert ps[0].chips_cents == 2480 + 480
    assert ps[0].stats.las_vegas_count == 1


def test_showdown_splits_maxima_and_minima_halves():
    ps = make_players()
    hand = Hand(ps, Deck())
    hand.deal()
    hand.board = [Card(Suit.COPPE, 1), Card(Suit.DENARI, 2),
                  Card(Suit.SPADE, 3), Card(Suit.BASTONI, 4)]
    # Forza le mani residue per testare solo la regola di ripartizione.
    ps[0].hand = [Card(Suit.COPPE, 10)]
    ps[1].hand = [Card(Suit.DENARI, 1)]
    ps[2].hand = [Card(Suit.SPADE, 10)]
    ps[3].hand = [Card(Suit.BASTONI, 2)]
    hand.pot.add('0', 600)
    result = hand.showdown()
    assert result.maxima == ('0', '2')
    assert result.minima == ('1',)
    assert sum(result.payouts_cents.values()) == result.pot_cents
    assert result.payouts_cents['0'] == 170
    assert result.payouts_cents['2'] == 170
    assert result.payouts_cents['1'] == 340


def test_simultaneous_las_vegas_splits_the_pot():
    ps = make_players()
    hand = Hand(ps, Deck())
    hand.deal()
    hand.board = [Card(Suit.COPPE, 6)]
    ps[0].hand = [Card(Suit.DENARI, 6)]
    ps[1].hand = [Card(Suit.SPADE, 6)]
    ps[2].folded = True
    ps[2].clear_hand()
    ps[3].folded = True
    ps[3].clear_hand()
    hand._match_all()
    assert hand.finished
    assert hand.result.payouts_cents == {'0': 40, '1': 40}


def test_button_moves_to_next_survivor_when_previous_dealer_is_eliminated():
    from lasvegas.application.game import Game, GameConfig
    from lasvegas.domain.player import Player

    players = [Player(str(i), str(i)) for i in range(6)]
    game = Game(players, GameConfig(end_survivors=3), seed=1)
    game.start_hand()
    assert game.button_index == 0
    players[0].eliminated = True
    game.start_hand()
    assert game.button_index == 1
    players[1].eliminated = True
    game.start_hand()
    assert game.button_index == 2
