import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const output = new URL('../dist/las-vegas/browser/', import.meta.url);
const bundles = (await readdir(output)).filter(name => /-[A-Za-z0-9]{8,}\.(js|css)$/.test(name)).sort();
if (!bundles.length) throw new Error('Production bundles missing from the offline shell.');
const cards = ['bastoni', 'coppe', 'denari', 'spade'].flatMap(suit =>
  Array.from({ length: 10 }, (_, rank) => `cards/${suit}-${rank + 1}.webp`));

const worker = new URL('sw.js', output);
const source = await readFile(worker, 'utf8');
const shell = await readFile(new URL('index.html', output));
const hash = createHash('sha256').update(source).update(shell).update(JSON.stringify(bundles));
for (const image of await Promise.all(cards.map(path => readFile(new URL(path, output))))) hash.update(image);
const version = hash.digest('hex').slice(0, 12);
await writeFile(worker, source
  .replace('const precache = [];', `const precache = ${JSON.stringify([...bundles, ...cards])};`)
  .replace("'v2'", JSON.stringify(version)));
