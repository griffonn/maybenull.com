// The rules of Airtight. No DOM, no clock, no Math.random: a game is a plain JSON
// object, and apply(state, seat, action) returns the next one or throws a sentence
// that can be shown to the player.

import { CONTRACTS, TYPE_IDS } from './data.js';
import { DX, DY } from './grid.js';
import { HUB, TUBES, TUBE_COST, design, emptyBags, isCorner, newDeck, piece } from './modules.js';
import { next, shuffled } from './random.js';

/**
 * There are no printed prices. Everyone pins the tags 1, 2, 3 … one on every module for sale, and a module costs what the others
 * pinned on it, paid to them; your own tag costs you nothing. A module that nobody buys gets a coin from the bank every round,
 * for whoever buys it later. Coins also come from scavenging and airtight engines, and score nothing at the end.
 */
export const START_COINS = 8;
export const REST = 5; // coins found by scavenging instead of building
/** The tags each player pins this round. The first of a player's slots takes the first of these. */
export const tagValues = (state) => state.market.map((_, i) => state.market.length - i);
/** Goes up when the rules change so that a saved game can't be carried on. */
export const RULES = 3;
export const DEMAND = 4; // for the most modules of a type in demand
/** Goes up when the modules of Airtight Classic are redrawn: a saved game holds only their names. */
export const SET_VERSION = 4;
/** What a Flagship of Airtight Classic pays on top, when it becomes airtight. */
export const FLAGSHIP = 6;
export const ROUNDS = { 2: 9, 3: 9, 4: 8 };
export const FIRST = 5; // contract points
export const LATER = 2;
// Space has no edge. A cell is one number, so that sets of them are quick. Everything has to be connected to the hub, so
// no station gets anywhere near FAR cells away from it.
const FAR = 2000;
const ROW = 2 * FAR;
export const key = (x, y) => (y + FAR) * ROW + x + FAR;
/** Not a tube and not the hub. */
export const isModule = (id) => id.includes('.');

// ---------- pieces on the grid ----------

let oriented = new Map();
/** A piece's cells and hatches after flipping (f) and r quarter turns, moved back to 0,0. */
export function orient(id, r = 0, f = 0) {
  const p = piece(id);
  let all = oriented.get(p.form);
  if (!all) {
    if (oriented.size > 5000) oriented = new Map();
    oriented.set(p.form, (all = []));
  }
  return (all[r + 4 * f] ??= turned(p, r, f));
}
function turned({ cells, hatches }, r, f) {
  if (f) {
    cells = cells.map(([x, y]) => [-x, y]);
    hatches = hatches.map(([x, y, d]) => [-x, y, d % 2 ? 4 - d : d]);
  }
  for (let i = 0; i < r; i++) {
    cells = cells.map(([x, y]) => [-y, x]);
    hatches = hatches.map(([x, y, d]) => [-y, x, (d + 1) % 4]);
  }
  const mx = Math.min(...cells.map((c) => c[0]));
  const my = Math.min(...cells.map((c) => c[1]));
  const out = {
    cells: cells.map(([x, y]) => [x - mx, y - my]),
    hatches: hatches.map(([x, y, d]) => [x - mx, y - my, d]),
  };
  out.w = Math.max(...out.cells.map((c) => c[0])) + 1;
  out.h = Math.max(...out.cells.map((c) => c[1])) + 1;
  return out;
}

const signature = (o) => o.cells.map(String).sort().join(';') + '|' + o.hatches.map(String).sort().join(';');
let turnsOf = new Map();
/** The [r, f] pairs that give different results. */
export function turns(id) {
  const { form } = piece(id);
  if (!turnsOf.has(form)) {
    const seen = new Map();
    for (const f of [0, 1]) for (const r of [0, 1, 2, 3]) {
      const s = signature(orient(id, r, f));
      if (!seen.has(s)) seen.set(s, [r, f]);
    }
    turnsOf.set(form, [...seen.values()]);
  }
  return turnsOf.get(form);
}

// ---------- the board ----------

// The computer asks about hundreds of stations for every move, so they are not kept in Maps: there is one board, and a
// station is laid on it, read and lifted off again. It wraps around at SIDE, further than any station can reach.
const SIDE = 512;
const owner = new Int16Array(SIDE * SIDE); // which piece covers a cell, counted from 1
const doors = new Uint8Array(SIDE * SIDE); // a bit for each side with a hatch, and CORNER
const CORNER = 16; // a cell of a round room where it touches nothing
const cellAt = (x, y) => (y & (SIDE - 1)) * SIDE + (x & (SIDE - 1));
const shapesOf = (rooms) => rooms.map((p) => orient(p.id, p.r, p.f)); // before laying, so that a bad id leaves the board clean

function lay(rooms, shapes, from = 0) {
  for (let i = from; i < rooms.length; i++) {
    const p = rooms[i];
    const { cells, hatches } = shapes[i];
    const def = piece(p.id);
    for (let k = 0; k < cells.length; k++) {
      const c = cellAt(p.x + cells[k][0], p.y + cells[k][1]);
      owner[c] = i + 1;
      if (isCorner(def, cells[k][0], cells[k][1])) doors[c] |= CORNER;
    }
    for (let k = 0; k < hatches.length; k++) doors[cellAt(p.x + hatches[k][0], p.y + hatches[k][1])] |= 1 << hatches[k][2];
  }
}

function lift(rooms, shapes) {
  for (let i = 0; i < rooms.length; i++) {
    const { cells } = shapes[i];
    for (let k = 0; k < cells.length; k++) {
      const c = cellAt(rooms[i].x + cells[k][0], rooms[i].y + cells[k][1]);
      owner[c] = doors[c] = 0;
    }
  }
}

/** Why a piece of this shape can't go at x, y of the station on the board, or null if it can. */
function refusal({ cells, hatches }, x, y) {
  for (let k = 0; k < cells.length; k++) if (owner[cellAt(x + cells[k][0], y + cells[k][1])]) return 'There is already something there.';
  for (let k = 0; k < hatches.length; k++) {
    const d = hatches[k][2];
    if (doors[cellAt(x + hatches[k][0] + DX[d], y + hatches[k][1] + DY[d])] & (1 << ((d + 2) % 4))) return null;
  }
  return 'One of its hatches has to meet a hatch of your station.';
}

/** Why this placement is illegal, or null if it is fine. */
export function problem(rooms, place) {
  const o = orient(place.id, place.r, place.f);
  // Far out, the board would wrap around to the station.
  if (rooms.length && Math.max(Math.abs(place.x - rooms[0].x), Math.abs(place.y - rooms[0].y)) >= SIDE / 2) return 'One of its hatches has to meet a hatch of your station.';
  const shapes = shapesOf(rooms);
  lay(rooms, shapes);
  const why = refusal(o, place.x, place.y);
  lift(rooms, shapes);
  return why;
}

/** Every legal placement of a piece. */
export function placements(rooms, id) {
  const all = turns(id);
  const shapes = shapesOf(rooms);
  lay(rooms, shapes);
  const open = []; // x, y and the side a new hatch has to be on, for every hatch with nothing in front
  for (let i = 0; i < rooms.length; i++) {
    const { hatches } = shapes[i];
    for (let k = 0; k < hatches.length; k++) {
      const d = hatches[k][2];
      const x = rooms[i].x + hatches[k][0] + DX[d];
      const y = rooms[i].y + hatches[k][1] + DY[d];
      if (!owner[cellAt(x, y)]) open.push(x, y, (d + 2) % 4);
    }
  }
  const out = [];
  const seen = new Set();
  for (const [r, f] of all) {
    const o = orient(id, r, f);
    seen.clear();
    for (let i = 0; i < open.length; i += 3) for (let k = 0; k < o.hatches.length; k++) {
      const hatch = o.hatches[k];
      if (hatch[2] !== open[i + 2]) continue;
      const x = open[i] - hatch[0];
      const y = open[i + 1] - hatch[1];
      const at = cellAt(x, y);
      if (seen.has(at) || refusal(o, x, y)) continue;
      seen.add(at);
      out.push({ id, r, f, x, y });
    }
  }
  lift(rooms, shapes);
  return out;
}

// ---------- reading a station ----------

const mark = new Int32Array(SIDE * SIDE); // to count each empty cell once
let marks = 0;
/** What piece `self` of the station on the board touches, and the state of its hatches. */
function look(p, { cells, hatches }, self) {
  const near = [];
  const linked = [];
  let empty = 0;
  marks++;
  for (let k = 0; k < cells.length; k++) {
    const cx = p.x + cells[k][0];
    const cy = p.y + cells[k][1];
    if (doors[cellAt(cx, cy)] & CORNER) continue;
    for (let d = 0; d < 4; d++) {
      const c = cellAt(cx + DX[d], cy + DY[d]);
      if (doors[c] & CORNER) continue;
      const other = owner[c] - 1;
      if (other < 0) {
        if (mark[c] !== marks) { mark[c] = marks; empty++; }
      } else if (other !== self && !near.includes(other)) near.push(other);
    }
  }
  let airtight = true;
  const states = new Array(hatches.length);
  for (let k = 0; k < hatches.length; k++) {
    const d = hatches[k][2];
    const x = p.x + hatches[k][0];
    const y = p.y + hatches[k][1];
    const c = cellAt(x + DX[d], y + DY[d]);
    let state = 'open';
    if (owner[c]) {
      state = doors[c] & (1 << ((d + 2) % 4)) ? 'link' : 'blocked';
      if (state === 'link' && !linked.includes(owner[c] - 1)) linked.push(owner[c] - 1);
    }
    if (state !== 'link') airtight = false;
    states[k] = { x, y, d, state };
  }
  return { hatches: states, near, linked, empty, airtight };
}

/**
 * Reads a station: for each piece its hatches ('open', 'link' or 'blocked'), what it touches,
 * what it leads to, whether it is airtight, and its points with the reasons.
 */
export function readStation(rooms) {
  const shapes = shapesOf(rooms);
  lay(rooms, shapes);
  const info = new Array(rooms.length);
  for (let i = 0; i < rooms.length; i++) info[i] = look(rooms[i], shapes[i], i);
  lift(rooms, shapes);
  for (let i = 0; i < rooms.length; i++) rate(rooms, info[i], i);
  return info;
}

// The computer tries one piece after another on the same station, and a new piece only changes what the pieces beside it
// touch (look() must keep to that; points are worked out afresh for every piece, and may depend on anything). So the last look at a station is kept, with where its pieces lay, in case the caller has changed them since.
const looked = new WeakMap();
function lookedAt(rooms) {
  let was = looked.get(rooms);
  if (was && was.at.length === rooms.length && was.at.every((q, i) => same(q, rooms[i]))) return was.info;
  looked.set(rooms, (was = { at: rooms.map((p) => ({ ...p })), info: readStation(rooms) }));
  return was.info;
}
const same = (a, b) => a.id === b.id && a.x === b.x && a.y === b.y && a.r === b.r && a.f === b.f;

/** readStation([...rooms, place]), only quicker. The hatches and lists of pieces away from `place` are shared between calls. */
export function readWith(rooms, place) {
  const before = lookedAt(rooms);
  const all = [...rooms, place];
  const shapes = shapesOf(all);
  const { cells } = shapes[rooms.length];
  lay(rooms, shapes);
  for (let k = 0; k < cells.length; k++) {
    if (!owner[cellAt(place.x + cells[k][0], place.y + cells[k][1])]) continue;
    lift(rooms, shapes);
    return readStation(all); // on top of another piece, which nothing legal is
  }
  lay(all, shapes, rooms.length);
  let beside = 0; // a bit for each piece beside the new one
  for (let k = 0; k < cells.length; k++) for (let d = 0; d < 4; d++) {
    const other = owner[cellAt(place.x + cells[k][0] + DX[d], place.y + cells[k][1] + DY[d])];
    if (other) beside |= 1 << ((other - 1) & 31);
  }
  const info = new Array(all.length);
  for (let i = 0; i < all.length; i++) {
    const it = before[i];
    info[i] = i === rooms.length || beside & (1 << (i & 31)) ? look(all[i], shapes[i], i)
      : { hatches: it.hatches, near: it.near, linked: it.linked, empty: it.empty, airtight: it.airtight };
  }
  lift(all, shapes);
  for (let i = 0; i < all.length; i++) rate(all, info[i], i);
  return info;
}

/** Adds the points of piece i, with the reasons, to what look() found. */
function rate(rooms, it, i) {
  const { value, effect } = piece(rooms[i].id);
  const why = [];
  if (value) why.push([value, 'on the card']);
  if (effect?.reach === 'kinds') {
    const count = kindsNear(rooms, it).size;
    if (count) why.push([effect.n * count, `for ${count} ${count > 1 ? 'types' : 'type'} touching it`]);
  } else if (effect) {
    const all = effect.reach === 'station';
    let count = 0;
    for (let k = 0, end = all ? rooms.length : it.near.length; k < end; k++) if (piece(rooms[all ? k : it.near[k]].id).type === effect.type) count++;
    if (count) why.push([effect.n * count, `for ${count} ${effect.type}${count > 1 && effect.type !== 'quarters' ? 's' : ''} ${all ? 'in the station' : 'touching it'}`]);
  }
  let blocked = 0;
  for (let k = 0; k < it.hatches.length; k++) if (it.hatches[k].state === 'blocked') blocked++;
  it.blocked = blocked;
  if (blocked) why.push([-blocked, blocked > 1 ? `for ${blocked} blocked hatches` : 'for a blocked hatch']);
  it.why = why;
  let points = 0;
  for (let k = 0; k < why.length; k++) points += why[k][0];
  it.points = points;
}

/** The different types of module that touch a piece. */
export const kindsNear = (rooms, it) => new Set(it.near.filter((j) => isModule(rooms[j].id)).map((j) => piece(rooms[j].id).type));

export function stationPoints(info) {
  let sum = 0;
  for (let i = 0; i < info.length; i++) sum += info[i].points;
  return sum;
}

/** The points a piece pays at the moment it becomes airtight. */
export function sealPoints(rooms, info, i) {
  const { type, flagship } = piece(rooms[i].id);
  const extra = flagship ? FLAGSHIP : 0;
  if (type === 'quarters') return extra + Math.min(4, info[i].near.length);
  if (type === 'garden') return extra + Math.min(4, info[i].empty);
  return extra;
}

/** What becoming airtight gives: coins, free tubes, actions, and the words for all of it. `points`: from sealPoints. */
export function sealReward({ type, hatches, flagship }, points) {
  const coins = type === 'engine' ? 2 * hatches.length : 0;
  const free = type === 'tank' ? 1 : 0;
  const acts = type === 'reactor' ? 1 : 0;
  const scored = `${points} ${points === 1 ? 'point' : 'points'}`;
  let text = { quarters: scored, garden: scored, tank: 'a free tube', engine: `${coins} coins`, reactor: 'one more action' }[type] ?? '';
  if (flagship && type !== 'quarters' && type !== 'garden') text += ` and ${scored}`;
  return { coins, free, acts, text };
}

// ---------- goals ----------

export function bounds(rooms) {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const p of rooms) {
    const o = orient(p.id, p.r, p.f);
    b.x0 = Math.min(b.x0, p.x);
    b.y0 = Math.min(b.y0, p.y);
    b.x1 = Math.max(b.x1, p.x + o.w - 1);
    b.y1 = Math.max(b.y1, p.y + o.h - 1);
  }
  return b;
}

/** Hatches from the hub to every piece. */
export function distances(info) {
  const dist = info.map(() => -1);
  dist[0] = 0;
  const queue = [0];
  for (const i of queue) for (const j of info[i].linked) if (dist[j] < 0) { dist[j] = dist[i] + 1; queue.push(j); }
  return dist;
}

const group = []; // reused: the computer counts contracts for every move it looks at
/** How far a station is on each contract: [now, needed]. */
export function progress(id, rooms, info) {
  const n = rooms.length;
  switch (id) {
    case 'rainbow': {
      const seen = [];
      for (let i = 0; i < n; i++) if (isModule(rooms[i].id)) { const { type } = piece(rooms[i].id); if (!seen.includes(type)) seen.push(type); }
      return [seen.length, 5];
    }
    case 'cluster': {
      let most = 0;
      const counted = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        if (counted[i] || !isModule(rooms[i].id)) continue;
        const { type } = piece(rooms[i].id);
        group.length = 1;
        group[0] = i;
        counted[i] = 1;
        for (let done = 0; done < group.length; done++) {
          const { near } = info[group[done]];
          for (let k = 0; k < near.length; k++) {
            const b = near[k];
            if (!counted[b] && piece(rooms[b].id).type === type) { counted[b] = 1; group.push(b); }
          }
        }
        most = Math.max(most, group.length);
      }
      return [most, 3];
    }
    case 'tight': {
      let tight = 0;
      for (let i = 0; i < info.length; i++) if (info[i].airtight && isModule(rooms[i].id)) tight++;
      return [tight, 6];
    }
    case 'span': {
      const b = bounds(rooms);
      return [Math.max(b.x1 - b.x0, b.y1 - b.y0) + 1, 11];
    }
    case 'ring': { // everything is connected, so every link beyond a tree closes a ring
      let links = 0;
      for (let i = 0; i < info.length; i++) links += info[i].linked.length;
      return [links / 2 - info.length + 1, 2];
    }
    case 'hug': {
      let most = 0;
      for (let i = 0; i < info.length; i++) {
        if (!isModule(rooms[i].id)) continue;
        const { near } = info[i];
        let touching = 0;
        for (let k = 0; k < near.length; k++) if (isModule(rooms[near[k]].id)) touching++;
        most = Math.max(most, touching);
      }
      return [most, 4];
    }
    default: return [0, 1];
  }
}

export function countType(player, type) {
  let count = 0;
  for (let i = 0; i < player.rooms.length; i++) if (piece(player.rooms[i].id).type === type) count++;
  return count;
}
/** Points for the types in demand: to everyone who has the most modules of one. `rooms`: if this seat had these. */
export function demandPoints(state, seat, rooms = state.players[seat].rooms) {
  return state.demand.reduce((a, type) => {
    const own = countType({ rooms }, type);
    return a + (own && state.players.every((p, i) => i === seat || countType(p, type) <= own) ? DEMAND : 0);
  }, 0);
}

/** The score if the game ended now. Nothing is hidden. */
export function score(state, seat) {
  const p = state.players[seat];
  const out = {
    station: stationPoints(readStation(p.rooms)), airtight: p.sealing, contracts: p.contracts,
    demand: demandPoints(state, seat),
  };
  out.total = out.station + out.airtight + out.contracts + out.demand;
  return out;
}

// ---------- the game ----------

/** seats: [{name, bot?}]. mode: 'random' (Airtight) or 'classic' (Airtight Classic). */
export function newGame({ seats, seed, mode = 'random' }) {
  if (seats.length < 2 || seats.length > 4) throw new Error('Airtight is for 2 to 4 players.');
  const s = { v: 1, rules: RULES, mode, rng: seed | 0, rounds: ROUNDS[seats.length], round: 0, phase: 'tag', log: [], events: [] };
  if (mode === 'classic') Object.assign(s, { set: SET_VERSION, deck: newDeck((list) => shuffled(() => next(s), list)) });
  else Object.assign(s, { bags: emptyBags(), made: 0 });
  s.contracts = shuffled(() => next(s), Object.keys(CONTRACTS)).slice(0, 3).map((id) => ({ id, by: [] }));
  s.demand = shuffled(() => next(s), TYPE_IDS).slice(0, 2);
  s.players = seats.map(({ name, bot = false }) => ({
    name, bot, coins: START_COINS, sealing: 0, contracts: 0, free: 0, tags: null,
    rooms: [{ id: HUB.id, x: 5, y: 5, r: 0, f: 0, airtight: false }],
  }));
  s.market = [];
  s.first = s.opener = Math.floor(next(s) * seats.length);
  startRound(s);
  return s;
}

function say(s, seat, text, event) {
  s.log.push({ seat, text });
  if (s.log.length > 60) s.log.shift();
  if (event) s.events.push({ seat, ...event });
}

const newDid = () => ({ acts: 1, any: false, tube: false });
function startRound(s) {
  s.round++;
  s.phase = 'tag';
  const n = s.players.length;
  s.taken = 0;
  s.did = newDid();
  // What nobody bought stays until someone does. dust: how many rounds it has waited, and the coins the bank has put on it.
  s.market = s.market.map((m) => ({ id: m.id, dust: m.dust + 1, tags: Array(n).fill(0) }));
  while (s.market.length < n + 3) s.market.push({ id: s.deck ? s.deck.pop() : design(() => next(s), s.bags, ++s.made), dust: 0, tags: Array(n).fill(0) });
  for (const p of s.players) p.tags = null;
  s.order = catchUp(s);
  s.turn = s.first = s.order[0];
  say(s, null, `Round ${s.round} of ${s.rounds}.`, { type: 'round' });
}

/**
 * Who builds when, this round. Round one goes clockwise from a seat drawn at random. After that
 * it is catch-up order: the fewest points build first, then the fewest coins, and if that is a tie
 * too, clockwise from a seat that moves on every round.
 */
function catchUp(s) {
  const n = s.players.length;
  const opener = (s.opener ??= s.first); // games saved before catch-up order have none
  const clockwise = s.players.map((_, k) => (opener + s.round - 1 + k) % n);
  if (s.round === 1) return clockwise;
  const points = s.players.map((_, i) => score(s, i).total);
  return clockwise.sort((a, b) => points[a] - points[b] || s.players[a].coins - s.players[b].coins);
}
/** The seats in the order they build this round. */
export const orderOf = (state) => state.order ?? state.players.map((_, k) => (state.first + k) % state.players.length);

/**
 * What a module costs `seat`. due: every tag the others pinned on it. bonus: the bank's coins lying on it, which the buyer takes.
 * total: due less bonus, so below zero if the module brings more than it costs.
 */
export function price(state, slot, seat) {
  const m = state.market[slot];
  const due = m.tags.reduce((a, t, i) => a + (i === seat ? 0 : t), 0);
  return { due, bonus: m.dust, total: due - m.dust };
}
export const tubeCost = (state, seat) => (state.players[seat].free ? 0 : TUBE_COST);

/** Whether this seat has something to do now. */
export function mustAct(state, seat) {
  if (state.phase === 'tag') return !state.players[seat].tags;
  return state.phase === 'build' && state.turn === seat;
}

/** A state is plain JSON, and copying it this way takes a fifth of what structuredClone does. */
function copy(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(copy);
  const out = {};
  for (const k in value) out[k] = copy(value[k]);
  return out;
}

export function apply(state, seat, action) {
  const s = copy(state);
  s.v++;
  s.events = [];
  const p = s.players[seat];
  if (!p) throw new Error('There is no such player.');
  if (s.phase === 'end') throw new Error('The game is over.');

  if (action.type === 'tag') {
    if (s.phase !== 'tag') throw new Error('This is not the time for price tags.');
    if (p.tags) throw new Error('You have already pinned your tags.');
    const { slots } = action;
    const values = tagValues(s);
    if (!Array.isArray(slots) || slots.length !== values.length || new Set(slots).size !== values.length || !slots.every((i) => Number.isInteger(i) && s.market[i])) {
      throw new Error('Pin one tag on every module.');
    }
    p.tags = slots;
    if (s.players.every((q) => q.tags)) {
      s.players.forEach((q, i) => q.tags.forEach((slot, t) => { s.market[slot].tags[i] = values[t]; }));
      s.phase = 'build';
      say(s, null, 'The price tags are up.', { type: 'reveal' });
    }
    return s;
  }

  if (s.phase !== 'build') throw new Error('Nobody is building yet.');
  if (s.turn !== seat) throw new Error('It is not your turn.');
  switch (action.type) {
    case 'build': {
      if (!s.did.acts) throw new Error('You have had your action.');
      const m = s.market[action.slot];
      if (!m) throw new Error('That module is gone.');
      const cost = price(s, action.slot, seat).total;
      if (cost > p.coins) throw new Error(`That costs ${cost} coins and you have ${p.coins}.`);
      const place = clean(m.id, action);
      const bad = problem(p.rooms, place);
      if (bad) throw new Error(bad);
      p.coins -= cost;
      const paid = [];
      m.tags.forEach((t, i) => { if (i !== seat && t) { s.players[i].coins += t; paid.push({ to: i, n: t }); } });
      s.market.splice(action.slot, 1);
      s.did.acts--;
      s.did.any = true;
      say(s, seat, `added the ${piece(m.id).name} for ${cost}.`, { type: 'build', id: m.id, cost, paid });
      add(s, seat, place);
      break;
    }
    case 'tube': {
      if (!TUBES.some((r) => r.id === action.id)) throw new Error('There is no such tube.');
      const cost = tubeCost(s, seat);
      if (cost && s.did.tube) throw new Error('One paid tube per turn.');
      if (cost > p.coins) throw new Error('You cannot afford a tube.');
      const place = clean(action.id, action);
      const bad = problem(p.rooms, place);
      if (bad) throw new Error(bad);
      // The coins for a tube go to the next player along, so that they stay in the game.
      const paid = cost ? [{ to: (seat + 1) % s.players.length, n: cost }] : [];
      if (cost) { p.coins -= cost; s.did.tube = true; for (const { to, n } of paid) s.players[to].coins += n; } else p.free--;
      say(s, seat, `added a tube (${piece(action.id).name.toLowerCase()}).`, { type: 'build', id: action.id, cost: 0, paid });
      add(s, seat, place);
      break;
    }
    case 'rest':
      if (!s.did.acts) throw new Error('You have had your action.');
      p.coins += REST;
      s.did.acts--;
      s.did.any = true;
      say(s, seat, `went scavenging and found ${REST} coins.`, { type: 'rest' });
      break;
    case 'end':
      if (!s.did.any) throw new Error('Add a module or go scavenging first.');
      s.did = newDid();
      s.taken++;
      s.turn = orderOf(s)[s.taken % s.players.length];
      if (s.taken === s.players.length) {
        if (s.round === s.rounds) finish(s);
        else startRound(s);
      }
      return s;
    default:
      throw new Error('That is not a move.');
  }
  checkContracts(s, seat);
  return s;
}

function clean(id, a) {
  const n = { x: a.x, y: a.y, r: a.r, f: a.f };
  if (!Object.values(n).every((v) => Number.isInteger(v) && Math.abs(v) < FAR / 2) || n.r < 0 || n.r > 3 || n.f < 0 || n.f > 1) throw new Error('That is not a place.');
  return placed(id, n);
}
/** A piece as it lies in a station, before anyone has looked at its hatches. */
const placed = (id, { x, y, r, f }) => ({ id, x, y, r, f, airtight: false });

/**
 * What a move leads to, without copying the whole game: for the computer, which looks at
 * hundreds of moves. test-engine.mjs checks it against apply().
 */
export function preview(state, seat, action) {
  const p = state.players[seat];
  const to = { rooms: p.rooms, info: null, coins: p.coins, free: p.free, sealing: p.sealing, paid: 0, slot: -1, ...state.did };
  let place = null;
  if (action.type === 'rest') { to.coins += REST; to.acts--; }
  if (action.type === 'end') { to.acts = 0; to.tube = true; }
  if (action.type === 'build') {
    const m = state.market[action.slot];
    const { due, total } = price(state, action.slot, seat);
    to.coins -= total;
    to.paid = due;
    to.acts--;
    to.slot = action.slot;
    place = placed(m.id, action);
  }
  if (action.type === 'tube') {
    if (to.free) to.free--;
    else { to.coins -= TUBE_COST; to.tube = true; to.paid = TUBE_COST; }
    place = placed(action.id, action);
  }
  if (place) {
    to.rooms = [...p.rooms, place];
    to.info = readWith(p.rooms, place);
  } else to.info = readStation(p.rooms);
  if (place) {
    to.rooms.forEach((r, i) => {
      if (r.airtight || !to.info[i].airtight) return;
      const points = sealPoints(to.rooms, to.info, i);
      const { coins, free, acts } = sealReward(piece(r.id), points);
      to.sealing += points;
      to.coins += coins;
      to.free += free;
      to.acts += acts;
    });
  }
  return to;
}

/** What a contract pays this seat if it is done now. */
const pays = (c) => (c.by.length ? LATER : FIRST);

/**
 * How many points a move adds to the score at once, from what preview() says about it. Without coins: those come and go.
 * test-engine.mjs checks it against apply().
 */
export function gain(state, seat, to) {
  const p = state.players[seat];
  const won = state.contracts.filter((c) => {
    if (c.by.includes(seat)) return false;
    const [now, needed] = progress(c.id, to.rooms, to.info);
    return now >= needed;
  });
  const out = {
    station: stationPoints(to.info) - stationPoints(readStation(p.rooms)), airtight: to.sealing - p.sealing,
    contracts: won.reduce((a, c) => a + pays(c), 0), demand: demandPoints(state, seat, to.rooms) - demandPoints(state, seat), won: won.map((c) => c.id),
  };
  out.total = out.station + out.airtight + out.contracts + out.demand;
  return out;
}

/** Everywhere this seat could put a module that is for sale, the spot that adds the most points first. */
export function spots(state, seat, slot) {
  return placements(state.players[seat].rooms, state.market[slot].id).map((place) => {
    const to = preview(state, seat, { type: 'build', slot, ...place });
    const blocked = to.info.reduce((a, r) => a + r.blocked, 0);
    const tight = to.info.filter((r) => r.airtight).length;
    return { ...place, gain: gain(state, seat, to).total, blocked, tight };
  }).sort((a, b) => b.gain - a.gain || a.blocked - b.blocked || b.tight - a.tight);
}

function add(s, seat, place) {
  const p = s.players[seat];
  p.rooms.push(place);
  const info = readStation(p.rooms);
  p.rooms.forEach((r, i) => {
    if (r.airtight || !info[i].airtight) return;
    r.airtight = true;
    const def = piece(r.id);
    const { type, name } = def;
    const n = sealPoints(p.rooms, info, i);
    const { coins, free, acts, text: got } = sealReward(def, n);
    p.sealing += n;
    p.coins += coins;
    p.free += free;
    s.did.acts += acts;
    const event = { type: 'seal', id: r.id, room: i, kind: type, got };
    if (got) say(s, seat, `made the ${name} airtight: ${got}.`, event);
    else s.events.push({ seat, ...event });
  });
}

function checkContracts(s, seat) {
  const p = s.players[seat];
  const info = readStation(p.rooms);
  for (const c of s.contracts) {
    if (c.by.includes(seat)) continue;
    const [now, needed] = progress(c.id, p.rooms, info);
    if (now < needed) continue;
    const n = pays(c);
    c.by.push(seat);
    p.contracts += n;
    say(s, seat, `won “${CONTRACTS[c.id].name}”: ${n} points.`, { type: 'contract', id: c.id, n });
  }
}

function finish(s) {
  s.phase = 'end';
  s.final = s.players.map((_, i) => score(s, i));
  // Most points wins, and a tie is shared.
  const best = Math.max(...s.final.map((f) => f.total));
  s.winners = s.players.flatMap((_, i) => (s.final[i].total === best ? [i] : []));
  if (s.winners.length > 1) say(s, null, `A tie between ${s.winners.map((i) => s.players[i].name).join(' and ')}, with ${s.final[s.winners[0]].total} points.`, { type: 'end' });
  else say(s, s.winners[0], `wins with ${s.final[s.winners[0]].total} points.`, { type: 'end' });
}

/** The state as one seat may see it: nothing about modules to come, nor where others pin their tags. */
export function view(state, seat) {
  const s = copy(state);
  delete s.rng;
  delete s.deck;
  delete s.bags;
  s.seat = seat;
  if (s.phase === 'tag') s.players.forEach((p, i) => { if (i !== seat) p.tags = p.tags && []; });
  return s;
}
