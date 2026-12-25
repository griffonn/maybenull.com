// Furnishes every room of Airtight Classic and a few thousand random ones, and checks that nothing stands in a wall, a
// hatch or something else, that you can walk between all hatches, and that no room is empty.
//
//   node scripts/airtight/test-rooms.mjs [random rooms]
import { existsSync } from 'node:fs';
import { faults, furnish } from '../../src/airtight/furnish.js';
import { CLASSIC, HUB, TUBES, design, emptyBags, piece } from '../../src/airtight/modules.js';
import { ROOMS } from '../../src/airtight/rooms.js';
import SPRITES from '../../src/airtight/sprites.js';

let seed = 5;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const bags = emptyBags();
const many = Number(process.argv[2] ?? 3000);
const start = performance.now();
let bad = 0;
const say = (text) => { if (++bad <= 20) console.log(text); };
const used = new Set(['port', 'sill', 'shut']);
let things = 0;
for (const def of [...CLASSIC, HUB, ...TUBES, ...Array.from({ length: many }, (_, i) => piece(design(rnd, bags, i)))]) {
  for (const f of faults(def)) say(`${def.id}: ${f}`);
  for (const t of furnish(def)) { used.add(t.name); things++; }
}
for (const type of Object.values(ROOMS)) for (const list of Object.values(type)) for (const word of list.split(/[ |]/).filter(Boolean)) {
  const name = word.replace(/^[_!]/, '');
  if (name !== '~' && !SPRITES[name]) say(`There is no ${name}`);
}
for (const [name, s] of Object.entries(SPRITES)) {
  if (name.startsWith('crew-')) { if (!existsSync(new URL(`../../public/airtight/sprites/${name}.webp`, import.meta.url))) say(`${name} has no picture`); continue; }
  if (!used.has(name)) say(`${name} is in no room`);
  s.at.forEach((_, h) => { if (!existsSync(new URL(`../../public/airtight/sprites/${name}-${h}.webp`, import.meta.url))) say(`${name}-${h} has no picture`); });
}
console.log(`${CLASSIC.length + many} rooms, ${(things / (CLASSIC.length + many)).toFixed(1)} things in each, ${((performance.now() - start) / (CLASSIC.length + many)).toFixed(1)} ms per room, ${bad} faults`);
process.exit(bad ? 1 : 0);
