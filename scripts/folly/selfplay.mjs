// Games for training and for measuring. Splits the work over the CPU cores.
//   node scripts/folly/selfplay.mjs data <out.f32> <games> [mind.json]    positions with the points still to come
//   node scripts/folly/selfplay.mjs duel <games> <mind.json> [other.json] the network against the rules of thumb, or another network
import { fork } from 'node:child_process';
import { openSync, readFileSync, writeSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import * as E from '../../src/folly/engine.js';
import { botMove, moves, thinkMove } from '../../src/folly/bot.js';
import { FEATURES, features, shown } from '../../src/folly/features.js';

const [mode, ...args] = process.argv.slice(2);

/** The network in plain JavaScript: the same sums LiteRT does in the browser. */
function load(file) {
  const { layers } = JSON.parse(readFileSync(file, 'utf8'));
  const net = layers.map(({ w, b }) => ({ w: Float32Array.from(w.flat()), b: Float32Array.from(b), n: b.length, m: w[0].length }));
  return (batch, count) => {
    const out = new Float32Array(count);
    for (let k = 0; k < count; k++) {
      let x = batch.subarray(k * FEATURES, (k + 1) * FEATURES);
      net.forEach(({ w, b, n, m }, l) => {
        const y = new Float32Array(n);
        const on = [];
        for (let j = 0; j < m; j++) if (x[j] !== 0) on.push(j);
        for (let i = 0; i < n; i++) {
          let s = b[i];
          for (const j of on) s += w[i * m + j] * x[j];
          y[i] = l < net.length - 1 && s < 0 ? 0 : s;
        }
        x = y;
      });
      out[k] = x[0] * 20;
    }
    return out;
  };
}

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
  const any = () => random() < 0.5;
  let s = E.newGame({ seats: Array.from({ length: n }, (_, i) => ({ name: `${i}`, bot: true })), seed, length: random() < 0.8 ? 'full' : 'short', modules: { weather: any(), ghosts: any(), ground: any() } });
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
    s = E.apply(s, seat, action);
  }
  return s;
}

if (!process.env.SHARD) {
  const n = availableParallelism();
  const parts = await Promise.all(Array.from({ length: n }, (_, i) => new Promise((resolve, reject) => {
    let got;
    const child = fork(process.argv[1], process.argv.slice(2), { env: { ...process.env, SHARD: `${i}/${n}` } });
    child.on('message', (m) => { got = m; });
    child.on('exit', (code) => (code || !got ? reject(new Error('a shard failed')) : resolve(got)));
  })));
  const sum = parts.reduce((a, p) => { for (const k in p) a[k] = (a[k] ?? 0) + p[k]; return a; }, {});
  if (mode === 'data') console.log(`${sum.games} games, ${sum.rows} positions, average score ${(sum.score / sum.seats).toFixed(1)}`);
  else {
    const p = sum.wins / sum.games;
    console.log(`${sum.games} two-player games: the network wins ${(100 * p).toFixed(1)}% (±${(196 * Math.sqrt((p * (1 - p)) / sum.games)).toFixed(1)}), scoring ${(sum.mine / sum.games).toFixed(1)} against ${(sum.theirs / sum.games).toFixed(1)}`);
  }
  process.exit(0);
}

const [me, of] = process.env.SHARD.split('/').map(Number);
if (mode === 'data') {
  const [file, games, mind] = args;
  const judge = mind ? load(mind) : null;
  const fd = openSync(`${file}.${me}`, 'w');
  const tally = { games: 0, rows: 0, score: 0, seats: 0 };
  for (let g = me; g < Number(games); g += of) {
    const n = 2 + (g % 3);
    const rows = [];
    const seed = g + Number(process.env.SEED ?? 0) * 1_000_003;
    const s = await playGame(seed, n, Array(n).fill(judge), 0.25, (seat, x, now) => rows.push({ seat, x, now }));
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
} else {
  const [games, mind, other] = args;
  const a = load(mind);
  const b = other ? load(other) : null;
  const tally = { games: 0, wins: 0, mine: 0, theirs: 0 };
  for (let g = me; g < Number(games); g += of) {
    // Every deal is played twice, with the seats swapped.
    const seat = g % 2;
    const s = await playGame(5_000_000 + (g >> 1), 2, seat ? [b, a] : [a, b]);
    tally.games++;
    tally.wins += s.winner === seat ? 1 : 0;
    tally.mine += s.final[seat].total;
    tally.theirs += s.final[1 - seat].total;
  }
  process.send(tally);
}
