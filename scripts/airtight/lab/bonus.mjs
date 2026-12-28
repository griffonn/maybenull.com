// Extra victory points by building order in round one, to even out the seats.
//   node scripts/airtight/lab/bonus.mjs <games per table size> [records.json] [base]
// The points are added after the last move and the network only tries to raise its own score,
// so they cannot change how it plays: one set of games without extras scores every setup.
// If records.json exists it is read instead of playing again.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { run } from './play.mjs';

const [games = '500', file, base = '40000000'] = process.argv.slice(2);
const none = { extra: { 2: [0, 0], 3: [0, 0, 0], 4: [0, 0, 0, 0] } };
let records = file && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
if (!records) {
  records = [];
  for (const n of [2, 3, 4]) {
    records.push(...await run(none, { games: Number(games), base: Number(base) + n * 100_000, sizes: [n] }));
    if (file) writeFileSync(file, JSON.stringify(records));
  }
}

/** Win shares by building order. As in the game, a tie on points goes to the richer. */
function rates(list, bonus) {
  const n = bonus.length;
  const wins = Array(n).fill(0);
  for (const r of list) {
    const rank = r.final.map((f, i) => (f + bonus[(i - r.first + n) % n]) * 1000 + r.left[i]);
    const best = Math.max(...rank);
    const winners = rank.flatMap((v, i) => (v === best ? [i] : []));
    for (const i of winners) wins[(i - r.first + n) % n] += 1 / winners.length;
  }
  return wins.map((w) => w / list.length);
}
const gap = (p) => Math.max(...p) - Math.min(...p);
const line = (list, b) => {
  const p = rates(list, b);
  return `  +${b.join(' / +').padEnd(16)} wins ${p.map((x) => (100 * x).toFixed(1)).join(' / ')}   gap ${(100 * gap(p)).toFixed(1)}`;
};
/** Every setup of whole points from 0 to `most` in which somebody gets none. */
const setups = (n, most) => Array.from({ length: (most + 1) ** n }, (_, k) => Array.from({ length: n }, (_, i) => Math.floor(k / (most + 1) ** i) % (most + 1))).filter((b) => Math.min(...b) === 0);

for (const n of [2, 3, 4]) {
  const list = records.filter((r) => r.players.length === n);
  if (!list.length) continue;
  console.log(`${n} players, ${list.length} games (fair ${(100 / n).toFixed(1)}%, error about ±${(196 * Math.sqrt((n - 1) / n ** 2 / list.length)).toFixed(1)})`);
  console.log(' none');
  console.log(line(list, Array(n).fill(0)));
  console.log(' one more per place');
  console.log(line(list, Array.from({ length: n }, (_, i) => i)));
  console.log(' smallest gaps');
  setups(n, 6).map((b) => [gap(rates(list, b)), b.reduce((a, x) => a + x, 0), b]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 4).forEach(([, , b]) => console.log(line(list, b)));
}
