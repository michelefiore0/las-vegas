import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const root = new URL('../src/app/', import.meta.url).pathname;
const required = [
  'pages/home/home.component.html', 'pages/home/home.component.scss',
  'pages/table/table.component.html', 'pages/table/table.component.scss',
  'shared/components/playing-card/playing-card.component.ts',
  'shared/components/player-seat/player-seat.component.ts',
  'shared/components/player-seat/player-seat.component.html',
  'shared/components/player-seat/player-seat.component.scss'
];
const missing = required.filter(file => !existsSync(join(root, file)));
if (missing.length) throw new Error(`Missing frontend resources: ${missing.join(', ')}`);
const table = readFileSync(join(root, 'pages/table/table.component.html'), 'utf8');
const globalStyles = readFileSync(join(root, '../global.scss'), 'utf8');
const checks = [
  ['Player-seat atom is used', table.includes('<lv-player-seat')],
  ['Playing-card atom is used', table.includes('<lv-playing-card')],
  ['Card count is displayed for each opponent', readFileSync(join(root, 'shared/components/player-seat/player-seat.component.html'), 'utf8').includes('player().cards_count')],
  ['Responsive breakpoints are present', (readFileSync(join(root, 'pages/table/table.component.scss'), 'utf8').match(/@media/g) ?? []).length >= 5],
  ['Design tokens are centralized', globalStyles.includes('--lv-accent') && globalStyles.includes('--lv-page')],
  ['Page template is external', readFileSync(join(root, 'pages/table/table.component.ts'), 'utf8').includes("templateUrl: './table.component.html'")],
  ['Page stylesheet is external', readFileSync(join(root, 'pages/table/table.component.ts'), 'utf8').includes("styleUrl: './table.component.scss'")]
];
for (const [label, passed] of checks) console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`);
if (checks.some(([, passed]) => !passed)) process.exit(1);
console.log(`PASS ${required.length} required resource files`);
