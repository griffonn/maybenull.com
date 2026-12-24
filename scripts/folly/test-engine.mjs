// Rules and bot tests for /folly/. Run: node scripts/folly/test-engine.mjs [games]
// The games are split over the CPU cores. With a number of games it also prints balance figures.
import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import assert from 'node:assert/strict';
import { LOT, MOOD_IDS, ROOM, ROOMS } from '../../src/folly/data.js';
import * as E from '../../src/folly/engine.js';
import { botMove, moves } from '../../src/folly/bot.js';
import { FEATURES, features } from '../../src/folly/features.js';

// ---------- the pieces ----------
for (const r of Object.values(ROOM)) {
  const has = (x, y) => r.cells.some((c) => c[0] === x && c[1] === y);
  assert(r.doors.length, r.id);
  for (const [x, y, d] of r.doors) {
    assert(has(x, y), `${r.id}: door ${x}${y} is on no cell`);
    assert(!has(x + [0, 1, 0, -1][d], y + [-1, 0, 1, 0][d]), `${r.id}: door ${x}${y}${'NESW'[d]} is inside the room`);
  }
}
for (const m of MOOD_IDS) assert.equal(ROOMS.filter((r) => r.mood === m).length, 7, m);
assert.equal(new Set(ROOMS.map((r) => r.id)).size, ROOMS.length);
assert.deepEqual(E.orient('letters', 1).cells.map(String).sort(), ['0,0', '1,0']);
assert.deepEqual(E.orient('letters', 1).doors.map(String).sort(), ['0,0,3', '1,0,1']);
assert.equal(E.turns('landing').length, 1);

// ---------- placing, doors, settling ----------
const hall = { id: 'gate', x: 5, y: 5, r: 0, f: 0 }; // doors: 5,5 W; 6,5 N; 6,6 E; 5,6 S
assert.equal(E.problem([hall], {}, { id: 'pepper', x: 7, y: 6, r: 0, f: 0 }), null);
assert.match(E.problem([hall], {}, { id: 'pepper', x: 7, y: 5, r: 0, f: 0 }), /doors has to meet/);
assert.match(E.problem([hall], {}, { id: 'pepper', x: 6, y: 6, r: 0, f: 0 }), /already a room/);
assert.match(E.problem([hall], {}, { id: 'pepper', x: 11, y: 6, r: 0, f: 0 }), /off the lot/);
assert.match(E.problem([hall], { [E.key(8, 6)]: 'oak' }, { id: 'pepper', x: 7, y: 6, r: 0, f: 0 }), /oak/);
{
  const rooms = [hall, { id: 'pepper', x: 7, y: 6, r: 0, f: 0 }, { id: 'letters', x: 9, y: 6, r: 1, f: 0 }];
  const info = E.readHouse(rooms);
  assert(info[1].settled && !info[2].settled);
  assert.equal(info[1].points, 2 - 1); // Pepper Pantry, minus 1 for the Quiet room touching it
  assert.deepEqual(info[1].linked, [0, 2]);
  assert.deepEqual(E.distances(info), [0, 1, 2]);
}
{
  // A room against a doorway bricks it up.
  const info = E.readHouse([hall, { id: 'cactus', x: 7, y: 6, r: 0, f: 0 }]);
  assert.equal(info[0].doors.filter((d) => d.state === 'brick').length, 1);
  assert.equal(info[0].points, -1);
}

// ---------- tags and money ----------
{
  let s = E.newGame({ seats: [{ name: 'a' }, { name: 'b' }], seed: 7 });
  assert.throws(() => E.apply(s, 0, { type: 'tag', slots: [0, 1, 2] }), /not the time/);
  s = E.apply(s, 1, { type: 'greet', id: s.players[1].visitors[0] });
  assert.throws(() => E.apply(s, 1, { type: 'greet', id: s.players[1].visitors[0] }), /already met/);
  s = E.apply(s, 0, { type: 'greet', id: s.players[0].visitors[2] });
  assert.equal(s.round, 1);
  assert.equal(s.market.length, 5);
  assert.throws(() => E.apply(s, 0, { type: 'tag', slots: [0, 0, 1] }), /three different/);
  s = E.apply(s, 0, { type: 'tag', slots: [0, 1, 2] });
  assert.equal(s.phase, 'tag');
  assert.deepEqual(E.view(s, 1).players[0].tags, []); // others see that you are done, not where
  assert.deepEqual(E.view(s, 1).players[0].visitors, [null, null]);
  assert(!('goals' in E.view(s, 1)) && !('rng' in E.view(s, 1)));
  s = E.apply(s, 1, { type: 'tag', slots: [0, 3, 4] });
  assert.equal(s.phase, 'build');
  const base = ROOM[s.market[0].id].cost;
  assert.equal(E.price(s, 0, 0).total, base + 8); // everyone pays every tag
  s.players[0].coins = s.players[1].coins = 20;
  const me = s.turn;
  const spot = E.placements(s.players[me].rooms, {}, s.market[0].id)[0];
  const n = E.apply(s, me, { type: 'build', slot: 0, ...spot });
  assert.equal(n.players[1 - me].coins, s.players[1 - me].coins + 4);
  assert.equal(n.players[me].coins, s.players[me].coins - base - 8);
  assert.throws(() => E.apply(n, me, { type: 'rest' }), /One plan or rest/);
  assert.throws(() => E.apply(n, 1 - me, { type: 'rest' }), /not your turn/);
  assert.throws(() => E.apply(s, me, { type: 'build', slot: 0, x: 0.5, y: 0, r: 0, f: 0 }), /not a place/);
}

// ---------- whole games between bots ----------
const games = Number(process.argv[2] ?? 40);
const shard = process.env.SHARD ? process.env.SHARD.split('/').map(Number) : null;
const fresh = () => ({ total: [], margin: [], rooms: [], rests: 0, builds: 0, settled: [], coins: [], slow: 0, mood: {}, roomUse: {}, won: {}, visitors: {} });
/** Adds up what the shards report. */
const merge = (a, b) => {
  if (typeof b === 'number') return (a ?? 0) + b;
  if (Array.isArray(b)) return [...(a ?? []), ...b];
  const out = { ...a };
  for (const k in b) out[k] = k === 'slow' ? Math.max(out[k] ?? 0, b[k]) : merge(out[k], b[k]);
  return out;
};
if (!shard) {
  const n = availableParallelism();
  const parts = await Promise.all(Array.from({ length: n }, (_, i) => new Promise((resolve, reject) => {
    let got;
    const child = fork(process.argv[1], [String(games)], { env: { ...process.env, SHARD: `${i}/${n}` } });
    child.on('message', (m) => { got = m; });
    child.on('exit', (code) => (code || !got ? reject(new Error('a game failed, see above')) : resolve(got)));
  })));
  report(parts.reduce(merge, fresh()));
  process.exit(0);
}
const stat = fresh();
const { mood, roomUse, won, visitors } = stat;
for (let g = shard[0]; g < games; g += shard[1]) {
  const n = 2 + (g % 3);
  let seed = g * 7919;
  const random = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff);
  let s = E.newGame({ seats: Array.from({ length: n }, (_, i) => ({ name: `bot ${i}`, bot: true })), seed: g, length: g % 5 ? 'full' : 'short',
    modules: { weather: g % 2 === 0, ghosts: g % 3 === 0, ground: g % 4 < 2 } });
  let steps = 0;
  while (s.phase !== 'end') {
    assert(++steps < 500, 'the game never ends');
    const seat = s.players.findIndex((_, i) => E.mustAct(s, i));
    const t = performance.now();
    const a = botMove(E.view(s, seat), seat, random);
    stat.slow = Math.max(stat.slow, performance.now() - t);
    if (a.type === 'rest') stat.rests++;
    if (a.type === 'build') stat.builds++;
    if (s.phase !== 'tag') {
      // preview() has to agree with apply(), for the move played and for a random one.
      const v = E.view(s, seat);
      const list = moves(v, seat);
      for (const m of [a, list[Math.floor(random() * list.length)]]) {
        const to = E.preview(v, seat, m);
        const { players: { [seat]: p } } = E.apply(s, seat, m);
        assert.deepEqual([to.coins, to.vouchers, to.free, to.settling, to.spree, to.rooms.length], [p.coins, p.vouchers, p.free, p.settling, p.spree, p.rooms.length].map((x, i) => (m.type === 'greet' && s.players.every((q, k) => k === seat || q.visitors.length === 2) && i < 3 ? to[['coins', 'vouchers', 'free'][i]] : m.type === 'end' && i < 3 ? to[['coins', 'vouchers', 'free'][i]] : x)));
        const out = new Float32Array(FEATURES);
        assert.equal(features(v, seat, to, out), FEATURES);
        assert(out.every(Number.isFinite));
      }
    }
    s = E.apply(s, seat, a);
    for (const p of s.players) {
      assert(p.coins >= 0);
      const cells = p.rooms.flatMap((r) => E.orient(r.id, r.r, r.f).cells.map(([x, y]) => [p.rooms.indexOf(r), x + r.x, y + r.y]));
      assert.equal(new Set(cells.map((c) => c[1] + ',' + c[2])).size, cells.length, 'rooms overlap');
      assert(cells.every((c) => c[1] >= 0 && c[2] >= 0 && c[1] < LOT && c[2] < LOT && !['oak', 'boulder'].includes(s.ground[E.key(c[1], c[2])])));
      assert(!E.distances(E.readHouse(p.rooms)).includes(-1), 'a room is cut off');
    }
  }
  const totals = s.final.map((f) => f.total).sort((a, b) => b - a);
  assert.equal(s.final[s.winner].total, totals[0]);
  if (g % 5 === 0) continue;
  stat.total.push(...totals); stat.margin.push(totals[0] - totals[1]);
  s.commissions.forEach((c) => { const w = (won[c.id] ??= { yes: 0, of: 0 }); w.of++; if (c.by.length) w.yes++; });
  s.players.forEach((p) => {
    const info = E.readHouse(p.rooms, s.ground, s.modules);
    stat.rooms.push(p.rooms.length); stat.settled.push(info.filter((r) => r.settled).length); stat.coins.push(p.coins);
    p.visitors.forEach((v) => (visitors[v] ??= []).push(E.visitorPoints(v, p, info)));
    p.rooms.forEach((r, i) => { const m = ROOM[r.id].mood; (mood[m] ??= []).push(info[i].points); roomUse[r.id] = (roomUse[r.id] ?? 0) + 1; });
  });
}
process.send(stat);

function report({ mood, roomUse, won, visitors, ...stat }) {
  const avg = (a) => (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1);
  console.log(`${games} games ok. score ${avg(stat.total)} (${Math.min(...stat.total)}–${Math.max(...stat.total)}), margin ${avg(stat.margin)}, rooms ${avg(stat.rooms)}, settled ${avg(stat.settled)}, coins left ${avg(stat.coins)}, rests ${((100 * stat.rests) / (stat.rests + stat.builds)).toFixed(0)}%, slowest bot move ${stat.slow.toFixed(0)} ms`);
  if (!process.argv[2]) return;
  const table = (o, f) => Object.entries(o).map(([k, v]) => `${k} ${f(v)}`).join(', ');
  console.log('points per room:', table(mood, (v) => `${avg(v)} ×${v.length}`));
  console.log('commissions won:', table(won, (w) => `${w.yes}/${w.of}`));
  console.log('visitors:', table(visitors, avg));
  console.log('rarely built:', ROOMS.map((r) => [r.id, roomUse[r.id] ?? 0]).sort((a, b) => a[1] - b[1]).slice(0, 8).join(' '));
}
