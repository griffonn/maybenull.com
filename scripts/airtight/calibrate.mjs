// What is a module worth? Lets the network play itself, offers it random modules for free along
// the way, and asks it how much better each would make the station in its best spot.
// Prints what every property adds (for WORTH in src/airtight/modules.js), and how even the
// modules are that the game itself designs.
//   node scripts/airtight/calibrate.mjs <mind.json> [games]
import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { TYPE_IDS } from '../../src/airtight/data.js';
import * as E from '../../src/airtight/engine.js';
import * as M from '../../src/airtight/modules.js';
import { thinkMove } from '../../src/airtight/bot.js';
import { FEATURES, features, shown } from '../../src/airtight/features.js';
import { load } from './judge.mjs';

const [mind, games = 160] = process.argv.slice(2);
const rng = (s) => () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

if (process.env.SHARD) {
  const [me, of] = process.env.SHARD.split('/').map(Number);
  const judge = load(mind);
  const rate = (v, seat, list) => {
    const x = new Float32Array(list.length * FEATURES);
    list.forEach((to, i) => features(v, seat, to, x.subarray(i * FEATURES, (i + 1) * FEATURES)));
    const y = judge(x, list.length);
    return list.map((to, i) => shown(v, seat, to) + y[i]);
  };
  const rows = [];
  for (let g = me; g < Number(games); g += of) {
    const random = rng(g + 77);
    const bags = M.emptyBags();
    let s = E.newGame({ seats: Array.from({ length: 2 + (g % 3) }, (_, i) => ({ name: `${i}`, bot: true })), seed: 40_000_000 + g });
    while (s.phase !== 'end') {
      const seat = s.players.findIndex((_, i) => E.mustAct(s, i));
      const v = E.view(s, seat);
      if (s.phase === 'build' && !s.did.any) {
        const still = { ...E.preview(v, seat, { type: 'rest' }), coins: v.players[seat].coins };
        const [none, rich] = rate(v, seat, [still, { ...still, coins: still.coins + 3 }]);
        // One with random points, to learn from, and one as the game would make it, to check.
        for (const fair of [false, true]) {
          const id = M.design(random, bags, 0, fair ? {} : { value: Math.floor(random() * 9) });
          const p = M.piece(id);
          const w = { ...v, market: [{ id, dust: 0, tags: v.players.map(() => 0) }] }; // for free
          const spots = E.placements(v.players[seat].rooms, id);
          const gain = spots.length ? Math.max(...rate(w, seat, spots.map((q) => E.preview(w, seat, { type: 'build', slot: 0, ...q })))) - none : 0;
          rows.push({ fair, round: s.round, type: p.type, hatches: p.hatches.length, size: p.cells.length, n: p.effect?.n ?? 0, value: p.value, gain, coin: (rich - none) / 3 });
        }
      }
      s = E.apply(s, seat, await thinkMove(v, seat, judge, { random }));
    }
  }
  process.send(rows);
} else {
  const n = availableParallelism();
  const rows = (await Promise.all(Array.from({ length: n }, (_, i) => new Promise((resolve, reject) => {
    const child = fork(process.argv[1], process.argv.slice(2), { env: { ...process.env, SHARD: `${i}/${n}` } });
    let got;
    child.on('message', (m) => { got = m; });
    child.on('exit', (code) => (code || !got ? reject(new Error('a shard failed')) : resolve(got)));
  })))).flat();
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const sd = (a) => Math.sqrt(mean(a.map((x) => (x - mean(a)) ** 2)));

  // Least squares: gain = what each property adds.
  const learn = rows.filter((r) => !r.fair);
  const names = [...TYPE_IDS, 'hatches 1', 'hatches 3', 'hatches 4', 'size - 4', 'like n', 'like n × (size - 4)', 'dislike n', 'points', 'round - 5'];
  const x = learn.map((r) => [...TYPE_IDS.map((t) => +(t === r.type)), +(r.hatches === 1), +(r.hatches === 3), +(r.hatches === 4), r.size - 4, Math.max(0, r.n), Math.max(0, r.n) * (r.size - 4), Math.min(0, r.n), r.value - 4, r.round - 5]);
  const k = names.length;
  const m = Array.from({ length: k }, (_, i) => [...Array.from({ length: k }, (_, j) => x.reduce((a, row) => a + row[i] * row[j], 0)), x.reduce((a, row, q) => a + row[i] * learn[q].gain, 0)]);
  for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) if (j !== i) { const f = m[j][i] / m[i][i]; for (let q = i; q <= k; q++) m[j][q] -= f * m[i][q]; }
  const b = m.map((row, i) => row[k] / row[i]);
  console.log(`${learn.length} random modules offered. A coin is worth ${mean(rows.map((r) => r.coin)).toFixed(2)} points (round 1: ${mean(rows.filter((r) => r.round === 1).map((r) => r.coin)).toFixed(2)}, last: ${mean(rows.filter((r) => r.round === 9).map((r) => r.coin)).toFixed(2)}).`);
  console.log(names.map((s, i) => `  ${s}: ${b[i].toFixed(2)}`).join('\n'));
  console.log(`  what is left unexplained: ±${sd(learn.map((r, q) => r.gain - x[q].reduce((a, v, i) => a + v * b[i], 0))).toFixed(2)}`);

  const fair = rows.filter((r) => r.fair);
  const net = (r) => r.gain;
  console.log(`As designed: worth ${mean(fair.map(net)).toFixed(2)} points, with ${mean(fair.map((r) => r.value)).toFixed(2)} printed, ±${sd(fair.map(net)).toFixed(2)} from fit and luck. By property (0 is fair):`);
  const all = mean(fair.map(net));
  for (const what of ['type', 'hatches', 'size', 'n', 'round']) {
    const groups = [...new Set(fair.map((r) => r[what]))].sort();
    console.log(`  ${what}: ${groups.map((g) => { const a = fair.filter((r) => r[what] === g).map(net); return `${g} ${(mean(a) - all).toFixed(2)} (±${((1.96 * sd(a)) / Math.sqrt(a.length)).toFixed(2)})`; }).join(', ')}`);
  }
}
