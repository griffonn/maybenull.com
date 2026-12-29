// Is every module of Airtight Classic worth its price? Lets the network play itself, offers it random modules of the set for
// free along the way, and asks it how much better each would make the station in its best spot. Also counts
// how often the ones for sale get bought, and how the players who bought them did.
// A module's price is taken off at what the same run finds a coin is worth: the network is also asked about 3 coins more.
//   node scripts/airtight/calibrate-classic.mjs <mind.json> [games] [out.json]
import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { writeFileSync } from 'node:fs';
import * as E from '../../src/airtight/engine.js';
import * as M from '../../src/airtight/modules.js';
import { thinkMove } from '../../src/airtight/bot.js';
import { FEATURES, features, shown } from '../../src/airtight/features.js';
import { load } from './judge.mjs';

const [mind, games = 160, out] = process.argv.slice(2);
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
    const bought = [];
    const offered = new Set();
    let s = E.newGame({ seats: Array.from({ length: 2 + (g % 3) }, (_, i) => ({ name: `${i}`, bot: true })), seed: 40_000_000 + Number(process.env.SEED ?? 0) * 1_000_000 + g, mode: 'classic' });
    while (s.phase !== 'end') {
      const seat = s.players.findIndex((_, i) => E.mustAct(s, i));
      const v = E.view(s, seat);
      if (s.phase === 'build' && !s.did.any) {
        const still = { ...E.preview(v, seat, { type: 'rest' }), coins: v.players[seat].coins };
        const [none, rich] = rate(v, seat, [still, { ...still, coins: still.coins + 3 }]);
        const { id } = M.CLASSIC[Math.floor(random() * M.CLASSIC.length)];
        const p = M.piece(id);
        const w = { ...v, market: [{ id, dust: p.cost, tags: v.players.map(() => 0) }] };
        const spots = E.placements(v.players[seat].rooms, id);
        const gain = spots.length ? Math.max(...rate(w, seat, spots.map((q) => E.preview(w, seat, { type: 'build', slot: 0, ...q })))) - none : 0;
        rows.push({ id, round: s.round, gain, coin: (rich - none) / 3 });
      }
      if (s.phase === 'build') s.market.forEach((m) => offered.add(m.id));
      const a = await thinkMove(v, seat, judge, { random });
      if (a.type === 'build') bought.push([s.market[a.slot].id, seat]);
      s = E.apply(s, seat, a);
    }
    const mean = s.final.reduce((a, f) => a + f.total, 0) / s.final.length;
    for (const [id, seat] of bought) rows.push({ id, bought: true, over: s.final[seat].total - mean });
    for (const id of offered) rows.push({ id, offered: true });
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

  const asked = rows.filter((r) => 'gain' in r);
  const coin = mean(asked.map((r) => r.coin)); // what a coin is worth in points
  const net = (r) => r.gain - coin * M.piece(r.id).cost;
  const all = mean(asked.map(net));
  console.log(`${asked.length} offers. A coin is worth ${coin.toFixed(2)} points (round 1: ${mean(asked.filter((r) => r.round === 1).map((r) => r.coin)).toFixed(2)}). An average module is worth ${all.toFixed(2)} more than its price, ±${sd(asked.map(net)).toFixed(2)} from fit and luck.`);
  const of = (id) => {
    const a = asked.filter((r) => r.id === id).map(net);
    const b = rows.filter((r) => r.id === id && r.bought);
    return { id, off: mean(a) - all, pm: (1.96 * sd(a)) / Math.sqrt(a.length), sold: b.length / rows.filter((r) => r.id === id && r.offered).length, over: mean(b.map((r) => r.over)) };
  };
  const table = M.CLASSIC.map(({ id }) => of(id)).sort((a, b) => b.off - a.off);
  console.log('module, points above average (0 is fair), how often it was bought when for sale, how its buyers finished against the table:');
  for (const t of table) console.log(`  ${t.id.padEnd(28)} ${t.off.toFixed(2).padStart(5)} (±${t.pm.toFixed(2)})  ${(t.sold * 100).toFixed(0).padStart(3)}%  ${t.over.toFixed(1).padStart(5)}`);
  const groups = { type: (p) => p.type, shape: (p) => p.shape, hatches: (p) => p.hatches.length, price: (p) => p.cost, effect: (p) => (p.effect ? `${p.effect.reach} ${p.effect.n}` : 'plain') };
  for (const [name, f] of Object.entries(groups)) {
    const keys = [...new Set(M.CLASSIC.map(f))].sort();
    console.log(`  ${name}: ${keys.map((k) => { const a = asked.filter((r) => f(M.piece(r.id)) === k).map(net); return `${k} ${(mean(a) - all).toFixed(2)} (±${((1.96 * sd(a)) / Math.sqrt(a.length)).toFixed(2)})`; }).join(', ')}`);
  }
  if (out) writeFileSync(out, JSON.stringify(table));
}
