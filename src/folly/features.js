// A position as numbers, for the network. Change anything here and the network has to
// be trained again (scripts/folly/train.sh): the order and scale are part of what it learned.

import { COMMISSIONS, LOT, MOOD_IDS, ROOM, VISITORS } from './data.js';
import { bounds, distances, housePoints, key, orient, visitorPoints } from './engine.js';

const VISITOR_IDS = Object.keys(VISITORS);
const COMMISSION_IDS = Object.keys(COMMISSIONS);
export const FEATURES = 116;

/** The points on show, which the network's prediction is added to. */
export const shown = (state, seat, to) => housePoints(to.info) + to.settling + state.players[seat].commissions;

/** Writes the features of `to` (from engine.preview) into `out`. */
export function features(state, seat, to, out) {
  let n = 0;
  const put = (v) => { out[n++] = v; };
  const { rooms, info } = to;
  const defs = rooms.map((r) => ROOM[r.id]);
  const left = state.rounds - state.round;
  const others = state.players.filter((_, i) => i !== seat);

  put(left / 9); put(left === 0 ? 1 : 0); put(left === 1 ? 1 : 0); put(left === 2 ? 1 : 0);
  for (const k of [2, 3, 4]) put(state.players.length === k ? 1 : 0);
  for (const m of ['weather', 'ghosts', 'ground']) put(state.modules[m] ? 1 : 0);
  put(to.main ? 1 : 0); put(to.main && !to.passage ? 1 : 0);
  put(to.coins / 10); put(Math.min(to.coins, 6) / 6); put(to.vouchers / 2); put(to.free / 2); put(to.offers);

  const open = info.map((r) => r.doors.filter((d) => d.state === 'open').length);
  const count = (list, mood) => list.filter((r) => ROOM[r.id].mood === mood).length;
  for (const mood of MOOD_IDS) {
    let [all, settled, nearly, later] = [0, 0, 0, 0];
    defs.forEach((d, i) => {
      if (d.mood !== mood) return;
      all++;
      if (info[i].settled) settled++;
      else if (!info[i].bricks) { if (open[i] === 1) nearly++; else later++; }
    });
    put(all / 3); put(settled / 3); put(nearly / 2); put(later / 2);
    put(state.fashion.includes(mood) ? 0.5 + (all - Math.max(...others.map((q) => count(q.rooms, mood)))) / 2 : 0);
  }
  const passages = defs.flatMap((d, i) => (d.mood === 'passage' ? [i] : []));
  put(passages.length / 5); put(passages.filter((i) => open[i] === 1 && !info[i].bricks).length / 2);
  put(open[0] / 4); put(info[0].settled ? 1 : 0); put(info[0].bricks / 2);

  // Doors, and how many of them have some room to build outside.
  const used = new Set(rooms.flatMap((p) => orient(p.id, p.r, p.f).cells.map(([x, y]) => key(p.x + x, p.y + y))));
  const empty = (x, y) => x >= 0 && y >= 0 && x < LOT && y < LOT && !used.has(key(x, y)) && !['oak', 'boulder'].includes(state.ground[key(x, y)]);
  let airy = 0;
  let openAll = 0;
  for (const r of info) for (const d of r.doors) {
    if (d.state !== 'open') continue;
    openAll++;
    const [dx, dy] = [[0, -1], [1, 0], [0, 1], [-1, 0]][d.d];
    let free = 0;
    for (const a of [1, 2, 3]) for (const b of [-1, 0, 1]) if (empty(d.x + dx * a + dy * b, d.y + dy * a + dx * b)) free++;
    airy += free / 9;
  }
  put(openAll / 6); put(airy / 6); put(info.reduce((a, r) => a + r.bricks, 0) / 3);
  put(housePoints(info) / 40); put(to.settling / 15); put(used.size / 80);

  for (const v of VISITOR_IDS) {
    const has = to.visitors.includes(v);
    put(has ? 1 : 0); put(has ? visitorPoints(v, to, info) / 8 : 0);
  }
  for (const id of COMMISSION_IDS) {
    const c = state.commissions.find((q) => q.id === id);
    put(!c || c.by.includes(seat) ? 0 : c.by.length ? 0.4 : 1);
  }
  let chain = 0;
  const done = new Set();
  defs.forEach((d, i) => {
    if (done.has(i) || !MOOD_IDS.includes(d.mood)) return;
    const group = [i];
    done.add(i);
    for (const a of group) for (const b of info[a].linked) if (!done.has(b) && defs[b].mood === d.mood) { done.add(b); group.push(b); }
    chain = Math.max(chain, group.length);
  });
  const real = (i) => MOOD_IDS.includes(defs[i].mood);
  const b = bounds(rooms);
  put(chain / 3); put(Math.max(...distances(info).map((d, i) => (real(i) ? d : 0))) / 7);
  put(new Set(defs.map((d) => d.mood)).size / 8); put(info.filter((r, i) => r.settled && defs[i].mood !== 'passage').length / 5);
  put(Math.max(...info.map((r) => r.near.filter((j) => defs[j].mood !== 'passage').length)) / 4);
  put((b.x1 - b.x0) / 11); put((b.y1 - b.y0) / 11);
  put(info.reduce((a, r) => a + r.linked.length, 0) / 2 >= info.length ? 1 : 0); put(rooms.length / 9); put(to.spree / 9);

  for (const mood of MOOD_IDS) put(state.market.filter((m, i) => i !== to.slot && ROOM[m.id].mood === mood).length / 2);
  put(state.market.length / 7);
  return n;
}
