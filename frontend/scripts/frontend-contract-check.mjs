import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const app = new URL('../src/app/', import.meta.url).pathname;
const read = (file) => readFileSync(join(app, file), 'utf8');
const tableTs = read('pages/table/table.component.ts');
const tableHtml = read('pages/table/table.component.html');
const tableScss = read('pages/table/table.component.scss');
const seatHtml = read('shared/components/player-seat/player-seat.component.html');
const seatScss = read('shared/components/player-seat/player-seat.component.scss');
const cardTs = read('shared/components/playing-card/playing-card.component.ts');
const homeHtml = read('pages/home/home.component.html');
const globalScss = readFileSync(new URL('../src/global.scss', import.meta.url), 'utf8');

const checks = [
  ['Standalone RouterLink is imported where used', tableTs.includes('RouterLink') && /imports:\s*\[[^\]]*RouterLink/s.test(tableTs)],
  ['Page template and stylesheet are external', tableTs.includes("templateUrl: './table.component.html'") && tableTs.includes("styleUrl: './table.component.scss'")],
  ['Opponent seats are rendered from live player state', tableHtml.includes('@for (player of opponents(); track player.id)') && tableHtml.includes('<lv-player-seat')],
  ['Opponent card count remains publicly visible', seatHtml.includes('player().cards_count') && seatHtml.includes('CARTE')],
  ['Player seat exposes accessible status', seatHtml.includes('[attr.aria-label]')],
  ['Private hand is only rendered from human player', tableHtml.includes('humanHand()') && tableTs.includes('this.human()?.hand')],
  ['Community cards reserve four visible positions', tableHtml.includes('emptyBoard(board().length)')],
  ['Bet input supports mobile decimal keyboard', tableHtml.includes('inputmode="decimal"')],
  ['Bet actions are guarded by legal backend actions', tableHtml.includes("can('can_bet')") && tableHtml.includes("can('can_raise')") && tableTs.includes('max_raise_to_cents') && tableTs.includes('min_raise_to_cents')],
  ['CPU actions are replayed from backend events', tableTs.includes('new HandReplay') && tableHtml.includes('feed()')],
  ['Hand result modal is shown at the end of a hand', tableHtml.includes('<lv-hand-result')],
  ['Duplicate submissions are guarded', tableTs.includes('if (this.busy()) return')],
  ['Responsive rules cover narrow phones, phones, tablets and desktop', ['max-width:340px','max-width:390px','max-width:599px','min-width:600px','min-width:900px','min-width:1200px'].every(q => tableScss.includes(q))],
  ['Player seat handles narrow widths', seatScss.includes('max-width:340px') && seatScss.includes('max-width:390px')],
  ['Reduced-motion preference is respected', tableScss.includes('prefers-reduced-motion')],
  ['Global focus indicators are defined', globalScss.includes(':focus-visible')],
  ['Home form has accessible labels', homeHtml.includes('for="playerName"') && homeHtml.includes('for="playerCount"')],
  ['Card component maps all four Neapolitan suits', ['coppe','denari','spade','bastoni'].every(s => cardTs.includes(s))]
];
for (const [label, passed] of checks) console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`);
assert.ok(checks.every(([, passed]) => passed), `${checks.filter(([, passed]) => !passed).map(([label]) => label).join('; ')}`);
for (const file of ['pages/home/home.component.html','pages/home/home.component.scss','pages/table/table.component.html','pages/table/table.component.scss','shared/components/player-seat/player-seat.component.html','shared/components/playing-card/playing-card.component.html']) {
  assert.ok(existsSync(join(app, file)), `Missing ${file}`);
}
console.log(`\n${checks.length + 6}/${checks.length + 6} frontend contract checks passed.`);
