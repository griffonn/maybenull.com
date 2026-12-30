// Rules tests for /moat/, and whole games by a simple player.
// Run: node scripts/moat/test-engine.mjs [games]. With a number of games it prints balance figures.
import assert from 'node:assert/strict';
import { CARTS, END_COINS, GATE, GUILD_IDS, H, PASSAGE_IDS, PIECES, RANKS, ROOM_IDS, TOLL, W, WISHES } from '../../src/moat/data.js';
import * as E from '../../src/moat/engine.js';

const { DX, DY } = E;

// ---------- the pieces ----------
assert.equal(ROOM_IDS.length, 42);
assert.equal(new Set(ROOM_IDS.map((id) => PIECES[id].name)).size, 42);
for (const g of GUILD_IDS) assert.equal(ROOM_IDS.filter((id) => PIECES[id].guild === g).length, 7);
for (const [id, p] of Object.entries(PIECES)) {
  const has = (x, y) => p.cells.some((c) => c[0] === x && c[1] === y);
  for (const [x, y, d] of p.doors) assert(d >= 0 && has(x, y) && !has(x + DX[d], y + DY[d]), `${id} ${p.name}: a door inside a wall`);
  const front = p.doors.map(([x, y, d]) => `${x + DX[d]},${y + DY[d]}`);
  assert.equal(new Set(front).size, front.length, `${p.name}: two doors on one cell`);
}

// ---------- the rules ----------
const table = (more = {}) => ({ ...E.newGame(1), sand: [], rooms: [{ id: GATE, x: 4, y: 5, r: 0, finished: false }], wishes: [], ...more });
const room = (name) => ROOM_IDS.find((id) => PIECES[id].name === name);
{
  // The gatehouse has its north door at 4,5. The Soup Vault, stood on end, fits on it.
  const s = table({ carts: ['Soup Vault', 'Bread Court', 'Goose Senate'].map((n) => ({ id: room(n), coins: 0 })), coins: 9 });
  assert.match(E.problem(s.rooms, { id: room('Soup Vault'), x: 4, y: 5, r: 1 }), /already something/);
  assert.match(E.problem(s.rooms, { id: room('Soup Vault'), x: 0, y: 0, r: 0 }), /has to meet a door/);
  assert.match(E.problem(s.rooms, { id: room('Soup Vault'), x: 10, y: 0, r: 0 }), /in the sea/);
  assert.equal(E.problem(s.rooms, { id: room('Soup Vault'), x: 4, y: 3, r: 1 }), null);

  // Tolls: 2 on each cart you pass, and they are yours with the cart.
  const a = E.apply(s, { type: 'build', slot: 2, ...E.placements(s.rooms, s.carts[2].id)[0] });
  assert.equal(a.coins, 9 - 2 * TOLL);
  assert.equal(a.carts[0].id, room('Bread Court')); // the sea took the first
  assert.equal(a.carts[0].coins, TOLL);
  assert.equal(a.turn, 2);
  assert.equal(s.turn, 1, 'the old state is untouched');
  const b = E.apply(a, { type: 'build', slot: 0, ...E.placements(a.rooms, a.carts[0].id)[0] });
  assert.equal(b.coins, a.coins + TOLL);
  assert(!b.events.some((e) => e.type === 'tide'), 'whoever takes the first cart leaves nothing to the sea');
  assert.throws(() => E.apply({ ...s, coins: 1 }, { type: 'build', slot: 1, x: 0, y: 0, r: 0 }), /costs 2 coins/);

  // Finishing: a cupboard on the far door. Cooks give 4 coins.
  let c = E.apply(s, { type: 'build', slot: 0, x: 4, y: 3, r: 1 });
  assert.equal(c.rooms[1].finished, false);
  c = E.apply(c, { type: 'passage', id: 'p-cupboard', x: 4, y: 2, r: 0 });
  assert.equal(c.rooms[1].finished, true);
  assert.equal(c.coins, 9 - 2 + 4);
  assert.throws(() => E.apply(c, { type: 'passage', id: 'p-cupboard', x: 3, y: 6, r: 1 }), /One passage/);
}
{
  // On the sand, unfinished rooms flood and finished ones do not.
  const vault = { id: room('Soup Vault'), x: 4, y: 3, r: 1, finished: false };
  const gate = { id: GATE, x: 4, y: 5, r: 0 };
  const sand = [E.key(4, 3)];
  assert.equal(E.readCastle([gate, vault], sand)[1].points, 0);
  assert.equal(E.readCastle([gate, vault], [])[1].points, 2);
  assert.equal(E.readCastle([gate, vault, { id: 'p-cupboard', x: 4, y: 2, r: 0 }], sand)[1].points, 2);
}
{
  // Tastes count both ways: only the room that has the taste is paid.
  const rooms = [{ id: GATE, x: 4, y: 5, r: 0 }, { id: room('Bread Court'), x: 4, y: 3, r: 0 }, { id: room('Lance Rack'), x: 6, y: 3, r: 0 }];
  const info = E.readCastle(rooms, []);
  assert.equal(info[1].points, 3 + 2);
  assert.equal(info[2].points, 2);
}
{
  // A ring of eight cells round one empty cell is a courtyard; a gap at the side is not.
  const ring = [[4, 4], [5, 4], [6, 4], [4, 5], [6, 5], [4, 6], [5, 6], [6, 6]].map(([x, y]) => ({ id: 'p-cupboard', x, y, r: 0 }));
  assert.equal(E.courtyards(ring), 1);
  assert.equal(E.courtyards(ring.filter((p) => !(p.x === 5 && p.y === 4))), 0);
}
{
  // The last open door may be shut, and that ends the game: nothing can be built after it.
  const rooms = [{ id: 'p-cupboard', x: 5, y: 5, r: 0, finished: false }];
  const cap = { id: 'p-cupboard', x: 5, y: 6, r: 2 };
  assert.equal(E.problem(rooms, cap), null);
  const a = E.apply(table({ rooms, coins: 9 }), { type: 'passage', ...cap });
  assert.equal(a.end, 'full');
  assert(E.isOver(a));
}
{
  // Reaching the coin limit ends the game; one short of it does not.
  assert.equal(E.apply(table({ coins: END_COINS - 6 }), { type: 'rent' }).end, null);
  const a = E.apply(table({ coins: END_COINS - 5 }), { type: 'rent' });
  assert.equal(a.end, 'coins');
  assert.throws(() => E.apply(a, { type: 'rent' }), /over/);
}
{
  // The game goes on past turn 14, and ends when the rooms run out.
  let s = table({ coins: 0 });
  const on = E.apply({ ...s, turn: 14 }, { type: 'rent' });
  assert.equal(on.turn, 15);
  assert(!E.isOver(on));
  assert(E.isOver({ ...on, v: 1 }), 'a finished game from the 14-turn rules stays finished');
  const [last] = s.carts;
  s = E.apply({ ...s, carts: [last], deck: [] }, { type: 'rent' });
  assert.equal(s.end, 'full');
}

// ---------- whole games ----------
const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
/** How a greedy player sees a position. `care` is how much it thinks about later. */
function worth(s, care) {
  const info = E.readCastle(s.rooms, s.sand);
  const p = E.score(s, info);
  const left = (s.carts.length + s.deck.length) / ROOM_IDS.length;
  const open = info.reduce((a, it) => a + it.doors.filter((d) => d.state === 'open').length, 0);
  let v = p.total + care * left * (0.35 * s.coins + 2 * s.digs + 2 * s.tollFree + 6 * s.choices.length + Math.min(open, 4));
  info.forEach((it) => {
    const doors = it.doors.length;
    const todo = it.doors.filter((d) => d.state !== 'link').length;
    const bricked = it.doors.some((d) => d.state === 'bricked');
    if (!it.finished && !bricked) v += care * left * 3 * (1 - todo / (doors + 1));
    if (it.floods && !bricked) v += care * left * it.dry * (0.9 - 0.2 * todo);
  });
  return v;
}
function moves(s) {
  if (s.choices.length) return s.choices[0].map((id) => ({ type: 'wish', id }));
  const out = [{ type: 'rent' }];
  s.carts.forEach((c, slot) => {
    if (E.toll(s, slot) <= s.coins) for (const p of E.placements(s.rooms, c.id)) out.push({ type: 'build', slot, ...p });
  });
  if (!s.dug && E.passageCost(s) <= s.coins) for (const id of PASSAGE_IDS) for (const p of E.placements(s.rooms, id)) out.push({ type: 'passage', ...p });
  return out;
}
function play(seed, care, wild) {
  const random = rng(seed * 7 + 1);
  let s = E.newGame(seed);
  const stats = { passages: 0, rents: 0, builds: 0 };
  while (!E.isOver(s)) {
    const all = moves(s);
    assert(all.length > 0);
    let best;
    if (random() < wild) best = all[Math.floor(random() * all.length)];
    else {
      let top = -Infinity;
      // The same worth is given to a passage only if it helps by more than a hair.
      for (const m of all) {
        const v = worth(E.apply(s, m), care) - (m.type === 'passage' ? 0.8 : 0);
        const now = m.type === 'passage' ? worth(s, care) : -Infinity;
        if (v > now && v > top) { top = v; best = m; }
      }
      if (best.type === 'passage' && s.coins < 4 && !s.digs) best = all.filter((m) => m.type !== 'passage').reduce((a, m) => { const v = worth(E.apply(s, m), care); return v > a[0] ? [v, m] : a; }, [-Infinity])[1];
    }
    if (best.type === 'passage') stats.passages++;
    if (best.type === 'rent') stats.rents++;
    if (best.type === 'build') stats.builds++;
    s = E.apply(s, best);
    assert(s.coins >= 0 && s.digs >= 0 && s.tollFree >= 0);
    // No two pieces overlap, and every piece can be reached.
    const cells = s.rooms.flatMap((p) => E.orient(p.id, p.r).cells.map(([x, y]) => E.key(p.x + x, p.y + y)));
    assert.equal(new Set(cells).size, cells.length);
    assert(cells.every((c) => c >= 0 && c < W * H));
  }
  const info = E.readCastle(s.rooms, s.sand);
  assert(E.distances(info).every((d) => d >= 0));
  s.rooms.forEach((r, i) => assert.equal(r.finished, info[i].finished));
  assert.throws(() => E.apply(s, { type: 'rent' }), /over/);
  assert(s.end === 'coins' || !E.canBuild(s));
  return { s, stats, p: E.score(s, info), info };
}

const games = Number(process.argv[2] ?? 12);
const share = (list, q) => [...list].sort((a, b) => a - b)[Math.floor(q * (list.length - 1))];
for (const [name, care, wild, n] of [['random', 0, 1, games], ['short-sighted', 0, 0, games], ['careful', 1, 0, games]]) {
  const runs = Array.from({ length: n }, (_, i) => play(i + 1, care, wild));
  const avg = (f) => (runs.reduce((a, r) => a + f(r), 0) / n).toFixed(1);
  const totals = runs.map((r) => r.p.total);
  console.log(`${name.padEnd(14)} points ${avg((r) => r.p.total)} (10–50–90%: ${share(totals, 0.1)} ${share(totals, 0.5)} ${share(totals, 0.9)}, best ${Math.max(...totals)})`
    + ` = rooms ${avg((r) => r.p.rooms)} + gifts ${avg((r) => r.p.gifts)} + wishes ${avg((r) => r.p.wishes.reduce((a, x) => a + x, 0))} + coins ${avg((r) => r.p.coins)}`
    + ` | built ${avg((r) => r.stats.builds)}, rents ${avg((r) => r.stats.rents)}, passages ${avg((r) => r.stats.passages)}, turns ${avg((r) => r.s.turn - 1)}, ended by coins ${runs.filter((r) => r.s.end === 'coins').length}, finished ${avg((r) => r.info.filter((it, i) => i && it.finished && E.isRoom(r.s.rooms[i].id)).length)}, flooded ${avg((r) => r.p.flooded)}`);
  if (process.argv[2] && care) {
    const line = (label, ids, f) => console.log(`  ${label}: ${ids.map((id) => `${id} ${f(id)}`).join(', ')}`);
    line('rooms per game', GUILD_IDS, (g) => avg((r) => r.s.rooms.filter((x) => PIECES[x.id].guild === g).length));
    line('a wish is worth', Object.keys(WISHES), (w) => { const v = runs.flatMap((r) => r.s.wishes.flatMap((id, i) => (id === w ? [r.p.wishes[i]] : []))); return (v.reduce((a, x) => a + x, 0) / v.length).toFixed(1); });
  }
}
for (let i = 1; i < RANKS.length; i++) assert(RANKS[i][0] > RANKS[i - 1][0]);
assert.equal(E.rank(-3)[0], 0);
console.log('all good');
