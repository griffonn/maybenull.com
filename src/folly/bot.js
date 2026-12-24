// A computer architect. It looks one move ahead and guesses what doors are worth later.
// It only reads what a person in its seat could see.

import { housePoints, passageCost, placements, price, readHouse, visitorPoints } from './engine.js';
import { PASSAGES as KINDS, ROOM } from './data.js';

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

/** The next action for this seat. `state` is view(state, seat). */
export function botMove(state, seat, random = Math.random) {
  const p = state.players[seat];
  if (state.phase === 'tag') {
    // Tag what the others want, and a little of what I want, to scare them off it.
    const want = state.market.map((m) =>
      state.players.reduce((a, _, i) => a + (bestSpot(state, i, m.id)?.gain ?? 0) * (i === seat ? 0.4 : 1 / (state.players.length - 1)), 0) + random() * 2.5);
    const order = want.map((w, i) => [w, i]).sort((a, b) => b[0] - a[0]);
    return { type: 'tag', slots: order.slice(0, 3).map((o) => o[1]) };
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
