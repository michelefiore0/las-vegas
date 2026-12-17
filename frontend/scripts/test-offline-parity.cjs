const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const ts = require('typescript');

const frontend = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(frontend, 'src/app/core/offline/offline-hand.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
});
const exportsObj = {};
vm.runInThisContext(`(function(exports) { ${outputText}\n})`)(exportsObj);
const { OfflineHand, OfflineMatch, makeOfflineDeck } = exportsObj;

function deckStartingWith(ranks) {
  const available = makeOfflineDeck();
  return [...ranks.map(rank => {
    const index = available.findIndex(card => card.rank === rank);
    assert.ok(index >= 0);
    return available.splice(index, 1)[0];
  }), ...available];
}

const deck = deckStartingWith([1, 4, 7, 9, 2, 5, 8, 10, 3, 8, 9, 10, 4, 4, 5, 6, 7]);
const vegasDeck = deckStartingWith([1, 4, 7, 9, 1, 5, 8, 10, 2, 8, 9, 10, 1, 2]);
const uncontestedDeck = deckStartingWith([1, 4, 3, 2, 2, 5, 5, 6, 3, 8, 9, 10]);
const cases = [
  { deck, actions: [['bet', 21], ['check'], ['check'], ['check']], expected: 'showdown' },
  { deck, actions: [['check'], ['fold']], expected: 'showdown' },
  { deck: vegasDeck, actions: [['check']], expected: 'las_vegas' },
  { deck: uncontestedDeck, actions: [['bet', 200]], expected: 'uncontested', cpuFolds: true },
];

const reference = `
import json
import sys
from lasvegas.application.game import Game
from lasvegas.domain.betting import ActionType, BettingAction
from lasvegas.domain.cards import Card, Suit
from lasvegas.domain.player import Player

def run(item):
    players = [Player(id, name) for id, name in [
        ('human', 'Tu'), ('cpu-1', 'Ada'), ('cpu-2', 'Enzo'), ('cpu-3', 'Rosa')
    ]]
    game = Game(players)
    cards = [Card(Suit(card['suit']), card['rank']) for card in item['deck']]
    order = iter(cards)
    game.deck.reset = lambda: None
    game.deck.draw = lambda: next(order)
    hand = game.start_hand()
    game.start_preflop_betting()
    actions = iter(item['actions'])
    while not hand.finished:
        round = game.betting_round
        player_id = round.current_player_id
        if player_id is None:
            if game.stage_index == 2:
                game.finish_hand()
            else:
                game.start_next_betting_stage()
        else:
            legal = round.legal_actions(player_id)
            if player_id == 'human':
                action, *target = next(actions)
            elif legal['can_call'] and item.get('cpuFolds'):
                action, target = 'fold', []
            else:
                action = 'check' if legal['can_check'] else 'call' if legal['can_call'] else 'fold'
                target = []
            round.act(BettingAction(player_id, ActionType(action), *target))
            if sum(not p.folded for p in players) == 1:
                hand.award_uncontested()
    result = hand.result
    return {
        'reason': result.reason, 'payouts': result.payouts_cents, 'pot': result.pot_cents,
        'board': [{'rank': card.rank, 'suit': card.suit.value} for card in hand.board],
        'chips': [p.chips_cents for p in players],
        'folded': [p.folded for p in players],
    }

print(json.dumps([run(case) for case in json.load(sys.stdin)]))
`;
const run = spawnSync(process.env.LV_PYTHON || 'python3', ['-c', reference], {
  cwd: path.join(frontend, '..', 'backend'), input: JSON.stringify(cases), encoding: 'utf8',
  env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
});
if (run.error) throw run.error;
assert.equal(run.status, 0, run.stderr);
const expected = JSON.parse(run.stdout);

for (const [index, item] of cases.entries()) {
  const hand = new OfflineHand(item.deck, item.cpuFolds ? 'basic' : 'passive');
  const opening = hand.view();
  assert.equal(opening.pot, 80);
  assert.equal(opening.hand.length, 3);
  assert.ok(opening.legal.bet);
  assert.throws(() => hand.act('bet', 19));
  assert.deepEqual(hand.view(), opening);
  for (const [action, amount] of item.actions) hand.act(action, amount);
  const view = hand.view();
  assert.equal(view.legal, null);
  assert.equal(view.result.reason, item.expected);
  assert.deepEqual({
    ...view.result, board: view.board,
    chips: view.players.map(player => player.chips),
    folded: view.players.map(player => player.folded),
  }, expected[index]);
}
console.log('Offline prototype: four complete hands match the Python backend.');

function chooseLegalMove(legal) {
  if (legal.check) return ['check'];
  return legal.call ? ['call'] : ['fold'];
}

function finishHand(match) {
  for (let moves = 0; moves < 20; moves++) {
    const table = match.view();
    if (table.result) return table;
    assert.ok(table.legal, 'the engine advances to a human decision or settles the hand');
    match.act(...chooseLegalMove(table.legal));
  }
  assert.fail('the hand did not settle');
}

const match = new OfflineMatch(20261217);
const first = match.view();
assert.equal(first.handNumber, 1);
assert.equal(first.buttonId, 'human');
assert.equal(first.pot, 80);
assert.throws(() => match.nextHand(), 'a hand in progress cannot be replaced');
match.act(...chooseLegalMove(first.legal));
assert.equal(match.view().result, null, 'the replay fixture saves in the middle of a hand');
const saved = JSON.parse(JSON.stringify(match.snapshot()));
const resumed = OfflineMatch.restore(saved);
assert.deepEqual(resumed.view(), match.view(), 'restoring preserves the current view and available moves');
assert.deepEqual(finishHand(resumed), finishHand(match), 'settling the restored hand gives the same result');

const settled = match.view();
assert.equal(settled.players.reduce((sum, player) => sum + player.chips, 0), 10000);
match.nextHand();
resumed.nextHand();
const second = match.view();
assert.equal(second.handNumber, 2);
assert.equal(second.buttonId, 'cpu-1');
assert.equal(second.players.reduce((sum, player) => sum + player.chips, second.pot), 10000);
assert.deepEqual(resumed.view(), second, 'the next deck and CPU decisions are identical after restoration');
finishHand(match);
match.nextHand();
assert.equal(match.view().buttonId, 'cpu-2');

const tournament = new OfflineMatch(5320);
for (let hand = 0; hand < 180 && !tournament.view().gameOver; hand++) {
  const table = tournament.view();
  if (!table.result && table.legal?.fold) tournament.act('fold');
  if (!tournament.view().result) finishHand(tournament);
  if (!tournament.view().gameOver) tournament.nextHand();
}
const ended = tournament.view();
assert.equal(ended.gameOver, true, 'the match ends when no more than three players survive');
assert.ok(ended.players.filter(player => !player.eliminated).length <= 3);
assert.equal(ended.legal, null);
assert.equal(ended.players.reduce((sum, player) => sum + player.chips, 0), 10000);
assert.throws(() => tournament.nextHand());
assert.deepEqual(OfflineMatch.restore(JSON.parse(JSON.stringify(tournament.snapshot()))).view(), ended);
assert.throws(() => OfflineMatch.restore({ ...saved, version: 999 }));

const lastAnte = OfflineMatch.restore({ ...saved, balances: [20, 2480, 2500, 5000], actions: [] });
const lastAnteView = lastAnte.view();
assert.equal(lastAnteView.gameOver, true, 'paying the last ante eliminates the human without stranding a turn');
assert.equal(lastAnteView.players[0].chips, 0);
assert.equal(lastAnteView.legal, null);
assert.equal(lastAnteView.players.reduce((sum, player) => sum + player.chips, 0), 10000);
assert.throws(() => OfflineMatch.restore({ ...saved, balances: [19, 2481, 2500, 5000] }));
console.log('Offline match: save and resume, deck continuity, button rotation and tournament end verified.');
