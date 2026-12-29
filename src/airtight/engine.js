// The rules of Airtight. No DOM, no clock, no Math.random: a game is a plain JSON
// object, and apply(state, seat, action) returns the next one or throws a sentence
// that can be shown to the player.

import { CONTRACTS, TYPE_IDS } from './data.js';
import { HUB, TUBES, TUBE_COST, design, emptyBags, isCorner, newDeck, piece } from './modules.js';

/**
 * There are no printed prices. Everyone pins the tags 1, 2, 3 … one on every module for sale, and a module costs what the others
 * pinned on it, paid to them; your own tag costs you nothing. A module that nobody buys gets a coin from the bank every round,
 * for whoever buys it later. Coins also come from scavenging and airtight engines, and score nothing at the end.
 */
export const START_COINS = 12;
export const REST = 5; // coins found by scavenging instead of building
export const STALE = 2; // rounds an unsold module stays for before it goes to scrap
/** The tags each player pins this round. The first of a player's slots takes the first of these. */
export const tagValues = (state) => state.market.map((_, i) => state.market.length - i);
/** Goes up when the rules change so that a saved game can't be carried on. */
export const RULES = 2;
export const DEMAND = 4; // for the most modules of a type in demand
/** Goes up when the modules of Airtight Classic are redrawn: a saved game holds only their names. */
export const SET_VERSION = 3;
/** What a Flagship of Airtight Classic pays on top, when it becomes airtight. */
export const FLAGSHIP = 6;
export const ROUNDS = { 2: 9, 3: 9, 4: 8 };
export const FIRST = 5; // contract points
export const LATER = 2;
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
// Space has no edge. A cell is one number, so that sets of them are quick. Everything has to be connected to the hub, so
// no station gets anywhere near FAR cells away from it.
const FAR = 2000;
const ROW = 2 * FAR;
export const key = (x, y) => (y + FAR) * ROW + x + FAR;
/** Not a tube and not the hub. */
export const isModule = (id) => id.includes('.');

// ---------- random ----------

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

/** Which piece covers each cell, and which cells have a hatch on which side. */
function survey(rooms) {
  const at = new Map();
  const hatches = new Set();
  const corners = new Set(); // cells of round rooms where they touch nothing
  rooms.forEach((p, i) => {
    const o = orient(p.id, p.r, p.f);
    const def = piece(p.id);
    for (const [x, y] of o.cells) {
      at.set(key(p.x + x, p.y + y), i);
      if (isCorner(def, x, y)) corners.add(key(p.x + x, p.y + y));
    }
    for (const [x, y, d] of o.hatches) hatches.add(key(p.x + x, p.y + y) * 4 + d);
  });
  return { at, hatches, corners };
}

/** Why this placement is illegal, or null if it is fine. */
export function problem(rooms, place, map = survey(rooms)) {
  const o = orient(place.id, place.r, place.f);
  for (const [cx, cy] of o.cells) {
    const x = place.x + cx;
    const y = place.y + cy;
    if (map.at.has(key(x, y))) return 'There is already something there.';
  }
  for (const [cx, cy, d] of o.hatches) {
    const x = place.x + cx + DX[d];
    const y = place.y + cy + DY[d];
    if (map.hatches.has(key(x, y) * 4 + ((d + 2) % 4))) return null;
  }
  return 'One of its hatches has to meet a hatch of your station.';
}

/** Every legal placement of a piece. */
export function placements(rooms, id) {
  const map = survey(rooms);
  const open = [];
  for (const code of map.hatches) {
    const d = code % 4;
    const cell = (code - d) / 4;
    const x = (cell % ROW) - FAR + DX[d];
    const y = Math.floor(cell / ROW) - FAR + DY[d];
    if (!map.at.has(key(x, y))) open.push([x, y, (d + 2) % 4]);
  }
  const out = new Map();
  for (const [r, f] of turns(id)) {
    const o = orient(id, r, f);
    for (const [x, y, d] of open) for (const [cx, cy, cd] of o.hatches) {
      if (cd !== d) continue;
      const place = { id, r, f, x: x - cx, y: y - cy };
      const k = `${place.x},${place.y},${r},${f}`;
      if (!out.has(k) && !problem(rooms, place, map)) out.set(k, place);
    }
  }
  return [...out.values()];
}

/**
 * Reads a station: for each piece its hatches ('open', 'link' or 'blocked'), what it touches,
 * what it leads to, whether it is airtight, and its points with the reasons.
 */
export function readStation(rooms) {
  const map = survey(rooms);
  const info = rooms.map((p, self) => {
    const o = orient(p.id, p.r, p.f);
    const near = new Set();
    const linked = new Set();
    const beside = new Set();
    for (const [cx, cy] of o.cells) for (let d = 0; d < 4; d++) {
      const x = p.x + cx + DX[d];
      const y = p.y + cy + DY[d];
      if (map.corners.has(key(p.x + cx, p.y + cy)) || map.corners.has(key(x, y))) continue;
      const other = map.at.get(key(x, y));
      if (other === undefined) beside.add(key(x, y));
      else if (other !== self) near.add(other);
    }
    const hatches = o.hatches.map(([cx, cy, d]) => {
      const x = p.x + cx + DX[d];
      const y = p.y + cy + DY[d];
      let state = 'open';
      if (map.at.has(key(x, y))) {
        state = map.hatches.has(key(x, y) * 4 + ((d + 2) % 4)) ? 'link' : 'blocked';
        if (state === 'link') linked.add(map.at.get(key(x, y)));
      }
      return { x: p.x + cx, y: p.y + cy, d, state };
    });
    return { hatches, near: [...near], linked: [...linked], empty: beside.size, airtight: hatches.every((d) => d.state === 'link') };
  });
  info.forEach((it, i) => {
    const { value, effect } = piece(rooms[i].id);
    const why = [];
    if (value) why.push([value, 'on the card']);
    if (effect?.reach === 'kinds') {
      const count = kindsNear(rooms, it).size;
      if (count) why.push([effect.n * count, `for ${count} ${count > 1 ? 'types' : 'type'} touching it`]);
    } else if (effect) {
      const count = (effect.reach === 'station' ? rooms : it.near.map((j) => rooms[j])).filter((r) => piece(r.id).type === effect.type).length;
      if (count) why.push([effect.n * count, `for ${count} ${effect.type}${count > 1 && effect.type !== 'quarters' ? 's' : ''} ${effect.reach === 'station' ? 'in the station' : 'touching it'}`]);
    }
    it.blocked = it.hatches.filter((d) => d.state === 'blocked').length;
    if (it.blocked) why.push([-it.blocked, it.blocked > 1 ? `for ${it.blocked} blocked hatches` : 'for a blocked hatch']);
    it.why = why;
    it.points = why.reduce((a, w) => a + w[0], 0);
  });
  return info;
}

/** The different types of module that touch a piece. */
export const kindsNear = (rooms, it) => new Set(it.near.filter((j) => isModule(rooms[j].id)).map((j) => piece(rooms[j].id).type));

export const stationPoints = (info) => info.reduce((a, r) => a + r.points, 0);

/** The points a piece pays at the moment it becomes airtight. */
export function sealPoints(rooms, info, i) {
  const { type, flagship } = piece(rooms[i].id);
  const extra = flagship ? FLAGSHIP : 0;
  if (type === 'quarters') return extra + Math.min(4, info[i].near.length);
  if (type === 'garden') return extra + Math.min(4, info[i].empty);
  return extra;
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

/** How far a station is on each contract: [now, needed]. */
export function progress(id, rooms, info) {
  const real = rooms.map((r) => isModule(r.id));
  const types = rooms.map((r) => piece(r.id).type);
  switch (id) {
    case 'rainbow': return [new Set(types.filter((_, i) => real[i])).size, 5];
    case 'cluster': {
      let most = 0;
      const done = new Set();
      rooms.forEach((_, i) => {
        if (!real[i] || done.has(i)) return;
        const group = [i];
        done.add(i);
        for (const a of group) for (const b of info[a].near) if (!done.has(b) && types[b] === types[i]) { done.add(b); group.push(b); }
        most = Math.max(most, group.length);
      });
      return [most, 3];
    }
    case 'tight': return [info.filter((r, i) => real[i] && r.airtight).length, 6];
    case 'span': {
      const b = bounds(rooms);
      return [Math.max(b.x1 - b.x0, b.y1 - b.y0) + 1, 11];
    }
    case 'ring': return [info.reduce((a, r) => a + r.linked.length, 0) / 2 - info.length + 1, 2]; // everything is connected, so every link beyond a tree closes a ring
    case 'hug': return [Math.max(...info.map((r, i) => (real[i] ? r.near.filter((j) => real[j]).length : 0))), 4];
    default: return [0, 1];
  }
}

export const countType = (player, type) => player.rooms.filter((r) => piece(r.id).type === type).length;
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
  if (mode === 'classic') Object.assign(s, { set: SET_VERSION, deck: newDeck((list) => shuffled(s, list)) });
  else Object.assign(s, { bags: emptyBags(), made: 0 });
  s.contracts = shuffled(s, Object.keys(CONTRACTS)).slice(0, 3).map((id) => ({ id, by: [] }));
  s.demand = shuffled(s, TYPE_IDS).slice(0, 2);
  s.players = seats.map(({ name, bot = false }) => ({
    name, bot, coins: START_COINS, sealing: 0, contracts: 0, free: 0, tags: null,
    rooms: [{ id: HUB.id, x: 5, y: 5, r: 0, f: 0, airtight: false }],
  }));
  s.market = [];
  s.first = s.opener = Math.floor(rnd(s) * seats.length);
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
  // What nobody bought stays for a while, then goes to scrap. dust: how many rounds it has waited, and the coins the bank has put on it.
  s.market = s.market.filter((m) => m.dust < STALE).map((m) => ({ id: m.id, dust: m.dust + 1, tags: Array(n).fill(0) }));
  while (s.market.length < n + 3) s.market.push({ id: s.deck ? s.deck.pop() : design(() => rnd(s), s.bags, ++s.made), dust: 0, tags: Array(n).fill(0) });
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

export function apply(state, seat, action) {
  const s = structuredClone(state);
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
  return { id, ...n, airtight: false };
}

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
    place = { id: m.id, x: action.x, y: action.y, r: action.r, f: action.f, airtight: false };
  }
  if (action.type === 'tube') {
    if (to.free) to.free--;
    else { to.coins -= TUBE_COST; to.tube = true; to.paid = TUBE_COST; }
    place = { id: action.id, x: action.x, y: action.y, r: action.r, f: action.f, airtight: false };
  }
  if (place) to.rooms = [...p.rooms, place];
  to.info = readStation(to.rooms);
  if (place) {
    to.rooms.forEach((r, i) => {
      if (r.airtight || !to.info[i].airtight) return;
      const { type, hatches } = piece(r.id);
      to.sealing += sealPoints(to.rooms, to.info, i);
      if (type === 'engine') to.coins += 2 * hatches.length;
      if (type === 'tank') to.free++;
      if (type === 'reactor') to.acts++;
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
    const { type, hatches, name, flagship } = piece(r.id);
    const n = sealPoints(p.rooms, info, i);
    p.sealing += n;
    let got = '';
    if (type === 'quarters' || type === 'garden') got = `${n} ${n === 1 ? 'point' : 'points'}`;
    if (type === 'engine') { p.coins += 2 * hatches.length; got = `${2 * hatches.length} coins`; }
    if (type === 'tank') { p.free++; got = 'a free tube'; }
    if (type === 'reactor') { s.did.acts++; got = 'one more action'; }
    if (flagship && type !== 'quarters' && type !== 'garden') got = `${got} and ${n} points`;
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
  const s = structuredClone(state);
  delete s.rng;
  delete s.deck;
  delete s.bags;
  s.seat = seat;
  if (s.phase === 'tag') s.players.forEach((p, i) => { if (i !== seat) p.tags = p.tags && []; });
  return s;
}
