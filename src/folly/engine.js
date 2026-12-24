// The rules of Folly Hill. No DOM, no clock, no Math.random: a game is a plain JSON
// object, and apply(state, seat, action) returns the next one or throws a sentence
// that can be shown to the player.

import { COMMISSIONS, GATE, LOT, MOOD_IDS, PASSAGES, ROOM, ROOMS, VISITORS, VISITOR_CAP, WEATHER } from './data.js';

export const TAGS = [4, 2, 1]; // what each player pins on the plans, every round
export const STIPEND = 2;
export const REST = 4;
export const START_COINS = 8;
export const VOUCHER = 3;
export const COINS_PER_POINT = 3;
export const FASHION = 4; // for the most rooms of a mood in fashion
export const WEATHER_BONUS = 3;
export const LENGTHS = { short: 6, full: 9 };
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
export const key = (x, y) => y * LOT + x;
const inLot = (x, y) => x >= 0 && y >= 0 && x < LOT && y < LOT;
const isPassage = (id) => ROOM[id].mood === 'passage';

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

// ---------- pieces on the lot ----------

const oriented = new Map();
/** A room's cells and doors after flipping (f) and r quarter turns, moved back to 0,0. */
export function orient(id, r = 0, f = 0) {
  const k = `${id}/${r}/${f}`;
  if (oriented.has(k)) return oriented.get(k);
  let cells = ROOM[id].cells;
  let doors = ROOM[id].doors;
  if (f) {
    cells = cells.map(([x, y]) => [-x, y]);
    doors = doors.map(([x, y, d]) => [-x, y, d % 2 ? 4 - d : d]);
  }
  for (let i = 0; i < r; i++) {
    cells = cells.map(([x, y]) => [-y, x]);
    doors = doors.map(([x, y, d]) => [-y, x, (d + 1) % 4]);
  }
  const mx = Math.min(...cells.map((c) => c[0]));
  const my = Math.min(...cells.map((c) => c[1]));
  const out = {
    cells: cells.map(([x, y]) => [x - mx, y - my]),
    doors: doors.map(([x, y, d]) => [x - mx, y - my, d]),
  };
  out.w = Math.max(...out.cells.map((c) => c[0])) + 1;
  out.h = Math.max(...out.cells.map((c) => c[1])) + 1;
  oriented.set(k, out);
  return out;
}

const signature = (o) =>
  o.cells.map(String).sort().join(';') + '|' + o.doors.map(String).sort().join(';');
const turnsOf = new Map();
/** The [r, f] pairs that give different results. */
export function turns(id) {
  if (!turnsOf.has(id)) {
    const seen = new Map();
    for (const f of [0, 1]) for (const r of [0, 1, 2, 3]) {
      const s = signature(orient(id, r, f));
      if (!seen.has(s)) seen.set(s, [r, f]);
    }
    turnsOf.set(id, [...seen.values()]);
  }
  return turnsOf.get(id);
}

const blocks = (feature) => feature === 'boulder' || feature === 'oak';

/** Which room covers each cell, and which cells have a door on which side. */
function survey(rooms) {
  const at = new Map();
  const doors = new Set();
  rooms.forEach((p, i) => {
    const o = orient(p.id, p.r, p.f);
    for (const [x, y] of o.cells) at.set(key(p.x + x, p.y + y), i);
    for (const [x, y, d] of o.doors) doors.add(key(p.x + x, p.y + y) * 4 + d);
  });
  return { at, doors };
}

/** Why this placement is illegal, or null if it is fine. */
export function problem(rooms, ground, place, map = survey(rooms)) {
  const o = orient(place.id, place.r, place.f);
  for (const [cx, cy] of o.cells) {
    const x = place.x + cx;
    const y = place.y + cy;
    if (!inLot(x, y)) return 'That is off the lot. The neighbours have been in touch.';
    if (map.at.has(key(x, y))) return 'There is already a room there.';
    if (blocks(ground[key(x, y)])) return `There is ${ground[key(x, y)] === 'oak' ? 'an old oak' : 'a boulder'} in the way.`;
  }
  for (const [cx, cy, d] of o.doors) {
    const x = place.x + cx + DX[d];
    const y = place.y + cy + DY[d];
    if (inLot(x, y) && map.doors.has(key(x, y) * 4 + ((d + 2) % 4))) return null;
  }
  return 'One of its doors has to meet a door of your house.';
}

/** Every legal placement of a room. */
export function placements(rooms, ground, id) {
  const map = survey(rooms);
  const open = [];
  for (const code of map.doors) {
    const d = code % 4;
    const cell = (code - d) / 4;
    const x = (cell % LOT) + DX[d];
    const y = Math.floor(cell / LOT) + DY[d];
    if (inLot(x, y) && !map.at.has(key(x, y)) && !blocks(ground[key(x, y)])) open.push([x, y, (d + 2) % 4]);
  }
  const out = new Map();
  for (const [r, f] of turns(id)) {
    const o = orient(id, r, f);
    for (const [x, y, d] of open) for (const [cx, cy, cd] of o.doors) {
      if (cd !== d) continue;
      const place = { id, r, f, x: x - cx, y: y - cy };
      const k = `${place.x},${place.y},${r},${f}`;
      if (!out.has(k) && !problem(rooms, ground, place, map)) out.set(k, place);
    }
  }
  return [...out.values()];
}

/**
 * Reads a house: for each room its doors ('open', 'link' or 'brick'), what it touches,
 * what it leads to, whether it is settled, and its points with the reasons.
 */
export function readHouse(rooms, ground = {}, modules = {}) {
  const map = survey(rooms);
  const info = rooms.map((p) => {
    const o = orient(p.id, p.r, p.f);
    const near = new Set();
    const linked = new Set();
    let light = 0;
    const seen = new Set();
    let oak = 0;
    const oaks = new Set();
    let spring = 0;
    let vent = 0;
    const self = map.at.get(key(p.x + o.cells[0][0], p.y + o.cells[0][1]));
    for (const [cx, cy] of o.cells) {
      const here = ground[key(p.x + cx, p.y + cy)];
      if (here === 'spring') spring++;
      if (here === 'vent') vent++;
      for (let d = 0; d < 4; d++) {
        const x = p.x + cx + DX[d];
        const y = p.y + cy + DY[d];
        if (!inLot(x, y)) continue;
        const k = key(x, y);
        const other = map.at.get(k);
        if (other === undefined) {
          if (ground[k] === 'oak' && !oaks.has(k)) { oaks.add(k); oak++; }
          if (!blocks(ground[k]) && !seen.has(k)) { seen.add(k); light++; }
        } else if (other !== self) near.add(other);
      }
    }
    const doors = o.doors.map(([cx, cy, d]) => {
      const x = p.x + cx + DX[d];
      const y = p.y + cy + DY[d];
      let state = 'open';
      if (!inLot(x, y) || blocks(ground[key(x, y)])) state = 'brick';
      else if (map.at.has(key(x, y))) {
        state = map.doors.has(key(x, y) * 4 + ((d + 2) % 4)) ? 'link' : 'brick';
        if (state === 'link') linked.add(map.at.get(key(x, y)));
      }
      return { x: p.x + cx, y: p.y + cy, d, state };
    });
    return { doors, near: [...near], linked: [...linked], light, oak, spring, vent, settled: doors.every((d) => d.state === 'link') };
  });

  info.forEach((it, i) => {
    const def = ROOM[rooms[i].id];
    const why = [];
    if (def.value) why.push([def.value, 'the room itself']);
    for (const [kind, mood, n] of def.effects) {
      const list = kind === 'door' ? it.linked : it.near;
      const count = list.filter((j) => ROOM[rooms[j].id].mood === mood).length;
      const label = mood[0].toUpperCase() + mood.slice(1);
      if (kind === 'alone') { if (!count) why.push([n, `no ${label} room touching it`]); }
      else if (count) why.push([n * count, `${count} ${label} ${count > 1 ? 'rooms' : 'room'} ${kind === 'door' ? 'through its doors' : 'touching it'}`]);
    }
    if (def.mood === 'green' && it.oak) why.push([2 * it.oak, 'an old oak next to it']);
    if (def.mood === 'damp' && it.spring) why.push([3 * it.spring, 'built over a spring']);
    if (def.mood === 'hot' && it.vent) why.push([3 * it.vent, 'built over a steam vent']);
    if (rooms[i].extra) why.push([rooms[i].extra, 'built in the right weather']);
    const bricks = it.doors.filter((d) => d.state === 'brick').length;
    it.haunted = !!(modules.ghosts && bricks && def.mood !== 'hall' && def.mood !== 'passage');
    if (it.haunted) {
      const noisy = it.near.some((j) => ROOM[rooms[j].id].mood === 'loud');
      const likes = (def.mood === 'quiet' || def.mood === 'odd') && !noisy;
      why.push(likes ? [3, 'a ghost who loves it here'] : [-1, noisy ? 'a ghost kept up by the noise' : 'a ghost who hates it here']);
    }
    if (bricks) why.push([-bricks, bricks > 1 ? `${bricks} bricked-up doors` : 'a bricked-up door']);
    it.bricks = bricks;
    it.why = why;
    it.points = why.reduce((a, w) => a + w[0], 0);
  });
  return info;
}

export const housePoints = (info) => info.reduce((a, r) => a + r.points, 0);

const settleReward = (rooms, info, i) => {
  const mood = ROOM[rooms[i].id].mood;
  if (mood === 'quiet') return info[i].near.filter((j) => ROOM[rooms[j].id].mood !== 'loud').length;
  if (mood === 'green') return Math.min(3, info[i].light);
  if (mood === 'passage') return 1;
  if (mood === 'hall') return 3;
  return 0;
};

// ---------- goals ----------

const rowsOf = (rooms) => rooms.map((p) => ROOM[p.id]);

export const visitorPoints = (id, player, info) => Math.min(VISITOR_CAP, visitorCount(id, player, info));

function visitorCount(id, player, info) {
  const defs = rowsOf(player.rooms);
  const mood = (m) => defs.filter((d) => d.mood === m).length;
  const real = (d) => MOOD_IDS.includes(d.mood);
  switch (id) {
    case 'perpetua': return 2 * mood('quiet');
    case 'brisket': return 2 * mood('loud');
    case 'ottoline': return 2 * mood('damp');
    case 'umber': return 2 * mood('hot');
    case 'tansy': return 2 * mood('green');
    case 'professor': return 2 * mood('odd');
    case 'dachshund': return mood('passage');
    case 'postman': return info.filter((r, i) => r.settled && defs[i].mood !== 'passage').length;
    case 'bricklayer': return info.reduce((a, r) => a + r.bricks, 0);
    case 'accountant': return player.coins;
    case 'twins': return 2 * pairs(player.rooms, info).filter(([a, b]) => defs[a].mood === defs[b].mood && real(defs[a])).length;
    case 'goat': {
      const b = bounds(player.rooms);
      return 2 * [b.x0 === 0, b.y0 === 0, b.x1 === LOT - 1, b.y1 === LOT - 1].filter(Boolean).length;
    }
    case 'giantess': return 2 * defs.filter((d) => real(d) && d.cells.length >= 5).length;
    case 'mouse': return 2 * defs.filter((d) => real(d) && d.cells.length <= 3).length;
    case 'collector': return MOOD_IDS.every(mood) ? 7 : 0;
    case 'hermit': return 2 * info.filter((r, i) => real(defs[i]) && r.doors.filter((d) => d.state === 'link').length === 1).length;
    default: return 0;
  }
}

export function bounds(rooms) {
  const b = { x0: LOT, y0: LOT, x1: -1, y1: -1 };
  for (const p of rooms) {
    const o = orient(p.id, p.r, p.f);
    b.x0 = Math.min(b.x0, p.x);
    b.y0 = Math.min(b.y0, p.y);
    b.x1 = Math.max(b.x1, p.x + o.w - 1);
    b.y1 = Math.max(b.y1, p.y + o.h - 1);
  }
  return b;
}

/** Each pair of connected rooms once. */
const pairs = (rooms, info) => info.flatMap((r, i) => r.linked.filter((j) => j > i).map((j) => [i, j]));

/** Doors from the front hall to every room. */
export function distances(info) {
  const dist = info.map(() => -1);
  dist[0] = 0;
  const queue = [0];
  for (const i of queue) for (const j of info[i].linked) if (dist[j] < 0) { dist[j] = dist[i] + 1; queue.push(j); }
  return dist;
}

export function commissionDone(id, player, info) {
  const defs = rowsOf(player.rooms);
  switch (id) {
    case 'palette': return new Set(defs.map((d) => d.mood).filter((m) => MOOD_IDS.includes(m))).size >= 5;
    case 'theme':
      return info.some((_, start) => {
        if (!MOOD_IDS.includes(defs[start].mood)) return false;
        const group = [start];
        for (const i of group) for (const j of info[i].linked) if (defs[j].mood === defs[start].mood && !group.includes(j)) group.push(j);
        return group.length >= 3;
      });
    case 'settled': return info.filter((r, i) => r.settled && defs[i].mood !== 'passage').length >= 5;
    case 'sprawl': {
      const b = bounds(player.rooms);
      return b.x1 - b.x0 >= 10 || b.y1 - b.y0 >= 10;
    }
    case 'walk': return distances(info).some((d, i) => d >= 7 && MOOD_IDS.includes(defs[i].mood));
    case 'spree': return player.spree >= 9;
    case 'loop': return pairs(player.rooms, info).length >= info.length;
    case 'crowd': return info.some((r) => r.near.filter((j) => defs[j].mood !== 'passage').length >= 4);
    case 'draught': return info.length >= 9 && info.reduce((a, r) => a + r.doors.filter((d) => d.state === 'open').length, 0) <= 3;
    default: return false;
  }
}

/** Points for the moods in fashion: to everyone with the most rooms of one. */
export function fashionPoints(state, seat) {
  const count = (p, mood) => p.rooms.filter((r) => ROOM[r.id].mood === mood).length;
  return state.fashion.reduce((a, mood) => {
    const most = Math.max(...state.players.map((p) => count(p, mood)));
    return a + (most && count(state.players[seat], mood) === most ? FASHION : 0);
  }, 0);
}

/** The score as it stands. `final` adds visitors, fashion and coins. */
export function score(state, seat, final = false) {
  const p = state.players[seat];
  const info = readHouse(p.rooms, state.ground, state.modules);
  const out = { house: housePoints(info), settling: p.settling, commissions: p.commissions, visitors: 0, fashion: 0, coins: 0 };
  if (final) {
    out.visitors = (p.visitors ?? []).reduce((a, v) => a + visitorPoints(v, p, info), 0);
    out.fashion = fashionPoints(state, seat);
    out.coins = Math.floor(p.coins / COINS_PER_POINT);
  }
  out.total = out.house + out.settling + out.commissions + out.visitors + out.fashion + out.coins;
  return out;
}

// ---------- the game ----------

/** seats: [{name, bot?}], modules: {weather, ghosts, ground}, length: 'short' | 'full' */
export function newGame({ seats, modules = {}, length = 'full', seed }) {
  if (seats.length < 2 || seats.length > 4) throw new Error('Folly Hill is for 2 to 4 architects.');
  const s = { v: 1, rng: seed | 0, modules, rounds: LENGTHS[length] ?? LENGTHS.full, round: 0, phase: 'greet', log: [], events: [] };
  const goals = shuffled(s, Object.keys(VISITORS));
  s.deck = shuffled(s, ROOMS.map((r) => r.id));
  s.goals = goals;
  s.weathers = shuffled(s, Object.keys(WEATHER));
  s.commissions = shuffled(s, Object.keys(COMMISSIONS)).slice(0, 3).map((id) => ({ id, by: [] }));
  s.fashion = shuffled(s, MOOD_IDS).slice(0, 2);
  s.ground = {};
  if (modules.ground) {
    // Not under the front hall or right outside its doors.
    const free = [];
    for (let y = 0; y < LOT; y++) for (let x = 0; x < LOT; x++) if (x < 3 || x > 8 || y < 3 || y > 8) free.push(key(x, y));
    const spots = shuffled(s, free);
    ['boulder', 'boulder', 'boulder', 'oak', 'oak', 'spring', 'spring', 'vent', 'vent'].forEach((f, i) => { s.ground[spots[i]] = f; });
  }
  s.players = seats.map(({ name, bot = false }) => ({
    name, bot, coins: START_COINS, settling: 0, commissions: 0, vouchers: 0, free: 0, spree: 0,
    rooms: [{ id: GATE.id, x: 5, y: 5, r: 0, f: 0, settled: false }],
    visitors: [goals.pop(), goals.pop(), goals.pop()], tags: null, offer: null,
  }));
  s.market = [];
  s.first = Math.floor(rnd(s) * seats.length);
  s.turn = s.first;
  say(s, null, 'Three visitors each. Everyone turns one away.', { type: 'greet' });
  return s;
}

function say(s, seat, text, event) {
  s.log.push({ seat, text });
  if (s.log.length > 60) s.log.shift();
  if (event) s.events.push({ seat, ...event });
}

function startRound(s) {
  s.round++;
  s.phase = 'tag';
  const n = s.players.length;
  if (s.round > 1) s.first = (s.first + 1) % n;
  s.turn = s.first;
  s.taken = 0;
  s.did = { main: false, passage: false };
  s.market = s.market.map((m) => ({ id: m.id, dust: m.dust + 1, tags: Array(n).fill(0) }));
  while (s.market.length < n + 3 && s.deck.length) s.market.push({ id: s.deck.pop(), dust: 0, tags: Array(n).fill(0) });
  say(s, null, `Round ${s.round} of ${s.rounds}.`, { type: 'round' });
  s.weather = null;
  for (const p of s.players) { p.coins += STIPEND; p.tags = null; }
  if (s.modules.weather) {
    s.weather = s.weathers.pop();
    const w = WEATHER[s.weather];
    for (const p of s.players) { p.coins += w.coins ?? 0; p.free += w.passages ?? 0; p.vouchers += w.vouchers ?? 0; }
    say(s, null, `${w.name}. ${w.text}.`, { type: 'weather', id: s.weather });
  }
}

/**
 * What a plan costs this player: the bank price and every tag on it. Tags go to whoever
 * pinned them, your own to the bank.
 */
export function price(state, seat, slot) {
  const m = state.market[slot];
  const base = Math.max(1, ROOM[m.id].cost - m.dust);
  const tags = m.tags.reduce((a, t) => a + t, 0);
  const off = state.players[seat].vouchers ? Math.min(VOUCHER, base + tags) : 0;
  return { base, tags, off, total: base + tags - off };
}

export const passageCost = (state, seat) => (state.players[seat].free ? 0 : ROOM[PASSAGES[0].id].cost);

/** Whether this seat has something to do now. */
export function mustAct(state, seat) {
  if (state.phase === 'greet') return state.players[seat].visitors.length > 2;
  if (state.phase === 'tag') return !state.players[seat].tags;
  return state.phase === 'build' && state.turn === seat;
}

export function apply(state, seat, action) {
  const s = structuredClone(state);
  s.v++;
  s.events = [];
  const p = s.players[seat];
  if (!p) throw new Error('There is no such architect.');
  if (s.phase === 'end') throw new Error('The game is over.');

  if (action.type === 'greet') {
    if (s.phase !== 'greet' || p.visitors.length < 3) throw new Error('You have already met your visitors.');
    if (!p.visitors.includes(action.id)) throw new Error('That visitor is not at the door.');
    p.visitors = p.visitors.filter((v) => v !== action.id);
    s.goals.unshift(action.id);
    if (s.players.every((q) => q.visitors.length === 2)) startRound(s);
    return s;
  }
  if (action.type === 'tag') {
    if (s.phase !== 'tag') throw new Error('This is not the time for price tags.');
    if (p.tags) throw new Error('You have already pinned your tags.');
    const slots = action.slots;
    if (!Array.isArray(slots) || slots.length !== TAGS.length || new Set(slots).size !== TAGS.length || !slots.every((i) => Number.isInteger(i) && s.market[i])) {
      throw new Error('Pin your three tags on three different plans.');
    }
    p.tags = slots;
    if (s.players.every((q) => q.tags)) {
      s.players.forEach((q, i) => q.tags.forEach((slot, t) => { s.market[slot].tags[i] = TAGS[t]; }));
      s.phase = 'build';
      say(s, null, 'The price tags are up.', { type: 'reveal' });
    }
    return s;
  }

  if (s.phase !== 'build') throw new Error('Nobody is building yet.');
  if (s.turn !== seat) throw new Error('It is not your turn.');
  if (p.offer && action.type !== 'keep') throw new Error('Your visitors are waiting. Pick one first.');

  switch (action.type) {
    case 'build': {
      if (s.did.main) throw new Error('One plan or rest per turn.');
      const m = s.market[action.slot];
      if (!m) throw new Error('That plan is gone.');
      const cost = price(s, seat, action.slot);
      if (cost.total > p.coins) throw new Error(`That costs ${cost.total} coins and you have ${p.coins}.`);
      const place = clean(m.id, action);
      const bad = problem(p.rooms, s.ground, place);
      if (bad) throw new Error(bad);
      p.coins -= cost.total;
      if (cost.off) p.vouchers--;
      p.spree = Math.max(p.spree, cost.total);
      const paid = [];
      m.tags.forEach((t, i) => { if (i !== seat && t) { s.players[i].coins += t; paid.push({ to: i, n: t }); } });
      s.market.splice(action.slot, 1);
      if (s.weather && WEATHER[s.weather].mood === ROOM[m.id].mood) place.extra = WEATHER_BONUS;
      s.did.main = true;
      say(s, seat, `built the ${ROOM[m.id].name} for ${cost.total}.`, { type: 'build', id: m.id, cost: cost.total, paid });
      add(s, seat, place);
      break;
    }
    case 'passage': {
      if (!PASSAGES.some((r) => r.id === action.id)) throw new Error('There is no such passage.');
      const free = p.free > 0;
      if (!free && s.did.passage) throw new Error('One paid passage per turn.');
      if (!free && p.coins < passageCost(s, seat)) throw new Error('You cannot afford a passage.');
      const place = clean(action.id, action);
      const bad = problem(p.rooms, s.ground, place);
      if (bad) throw new Error(bad);
      if (free) p.free--;
      else { p.coins -= passageCost(s, seat); s.did.passage = true; }
      say(s, seat, `added a ${ROOM[action.id].name.toLowerCase()}.`, { type: 'build', id: action.id, cost: 0, paid: [] });
      add(s, seat, place);
      break;
    }
    case 'rest':
      if (s.did.main) throw new Error('One plan or rest per turn.');
      p.coins += REST;
      s.did.main = true;
      say(s, seat, `rested and found ${REST} coins.`, { type: 'rest' });
      break;
    case 'keep': {
      if (!p.offer?.includes(action.id)) throw new Error('That visitor is not at the door.');
      s.goals.unshift(...p.offer.filter((v) => v !== action.id));
      p.visitors.push(action.id);
      p.offer = p.offers?.shift() ?? null;
      break;
    }
    case 'end':
      if (!s.did.main) throw new Error('Build a plan or rest first.');
      checkCommissions(s, seat);
      s.did = { main: false, passage: false };
      s.taken++;
      s.turn = (s.turn + 1) % s.players.length;
      if (s.taken === s.players.length) {
        if (s.round === s.rounds) finish(s);
        else startRound(s);
      }
      return s;
    default:
      throw new Error('That is not a move.');
  }
  checkCommissions(s, seat);
  return s;
}

function clean(id, a) {
  const n = { x: a.x, y: a.y, r: a.r, f: a.f };
  if (!Object.values(n).every(Number.isInteger) || n.r < 0 || n.r > 3 || n.f < 0 || n.f > 1) throw new Error('That is not a place.');
  return { id, ...n, settled: false };
}

/**
 * What a move leads to, without copying the whole game: for the computer, which looks at
 * hundreds of moves. test-engine.mjs checks it against apply().
 */
export function preview(state, seat, action) {
  const p = state.players[seat];
  const to = { rooms: p.rooms, info: null, coins: p.coins, vouchers: p.vouchers, free: p.free, settling: p.settling, spree: p.spree, visitors: p.visitors, offers: 0, paid: 0, slot: -1, ...state.did };
  let place = null;
  let purses = state.players.map((q) => q.coins);
  if (action.type === 'greet') to.visitors = p.visitors.filter((v) => v !== action.id);
  if (action.type === 'keep') to.visitors = [...p.visitors, action.id];
  if (action.type === 'rest') { to.coins += REST; to.main = true; }
  if (action.type === 'end') to.passage = to.main = true;
  if (action.type === 'build') {
    const m = state.market[action.slot];
    const cost = price(state, seat, action.slot);
    to.coins -= cost.total;
    if (cost.off) to.vouchers--;
    to.spree = Math.max(to.spree, cost.total);
    to.paid = cost.tags - m.tags[seat];
    purses = purses.map((c, i) => c + m.tags[i]);
    to.main = true;
    to.slot = action.slot;
    place = { id: m.id, x: action.x, y: action.y, r: action.r, f: action.f, settled: false };
    if (state.weather && WEATHER[state.weather].mood === ROOM[m.id].mood) place.extra = WEATHER_BONUS;
  }
  if (action.type === 'passage') {
    if (to.free) to.free--;
    else { to.coins -= passageCost(state, seat); to.passage = true; }
    place = { id: action.id, x: action.x, y: action.y, r: action.r, f: action.f, settled: false };
  }
  if (place) to.rooms = [...p.rooms, place];
  to.info = readHouse(to.rooms, state.ground, state.modules);
  if (place) {
    to.rooms.forEach((r, i) => {
      if (r.settled || !to.info[i].settled) return;
      const { mood, doors } = ROOM[r.id];
      to.settling += settleReward(to.rooms, to.info, i);
      if (mood === 'loud') purses = purses.map((c, j) => { if (j === seat || !c) return c; to.coins++; return c - 1; });
      if (mood === 'loud') to.coins += 2 * doors.length;
      if (mood === 'damp') to.free++;
      if (mood === 'hot') to.vouchers++;
      if (mood === 'odd') to.offers++;
    });
  }
  return to;
}

function add(s, seat, place) {
  const p = s.players[seat];
  p.rooms.push(place);
  const info = readHouse(p.rooms, s.ground, s.modules);
  p.rooms.forEach((r, i) => {
    if (r.settled || !info[i].settled) return;
    r.settled = true;
    const def = ROOM[r.id];
    const n = settleReward(p.rooms, info, i);
    p.settling += n;
    let got = `${n} ${n === 1 ? 'point' : 'points'}`;
    if (def.mood === 'loud') {
      let coins = 2 * def.doors.length;
      s.players.forEach((q, j) => { if (j !== seat && q.coins) { q.coins--; coins++; } });
      p.coins += coins;
      got = `a party, ${coins} coins`;
    }
    if (def.mood === 'damp') { p.free++; got = 'a free passage'; }
    if (def.mood === 'hot') { p.vouchers++; got = 'a voucher'; }
    if (def.mood === 'odd') {
      const offer = [s.goals.pop(), s.goals.pop()].filter(Boolean);
      got = offer.length ? 'visitors' : 'nobody: everyone is visiting already';
      if (offer.length) { if (p.offer) (p.offers ??= []).push(offer); else p.offer = offer; }
    }
    say(s, seat, `settled the ${def.name}: ${got}.`, { type: 'settle', id: r.id, room: i, mood: def.mood, got });
  });
}

function checkCommissions(s, seat) {
  const p = s.players[seat];
  const info = readHouse(p.rooms, s.ground, s.modules);
  for (const c of s.commissions) {
    if (c.by.includes(seat) || !commissionDone(c.id, p, info)) continue;
    const n = c.by.length ? 2 : 5;
    c.by.push(seat);
    p.commissions += n;
    say(s, seat, `won “${COMMISSIONS[c.id].name}”: ${n} points.`, { type: 'commission', id: c.id, n });
  }
}

function finish(s) {
  s.phase = 'end';
  s.final = s.players.map((_, i) => score(s, i, true));
  const best = [...s.players.keys()].sort((a, b) => s.final[b].total - s.final[a].total || s.players[b].coins - s.players[a].coins);
  s.winner = best[0];
  say(s, s.winner, `wins with ${s.final[s.winner].total} points.`, { type: 'end' });
}

/** The state as one seat may see it. seat null: a spectator. */
export function view(state, seat) {
  const s = structuredClone(state);
  delete s.rng;
  delete s.goals;
  delete s.weathers;
  s.deck = s.deck.length;
  s.seat = seat;
  if (s.phase !== 'end') {
    s.players.forEach((p, i) => {
      if (i === seat) return;
      p.visitors = p.visitors.map(() => null);
      p.offer = p.offer && p.offer.map(() => null);
      delete p.offers;
      if (s.phase === 'tag') p.tags = p.tags && [];
    });
  }
  return s;
}
