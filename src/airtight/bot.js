// The computer players. Two ways to judge a move:
//   thinkMove   a small neural network (mind.js) predicts how many points every position
//               this turn can lead to will still bring, and the best one is played;
//   botMove     a few rules of thumb. They taught the first network, and they step in if the
//               network can't load.
// Both only get view(state, seat): what a person in that seat could see.

import { REST, TAGS, placements, preview, price, readStation, sealPoints, stationPoints, tubeCost } from './engine.js';
import { FEATURES, features, shown } from './features.js';
import { TUBES, piece } from './modules.js';

const PAID = 0.15; // how much a coin in a rival's pocket hurts, in points
const COIN = 0.45; // what a coin is worth, in points
const SEAL = { quarters: 2.5, garden: 3, tank: 1.5, engine: 2.2, reactor: 3, tube: 0, hub: 0 };

// ---------- rules of thumb ----------

function worth(state, rooms) {
  const info = readStation(rooms);
  let v = stationPoints(info);
  let open = 0;
  const left = state.rounds - state.round;
  info.forEach((r, i) => {
    const doors = r.hatches.filter((d) => d.state === 'open').length;
    open += doors;
    const { type } = piece(rooms[i].id);
    if (r.airtight) v += rooms[i].airtight ? 0 : sealPoints(rooms, info, i) || SEAL[type];
    else if (!r.blocked) v += (SEAL[type] * 0.35 * Math.min(1, left / 3)) / Math.max(1, doors);
  });
  return v + Math.min(open, 5) * 0.3 * Math.min(1, left / 3);
}

/** The best spot for a piece, and how much better the station gets. */
export function bestSpot(state, seat, id) {
  const { rooms } = state.players[seat];
  const before = worth(state, rooms);
  let best = null;
  for (const place of placements(rooms, id)) {
    const gain = worth(state, [...rooms, { ...place, airtight: false }]) - before;
    if (!best || gain > best.gain) best = { ...place, gain };
  }
  return best;
}

/** Every sensible move for this seat, apart from pinning tags. */
export function moves(state, seat) {
  const p = state.players[seat];
  const out = [];
  if (state.did.any) out.push({ type: 'end' });
  if (state.did.acts) {
    out.push({ type: 'rest' });
    state.market.forEach((m, slot) => {
      if (price(state, slot).total > p.coins) return;
      for (const { x, y, r, f } of placements(p.rooms, m.id)) out.push({ type: 'build', slot, x, y, r, f });
    });
  }
  const cost = tubeCost(state, seat);
  if (state.did.any && (!cost || (!state.did.tube && p.coins >= cost))) {
    for (const { id } of TUBES) for (const { x, y, r, f } of placements(p.rooms, id)) out.push({ type: 'tube', id, x, y, r, f });
  }
  return out;
}

// ---------- price tags ----------

/**
 * Where to pin the tags. want[i][slot] is how much better player i does with that module at
 * the bank's price than by scavenging, in points (-99: can't). Every way to pin the two tags is played
 * out a few times, with everyone buying what suits them best after the tags.
 */
function pinTags(state, seat, want, random) {
  const n = state.players.length;
  const slots = state.market.map((_, i) => i);
  const order = Array.from({ length: n }, (_, k) => (state.first + k) % n);
  // Nobody knows quite what the others think, nor where their tags are.
  const guesses = Array.from({ length: 6 }, () => ({
    want: want.map((w, i) => w.map((v) => (i === seat ? v : v + (random() + random() - 1) * 3))),
    tags: slots.map(() => (random() < (n - 1) / slots.length ? TAGS[0] : 0) + (random() < (n - 1) / slots.length ? TAGS[1] : 0)),
  }));
  let best = null;
  for (const a of slots) for (const b of slots) {
    if (a === b) continue;
    let total = 0;
    for (const g of guesses) {
      const gone = new Set();
      for (const i of order) {
        let pick = -1;
        let most = 0;
        for (const s of slots) {
          if (gone.has(s)) continue;
          const tag = (s === a ? TAGS[0] : s === b ? TAGS[1] : 0) + g.tags[s];
          if (price(state, s).base + tag > state.players[i].coins) continue;
          const v = g.want[i][s] - COIN * tag;
          if (v > most) { most = v; pick = s; }
        }
        if (i === seat) total += most;
        else {
          total -= (0.3 * most) / (n - 1);
          if (pick === a) total += TAGS[0] * COIN;
          if (pick === b) total += TAGS[1] * COIN;
        }
        gone.add(pick);
      }
    }
    if (!best || total > best.total) best = { total, slots: [a, b] };
  }
  return { type: 'tag', slots: best.slots };
}

// ---------- playing ----------

async function scores(judge, jobs) {
  const batch = new Float32Array(jobs.length * FEATURES);
  jobs.forEach(({ state, seat, to }, i) => features(state, seat, to, batch.subarray(i * FEATURES, (i + 1) * FEATURES)));
  const values = await judge(batch, jobs.length);
  return { batch, score: jobs.map(({ state, seat, to }, i) => shown(state, seat, to) + values[i] - PAID * to.paid) };
}

/**
 * The network's move. `judge` takes the features of many positions in one Float32Array
 * and gives back the points each of them should still bring. `explore` is for training: how often
 * to try a move that only looks almost as good. `allow` rules moves out, for quality.mjs. `sees` makes an easier opponent: the share of its
 * options it notices each turn, picked at random. It never overlooks scavenging or ending the turn.
 */
export async function thinkMove(state, seat, judge, { random = Math.random, explore = 0, sees = 1, onPick, allow } = {}) {
  const noticed = (m) => sees >= 1 || m.type === 'rest' || m.type === 'end' || random() < sees;
  if (state.phase === 'tag') {
    // Everything on the table is public, so it can put itself in the others' shoes.
    const jobs = [];
    state.players.forEach((_, i) => {
      for (const m of moves(state, i).filter(noticed)) if (i !== seat || !allow || allow(state, i, m)) jobs.push({ state, seat: i, m, to: preview(state, i, m) });
    });
    const { score } = await scores(judge, jobs);
    const rest = [];
    const want = state.players.map(() => state.market.map(() => -99));
    jobs.forEach((j, k) => { if (j.m.type === 'rest') rest[j.seat] = score[k]; });
    jobs.forEach((j, k) => { if (j.m.type === 'build') want[j.seat][j.m.slot] = Math.max(want[j.seat][j.m.slot], score[k] - rest[j.seat]); });
    return pinTags(state, seat, want, random);
  }
  const list = moves(state, seat).filter(noticed).filter((m) => !allow || allow(state, seat, m));
  const outcomes = list.map((m) => preview(state, seat, m));
  const { batch, score } = await scores(judge, outcomes.map((to) => ({ state, seat, to })));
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
  if (state.phase === 'tag') {
    const want = state.players.map((_, i) => state.market.map((m, slot) => (bestSpot(state, i, m.id)?.gain ?? -99) - (price(state, slot).base + REST) * COIN));
    return pinTags(state, seat, want, random);
  }
  const coin = state.rounds > state.round ? COIN : 0.2;
  if (state.did.acts) {
    let best = { gain: REST * coin, action: { type: 'rest' } };
    state.market.forEach((m, slot) => {
      const cost = price(state, slot).total;
      if (cost > p.coins) return;
      const spot = bestSpot(state, seat, m.id);
      if (!spot) return;
      const gain = spot.gain - cost * coin + random() * 0.5;
      if (gain > best.gain) best = { gain, action: { type: 'build', slot, x: spot.x, y: spot.y, r: spot.r, f: spot.f } };
    });
    return best.action;
  }
  const cost = tubeCost(state, seat);
  if (!cost || (!state.did.tube && p.coins >= cost + 2)) {
    let best = { gain: cost * coin + 0.4 };
    for (const { id } of TUBES) {
      const spot = bestSpot(state, seat, id);
      if (spot && spot.gain > best.gain) best = spot;
    }
    if (best.id) return { type: 'tube', id: best.id, x: best.x, y: best.y, r: best.r, f: best.f };
  }
  return { type: 'end' };
}
