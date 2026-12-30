// A position as numbers, for the network. Change anything here and the network has to
// be trained again (scripts/airtight/train.sh): the order and scale are part of what it learned.

import { CONTRACTS, TYPE_IDS } from './data.js';
import { bounds, countType, demandPoints, isModule, kindsNear, orderOf, orient, progress, score, stationPoints } from './engine.js';
import { DX, DY } from './grid.js';
import { piece } from './modules.js';

const CONTRACT_IDS = Object.keys(CONTRACTS);
export const FEATURES = 84;
/** Each mode has its own network. Airtight's doesn't need the last ten: only Airtight Classic has effects that reach further, and Flagships. */
export const INPUTS = { random: 74, classic: 84 };

/** Everyone's score in a position, and how many modules of each type they have. Kept, because every move of a turn is compared with the same one. */
const known = new WeakMap();
function knownOf(state) {
  let it = known.get(state);
  if (!it) {
    known.set(state, (it = {
      scores: state.players.map((_, i) => score(state, i).total),
      types: state.players.map((p) => TYPE_IDS.map((type) => countType(p, type))),
    }));
  }
  return it;
}

/** The points on show, which the network's prediction is added to. */
export const shown = (state, seat, to) => stationPoints(to.info) + to.sealing + state.players[seat].contracts;

// The computer writes out hundreds of positions for every move, so what it takes to do that is made once and reused.
const TYPE_AT = Object.fromEntries(TYPE_IDS.map((type, t) => [type, t]));
const TYPES = TYPE_IDS.length;
const defs = [];
const open = []; // open hatches of each piece
const [all, tight, nearly, later, wanted, anywhere, forSale] = Array.from({ length: 7 }, () => new Float64Array(TYPES));
// The cells the station covers: a cell is taken if it carries the current stamp. The grid wraps around further out than a station reaches.
const used = new Int32Array(1 << 18);
let stamp = 0;
const cellAt = (x, y) => ((y & 511) << 9) | (x & 511);

/** Writes the features of `to` (from engine.preview) into `out`. */
export function features(state, seat, to, out) {
  let n = 0;
  const { rooms, info } = to;
  const { players, market } = state;
  const { scores, types } = knownOf(state);
  const count = rooms.length;
  const left = state.rounds - state.round;

  out[n++] = left / 8; out[n++] = left === 0 ? 1 : 0; out[n++] = left === 1 ? 1 : 0; out[n++] = left === 2 ? 1 : 0;
  for (let k = 2; k <= 4; k++) out[n++] = players.length === k ? 1 : 0;
  out[n++] = to.acts; out[n++] = to.tube ? 0 : 1;
  out[n++] = to.coins / 10; out[n++] = Math.min(to.coins, 6) / 6; out[n++] = to.free / 2;

  defs.length = open.length = count;
  all.fill(0); tight.fill(0); nearly.fill(0); later.fill(0); wanted.fill(0); anywhere.fill(0); forSale.fill(0);
  let tubes = 0;
  let modules = 0;
  let allHatches = 0;
  for (let i = 0; i < count; i++) {
    const d = (defs[i] = piece(rooms[i].id));
    const { hatches, empty, airtight, blocked } = info[i];
    let doors = 0;
    for (let k = 0; k < hatches.length; k++) if (hatches[k].state === 'open') doors++;
    open[i] = doors;
    // Space next to modules that care about a type: pleasure if positive, trouble if negative.
    if (d.effect?.reach === 'near') wanted[TYPE_AT[d.effect.type]] += d.effect.n * Math.min(empty, 6);
    if (d.effect?.reach === 'station') anywhere[TYPE_AT[d.effect.type]] += d.effect.n;
    if (d.type === 'tube') tubes++;
    if (isModule(rooms[i].id)) modules++;
    allHatches += d.hatches.length;
    const t = TYPE_AT[d.type];
    if (t === undefined) continue;
    all[t]++;
    if (airtight) tight[t]++;
    else if (!blocked) { if (doors === 1) nearly[t]++; else later[t]++; }
  }
  for (let t = 0; t < TYPES; t++) {
    let most = 0;
    for (let i = 0; i < players.length; i++) if (i !== seat) most = Math.max(most, types[i][t]);
    out[n++] = all[t] / 3; out[n++] = tight[t] / 3; out[n++] = nearly[t] / 2; out[n++] = later[t] / 2; out[n++] = wanted[t] / 20;
    out[n++] = state.demand.includes(TYPE_IDS[t]) ? 0.5 + (all[t] - most) / 2 : 0;
  }
  out[n++] = tubes / 5; out[n++] = open[0] / 4; out[n++] = info[0].blocked / 2;

  // Hatches, and how much room there is to build outside them.
  stamp++;
  let covered = 0;
  for (let i = 0; i < count; i++) {
    const p = rooms[i];
    const { cells } = orient(p.id, p.r, p.f);
    for (let k = 0; k < cells.length; k++) {
      const c = cellAt(p.x + cells[k][0], p.y + cells[k][1]);
      if (used[c] !== stamp) { used[c] = stamp; covered++; }
    }
  }
  let airy = 0;
  let openAll = 0;
  let blocked = 0;
  for (let i = 0; i < count; i++) {
    const { hatches } = info[i];
    blocked += info[i].blocked;
    for (let k = 0; k < hatches.length; k++) {
      const d = hatches[k];
      if (d.state !== 'open') continue;
      openAll++;
      const dx = DX[d.d];
      const dy = DY[d.d];
      let free = 0;
      for (let a = 1; a <= 3; a++) for (let b = -1; b <= 1; b++) if (used[cellAt(d.x + dx * a + dy * b, d.y + dy * a + dx * b)] !== stamp) free++;
      airy += free / 9;
    }
  }
  out[n++] = openAll / 6; out[n++] = airy / 6; out[n++] = blocked / 3; out[n++] = covered / 80;

  // The contracts that still pay this player, and how far along each is.
  for (let k = 0; k < CONTRACT_IDS.length; k++) {
    const id = CONTRACT_IDS[k];
    let c;
    for (let j = 0; j < state.contracts.length; j++) if (state.contracts[j].id === id) c = state.contracts[j];
    const pays = !c || c.by.includes(seat) ? 0 : c.by.length ? 0.4 : 1;
    let part = 0;
    if (pays) {
      const done = progress(id, rooms, info);
      part = Math.min(1, done[0] / done[1]);
    }
    out[n++] = pays; out[n++] = pays * part;
  }
  const b = bounds(rooms);
  out[n++] = (b.x1 - b.x0 + b.y1 - b.y0) / 22;

  let flagshipsForSale = 0;
  for (let i = 0; i < market.length; i++) {
    if (i === to.slot) continue;
    const m = piece(market[i].id);
    forSale[TYPE_AT[m.type]]++;
    if (m.flagship) flagshipsForSale++;
  }
  for (let t = 0; t < TYPES; t++) out[n++] = forSale[t] / 2;
  out[n++] = modules / 9; out[n++] = allHatches / 25;
  let poorest = 99;
  for (let i = 0; i < players.length; i++) if (i !== seat) poorest = Math.min(poorest, players[i].coins);
  out[n++] = market.length / 7; out[n++] = poorest / 10;

  // Catch-up order: when this player builds now, and where this position leaves them for the next round.
  const mine = shown(state, seat, to) + demandPoints(state, seat, rooms);
  let ahead = 0;
  let last = Infinity;
  for (let i = 0; i < players.length; i++) {
    if (i === seat) continue;
    const t = scores[i];
    ahead += t > mine ? 1 : t === mine ? 0.5 : 0;
    last = Math.min(last, t);
  }
  out[n++] = orderOf(state).indexOf(seat) / (players.length - 1);
  out[n++] = ahead / (players.length - 1);
  out[n++] = (mine - last) / 20;

  // Effects that reach further: what one more module of each type would bring wherever it goes,
  // and what the types still missing around the showpieces would.
  for (let t = 0; t < TYPES; t++) out[n++] = anywhere[t] / 3;
  let kinds = 0;
  for (let i = 0; i < count; i++) if (defs[i].effect?.reach === 'kinds') kinds += defs[i].effect.n * Math.min(5 - kindsNear(rooms, info[i]).size, info[i].empty);
  out[n++] = kinds / 10;

  // Flagships: how many this player has that can still become airtight, the hatches they lack, how many are airtight, and those for sale.
  let [waiting, lacking, sealed] = [0, 0, 0];
  for (let i = 0; i < count; i++) {
    if (!defs[i].flagship) continue;
    if (info[i].airtight) sealed++;
    else if (!info[i].blocked) { waiting++; lacking += open[i]; }
  }
  out[n++] = waiting / 2; out[n++] = lacking / 4; out[n++] = sealed / 2;
  out[n++] = flagshipsForSale / 2;
  return n;
}
