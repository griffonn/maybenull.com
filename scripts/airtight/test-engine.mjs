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
  // Sizes and hatches: nine modules of each of the five small sizes, six of the larger ones; 11, 31, 17 and 16 with 1 to 4 hatches.
  const count = (f) => M.CLASSIC.reduce((a, p) => ({ ...a, [f(p)]: (a[f(p)] ?? 0) + 1 }), {});
  assert.deepEqual(count((p) => p.hatches.length), { 1: 11, 2: 31, 3: 17, 4: 16 });
  assert.deepEqual(count((p) => (p.round ? 'round' : p.cells.length)), { 2: 9, 3: 9, 4: 9, 5: 9, 6: 9, 7: 6, 9: 6, round: 6, 10: 6, 12: 6 });
  assert.deepEqual(count((p) => (p.flagship ? p.type : 'other')), { quarters: 1, garden: 1, tank: 1, engine: 1, reactor: 1, other: 70 });
  for (const t of TYPE_IDS) {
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
    assert(inFront.length > 0 && new Set(inFront).size === inFront.length, p.id);
    // Only a Flagship has two hatches side by side.
    const doors = p.hatches.filter(([x, y, d]) => p.hatches.some(([x2, y2, d2]) => d2 === d && (d % 2 ? x2 === x && y2 === y + 1 : y2 === y && x2 === x + 1)));
    assert.equal(doors.length, p.flagship ? 1 : 0, `${p.id}: doors`);
    for (const [x, y, d] of p.hatches) assert(has(x, y) && !has(x + DX[d], y + DY[d]), p.id);
    if (p.effect?.type) assert((p.effect.n > 0 ? friends : foes)(p.type).includes(p.effect.type), p.id);
    assert.equal(new Set(M.CLASSIC.filter((q) => q.type === p.type && q.form === p.form && q.round === p.round)).size, 1, `${p.id} has a twin`);
  }
  const random = rng(3);
  const deck = M.newDeck((list) => list.map((v) => [random(), v]).sort((a, b) => a[0] - b[0]).map((q) => q[1]));
  assert.equal(new Set(deck).size, 70); // the Flagships are not drawn for now
  assert(!deck.some((id) => M.piece(id).flagship));
  for (let k = 0; k < 70; k += 5) assert.equal(new Set(deck.slice(k, k + 5).map((id) => M.piece(id).type)).size, 5);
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
  const info = E.readStation([hub, { id: 'tank.mop-cupboard', x: 7, y: 6, r: 0, f: 0 }, { id: 'cross', x: 4, y: 5, r: 0, f: 0 }]);
  assert.equal(info[0].hatches.filter((d) => d.state === 'blocked').length, 1);
  assert.equal(info[0].points, -1);
}

{
  // The effects that reach further.
  const at = (id, x, y, r = 0, f = 0) => ({ id, x, y, r, f });
  const count = (rooms, i) => E.readStation(rooms)[i].points + E.readStation(rooms)[i].blocked - card(rooms[i].id);
  const patch = 'garden.vegetable-patch'; // +1 per quarters anywhere
  assert.equal(count([hub, at(patch, 7, 5)], 1), 0);
  assert.equal(count([hub, at(patch, 7, 5), at('quarters.sock-exchange', 13, 6), at('quarters.bunks', 0, 0)], 1), 2);
  for (const mode of ['classic', 'random']) assert(E.newGame({ seats: ['a', 'b', 'c'].map((name) => ({ name })), seed: 5, mode }).players.every((p) => p.coins === E.START_COINS));
  const dome = 'garden.salad-dome'; // +2 per type touching it; tubes and the hub are no type
  assert.equal(count([hub, at(dome, 7, 5), at('cross', 8, 4)], 1), 0);
  assert.equal(count([hub, at(dome, 7, 5), at('tank.kettle-room', 10, 6), at('quarters.sock-exchange', 7, 8)], 1), 4);
  // A round room touches only in the middles of its sides, and nothing can be built in its corners.
  assert.equal(count([hub, at(dome, 7, 5), at('tank.mop-cupboard', 10, 7), at('quarters.post-room', 9, 8)], 1), 0);
  assert.match(E.problem([hub, at(dome, 7, 5)], at('cross', 7, 5)), /already something/);
}

// ---------- Flagships ----------
{
  const at = (id, x, y, r = 0, f = 0) => ({ id, x, y, r, f });
  // Each one can be built from the hub, and airtight it pays the extra points.
  for (const type of TYPE_IDS) {
    const { id } = M.CLASSIC.find((p) => p.type === type && p.flagship);
    const places = E.placements([at('hub', 5, 5)], id);
    assert(places.length, `${id} can't join the hub`);
    const rooms = [at('hub', 5, 5), places[0]];
    const plain = type === 'quarters' || type === 'garden' ? null : E.FLAGSHIP;
    if (plain) assert.equal(E.sealPoints(rooms, E.readStation(rooms), 1), plain);
    else assert(E.sealPoints(rooms, E.readStation(rooms), 1) > E.FLAGSHIP);
  }
}

// ---------- tags, money, actions ----------
{
  let s = E.newGame({ seats: [{ name: 'a' }, { name: 'b' }], seed: 7 });
  assert.equal(s.market.length, 5);
  assert.throws(() => E.apply(s, 0, { type: 'rest' }), /Nobody is building/);
  assert.deepEqual(E.tagValues(s), [5, 4, 3, 2, 1]);
  for (const slots of [[0, 1], [0, 0, 1, 2, 3], [0, 1, 2, 3, 5]]) assert.throws(() => E.apply(s, 0, { type: 'tag', slots }), /every module/);
  s = E.apply(s, 0, { type: 'tag', slots: [0, 1, 2, 3, 4] });
  assert.equal(s.phase, 'tag');
  assert.deepEqual(E.view(s, 1).players[0].tags, []); // others see that you are done, not where
  s = E.apply(s, 1, { type: 'tag', slots: [4, 0, 1, 2, 3] });
  assert.equal(s.phase, 'build');
  assert.deepEqual(s.market[0].tags, [5, 4]);
  assert.deepEqual([E.price(s, 0, 0).total, E.price(s, 0, 1).total], [4, 5]); // you pay the others, not yourself
  s.players[0].coins = s.players[1].coins = 20;
  const me = s.first;
  const spot = E.placements(s.players[me].rooms, s.market[0].id)[0];
  const n = E.apply(s, me, { type: 'build', slot: 0, ...spot });
  const due = E.price(s, 0, me).total;
  assert.deepEqual([n.players[me].coins, n.players[1 - me].coins], [20 - due, 20 + due]); // coins only change hands
  assert.throws(() => E.apply(s, me, { type: 'end' }), /first/);
  assert.throws(() => E.apply(n, 1 - me, { type: 'rest' }), /not your turn/);
  assert.throws(() => E.apply(s, me, { type: 'build', slot: 0, ...spot, x: spot.x + 4000, y: spot.y - 1 }), /not a place/);
  const list = E.spots(s, me, 0);
  assert.equal(list.length, E.placements(s.players[me].rooms, s.market[0].id).length);
  assert(list.every((p, i) => !i || p.gain <= list[i - 1].gain));
  assert.throws(() => E.apply(s, me, { type: 'build', slot: 0, x: 0.5, y: 0, r: 0, f: 0 }), /not a place/);
  // A reactor with one hatch is airtight at once, and gives the action back.
  s.market[0].id = 'reactor.0.0.xx.00W.3.3..0.9';
  const again = E.apply(s, me, { type: 'build', slot: 0, ...E.placements(s.players[me].rooms, s.market[0].id)[0] });
  assert.equal(again.did.acts, 1);
  const done = E.apply(again, me, { type: 'rest' });
  assert.throws(() => E.apply(done, me, { type: 'rest' }), /had your action/);
}

// ---------- leftovers and scavenging ----------
{
  let s = E.newGame({ seats: ['a', 'b'].map((name) => ({ name })), seed: 3 });
  const tag = () => { for (const i of [0, 1]) s = E.apply(s, i, { type: 'tag', slots: s.market.map((_, k) => k) }); };
  const pass = () => { for (const seat of E.orderOf(s)) { s = E.apply(s, seat, { type: 'rest' }); s = E.apply(s, seat, { type: 'end' }); } };
  const { id } = s.market[4];
  for (const bonus of [0, 1, 2, 3]) {
    assert.deepEqual([s.market.find((m) => m.id === id).dust, s.players[0].coins], [bonus, E.START_COINS + bonus * E.REST]);
    tag();
    const slot = s.market.findIndex((m) => m.id === id);
    const { due, total } = E.price(s, slot, 0);
    assert.equal(total, due - bonus);
    if (bonus === 3) {
      const seat = s.turn;
      const spot = E.placements(s.players[seat].rooms, id)[0];
      const had = s.players.map((p) => p.coins);
      const n = E.apply(s, seat, { type: 'build', slot, ...spot });
      const paid = E.price(s, slot, seat);
      assert.equal(n.players[seat].coins, had[seat] - paid.due + 3); // the buyer takes the bank's coins
      assert.equal(n.players[1 - seat].coins, had[1 - seat] + paid.due);
    }
    pass();
  }
  assert.equal(s.market.find((m) => m.id === id)?.dust, 4, 'leftovers are never scrapped');
}

// ---------- catch-up order ----------
{
  let s = E.newGame({ seats: ['a', 'b', 'c'].map((name) => ({ name })), seed: 9 });
  const { opener } = s;
  assert.deepEqual(s.order, [0, 1, 2].map((k) => (opener + k) % 3)); // round one goes clockwise
  const playRound = (change) => {
    for (const i of [0, 1, 2]) s = E.apply(s, i, { type: 'tag', slots: s.market.map((_, k) => k) });
    const order = E.orderOf(s);
    for (const seat of order) {
      assert.equal(s.turn, seat);
      s = E.apply(s, seat, { type: 'rest' });
      if (seat === order.at(-1)) change?.();
      s = E.apply(s, seat, { type: 'end' });
    }
  };
  // Fewest points first.
  playRound(() => { s.players[0].contracts = 20; s.players[1].contracts = 0; s.players[2].contracts = 10; });
  assert.deepEqual(s.order, [1, 2, 0]);
  assert.equal(s.turn, 1);
  assert.equal(s.first, 1);
  // Level on points, the fewest coins first; level on both, clockwise from the seat whose round it is.
  playRound(() => { for (const p of s.players) { p.contracts = 0; p.coins = 9; } s.players[(opener + 2) % 3].coins = 10; });
  assert.equal(s.order[2], (opener + 2) % 3);
  playRound(() => { for (const p of s.players) { p.contracts = 0; p.coins = 9; } });
  assert.deepEqual(s.order, [0, 1, 2].map((k) => (opener + s.round - 1 + k) % 3));
  // A game saved before there was an order can be carried on.
  delete s.order;
  delete s.opener;
  playRound();
  assert.equal(s.order.length, 3);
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
    if (s.phase === 'tag') other.players.forEach((p, i) => { if (i !== seat && p.tags) p.tags = [...p.tags].reverse(); });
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
        assert.deepEqual(to.info, E.readStation(to.rooms), 'the quick reading of a station is off');
        const x = new Float32Array(FEATURES);
        assert.equal(features(v, seat, to, x), FEATURES);
        assert(x.every(Number.isFinite));
        if (m.type === 'end') continue;
        const next = E.apply(s, seat, m);
        const { [seat]: p } = next.players;
        const points = (q) => E.score(q, seat).total;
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
