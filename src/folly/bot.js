// The computer architects. Two ways to judge a move:
//   thinkMove   a small neural network (mind.js) predicts the final score of every
//               position this turn can lead to, and the best one is played;
//   botMove     a few rules of thumb. They taught the first network, they still choose
//               the price tags, and they step in if the network can't load.
// Both only read what a person in that seat could see.

import { housePoints, passageCost, placements, preview, price, readHouse, visitorPoints } from './engine.js';
import { FEATURES, features, shown } from './features.js';
import { PASSAGES as KINDS, ROOM } from './data.js';

/** What each visitor is worth at the end of an average game (printed by test-engine.mjs). */
const USUAL = { perpetua: 5.5, brisket: 5, ottoline: 5, umber: 5.5, tansy: 5, professor: 6, dachshund: 5.5, postman: 6, bricklayer: 3, accountant: 3, twins: 3, goat: 6, giantess: 6, mouse: 6.5, collector: 1.5, hermit: 5 };

const PAID = 0.15; // how much a coin in a rival's pocket hurts, in points
const SETTLE = { quiet: 2.5, loud: 2.5, damp: 2, hot: 2.5, green: 3, odd: 4, passage: 1, hall: 3 };

function worth(state, player, rooms) {
  const info = readHouse(rooms, state.ground, state.modules);
  let v = housePoints(info);
  let open = 0;
  const left = state.rounds - state.round;
  info.forEach((r, i) => {
    const doors = r.doors.filter((d) => d.state === 'open').length;
    open += doors;
    const gain = SETTLE[ROOM[rooms[i].id].mood];
    if (r.settled) v += rooms[i].settled ? 0 : gain;
    else if (!r.bricks) v += (gain * 0.35 * Math.min(1, left / 3)) / Math.max(1, doors);
  });
  v += Math.min(open, 5) * 0.3 * Math.min(1, left / 3);
  for (const id of player.visitors) if (id) v += visitorPoints(id, { ...player, rooms }, info) * 0.9;
  return v;
}

/** The best spot for a room, and how much better the house gets. */
export function bestSpot(state, seat, id) {
  const p = state.players[seat];
  const before = worth(state, p, p.rooms);
  let best = null;
  for (const place of placements(p.rooms, state.ground, id)) {
    const gain = worth(state, p, [...p.rooms, { ...place, settled: false }]) - before;
    if (!best || gain > best.gain) best = { ...place, gain };
  }
  return best;
}

/** Every sensible move for this seat, apart from pinning tags. */
export function moves(state, seat) {
  const p = state.players[seat];
  if (state.phase === 'greet') return p.visitors.map((id) => ({ type: 'greet', id }));
  if (p.offer) return p.offer.map((id) => ({ type: 'keep', id }));
  const out = [];
  if (state.did.main) out.push({ type: 'end' });
  else {
    out.push({ type: 'rest' });
    state.market.forEach((m, slot) => {
      if (price(state, seat, slot).total > p.coins) return;
      for (const { x, y, r, f } of placements(p.rooms, state.ground, m.id)) out.push({ type: 'build', slot, x, y, r, f });
    });
  }
  const cost = passageCost(state, seat);
  if (state.did.main && (!cost || (!state.did.passage && p.coins >= cost))) {
    for (const { id } of KINDS) for (const { x, y, r, f } of placements(p.rooms, state.ground, id)) out.push({ type: 'passage', id, x, y, r, f });
  }
  return out;
}

/** Tag what the others want, and a little of what I want, to scare them off it. */
function pinTags(state, seat, random) {
  const want = state.market.map((m) =>
    state.players.reduce((a, _, i) => a + (bestSpot(state, i, m.id)?.gain ?? 0) * (i === seat ? 0.15 : 1 / (state.players.length - 1)), 0) + random() * 2.5);
  const order = want.map((w, i) => [w, i]).sort((a, b) => b[0] - a[0]);
  return { type: 'tag', slots: order.slice(0, 3).map((o) => o[1]) };
}

/**
 * The network's move. `judge` takes the features of many positions in one Float32Array
 * and gives back the points each of them should still bring. `explore` is for training: how often
 * to try a move that only looks almost as good.
 */
export async function thinkMove(state, seat, judge, { random = Math.random, explore = 0, onPick } = {}) {
  if (state.phase === 'tag') return pinTags(state, seat, random);
  const list = moves(state, seat);
  const outcomes = list.map((m) => preview(state, seat, m));
  const batch = new Float32Array(list.length * FEATURES);
  outcomes.forEach((o, i) => features(state, seat, o, batch.subarray(i * FEATURES, (i + 1) * FEATURES)));
  const values = await judge(batch, list.length);
  const score = outcomes.map((o, i) => shown(state, seat, o) + values[i] - PAID * o.paid);
  let best = 0;
  for (let i = 1; i < list.length; i++) if (score[i] > score[best]) best = i;
  if (random() < explore) {
    const close = score.flatMap((v, i) => (v > score[best] - 4 ? [i] : []));
    best = close[Math.floor(random() * close.length)];
  }
  onPick?.(batch.subarray(best * FEATURES, (best + 1) * FEATURES), outcomes[best]);
  return list[best];
}

/** The rule-of-thumb move, for when the network isn't there. `state` is view(state, seat). */
export function botMove(state, seat, random = Math.random) {
  const p = state.players[seat];
  if (state.phase === 'greet') {
    const [id] = [...p.visitors].sort((a, b) => USUAL[a] - USUAL[b]);
    return { type: 'greet', id };
  }
  if (state.phase === 'tag') {
    return pinTags(state, seat, random);
  }
  if (p.offer) {
    const info = readHouse(p.rooms, state.ground, state.modules);
    const [id] = [...p.offer].sort((a, b) => visitorPoints(b, p, info) - visitorPoints(a, p, info));
    return { type: 'keep', id };
  }
  const left = state.rounds - state.round;
  const coin = left ? 0.45 : 0.2;
  if (!state.did.main) {
    let best = { gain: 4 * coin, action: { type: 'rest' } };
    state.market.forEach((m, slot) => {
      const cost = price(state, seat, slot).total;
      if (cost > p.coins) return;
      const spot = bestSpot(state, seat, m.id);
      if (!spot) return;
      const gain = spot.gain - cost * coin + random() * 0.5;
      if (gain > best.gain) best = { gain, action: { type: 'build', slot, x: spot.x, y: spot.y, r: spot.r, f: spot.f } };
    });
    return best.action;
  }
  const cost = passageCost(state, seat);
  if (!cost || (!state.did.passage && p.coins >= cost + 2)) {
    let best = { gain: cost * coin + 0.4 };
    for (const { id } of KINDS) {
      const spot = bestSpot(state, seat, id);
      if (spot && spot.gain > best.gain) best = spot;
    }
    if (best.id) return { type: 'passage', id: best.id, x: best.x, y: best.y, r: best.r, f: best.f };
  }
  return { type: 'end' };
}
