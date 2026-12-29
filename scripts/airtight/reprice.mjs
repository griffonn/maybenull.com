// Moves the points of every module of Airtight Classic against what calibrate-classic.mjs measured, and writes set.js.
// The price column of set.js is no longer used by the game.
//
//   node scripts/airtight/reprice.mjs <calibration.json> [how much of the error to remove, 0.7] [points to add to all, 0]
import { readFileSync, writeFileSync } from 'node:fs';
import { CLASSIC } from '../../src/airtight/modules.js';

const [file, share = 0.7, level = 0] = process.argv.slice(2);
const off = new Map(JSON.parse(readFileSync(file, 'utf8')).map((t) => [t.id, t.off]));
const path = new URL('../../src/airtight/set.js', import.meta.url);
let text = readFileSync(path, 'utf8');
let moved = 0;
const stuck = [];
for (const p of CLASSIC) {
  const want = Math.round(p.value - off.get(p.id) * Number(share) + Number(level));
  const value = Math.max(1, Math.min(10, want));
  if (value !== want) stuck.push(`${p.id} wants ${want}`);
  if (value === p.value) continue;
  moved++;
  const name = p.name.includes("'") ? `"${p.name}"` : `'${p.name}'`;
  const at = new RegExp(`(\\[${name}, '\\w+', '\\w+', \\d+, )\\d+,`);
  if (!at.test(text)) throw new Error(`No row for ${p.name}`);
  text = text.replace(at, `$1${value},`);
}
writeFileSync(path, text);
console.log(`${moved} modules repriced.${stuck.length ? ` Out of range: ${stuck.join(', ')}.` : ''}`);
