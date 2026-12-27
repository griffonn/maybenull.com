// Is one set of Airtight Classic rooms better than another? QUALITY.md says what is measured and when a change counts.
//
//   node scripts/airtight/quality.mjs run <mind.json> <out.json> [games]      measures the set in src/airtight
//   node scripts/airtight/quality.mjs compare <before.json> <after.json> [calibration-before.json calibration-after.json]
//
// SEED=n deals other games. Two sets are compared on the same seeds, each with a network trained on it.
import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { readFileSync, writeFileSync } from 'node:fs';
import * as E from '../../src/airtight/engine.js';
import * as M from '../../src/airtight/modules.js';
import { moves, thinkMove } from '../../src/airtight/bot.js';
import { FEATURES, features, shown } from '../../src/airtight/features.js';
import { load } from './judge.mjs';

const [cmd, ...args] = process.argv.slice(2);
const CLOSE = 1.5; // points: options this near the best one are real options
const rng = (seed) => {
  let s = seed | 0;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
};

/** How many pairs of pieces share two hatches or more. */
function docks(rooms) {
  const info = E.readStation(rooms);
  const at = new Map();
  rooms.forEach((p, i) => E.orient(p.id, p.r, p.f).cells.forEach(([x, y]) => at.set(`${p.x + x},${p.y + y}`, i)));
  const links = new Map();
  info.forEach((r, i) => r.hatches.forEach((h) => {
    if (h.state !== 'link') return;
    const [dx, dy] = [[0, -1], [1, 0], [0, 1], [-1, 0]][h.d];
    const j = at.get(`${h.x + dx},${h.y + dy}`);
    if (i < j) links.set(`${i},${j}`, (links.get(`${i},${j}`) ?? 0) + 1);
  }));
  return [...links.values()].filter((n) => n > 1).length;
}
/** The restricted player: it may do anything but dock. */
const noDocking = (state, seat, m) => (m.type !== 'build' && m.type !== 'tube') || docks(E.preview(state, seat, m).rooms) === docks(state.players[seat].rooms);

/** The different things this seat could do now (each module for sale, or scavenging) that are close to the best. */
function choices(v, seat, judge) {
  const list = moves(v, seat).filter((m) => m.type === 'build' || m.type === 'rest');
  const to = list.map((m) => E.preview(v, seat, m));
  const x = new Float32Array(list.length * FEATURES);
  to.forEach((t, i) => features(v, seat, t, x.subarray(i * FEATURES, (i + 1) * FEATURES)));
  const y = judge(x, list.length);
  const best = new Map();
  list.forEach((m, i) => { const k = m.slot ?? 'rest'; const s = shown(v, seat, to[i]) + y[i] - 0.15 * to[i].paid; if (!(best.get(k) >= s)) best.set(k, s); });
  const top = Math.max(...best.values());
  return [...best.values()].filter((s) => s > top - CLOSE).length;
}

/** One game. players[seat]: options for thinkMove. */
async function play(seed, players, judge, note) {
  const random = rng(seed * 31 + 7);
  let s = E.newGame({ seats: players.map((_, i) => ({ name: `${i}`, bot: true })), seed, mode: 'classic' });
  let leader = -1;
  while (s.phase !== 'end') {
    const seat = s.players.findIndex((_, i) => E.mustAct(s, i));
    const v = E.view(s, seat);
    if (s.phase === 'build' && s.did.acts && !s.did.any) note?.choice(choices(v, seat, judge));
    const a = await thinkMove(v, seat, judge, { random, ...players[seat] });
    if (s.phase === 'build') s.market.forEach((m) => note?.offered(m.id));
    if (a.type === 'build') note?.bought(s.market[a.slot].id);
    const { round } = s;
    s = E.apply(s, seat, a);
    if (round === 5 && s.round === 6) { const now = s.players.map((_, i) => E.score(s, i).total); leader = now.indexOf(Math.max(...now)); }
  }
  return { s, leader };
}

if (cmd === 'run') {
  const [mind, out, games = 1500] = args;
  const N = Number(games);
  const SEED = 70_000_000 + Number(process.env.SEED ?? 0) * 1_000_003;
  if (process.env.SHARD) {
    const [me, of] = process.env.SHARD.split('/').map(Number);
    const judge = load(mind);
    const rows = [];
    for (let g = me; g < N; g += of) {
      // The network against itself at tables of 2, 3 and 4.
      const n = 2 + (g % 3);
      const row = { choice: [], bought: [], offered: new Set() };
      const { s, leader } = await play(SEED + g, Array(n).fill({}), judge, { choice: (c) => row.choice.push(c), offered: (id) => row.offered.add(id), bought: (id) => row.bought.push(id) });
      const totals = s.final.map((f) => f.total).sort((a, b) => b - a);
      row.comeback = s.winners.includes(leader) ? 1 - 1 / s.winners.length : 1;
      row.margin = totals[0] - totals[1];
      row.order = s.winners.map((i) => ({ n, at: (i - (s.first - (s.rounds - 1)) % n + n * 2) % n, share: 1 / s.winners.length }));
      row.docks = s.players.reduce((a, p) => a + docks(p.rooms), 0) / n;
      row.offered = [...row.offered];
      // Two more games for two: against a player that overlooks most moves, and against one that may not dock.
      // Each deal is played from both seats.
      for (const [key, other] of [['depth', { sees: 0.2 }], ['combo', { allow: noDocking }]]) {
        const seat = g % 2;
        const r = await play(SEED + 500_000 + (g >> 1), seat ? [other, {}] : [{}, other], judge);
        row[key] = r.s.winners.includes(seat) ? 1 / r.s.winners.length : 0;
      }
      rows.push(row);
    }
    process.send(rows);
  } else {
    const k = availableParallelism();
    const rows = (await Promise.all(Array.from({ length: k }, (_, i) => new Promise((resolve, reject) => {
      const child = fork(process.argv[1], process.argv.slice(2), { env: { ...process.env, SHARD: `${i}/${k}` } });
      let got;
      child.on('message', (m) => { got = m; });
      child.on('exit', (code) => (code || !got ? reject(new Error('a shard failed')) : resolve(got)));
    })))).flat();
    writeFileSync(out, JSON.stringify({ size: M.CLASSIC.length, rows }));
    print(summary({ size: M.CLASSIC.length, rows }));
  }
} else if (cmd === 'compare') {
  const [a, b, ca, cb] = args.map((f) => JSON.parse(readFileSync(f, 'utf8')));
  compare(a, b, ca, cb);
} else console.log('run <mind.json> <out.json> [games] | compare <before.json> <after.json> [cal-before.json cal-after.json]');

function mean(a) { return a.reduce((x, y) => x + y, 0) / a.length; }
/** How many rooms the purchases are spread over, as a share of the set. */
function variety(rows, size) {
  const n = new Map();
  for (const r of rows) for (const id of r.bought) n.set(id, (n.get(id) ?? 0) + 1);
  const all = [...n.values()].reduce((x, y) => x + y, 0);
  return Math.exp(-[...n.values()].reduce((h, c) => h + (c / all) * Math.log(c / all), 0)) / size;
}
function axes({ rows, size }) {
  return {
    choice: mean(rows.flatMap((r) => r.choice)),
    depth: mean(rows.map((r) => r.depth)),
    drama: mean(rows.map((r) => r.comeback)),
    variety: variety(rows, size),
    combo: mean(rows.map((r) => r.combo)),
  };
}
/** Each axis with its 95% interval, from 400 resamples of whole games. */
function summary(run) {
  const random = rng(1);
  const now = axes(run);
  const again = Array.from({ length: 400 }, () => axes({ size: run.size, rows: run.rows.map(() => run.rows[Math.floor(random() * run.rows.length)]) }));
  const out = Object.fromEntries(Object.entries(now).map(([k, v]) => { const a = again.map((x) => x[k]).sort((x, y) => x - y); return [k, { v, lo: a[10], hi: a[389], sd: Math.sqrt(mean(a.map((x) => (x - v) ** 2))) }]; }));
  const seat = {};
  for (const n of [2, 3, 4]) {
    const games = run.rows.filter((_, i) => i % 1 === 0).flatMap((r) => (r.order[0]?.n === n ? [r] : []));
    seat[n] = Array.from({ length: n }, (_, at) => games.reduce((a, r) => a + r.order.filter((o) => o.at === at).reduce((x, o) => x + o.share, 0), 0) / games.length);
  }
  return { out, seat, docks: mean(run.rows.map((r) => r.docks)), margin: mean(run.rows.map((r) => r.margin)), games: run.rows.length };
}
function print({ out, seat, docks: d, margin, games }) {
  console.log(`${games} deals`);
  for (const [k, { v, lo, hi }] of Object.entries(out)) console.log(`  ${k.padEnd(8)} ${v.toFixed(3)}  (${lo.toFixed(3)} to ${hi.toFixed(3)})`);
  console.log(`  docks per station ${d.toFixed(2)}, winning margin ${margin.toFixed(1)}`);
  console.log(`  wins by order in round one: ${Object.entries(seat).map(([n, s]) => `${n}p ${s.map((x) => (x * 100).toFixed(0)).join('/')}`).join('  ')}`);
}

/** Room fairness from calibrate-classic.mjs: how far rooms are from fair, with the noise of measuring taken out. */
function fairness(table) {
  const se = table.map((t) => t.pm / 1.96);
  return {
    spread: Math.sqrt(Math.max(0, mean(table.map((t) => t.off ** 2)) - mean(se.map((x) => x * x)))),
    worst: Math.max(...table.map((t) => Math.abs(t.off) - t.pm)),
    type: Math.max(...[...new Set(table.map((t) => t.id.split('.')[0]))].map((type) => Math.abs(mean(table.filter((t) => t.id.startsWith(`${type}.`)).map((t) => t.off))))),
    unsold: Math.min(...table.map((t) => t.sold)),
  };
}
function compare(before, after, ca, cb) {
  const [a, b] = [summary(before), summary(after)];
  // The least change that matters. Smaller than this is noise or nothing a player would feel.
  const MATTERS = { choice: 0.1, depth: 0.03, drama: 0.03, variety: 0.03, combo: 0.03 };
  let better = 0;
  let worse = 0;
  console.log('axis      before  after   change (95%)        verdict');
  for (const k of Object.keys(MATTERS)) {
    const d = b.out[k].v - a.out[k].v;
    const pm = 1.96 * Math.hypot(a.out[k].sd, b.out[k].sd);
    const verdict = d - pm > 0 && d >= MATTERS[k] ? 'BETTER' : d + pm < 0 && -d >= MATTERS[k] ? 'WORSE' : 'same';
    better += verdict === 'BETTER';
    worse += verdict === 'WORSE';
    console.log(`${k.padEnd(9)} ${a.out[k].v.toFixed(3)}   ${b.out[k].v.toFixed(3)}   ${d >= 0 ? '+' : ''}${d.toFixed(3)} (±${pm.toFixed(3)})     ${verdict}`);
  }
  console.log(`docks per station ${a.docks.toFixed(2)} → ${b.docks.toFixed(2)}, winning margin ${a.margin.toFixed(1)} → ${b.margin.toFixed(1)}`);
  let gates = true;
  if (ca && cb) {
    const [x, y] = [fairness(ca), fairness(cb)];
    const gate = (name, ok, text) => { gates &&= ok; console.log(`gate ${name.padEnd(12)} ${ok ? 'pass' : 'FAIL'}  ${text}`); };
    gate('room spread', y.spread <= Math.max(1, x.spread), `${x.spread.toFixed(2)} → ${y.spread.toFixed(2)} points (limit: 1, or no worse)`);
    gate('worst room', y.worst <= Math.max(2, x.worst), `${x.worst.toFixed(2)} → ${y.worst.toFixed(2)} points off beyond noise (limit: 2, or no worse)`);
    gate('types', y.type <= 0.75, `${x.type.toFixed(2)} → ${y.type.toFixed(2)} points (limit: 0.75)`);
    gate('dead rooms', y.unsold >= Math.min(0.1, x.unsold), `least bought ${(x.unsold * 100).toFixed(0)}% → ${(y.unsold * 100).toFixed(0)}% of games offered (limit: 10%)`);
  }
  const off = Math.max(...Object.values(b.seat).flatMap((s) => s.map((v) => Math.abs(v - 1 / s.length))));
  const was = Math.max(...Object.values(a.seat).flatMap((s) => s.map((v) => Math.abs(v - 1 / s.length))));
  gates &&= off <= Math.max(0.08, was);
  console.log(`gate seats        ${off <= Math.max(0.08, was) ? 'pass' : 'FAIL'}  furthest from fair ${(was * 100).toFixed(1)} → ${(off * 100).toFixed(1)} percent (limit: 8, or no worse)`);
  console.log(`\n${gates && !worse && better ? 'ACCEPT' : 'REJECT'}: ${better} axes better, ${worse} worse, gates ${gates ? 'passed' : 'failed'}.`);
}
