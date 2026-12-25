// How strong are the computer players? Everyone plays everyone, two at a table, and the
// results become ratings, with the rules of thumb at 1000.
//
//   node scripts/airtight/ladder.mjs [games per pair] [mind.json] [shares of moves seen, or the rivals in data.js]

import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import * as E from '../../src/airtight/engine.js';
import { botMove, thinkMove } from '../../src/airtight/bot.js';
import { RIVALS } from '../../src/airtight/data.js';
import { load } from './judge.mjs';

const [games = '200', file, list] = process.argv.slice(2);
const N = Number(games);
const field = [{ name: 'rules of thumb' }, ...(list ? list.split(',').map((s) => ({ name: `sees ${s}`, sees: Number(s) })) : RIVALS)];

if (process.send) {
  const judge = load(file);
  process.on('message', async ({ a, b, from, to }) => {
    let wins = 0; // of a
    for (let g = from; g < to; g++) {
      let seed = 1 + ((g * 7919 + a * 104729 + b * 1299709) % 2147483646);
      const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
      const who = g % 2 ? [b, a] : [a, b]; // every deal twice, with the seats swapped
      let s = E.newGame({ seats: [{ name: 'x' }, { name: 'y' }], seed: 91_000_000 + (g >> 1), mode: process.env.MODE });
      while (s.phase !== 'end') {
        const i = s.players.findIndex((_, k) => E.mustAct(s, k));
        const p = field[who[i]];
        const view = E.view(s, i);
        s = E.apply(s, i, p.sees ? await thinkMove(view, i, judge, { random, sees: p.sees }) : botMove(view, i, random));
      }
      if (s.winners.includes(who.indexOf(a))) wins += 1 / s.winners.length;
    }
    process.send({ a, b, n: to - from, wins });
  });
} else {
  const jobs = [];
  const step = 20;
  for (let from = 0; from < N; from += step) field.forEach((_, a) => { for (let b = a + 1; b < field.length; b++) jobs.push({ a, b, from, to: Math.min(N, from + step) }); });
  const wins = field.map(() => field.map(() => 0));
  await Promise.all(Array.from({ length: Math.max(1, availableParallelism() - 1) }, () => new Promise((done) => {
    const child = fork(process.argv[1], process.argv.slice(2));
    const next = () => { const job = jobs.shift(); if (job) child.send(job); else { child.kill(); done(); } };
    child.on('message', (r) => { wins[r.a][r.b] += r.wins; wins[r.b][r.a] += r.n - r.wins; next(); });
    next();
  })));
  const expect = (d) => 1 / (1 + 10 ** (-d / 400));
  const rate = (w) => {
    const r = field.map(() => 1000);
    for (let round = 0; round < 4000; round++) for (let i = 1; i < r.length; i++) {
      let off = 0;
      for (let j = 0; j < r.length; j++) if (j !== i) off += w[i][j] / N - expect(r[i] - r[j]);
      r[i] += 60 * off;
    }
    return r;
  };
  const r = rate(wins);
  // The same tournament drawn again from these results, to see how far luck could move a rating.
  const again = Array.from({ length: 100 }, () => {
    const w = field.map(() => field.map(() => 0));
    field.forEach((_, a) => { for (let b = a + 1; b < field.length; b++) { let k = 0; for (let g = 0; g < N; g++) k += Math.random() < wins[a][b] / N; w[a][b] = k; w[b][a] = N - k; } });
    return rate(w);
  });
  field.forEach((p, i) => {
    const all = again.map((x) => x[i]).sort((x, y) => x - y);
    console.log(`${p.name.padEnd(20)} ${Math.round(r[i])}  (${Math.round(all[2])} to ${Math.round(all[97])})  wins ${wins[i].map((w, j) => (i === j ? '  -' : `${Math.round((w / N) * 100)}`.padStart(3))).join(' ')}`);
  });
}
