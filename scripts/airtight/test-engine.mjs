// Rules, fairness and bot tests for /airtight/. Run: node scripts/airtight/test-engine.mjs [games]
// The games are split over the CPU cores. With a number of games it also prints balance figures.
import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import assert from 'node:assert/strict';
import { ADJECTIVES, CONTRACTS, KINDS, TYPE_IDS, foes, friends } from '../../src/airtight/data.js';
import * as E from '../../src/airtight/engine.js';
import * as M from '../../src/airtight/modules.js';
import { botMove, moves, thinkMove } from '../../src/airtight/bot.js';
import { FEATURES, features } from '../../src/airtight/features.js';

const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// ---------- the pieces ----------
for (const t of TYPE_IDS) {
  assert.equal(KINDS[t].length, 6);
  for (const o of friends(t)) assert(friends(o).includes(t)); // it goes both ways
  for (const o of foes(t)) assert(foes(o).includes(t));
  assert.equal(new Set([t, ...friends(t), ...foes(t)]).size, 5);
}
{
  const random = rng(3);
  const bags = M.emptyBags();
  const seen = new Set();
  const tally = {};
  for (let i = 0; i < 4000; i++) {
    const id = M.design(random, bags, i);
    const p = M.piece(id);
    seen.add(p.form);
    tally[p.type] = (tally[p.type] ?? 0) + 1;
    const has = (x, y) => p.cells.some((c) => c[0] === x && c[1] === y);
    assert(p.cells.length >= 2 && p.cells.length <= 6 && p.hatches.length >= 1 && p.hatches.length <= 4, id);
    assert(p.value >= 0 && p.value <= 12 && p.cost >= 1 && p.cost <= 8, id);
    assert(ADJECTIVES.some((a) => p.name.startsWith(a)));
    const inFront = p.hatches.map(([x, y, d]) => `${x + DX[d]},${y + DY[d]}`);
    assert.equal(new Set(inFront).size, inFront.length, id);
    for (const [x, y, d] of p.hatches) assert(has(x, y) && !has(x + DX[d], y + DY[d]), id);
    if (p.effect) assert((p.effect.n > 0 ? friends : foes)(p.type).includes(p.effect.type), id);
  }
  assert(seen.size > 500, 'the modules are too much alike');
  assert(Object.values(tally).every((n) => n === 800), 'every type comes up equally often');
  for (const bad of ['garden', 'garden.9.1.xx.00W.1.1..0.1', 'shed.1.1.xx.00W.1.1..0.1', '<b>.1.1.xx.00W.1.1..0.1']) assert.throws(() => M.piece(bad), /no such module/);
}
// Airtight Classic: the fixed set.
{
  assert.equal(M.CLASSIC.length, 75);
  for (const what of ['id', 'name', 'line']) assert.equal(new Set(M.CLASSIC.map((p) => p[what])).size, 75, `two modules share a ${what}`);
  // Every type has the same mix, so none is favoured.
  const mix = (t) => {
    const own = M.CLASSIC.filter((p) => p.type === t);
    const list = (f) => own.map(f).sort().join();
    return [list((p) => p.shape), list((p) => p.hatches.length), list((p) => p.cost), list((p) => (p.effect ? `${p.effect.reach} ${p.effect.n}` : 'plain'))];
  };
  for (const t of TYPE_IDS) {
    assert.deepEqual(mix(t), mix(TYPE_IDS[0]), t);
    for (const [others, sign] of [[friends(t), 1], [foes(t), -1]]) {
      const count = others.map((o) => M.CLASSIC.filter((p) => p.type === t && p.effect?.type === o && Math.sign(p.effect.n) === sign).length);
      assert.equal(count[0], count[1], `${t} plays favourites`);
    }
  }
  for (const p of M.CLASSIC) {
    const has = (x, y) => p.cells.some((c) => c[0] === x && c[1] === y);
    if (p.round) for (const [x, y, d] of p.hatches) assert.deepEqual([x, y], [1 + DX[d], 1 + DY[d]], `${p.id}: a hatch off the middle`);
    assert(p.value >= 1 && p.value <= 10 && p.cost >= 1 && p.cost <= 8, p.id);
    const inFront = p.hatches.map(([x, y, d]) => `${x + DX[d]},${y + DY[d]}`);
    // Two hatches look at one cell only in the notch of a corner: whatever fills it meets both.
    assert(inFront.length > 0 && (p.shape.startsWith('L') || new Set(inFront).size === inFront.length), p.id);
    for (const [x, y, d] of p.hatches) assert(has(x, y) && !has(x + DX[d], y + DY[d]), p.id);
    if (p.effect?.type) assert((p.effect.n > 0 ? friends : foes)(p.type).includes(p.effect.type), p.id);
    assert.equal(new Set(M.CLASSIC.filter((q) => q.type === p.type && q.form === p.form && q.round === p.round)).size, 1, `${p.id} has a twin`);
  }
  const random = rng(3);
  const deck = M.newDeck((list) => list.map((v) => [random(), v]).sort((a, b) => a[0] - b[0]).map((q) => q[1]));
  assert.equal(new Set(deck).size, 75);
  for (let k = 0; k < 75; k += 5) assert.equal(new Set(deck.slice(k, k + 5).map((id) => M.piece(id).type)).size, 5);
  for (const bad of ['garden', 'garden.shed', '<b>', 'garden.0.99.xx.00W10E.3.3.quarters.2.1']) assert.throws(() => M.piece(bad), /no such module/);
}
assert.equal(E.turns('cross').length, 1);
assert.equal(E.turns('long').length, 4);

// ---------- placing, hatches, air ----------
const hub = { id: 'hub', x: 5, y: 5, r: 0, f: 0 }; // hatches: 5,5 W; 6,5 N; 6,6 E; 5,6 S
const [bay, bunks] = ['garden.0.0.xx.00W10N.3.5.quarters.2.1', 'quarters.0.0.xx.00W10E.3.1..0.2']; // both two cells; the garden likes quarters
const card = (id) => M.piece(id).value;
assert.equal(E.problem([hub], { id: bay, x: 7, y: 6, r: 0, f: 0 }), null);
assert.match(E.problem([hub], { id: bay, x: 7, y: 5, r: 0, f: 0 }), /hatches has to meet/);
assert.match(E.problem([hub], { id: bay, x: 6, y: 6, r: 0, f: 0 }), /already something/);
assert.match(E.problem([hub], { id: bay, x: 11, y: 6, r: 0, f: 0 }), /hatches has to meet/);
{
  // Space has no edge: a long row of tubes in every direction, and still room for more.
  for (const [dx, dy, x, y] of [[-1, 0, 4, 5], [1, 0, 7, 6], [0, -1, 6, 4], [0, 1, 5, 7]]) {
    const rooms = [hub];
    for (let i = 0; i < 60; i++) {
      const next = { id: 'cross', x: x + dx * i, y: y + dy * i, r: 0, f: 0 };
      assert.equal(E.problem(rooms, next), null);
      assert(E.placements(rooms, 'cross').some((p) => p.x === next.x && p.y === next.y));
      rooms.push(next);
    }
    const info = E.readStation(rooms);
    assert.equal(info.reduce((a, r) => a + r.blocked, 0), 0);
    assert.equal(Math.max(...E.distances(info)), 60);
    assert.equal(E.progress('span', rooms, info)[0], 62);
  }
}
{
  const rooms = [hub, { id: bay, x: 7, y: 6, r: 0, f: 0 }, { id: bunks, x: 8, y: 4, r: 1, f: 0 }];
  const info = E.readStation(rooms); // the shelf's second hatch is on top, where the socks stand upright
  assert(info[1].airtight && !info[2].airtight);
  assert.equal(info[1].points, card(bay) + 2);
  assert.equal(info[2].points, card(bunks));
  assert.deepEqual(info[1].linked, [0, 2]);
  assert.deepEqual(E.distances(info), [0, 1, 2]);
  assert.equal(E.sealPoints(rooms, info, 1), 4);
}
{
  // A module against a hatch blocks it.
  const info = E.readStation([hub, { id: 'quarters.whisper-booth', x: 7, y: 6, r: 0, f: 0 }, { id: 'cross', x: 4, y: 5, r: 0, f: 0 }]);
  assert.equal(info[0].hatches.filter((d) => d.state === 'blocked').length, 1);
  assert.equal(info[0].points, -1);
}

{
  // The effects that reach further.
  const at = (id, x, y, r = 0, f = 0) => ({ id, x, y, r, f });
  const count = (rooms, i) => E.readStation(rooms)[i].points + E.readStation(rooms)[i].blocked - card(rooms[i].id);
  const rose = 'garden.rose-court'; // +1 per quarters anywhere
  assert.equal(count([hub, at(rose, 7, 5)], 1), 0);
  assert.equal(count([hub, at(rose, 7, 5), at('quarters.sock-exchange', 10, 6), at('quarters.bunks', 0, 0)], 1), 2);
  const start = E.newGame({ seats: ['a', 'b', 'c', 'd'].map((name) => ({ name })), seed: 5, mode: 'classic' });
  assert.deepEqual([0, 1, 2, 3].map((i) => start.players[(start.first + i) % 4].coins), [8, 9, 9, 8]);
  for (const mode of ['classic', 'random']) assert(E.newGame({ seats: ['a', 'b', 'c'].map((name) => ({ name })), seed: 5, mode }).players.every((p) => p.coins === E.START_COINS));
  const dome = 'garden.salad-dome'; // +2 per type touching it; tubes and the hub are no type
  assert.equal(count([hub, at(dome, 7, 5), at('cross', 8, 4)], 1), 0);
  assert.equal(count([hub, at(dome, 7, 5), at('tank.kettle-room', 10, 6), at('quarters.sock-exchange', 7, 8)], 1), 4);
  // A round room touches only in the middles of its sides, and nothing can be built in its corners.
  assert.equal(count([hub, at(dome, 7, 5), at('tank.mop-cupboard', 10, 7), at('quarters.post-room', 9, 8)], 1), 0);
  assert.match(E.problem([hub, at(dome, 7, 5)], at('cross', 7, 5)), /already something/);
}

// ---------- docking ----------
{
  const at = (id, x, y, r = 0, f = 0) => ({ id, x, y, r, f });
  const read = (rooms) => E.readStation(rooms);
  // Two doors, side by side: one dock for each of the two.
  const bath = 'tank.bath'; // hatches 00W 01W
  const pair = [at(bath, 0, 0), at(bath, -2, 0, 2)];
  assert.deepEqual(read(pair).map((r) => r.docks), [1, 1]);
  assert.deepEqual(read([at('cross', 0, 0), at('cross', 1, 0)]).map((r) => r.docks), [0, 0]);
  // Every combo has to be buildable in a game: one legal placement after another, starting at the hub.
  const buildable = (first, second, docks) => E.placements([at('hub', 5, 5)], first).some((a) => {
    const rooms = [at('hub', 5, 5), a];
    return E.placements(rooms, second).some((b) => read([...rooms, b]).at(-1).docks === docks);
  });
  for (const type of TYPE_IDS) {
    const own = (shape, effect) => M.CLASSIC.find((p) => p.type === type && p.shape === shape && (!effect || p.effect?.reach === effect)).id;
    const square = M.CLASSIC.find((p) => p.type === type && p.shape === 'S4' && p.hatches.length === 4).id;
    assert(buildable(own('L5'), square, 2), `${type}: the square can't fill the corner`);
    assert(buildable('cross', own('L3'), 1), `${type}: the small corner can't take a Crossing`);
  }
  // The square fills the big corner: two docks each, and both airtight but for the corner's way out.
  const fit = [at('quarters.sun-lounge', 0, 0), at('quarters.grandmas-parlour', 1, 1)];
  const [corner, square] = read(fit);
  assert.deepEqual([corner.docks, square.docks, corner.airtight, square.airtight], [2, 2, false, true]);
  assert.equal(corner.points, M.piece(fit[0].id).value + 2 * 3);
  assert.equal(square.points, M.piece(fit[1].id).value + 2 * 2);
  // A Crossing fills the small one.
  const nook = read([at('quarters.breakfast-nook', 0, 0), at('cross', 1, 1)]);
  assert.deepEqual([nook[0].docks, nook[0].airtight], [1, true]);
}

// ---------- tags, money, actions ----------
{
  let s = E.newGame({ seats: [{ name: 'a' }, { name: 'b' }], seed: 7 });
  assert.equal(s.market.length, 5);
  assert.equal(E.ROUNDS[3] % 3 + E.ROUNDS[4] % 4, 0); // everyone goes first equally often
  assert.throws(() => E.apply(s, 0, { type: 'rest' }), /Nobody is building/);
  assert.throws(() => E.apply(s, 0, { type: 'tag', slots: [0, 0] }), /two different/);
  s = E.apply(s, 0, { type: 'tag', slots: [0, 1] });
  assert.equal(s.phase, 'tag');
  assert.deepEqual(E.view(s, 1).players[0].tags, []); // others see that you are done, not where
  s = E.apply(s, 1, { type: 'tag', slots: [0, 3] });
  assert.equal(s.phase, 'build');
  const { cost } = M.piece(s.market[0].id);
  assert.equal(E.price(s, 0).total, cost + 8); // everyone pays every tag
  s.players[0].coins = s.players[1].coins = 20;
  const me = s.first;
  const spot = E.placements(s.players[me].rooms, s.market[0].id)[0];
  const n = E.apply(s, me, { type: 'build', slot: 0, ...spot });
  assert.equal(n.players[1 - me].coins, 20 + 4);
  assert.throws(() => E.apply(s, me, { type: 'end' }), /first/);
  assert.throws(() => E.apply(n, 1 - me, { type: 'rest' }), /not your turn/);
  assert.throws(() => E.apply(s, me, { type: 'build', slot: 0, ...spot, x: spot.x + 4000, y: spot.y - 1 }), /not a place/);
  const list = E.spots(s, me, 0);
  assert.equal(list.length, E.placements(s.players[me].rooms, s.market[0].id).length);
  assert(list.every((p, i) => !i || p.gain <= list[i - 1].gain));
  assert.throws(() => E.apply(s, me, { type: 'build', slot: 0, x: 0.5, y: 0, r: 0, f: 0 }), /not a place/);
  // A reactor with one hatch is airtight at once, and gives the action back.
  s.market[0].id = 'reactor.fuse-box';
  const again = E.apply(s, me, { type: 'build', slot: 0, ...E.placements(s.players[me].rooms, s.market[0].id)[0] });
  assert.equal(again.did.acts, 1);
  const done = E.apply(again, me, { type: 'rest' });
  assert.throws(() => E.apply(done, me, { type: 'rest' }), /had your action/);
}

// ---------- nobody sees more than a person would ----------
for (const mode of ['random', 'classic']) {
  // Two games that differ only in what is hidden have to look the same, and get the same move.
  const random = rng(5);
  const judge = (x, count) => Float32Array.from({ length: count }, (_, i) => x.subarray(i * FEATURES, (i + 1) * FEATURES).reduce((a, v, k) => a + v * Math.sin(k + 1), 0));
  let s = E.newGame({ seats: [{ name: 'a' }, { name: 'b' }, { name: 'c' }], seed: 11, mode });
  let looked = 0;
  while (s.phase !== 'end') {
    const seat = s.players.findIndex((_, i) => E.mustAct(s, i));
    const other = structuredClone(s);
    other.rng = 12345;
    if (mode === 'classic') other.deck.reverse(); else other.bags = M.emptyBags();
    if (s.phase === 'tag') other.players.forEach((p, i) => { if (i !== seat && p.tags) p.tags = [4, 3]; });
    assert.deepEqual(E.view(other, seat), E.view(s, seat));
    const [a, b] = await Promise.all([s, other].map((q) => thinkMove(E.view(q, seat), seat, judge, { random: rng(looked) })));
    assert.deepEqual(a, b);
    looked++;
    assert(!/rng|deck|bags/.test(Object.keys(E.view(s, seat)).join()));
    s = E.apply(s, seat, botMove(E.view(s, seat), seat, random));
  }
  assert(looked > 50);
}

// ---------- whole games between bots ----------
const games = Number(process.argv[2] ?? 40);
const shard = process.env.SHARD ? process.env.SHARD.split('/').map(Number) : null;
if (!shard) {
  const n = availableParallelism();
  const parts = await Promise.all(Array.from({ length: n }, (_, i) => new Promise((resolve, reject) => {
    let got;
    const child = fork(process.argv[1], [String(games)], { env: { ...process.env, SHARD: `${i}/${n}` } });
    child.on('message', (m) => { got = m; });
    child.on('exit', (code) => (code || !got ? reject(new Error('a game failed, see above')) : resolve(got)));
  })));
  const all = parts.flat();
  const avg = (a) => (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1);
  console.log(`${games} games ok. score ${avg(all.flatMap((g) => g.totals))}, margin ${avg(all.map((g) => g.totals[0] - g.totals[1]))}, slowest bot move ${Math.max(...all.map((g) => g.slow)).toFixed(0)} ms`);
  process.exit(0);
}
const out = [];
for (let g = shard[0]; g < games; g += shard[1]) {
  const n = 2 + (g % 3);
  const random = rng(g * 7919);
  let s = E.newGame({ seats: Array.from({ length: n }, (_, i) => ({ name: `bot ${i}`, bot: true })), seed: g, mode: g % 2 ? 'classic' : 'random' });
  let steps = 0;
  let slow = 0;
  while (s.phase !== 'end') {
    assert(++steps < 600, 'the game never ends');
    const seat = s.players.findIndex((_, i) => E.mustAct(s, i));
    const v = E.view(s, seat);
    const t = performance.now();
    const a = botMove(v, seat, random);
    slow = Math.max(slow, performance.now() - t);
    if (g % 5 === 0) await thinkMove(v, seat, () => new Float32Array(400), { random, sees: 0.02 }).then((m) => E.apply(s, seat, m)); // overlooking never leaves it stuck
    if (s.phase !== 'tag') {
      // preview() has to agree with apply(), for the move played and for a random one.
      const list = moves(v, seat);
      for (const m of [a, list[Math.floor(random() * list.length)]]) {
        const to = E.preview(v, seat, m);
        const x = new Float32Array(FEATURES);
        assert.equal(features(v, seat, to, x), FEATURES);
        assert(x.every(Number.isFinite));
        if (m.type === 'end') continue;
        const next = E.apply(s, seat, m);
        const { [seat]: p } = next.players;
        const points = (q) => E.score(q, seat).total - E.score(q, seat).coins;
        assert.equal(E.gain(s, seat, to).total, points(next) - points(s), 'gain() is off');
        assert.deepEqual([to.coins, to.free, to.sealing, to.acts, to.tube, to.rooms.length], [p.coins, p.free, p.sealing, next.did.acts, next.did.tube, p.rooms.length]);
      }
    }
    s = E.apply(s, seat, a);
    for (const p of s.players) {
      assert(p.coins >= 0);
      const cells = p.rooms.flatMap((r) => E.orient(r.id, r.r, r.f).cells.map(([x, y]) => [x + r.x, y + r.y]));
      assert.equal(new Set(cells.map(String)).size, cells.length, 'modules overlap');
      assert(!E.distances(E.readStation(p.rooms)).includes(-1), 'a module is cut off');
    }
  }
  const totals = s.final.map((f) => f.total).sort((a, b) => b - a);
  assert(s.winners.every((i) => s.final[i].total === totals[0]));
  assert(s.contracts.every((c) => CONTRACTS[c.id]));
  out.push({ totals, slow });
}
process.send(out);
