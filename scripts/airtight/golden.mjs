// Proof that a change to the code (not to the rules) leaves play exactly as it was. Record before, compare after:
//   node scripts/airtight/golden.mjs [games] [mind.json mind-classic.json] > before.txt
// One line per game: hashes of every action, the final state, every feature vector the judge was given,
// and, for one decision in eight, of every move with what it leads to. Without network files a made-up judge is used.
import { createHash } from 'node:crypto';
import * as E from '../../src/airtight/engine.js';
import { bestSpot, botMove, moves, thinkMove } from '../../src/airtight/bot.js';
import { FEATURES, features } from '../../src/airtight/features.js';
import { load } from './judge.mjs';

const [games = '1', mind, classic] = process.argv.slice(2);
const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const madeUp = (x, count) => Float32Array.from({ length: count }, (_, i) => {
  let v = 0;
  for (let k = 0; k < FEATURES; k++) v += x[i * FEATURES + k] * Math.sin(k + 1);
  return v;
});
const judges = { random: mind ? load(mind) : madeUp, classic: classic ? load(classic) : madeUp };

async function play(seed, n, mode, net, explore, sees) {
  const hash = { actions: createHash('sha1'), features: createHash('sha1'), looks: createHash('sha1'), final: createHash('sha1') };
  let draws = 0;
  const source = rng(seed * 31 + 7);
  const random = () => { draws++; return source(); };
  const judge = (batch, count) => {
    const out = judges[mode](batch, count);
    hash.features.update(new Uint8Array(batch.buffer, batch.byteOffset, count * FEATURES * 4)).update(new Uint8Array(out.buffer));
    return out;
  };
  let s = E.newGame({ seats: Array.from({ length: n }, (_, i) => ({ name: `${i}`, bot: true })), seed, mode });
  for (let step = 0; s.phase !== 'end'; step++) {
    const seat = s.players.findIndex((_, i) => E.mustAct(s, i));
    const v = E.view(s, seat);
    if (step % 8 === seed % 8) look(v, seat, hash.looks);
    let action;
    if (net) action = await thinkMove(v, seat, judge, { random, explore, sees, onPick: (x, to) => hash.features.update(new Uint8Array(x.slice().buffer)).update(JSON.stringify(to)) });
    else {
      action = botMove(v, seat, random);
      if (s.phase !== 'tag') {
        const list = random() < explore ? moves(v, seat) : [];
        if (list.length) action = list[Math.floor(random() * list.length)];
      }
    }
    hash.actions.update(`${seat}${JSON.stringify(action)}${draws};`);
    s = E.apply(s, seat, action);
    hash.actions.update(JSON.stringify(s.events));
  }
  hash.final.update(JSON.stringify(s));
  return Object.entries(hash).map(([k, h]) => `${k} ${h.digest('hex').slice(0, 12)}`).join(' ');
}

/** Everything the computer can be told about this position. */
function look(v, seat, hash) {
  const x = new Float32Array(FEATURES);
  const say = (value) => hash.update(JSON.stringify(value) ?? '-');
  say(v.players.map((p, i) => [E.score(v, i), E.readStation(p.rooms), v.market.map((m) => bestSpot(v, i, m.id))]));
  if (v.phase === 'tag') return;
  v.market.forEach((_, slot) => say(E.spots(v, seat, slot)));
  for (const m of moves(v, seat)) {
    const to = E.preview(v, seat, m);
    features(v, seat, to, x);
    say([m, to, E.gain(v, seat, to)]);
    hash.update(new Uint8Array(x.buffer));
  }
}

for (let g = 0; g < Number(games); g++) {
  for (const n of [2, 3, 4]) for (const mode of ['random', 'classic']) for (const net of [true, false]) for (const explore of [0, 0.25]) {
    // Some of the network's games are played by an opponent that overlooks things.
    const sees = net && explore && g % 2 ? 0.3 : 1;
    const seed = 100 * g + 10 * n + (mode === 'classic') + 2 * net + 4 * (explore > 0);
    console.log(`game ${g} players ${n} ${mode} ${net ? 'network' : 'thumb'} explore ${explore}: ${await play(seed, n, mode, net, explore, sees)}`);
  }
}
