// Games for training and for measuring. Splits the work over the CPU cores.
//   node scripts/airtight/selfplay.mjs data <out.f32> <games> [mind.json]    positions with the points still to come
//   node scripts/airtight/selfplay.mjs duel <games> <mind.json> [other.json] the network against the rules of thumb, or another network
//                                                                           ("greedy" as either: only counts the points on show)
//   node scripts/airtight/selfplay.mjs crowd <games> <players> <mind.json>  one network at a table of rules of thumb
//   node scripts/airtight/selfplay.mjs mirror <games> <players> <mind.json> the network against itself: does any seat do better?
// SEED=n deals other games. MODE=classic plays Airtight Classic.
import { fork } from 'node:child_process';
import { openSync, writeSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import * as E from '../../src/airtight/engine.js';
import { botMove, moves, thinkMove } from '../../src/airtight/bot.js';
import { FEATURES, features, shown } from '../../src/airtight/features.js';
import { load } from './judge.mjs';

const [mode, ...args] = process.argv.slice(2);

function rng(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** minds[seat]: a judge, or null for the rules of thumb. */
async function playGame(seed, n, minds, explore = 0, note = null) {
  const random = rng(seed * 31 + 7);
  let s = E.newGame({ seats: Array.from({ length: n }, (_, i) => ({ name: `${i}`, bot: true })), seed, mode: process.env.MODE });
  const opener = s.first;
  const kept = { rests: 0, builds: 0, tubes: 0, turns: 0, halfway: 0 };
  while (s.phase !== 'end') {
    const seat = s.players.findIndex((_, i) => E.mustAct(s, i));
    const v = E.view(s, seat);
    let action;
    if (minds[seat]) {
      action = await thinkMove(v, seat, minds[seat], { random, explore, onPick: note && ((x, o) => note(seat, x.slice(), shown(v, seat, o))) });
    } else {
      action = botMove(v, seat, random);
      if (s.phase !== 'tag') {
        const list = random() < explore ? moves(v, seat) : [];
        if (list.length) action = list[Math.floor(random() * list.length)];
        if (note) {
          const o = E.preview(v, seat, action);
          const x = new Float32Array(FEATURES);
          features(v, seat, o, x);
          note(seat, x, shown(v, seat, o));
        }
      }
    }
    if (action.type === 'end') kept.turns++;
    else if (action.type !== 'tag') kept[`${action.type}s`]++;
    const { round } = s;
    s = E.apply(s, seat, action);
    if (round === 5 && s.round === 6) {
      const now = s.players.map((_, i) => E.score(s, i).total);
      kept.leader = now.indexOf(Math.max(...now));
    }
  }
  Object.assign(s, { opener, kept });
  return s;
}

const pct = (p, n) => `${(100 * p).toFixed(1)}% (±${(196 * Math.sqrt((p * (1 - p)) / n)).toFixed(1)})`;
if (!process.env.SHARD) {
  const n = availableParallelism();
  const parts = await Promise.all(Array.from({ length: n }, (_, i) => new Promise((resolve, reject) => {
    let got;
    const child = fork(process.argv[1], process.argv.slice(2), { env: { ...process.env, SHARD: `${i}/${n}` } });
    child.on('message', (m) => { got = m; });
    child.on('exit', (code) => (code || !got ? reject(new Error('a shard failed')) : resolve(got)));
  })));
  const add = (a, b) => (typeof b === 'number' ? (a ?? 0) + b : Object.assign(a ?? {}, Object.fromEntries(Object.keys(b).map((k) => [k, add(a?.[k], b[k])]))));
  const sum = parts.reduce(add, {});
  if (mode === 'data') console.log(`${sum.games} games, ${sum.rows} positions, average score ${(sum.score / sum.seats).toFixed(1)}`);
  else if (mode === 'mirror') {
    const seats = Object.keys(sum.seat);
    console.log(`${sum.games} games of ${args[1]}, the network against itself (fair: ${(100 / args[1]).toFixed(1)}% each; a tie counts as a share)`);
    console.log(` wins by seat at the table:   ${seats.map((i) => pct(sum.seat[i] / sum.games, sum.games)).join(', ')}`);
    console.log(` wins by order in round one:  ${seats.map((i) => pct(sum.order[i] / sum.games, sum.games)).join(', ')}`);
    console.log(` average score by seat:       ${seats.map((i) => (sum.points[i] / sum.games).toFixed(2)).join(', ')}; shared wins ${sum.ties}`);
    const each = (k) => (sum[k] / sum.games / args[1]).toFixed(1);
    console.log(` per player: ${each('builds')} modules, ${each('tubes')} tubes, ${each('rests')} rests, ${each('coins')} coins left; points ${Object.entries(sum.parts).map(([k, v]) => `${k} ${(v / sum.games / args[1]).toFixed(1)}`).join(', ')}`);
    console.log(` the leader after round 5 wins ${pct(sum.stays / sum.games, sum.games)}; winning margin ${(sum.margin / sum.games).toFixed(1)}`);
    console.log(` contracts done by anyone, by each player: ${Object.entries(sum.contracts).map(([k, c]) => `${k} ${(100 * c.any / c.of).toFixed(0)}% ${(100 * c.all / c.of / args[1]).toFixed(0)}%`).join(', ')}`);
  } else {
    const p = sum.wins / sum.games;
    console.log(`${sum.games} games of ${sum.players / sum.games}: the network wins ${pct(p, sum.games)}, scoring ${(sum.mine / sum.games).toFixed(1)} against ${(sum.theirs / sum.games).toFixed(1)}`);
  }
  process.exit(0);
}

const [me, of] = process.env.SHARD.split('/').map(Number);
const SEED = Number(process.env.SEED ?? 0) * 1_000_003;
if (mode === 'data') {
  const [file, games, mind] = args;
  const judge = mind ? load(mind) : null;
  const fd = openSync(`${file}.${me}`, 'w');
  const tally = { games: 0, rows: 0, score: 0, seats: 0 };
  for (let g = me; g < Number(games); g += of) {
    const n = 2 + (g % 3);
    const rows = [];
    const s = await playGame(g + SEED, n, Array(n).fill(judge), 0.25, (seat, x, now) => rows.push({ seat, x, now }));
    for (const { seat, x, now } of rows) {
      const line = new Float32Array(FEATURES + 2);
      line[0] = g;
      line[1] = (s.final[seat].total - now) / 20;
      line.set(x, 2);
      writeSync(fd, new Uint8Array(line.buffer));
    }
    tally.games++;
    tally.rows += rows.length;
    tally.seats += n;
    tally.score += s.final.reduce((a, f) => a + f.total, 0);
  }
  process.send(tally);
} else if (mode === 'mirror') {
  const [games, n] = args.map(Number);
  const judge = load(args[2]);
  const zero = () => Object.fromEntries(Array.from({ length: n }, (_, i) => [i, 0]));
  const tally = { games: 0, ties: 0, builds: 0, tubes: 0, rests: 0, coins: 0, stays: 0, margin: 0, parts: {}, contracts: {}, seat: zero(), order: zero(), points: zero() };
  for (let g = me; g < games; g += of) {
    const s = await playGame(9_000_000 + SEED + g, n, Array(n).fill(judge));
    tally.games++;
    if (s.winners.length > 1) tally.ties++;
    for (const i of s.winners) { tally.seat[i] += 1 / s.winners.length; tally.order[(i - s.opener + n) % n] += 1 / s.winners.length; }
    for (const k of ['builds', 'tubes', 'rests']) tally[k] += s.kept[k];
    if (s.winners.includes(s.kept.leader)) tally.stays += 1 / s.winners.length;
    const totals = s.final.map((f) => f.total).sort((x, y) => y - x);
    tally.margin += totals[0] - totals[1];
    s.contracts.forEach((c) => { const t = (tally.contracts[c.id] ??= { of: 0, any: 0, all: 0 }); t.of++; t.any += c.by.length ? 1 : 0; t.all += c.by.length; });
    s.final.forEach((f, i) => {
      tally.points[i] += f.total;
      tally.coins += s.players[i].coins;
      for (const k in f) if (k !== 'total') tally.parts[k] = (tally.parts[k] ?? 0) + f[k];
    });
  }
  process.send(tally);
} else {
  const crowd = mode === 'crowd';
  const [games, mind, other] = crowd ? [args[0], args[2]] : args;
  const n = crowd ? Number(args[1]) : 2;
  const judge = (name) => (!name ? null : name === 'greedy' ? (_, count) => new Float32Array(count) : load(name));
  const a = judge(mind);
  const b = judge(other);
  const tally = { games: 0, players: 0, wins: 0, mine: 0, theirs: 0 };
  for (let g = me; g < Number(games); g += of) {
    // Every deal is played once from each seat.
    const seat = g % n;
    const s = await playGame(5_000_000 + SEED + Math.floor(g / n), n, Array.from({ length: n }, (_, i) => (i === seat ? a : b)));
    tally.games++;
    tally.players += n;
    tally.wins += s.winners.includes(seat) ? 1 / s.winners.length : 0;
    tally.mine += s.final[seat].total;
    tally.theirs += s.final.reduce((t, f, i) => t + (i === seat ? 0 : f.total), 0) / (n - 1);
  }
  process.send(tally);
}
