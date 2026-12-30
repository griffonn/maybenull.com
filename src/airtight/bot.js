// The computer players. Two ways to judge a move:
//   thinkMove   a small neural network (mind.js) predicts how many points every position
//               this turn can lead to will still bring, and the best one is played;
//   botMove     a few rules of thumb. They taught the first network, and they step in if the
//               network can't load.
// Both only get view(state, seat): what a person in that seat could see.

import { REST, orderOf, placements, preview, price, readStation, readWith, sealPoints, stationPoints, tagValues, tubeCost } from './engine.js';
import { FEATURES, features, shown } from './features.js';
import { TUBES, piece } from './modules.js';

const PAID = 0.15; // how much a coin in a rival's pocket hurts, in points
const COIN = 0.45; // what a coin is worth in points, for the rules of thumb
const SEAL = { quarters: 2.5, garden: 3, tank: 1.5, engine: 2.2, reactor: 3, tube: 0, hub: 0 };

// ---------- rules of thumb ----------

function worth(state, rooms, info = readStation(rooms)) {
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
    const added = { ...place, airtight: false };
    const gain = worth(state, [...rooms, added], readWith(rooms, added)) - before;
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
      if (price(state, slot, seat).total > p.coins) return;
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

/** Every order of the numbers 0 … n-1, one after the other. */
const orders = [];
const flat = [];
const listOrders = (n) => (orders[n] ??= n === 1 ? [[0]] : listOrders(n - 1).flatMap((o) => Array.from({ length: n }, (_, at) => [...o.slice(0, at), n - 1, ...o.slice(at)])));
const ordersOf = (n) => (flat[n] ??= Uint8Array.from(listOrders(n).flat()));

/**
 * Where to pin the tags, one on every module and each value once. want[i][slot] is how much better player i does with that
 * module for free than by scavenging (its bank coins counted), in points (-99: can't). rate[i] is what a coin is worth to player i, in points. Every way to
 * pin is played out a few times: everyone buys what suits them best, pays the others' tags and is paid for their own.
 */
function pinTags(state, seat, want, rate, random) {
  const n = state.players.length;
  const count = state.market.length;
  const values = tagValues(state);
  const order = orderOf(state);
  // The others are taken to put their high tags on what is wanted most, more or less.
  const guesses = Array.from({ length: 6 }, () => ({
    want: want.map((w, i) => w.map((v) => (i === seat ? v : v + (random() + random() - 1) * 3))),
    tags: state.players.map(() => {
      const keen = state.market.map((_, s) => Math.max(0, ...want.map((w) => w[s])) + random() * 4);
      const tags = [];
      keen.map((v, s) => [v, s]).sort((a, b) => b[0] - a[0]).forEach(([, s], t) => { tags[s] = values[t]; });
      return tags;
    }),
  }));

  // Thousands of ways times a few guesses times every buyer: from here on it is all flat arrays of numbers.
  // At guess g, buyer i, slot s: what they would give for it, and the tags on it that are neither theirs nor this seat's.
  const size = n * count;
  const wants = new Float64Array(guesses.length * size);
  const theirs = new Int32Array(guesses.length * size);
  const tagged = new Int32Array(guesses.length * size); // the guessed tags of player i
  guesses.forEach((guess, g) => {
    for (let i = 0; i < n; i++) for (let s = 0; s < count; s++) {
      const at = g * size + i * count + s;
      wants[at] = guess.want[i][s];
      tagged[at] = guess.tags[i][s];
      for (let k = 0; k < n; k++) if (k !== i && k !== seat) theirs[at] += guess.tags[k][s];
    }
  });
  const dust = Int32Array.from(state.market, (m) => m.dust); // the bank's coins on it, which want already counts
  const purse = Int32Array.from(state.players, (p) => p.coins);
  const rates = Float64Array.from(rate);
  const buyers = Int32Array.from(order);

  const all = ordersOf(count);
  const mine = new Int32Array(count);
  const coins = new Int32Array(n);
  let bestTotal = 0;
  let best = -1;
  for (let way = 0; way < all.length; way += count) {
    for (let t = 0; t < count; t++) mine[all[way + t]] = values[t];
    let total = 0;
    for (let g = 0; g < guesses.length; g++) {
      for (let i = 0; i < n; i++) coins[i] = purse[i];
      let gone = 0;
      for (let turn = 0; turn < buyers.length; turn++) {
        const i = buyers[turn];
        const row = g * size + i * count;
        const own = i === seat ? 0 : 1; // whether this seat's tag is to be paid
        let pick = -1;
        let most = 0;
        let cost = 0;
        for (let s = 0; s < count; s++) {
          if (gone & (1 << s)) continue;
          const price = theirs[row + s] + own * mine[s];
          if (price > coins[i] + dust[s]) continue;
          const v = wants[row + s] - rates[i] * price;
          if (v > most) { most = v; pick = s; cost = price - dust[s]; }
        }
        if (i === seat) total += most;
        else total -= (0.3 * most) / (n - 1);
        if (pick < 0) continue;
        gone |= 1 << pick;
        coins[i] -= cost;
        for (let k = 0; k < n; k++) {
          if (k === i) continue;
          const t = k === seat ? mine[pick] : tagged[g * size + k * count + pick];
          coins[k] += t;
          if (k === seat) total += t * rates[seat];
        }
      }
    }
    if (best < 0 || total > bestTotal) { bestTotal = total; best = way; }
  }
  return { type: 'tag', slots: Array.from(all.subarray(best, best + count)) };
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
    // The network also says what coins are worth to each player: nothing else does.
    const richer = state.players.map((_, i) => { const to = preview(state, i, { type: 'rest' }); return { state, seat: i, m: null, to: { ...to, coins: to.coins + 4 } }; });
    const { score } = await scores(judge, [...jobs, ...richer]);
    const rest = [];
    const want = state.players.map(() => state.market.map(() => -99));
    jobs.forEach((j, k) => { if (j.m.type === 'rest') rest[j.seat] = score[k]; });
    jobs.forEach((j, k) => { if (j.m.type === 'build') want[j.seat][j.m.slot] = Math.max(want[j.seat][j.m.slot], score[k] - rest[j.seat]); });
    return pinTags(state, seat, want, richer.map((_, i) => Math.min(1, Math.max(0.02, (score[jobs.length + i] - rest[i]) / 4))), random);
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
    const want = state.players.map((_, i) => state.market.map((m) => (bestSpot(state, i, m.id)?.gain ?? -99) + (m.dust - REST) * COIN));
    return pinTags(state, seat, want, state.players.map(() => COIN), random);
  }
  const coin = state.rounds > state.round ? COIN : 0.2;
  if (state.did.acts) {
    let best = { gain: REST * coin, action: { type: 'rest' } };
    state.market.forEach((m, slot) => {
      const cost = price(state, slot, seat).total;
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
