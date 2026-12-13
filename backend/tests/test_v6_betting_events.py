import random
from collections import Counter

import pytest
from fastapi.testclient import TestClient

from lasvegas import ActionType, BettingAction, BettingRound, Card, CpuAgent, Difficulty, Game, Hand, Player, Pot, Suit
from lasvegas.api.app import app
from lasvegas.domain.cards import Deck
from lasvegas.simulation import run_cpu_tournament


def make_players(n=4):
    return [Player(str(i), f'P{i}') for i in range(n)]


def test_legal_actions_expose_raise_window_of_two_euros():
    br = BettingRound(make_players(), Pot())
    legal = br.legal_actions('0')
    assert legal['can_bet'] and not legal['can_raise']
    assert (legal['min_raise_to_cents'], legal['max_raise_to_cents']) == (20, 200)
    br.act(BettingAction('0', ActionType.BET, 150))
    legal = br.legal_actions('1')
    assert legal['can_raise'] and not legal['can_bet']
    assert (legal['min_raise_to_cents'], legal['max_raise_to_cents']) == (170, 350)


def test_repeated_two_euro_raises_allowed_but_never_more_than_two_per_action():
    br = BettingRound(make_players(), Pot())
    br.act(BettingAction('0', ActionType.BET, 200))
    br.act(BettingAction('1', ActionType.RAISE, 400))
    br.act(BettingAction('2', ActionType.RAISE, 600))
    with pytest.raises(ValueError):
        br.act(BettingAction('3', ActionType.RAISE, 801))
    assert br.raises_count == 3


def test_raise_disabled_when_player_cannot_afford_min_raise():
    ps = make_players()
    ps[1].chips_cents = 120
    br = BettingRound(ps, Pot())
    br.act(BettingAction('0', ActionType.BET, 110))
    legal = br.legal_actions('1')
    assert legal['can_call'] and not legal['can_raise']


def test_betting_actions_are_recorded_as_public_events():
    game = Game(make_players(), seed=3)
    game.start_hand()
    br = game.start_preflop_betting()
    first = br.current_player_id
    br.act(BettingAction(first, ActionType.BET, 60))
    event = game.hand.events[-1]
    assert event.kind == 'action' and event.player_id == first
    assert event.data == {'action': 'bet', 'paid_cents': 60, 'total_cents': 60, 'current_bet_cents': 60}
    assert event.snapshot.pot_cents == 80 + 60


def test_showdown_reveals_only_non_folded_hands():
    ps = make_players()
    hand = Hand(ps, Deck())
    hand.deal()
    hand.board = [Card(Suit.COPPE, 1), Card(Suit.DENARI, 2), Card(Suit.SPADE, 3), Card(Suit.BASTONI, 4)]
    ps[0].hand = [Card(Suit.COPPE, 10), Card(Suit.SPADE, 9)]
    ps[1].hand = [Card(Suit.DENARI, 5)]
    ps[2].hand = [Card(Suit.SPADE, 7)]
    ps[3].folded = True
    ps[3].clear_hand()
    result = hand.showdown()
    assert set(result.revealed_hands) == {'0', '1', '2'}
    assert result.totals == {'0': 19, '1': 5, '2': 7}
    assert result.maxima == ('0',) and result.minima == ('1',)


def test_player_below_ante_is_eliminated_when_hand_ends():
    ps = make_players()
    hand = Hand(ps, Deck())
    hand.deal()
    ps[3].chips_cents = 10
    ps[0].hand = [Card(Suit.DENARI, 7)]
    hand.board = [Card(Suit.COPPE, 7)]
    hand._match_all()
    assert hand.finished and ps[3].eliminated


def test_cpu_bets_and_raises_at_medium_difficulty():
    counts = Counter()
    players = make_players(5)
    game = Game(players, seed=11)
    agents = {p.id: CpuAgent(p.id, Difficulty.MEDIUM, random.Random(i)) for i, p in enumerate(players)}
    for _ in range(40):
        if game.is_over:
            break
        game.start_hand()
        br = game.start_preflop_betting()
        while True:
            while br is not None and not br.closed:
                pid = br.current_player_id
                action = agents[pid].choose_action(game.hand.observation_for(pid), br.view_for(pid))
                counts[action.action] += 1
                br.act(action)
            if game.hand.finished:
                break
            if sum(1 for p in players if p.is_active and not p.folded) == 1:
                game.hand.award_uncontested()
                break
            if game.stage_index == 2:
                game.finish_hand()
                break
            br = game.start_next_betting_stage()
        # Conservazione delle fiches: a mano chiusa il piatto è vuoto e il totale invariato.
        assert game.hand.pot.amount_cents == 0
        assert sum(p.chips_cents for p in players) == 5 * 2500
    assert counts[ActionType.BET] >= 20
    assert counts[ActionType.RAISE] >= 5


def test_tournament_reaches_podium_after_preflop_folds():
    report = run_cpu_tournament(games=3, players_per_game=5, difficulty=Difficulty.MEDIUM,
                                seed=5, starting_chips_cents=400)
    assert report.games_reaching_podium == 3


def test_api_exposes_events_and_showdown_hands():
    client = TestClient(app)
    gid = client.post('/api/games', json={'cpu_count': 3, 'difficulty': 'medium', 'seed': 9}).json()['game_id']
    state = client.post(f'/api/games/{gid}/hands').json()
    assert state['events'][0]['kind'] == 'hand_start'
    assert 'legal_actions' in state['betting']
    for _ in range(40):
        if state['result']:
            break
        if state['current_player_id'] == 'human':
            legal = state['betting']['legal_actions']
            action = 'check' if legal['can_check'] else 'call' if legal['can_call'] else 'fold'
            state = client.post(f'/api/games/{gid}/action', json={'action': action}).json()
        else:
            state = client.post(f'/api/games/{gid}/next-stage').json()
    result = state['result']
    assert result is not None
    assert state['events'][-1]['kind'] == 'result'
    # Nessun evento contiene il campo "hand": le mani private non escono mai dagli eventi.
    assert all('hand' not in e['data'] for e in state['events'])
    if result['reason'] == 'showdown':
        folded = {p['id'] for p in state['players'] if p['folded']}
        assert not folded & set(result['revealed_hands'])
        assert set(result['maxima']) <= set(result['revealed_hands'])
