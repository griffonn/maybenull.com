// The rules of Moat Point. No DOM, no clock, no Math.random: a game is a plain JSON
// object, and apply(state, action) returns the next one or throws a sentence that can be
// shown to the player.

import {
  CARTS, COINS_PER_POINT, END_COINS, GATE, GUILD_IDS, GUILDS, H, PASSAGE_COST, PASSAGE_IDS, PIECES, RANKS, RENT, ROOM_IDS,
  START_COINS, TOLL, W, WISHES,
} from './data.js';

export const DX = [0, 1, 0, -1];
export const DY = [-1, 0, 1, 0];
export const key = (x, y) => y * W + x;
const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
export const isRoom = (id) => Boolean(PIECES[id].guild);

function rnd(s) {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(s.rng ^ (s.rng >>> 15), 1 | s.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function shuffled(s, list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd(s) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- pieces on the island ----------

const turned = new Map();
/** A piece's cells and doors after r quarter turns, moved back to 0,0. */
export function orient(id, r = 0) {
  const k = `${id}/${r}`;
  if (turned.has(k)) return turned.get(k);
  let { cells, doors } = PIECES[id];
  for (let i = 0; i < r; i++) {
    cells = cells.map(([x, y]) => [-y, x]);
    doors = doors.map(([x, y, d]) => [-y, x, (d + 1) % 4]);
  }
  const mx = Math.min(...cells.map((c) => c[0]));
  const my = Math.min(...cells.map((c) => c[1]));
  const o = { cells: cells.map(([x, y]) => [x - mx, y - my]), doors: doors.map(([x, y, d]) => [x - mx, y - my, d]) };
  o.w = Math.max(...o.cells.map((c) => c[0])) + 1;
  o.h = Math.max(...o.cells.map((c) => c[1])) + 1;
  turned.set(k, o);
  return o;
}
const looks = (o) => o.cells.map(String).sort().join(';') + '|' + o.doors.map(String).sort().join(';');
/** The turns that give different results. */
export function turns(id) {
  const seen = new Set();
  return [0, 1, 2, 3].filter((r) => { const l = looks(orient(id, r)); return !seen.has(l) && seen.add(l); });
}

/** Which piece covers each cell, and which cells have a door on which side. */
function survey(rooms) {
  const at = new Map();
  const doors = new Set();
  rooms.forEach((p, i) => {
    const o = orient(p.id, p.r);
    for (const [x, y] of o.cells) at.set(key(p.x + x, p.y + y), i);
    for (const [x, y, d] of o.doors) doors.add(key(p.x + x, p.y + y) * 4 + d);
  });
  return { at, doors };
}

/** Why a piece can't go there, or null if it can. */
export function problem(rooms, place, map = survey(rooms)) {
  const o = orient(place.id, place.r);
  const own = new Set();
  for (const [cx, cy] of o.cells) {
    const x = place.x + cx;
    const y = place.y + cy;
    if (!inside(x, y)) return 'That is in the sea.';
    if (map.at.has(key(x, y))) return 'There is already something there.';
    own.add(key(x, y));
  }
  let meets = false;
  for (const [cx, cy, d] of o.doors) {
    const x = place.x + cx + DX[d];
    const y = place.y + cy + DY[d];
    if (!inside(x, y)) continue;
    if (map.doors.has(key(x, y) * 4 + ((d + 2) % 4))) meets = true;
  }
  return meets ? null : 'One of its doors has to meet a door of the castle.';
}

/** Every place a piece can go. */
export function placements(rooms, id) {
  const map = survey(rooms);
  const out = new Map();
  for (const code of map.doors) {
    const d = code % 4;
    const cell = (code - d) / 4;
    const x = (cell % W) + DX[d];
    const y = Math.floor(cell / W) + DY[d];
    if (!inside(x, y) || map.at.has(key(x, y))) continue;
    for (const r of turns(id)) for (const [cx, cy, cd] of orient(id, r).doors) {
      if (cd !== (d + 2) % 4) continue;
      const place = { id, r, x: x - cx, y: y - cy };
      const k = `${place.x},${place.y},${r}`;
      if (!out.has(k) && !problem(rooms, place, map)) out.set(k, place);
    }
  }
  return [...out.values()];
}

const plural = (guild, n) => `${n} ${n === 1 ? GUILDS[guild].one : GUILDS[guild].name}`;

/**
 * Reads a castle. For each piece: its doors ('open', 'link' or 'bricked'), what it touches and
 * leads to, whether it is finished, on the sand or going to flood, and its points with the reasons.
 */
export function readCastle(rooms, sand) {
  const map = survey(rooms);
  const sandy = new Set(sand);
  const info = rooms.map((p, self) => {
    const o = orient(p.id, p.r);
    const near = new Set();
    const linked = new Set();
    let onSand = false;
    for (const [cx, cy] of o.cells) {
      if (sandy.has(key(p.x + cx, p.y + cy))) onSand = true;
      for (let d = 0; d < 4; d++) {
        const x = p.x + cx + DX[d];
        const y = p.y + cy + DY[d];
        const other = inside(x, y) ? map.at.get(key(x, y)) : undefined;
        if (other !== undefined && other !== self) near.add(other);
      }
    }
    const links = [];
    const doors = o.doors.map(([cx, cy, d]) => {
      const x = p.x + cx + DX[d];
      const y = p.y + cy + DY[d];
      let state = 'open';
      if (!inside(x, y)) state = 'bricked';
      else if (map.at.has(key(x, y))) {
        state = map.doors.has(key(x, y) * 4 + ((d + 2) % 4)) ? 'link' : 'bricked';
        if (state === 'link') { linked.add(map.at.get(key(x, y))); links.push(map.at.get(key(x, y))); }
      }
      return { x: p.x + cx, y: p.y + cy, d, state };
    });
    const finished = doors.every((d) => d.state === 'link');
    return { doors, near: [...near], linked: [...linked], links: links.length, onSand, finished, floods: isRoom(p.id) && onSand && !finished };
  });
  info.forEach((it, i) => {
    const { guild, value, taste } = PIECES[rooms[i].id];
    it.why = [];
    if (guild) {
      it.why.push([value, 'on its own']);
      const n = it.near.filter((j) => PIECES[rooms[j].id].guild === taste.guild).length;
      if (n) it.why.push([n * taste.n, `for touching ${plural(taste.guild, n)}`]);
    }
    it.dry = it.why.reduce((a, w) => a + w[0], 0); // its points if the sea stays out
    it.points = it.floods ? 0 : it.dry;
  });
  return info;
}

/** Doors from the gate to every piece. */
export function distances(info) {
  const dist = info.map(() => -1);
  dist[0] = 0;
  const queue = [0];
  for (const i of queue) for (const j of info[i].linked) if (dist[j] < 0) { dist[j] = dist[i] + 1; queue.push(j); }
  return dist;
}

/** Empty spaces with castle all around them: no way out to the edge, corners included. */
export function courtyards(rooms) {
  const { at } = survey(rooms);
  const seen = new Set();
  let n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (at.has(key(x, y)) || seen.has(key(x, y))) continue;
    let closed = true;
    const group = [[x, y]];
    seen.add(key(x, y));
    for (const [gx, gy] of group) for (let d = 0; d < 4; d++) {
      const nx = gx + DX[d];
      const ny = gy + DY[d];
      if (!inside(nx, ny)) closed = false;
      else if (!at.has(key(nx, ny)) && !seen.has(key(nx, ny))) { seen.add(key(nx, ny)); group.push([nx, ny]); }
    }
    if (closed) n++;
  }
  return n;
}

/** What a wish is worth now. */
export function wishPoints(id, { rooms, coins }, info) {
  const each = (test) => rooms.filter((r, i) => isRoom(r.id) && test(PIECES[r.id], info[i])).length;
  if (GUILDS[id]) return 2 * each((p) => p.guild === id);
  switch (id) {
    case 'all': return new Set(rooms.map((r) => PIECES[r.id].guild).filter(Boolean)).size === GUILD_IDS.length ? 7 : 0;
    case 'walk': return Math.min(8, Math.max(...distances(info).map((d, i) => (isRoom(rooms[i].id) ? d : 0))));
    case 'sand': return 2 * each((p, it) => it.onSand && it.finished);
    case 'dry': return each((p, it) => it.onSand) ? 0 : 6;
    case 'bent': return 2 * each((p) => ['nook', 'koon', 'bend', 'dneb'].includes(p.shape));
    case 'small': return Math.min(8, 2 * each((p) => p.cells.length <= 3));
    case 'big': return 2 * each((p) => p.cells.length >= 6);
    // Everything hangs together, so every link beyond a tree closes a loop.
    case 'loop': return Math.min(9, 3 * (info.reduce((a, it) => a + it.links, 0) / 2 - rooms.length + 1));
    case 'yard': return Math.min(8, 4 * courtyards(rooms));
    case 'done': return each((p, it) => it.finished);
    case 'gold': return Math.min(6, Math.floor(coins / 2));
    case 'pairs': return 2 * each((p, it) => new Set(it.near.map((j) => PIECES[rooms[j].id].guild).filter((g) => g && g !== p.guild)).size >= 3);
    default: throw new Error(`There is no wish ${id}.`);
  }
}

/** The score if the spring tide came in now. */
export function score(s, info = readCastle(s.rooms, s.sand)) {
  const out = {
    rooms: info.reduce((a, it) => a + it.points, 0),
    gifts: s.gifts,
    wishes: s.wishes.map((id) => wishPoints(id, s, info)),
    coins: Math.floor(s.coins / COINS_PER_POINT),
    flooded: info.filter((it) => it.floods).length,
  };
  out.total = out.rooms + out.gifts + out.wishes.reduce((a, n) => a + n, 0) + out.coins;
  return out;
}
export const rank = (points) => RANKS.findLast(([from]) => points >= from) ?? RANKS[0];

// ---------- the game ----------

/** The cells the spring tide reaches: the whole edge, and some of the next ring in. */
function coast(s) {
  const sand = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const edge = Math.min(x, y, W - 1 - x, H - 1 - y);
    if (edge === 0 || (edge === 1 && rnd(s) < 0.55)) sand.push(key(x, y));
  }
  return sand;
}

export function newGame(seed) {
  const s = { v: 2, seed, rng: seed | 0, turn: 1, coins: START_COINS, gifts: 0, digs: 0, tollFree: 0, dug: false, end: null, choices: [], events: [] };
  s.sand = coast(s);
  s.rooms = [{ id: GATE, x: 4, y: 5, r: 0, finished: false }];
  s.deck = shuffled(s, ROOM_IDS);
  s.wishDeck = shuffled(s, Object.keys(WISHES));
  s.wishes = s.wishDeck.splice(0, 3);
  s.carts = [];
  refill(s);
  return s;
}
const refill = (s) => { while (s.carts.length < CARTS && s.deck.length) s.carts.push({ id: s.deck.pop(), coins: 0 }); };

// Version 1 games stopped after 14 turns. A finished one that is still saved stays finished.
export const isOver = (s) => (Boolean(s.end) || (s.v === 1 && s.turn > 14)) && !s.choices.length;
/** What you leave on the carts in front of this one. The coins on the cart itself are yours after. */
export const toll = (s, slot) => (s.tollFree ? 0 : TOLL * slot);
export const passageCost = (s) => (s.digs ? 0 : PASSAGE_COST);

/**
 * Whether any room still to come, on a cart or behind them, can be built: as the castle
 * stands, or after one more passage. Tolls never stop it: a cart moves up until it is free.
 */
export function canBuild(s) {
  const left = [...s.carts, ...[...s.deck].reverse().map((id) => ({ id }))].map((c) => c.id);
  const fits = (rooms, ids) => ids.some((id) => placements(rooms, id).length);
  if (fits(s.rooms, left)) return true;
  // A passage that has to wait for rent lets the sea take a room first.
  const later = s.dug || passageCost(s) > s.coins ? left.slice(1) : left;
  return PASSAGE_IDS.some((id) => placements(s.rooms, id).some((p) => fits([...s.rooms, p], later)));
}

export function apply(state, action) {
  const s = structuredClone(state);
  s.events = [];
  if (isOver(s)) throw new Error('The game is over.');
  if (action.type === 'wish') {
    if (!s.choices[0]?.includes(action.id)) throw new Error('That wish is not on offer.');
    s.wishes.push(action.id);
    s.choices.shift();
    s.events.push({ type: 'wish', id: action.id });
    return s;
  }
  if (s.choices.length) throw new Error('Choose a wish first.');
  switch (action.type) {
    case 'build': {
      const cart = s.carts[action.slot];
      if (!cart) throw new Error('That cart has gone.');
      const cost = toll(s, action.slot);
      if (cost > s.coins) throw new Error(`That costs ${cost} coins and you have ${s.coins}.`);
      const place = clean(cart.id, action);
      const bad = problem(s.rooms, place);
      if (bad) throw new Error(bad);
      if (s.tollFree) { if (action.slot) s.tollFree--; } else for (const c of s.carts.slice(0, action.slot)) c.coins += TOLL;
      s.coins += cart.coins - cost;
      s.carts.splice(action.slot, 1);
      s.events.push({ type: 'build', id: cart.id, cost, found: cart.coins });
      add(s, place);
      ebb(s, action.slot > 0);
      break;
    }
    case 'passage': {
      if (!PASSAGE_IDS.includes(action.id)) throw new Error('There is no such passage.');
      if (s.dug) throw new Error('One passage per turn.');
      const cost = passageCost(s);
      if (cost > s.coins) throw new Error('You cannot afford a passage.');
      const place = clean(action.id, action);
      const bad = problem(s.rooms, place);
      if (bad) throw new Error(bad);
      if (cost) s.coins -= cost; else s.digs--;
      s.dug = true;
      s.events.push({ type: 'passage', id: action.id, cost });
      add(s, place);
      break;
    }
    case 'rent':
      s.coins += RENT;
      s.events.push({ type: 'rent', n: RENT });
      ebb(s, true);
      break;
    default:
      throw new Error('That is not a move.');
  }
  s.end = s.coins >= END_COINS ? 'coins' : canBuild(s) ? null : 'full';
  return s;
}

function clean(id, { x, y, r }) {
  if (![x, y, r].every(Number.isInteger) || r < 0 || r > 3) throw new Error('That is not a place.');
  return { id, x, y, r, finished: false };
}

/** The turn ends: the sea takes the first cart, unless you did, and new ones arrive. */
function ebb(s, takes) {
  if (takes && s.carts.length) s.events.push({ type: 'tide', ...s.carts.shift() });
  s.turn++;
  s.dug = false;
  refill(s);
}

function add(s, place) {
  s.rooms.push(place);
  const info = readCastle(s.rooms, s.sand);
  const dist = distances(info);
  const open = info.reduce((a, it) => a + it.doors.filter((d) => d.state === 'open').length, 0);
  s.rooms.forEach((r, i) => {
    if (r.finished || !info[i].finished) return;
    r.finished = true;
    const { guild } = PIECES[r.id];
    if (!guild) return;
    let got = '';
    const points = (n) => { s.gifts += n; got = `${n} ${n === 1 ? 'point' : 'points'}`; };
    if (guild === 'cooks') { s.coins += 4; got = '4 coins'; }
    if (guild === 'ghosts') points(Math.min(5, dist[i]));
    if (guild === 'knights') points(Math.min(4, open));
    if (guild === 'scholars') {
      const pair = s.wishDeck.splice(0, 2);
      if (pair.length) { s.choices.push(pair); got = 'a wish'; }
    }
    if (guild === 'beasts') { s.digs++; got = 'a free passage'; }
    if (guild === 'gardeners') { s.tollFree++; got = 'one cart without toll'; }
    s.events.push({ type: 'finished', id: r.id, room: i, guild, got });
  });
}
