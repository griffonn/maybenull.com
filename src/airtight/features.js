// A position as numbers, for the network. Change anything here and the network has to
// be trained again (scripts/airtight/train.sh): the order and scale are part of what it learned.

import { CONTRACTS, TYPE_IDS } from './data.js';
import { bounds, countType, isModule, key, kindsNear, orient, progress, stationPoints } from './engine.js';
import { piece } from './modules.js';

const CONTRACT_IDS = Object.keys(CONTRACTS);
export const FEATURES = 81;
/** Each mode has its own network. Airtight's doesn't need the last ten: only Airtight Classic has effects that reach further, and docking. */
export const INPUTS = { random: 71, classic: 81 };

/** The points on show, which the network's prediction is added to. */
export const shown = (state, seat, to) => stationPoints(to.info) + to.sealing + state.players[seat].contracts;

/** Writes the features of `to` (from engine.preview) into `out`. */
export function features(state, seat, to, out) {
  let n = 0;
  const put = (v) => { out[n++] = v; };
  const { rooms, info } = to;
  const defs = rooms.map((r) => piece(r.id));
  const left = state.rounds - state.round;
  const others = state.players.filter((_, i) => i !== seat);

  put(left / 8); put(left === 0 ? 1 : 0); put(left === 1 ? 1 : 0); put(left === 2 ? 1 : 0);
  for (const k of [2, 3, 4]) put(state.players.length === k ? 1 : 0);
  put(to.acts); put(to.tube ? 0 : 1);
  put(to.coins / 10); put(Math.min(to.coins, 6) / 6); put(to.free / 2);

  const open = info.map((r) => r.hatches.filter((d) => d.state === 'open').length);
  for (const type of TYPE_IDS) {
    let [all, tight, nearly, later, wanted] = [0, 0, 0, 0, 0];
    defs.forEach((d, i) => {
      // Space next to modules that care about this type: pleasure if positive, trouble if negative.
      if (d.effect?.reach === 'near' && d.effect.type === type) wanted += d.effect.n * Math.min(info[i].empty, 6);
      if (d.type !== type) return;
      all++;
      if (info[i].airtight) tight++;
      else if (!info[i].blocked) { if (open[i] === 1) nearly++; else later++; }
    });
    put(all / 3); put(tight / 3); put(nearly / 2); put(later / 2); put(wanted / 20);
    put(state.demand.includes(type) ? 0.5 + (all - Math.max(...others.map((q) => countType(q, type)))) / 2 : 0);
  }
  const tubes = defs.flatMap((d, i) => (d.type === 'tube' ? [i] : []));
  put(tubes.length / 5); put(open[0] / 4); put(info[0].blocked / 2);

  // Hatches, and how much room there is to build outside them.
  const used = new Set(rooms.flatMap((p) => orient(p.id, p.r, p.f).cells.map(([x, y]) => key(p.x + x, p.y + y))));
  const empty = (x, y) => !used.has(key(x, y));
  let airy = 0;
  let openAll = 0;
  for (const r of info) for (const d of r.hatches) {
    if (d.state !== 'open') continue;
    openAll++;
    const [dx, dy] = [[0, -1], [1, 0], [0, 1], [-1, 0]][d.d];
    let free = 0;
    for (const a of [1, 2, 3]) for (const b of [-1, 0, 1]) if (empty(d.x + dx * a + dy * b, d.y + dy * a + dx * b)) free++;
    airy += free / 9;
  }
  put(openAll / 6); put(airy / 6); put(info.reduce((a, r) => a + r.blocked, 0) / 3); put(used.size / 80);

  // The contracts that still pay this player, and how far along each is.
  for (const id of CONTRACT_IDS) {
    const c = state.contracts.find((q) => q.id === id);
    const pays = !c || c.by.includes(seat) ? 0 : c.by.length ? 0.4 : 1;
    const [now, needed] = pays ? progress(id, rooms, info) : [0, 1];
    put(pays); put(pays * Math.min(1, now / needed));
  }
  const b = bounds(rooms);
  put((b.x1 - b.x0 + b.y1 - b.y0) / 22);

  for (const type of TYPE_IDS) put(state.market.filter((m, i) => i !== to.slot && piece(m.id).type === type).length / 2);
  put(rooms.filter((r) => isModule(r.id)).length / 9); put(defs.reduce((a, d) => a + d.hatches.length, 0) / 25);
  put(state.market.length / 7); put(Math.min(...state.players.map((p, i) => (i === seat ? 99 : p.coins))) / 10);

  // Effects that reach further: what one more module of each type would bring wherever it goes,
  // and what the types still missing around the showpieces would.
  for (const type of TYPE_IDS) put(defs.reduce((a, d) => a + (d.effect?.reach === 'station' && d.effect.type === type ? d.effect.n : 0), 0) / 3);
  put(defs.reduce((a, d, i) => a + (d.effect?.reach === 'kinds' ? d.effect.n * Math.min(5 - kindsNear(rooms, info[i]).size, info[i].empty) : 0), 0) / 10);

  // Docking: the points it brings now, the doors still open (all, and by what a dock there would pay), and doors for sale.
  let [paid, doors, waiting] = [0, 0, 0];
  info.forEach((r, i) => {
    const e = defs[i].effect;
    const open = doorsIn(r.hatches.filter((d) => d.state === 'open'));
    doors += open;
    if (e?.reach === 'dock') { paid += e.n * r.docks; waiting += e.n * open; }
  });
  put(paid / 10); put(doors / 4); put(waiting / 10);
  put(state.market.filter((m, i) => i !== to.slot && doorsIn(piece(m.id).hatches.map(([x, y, d]) => ({ x, y, d })))).length / 4);
  return n;
}

/** Pairs of hatches side by side on the same wall. */
function doorsIn(hatches) {
  let n = 0;
  for (const a of hatches) if (hatches.some((b) => b.d === a.d && (a.d % 2 ? b.x === a.x && b.y === a.y + 1 : b.y === a.y && b.x === a.x + 1))) n++;
  return n;
}
