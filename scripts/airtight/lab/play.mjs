// Plays many games under one rule set, over the CPU cores, and returns their records.
//   run(rules, { games, base, players: 'net' | 'duel', tension, sizes })
// 'net': the network at every seat. 'duel': the network against itself seeing only WEAK of its
// moves, two players, every deal once from each seat (record.strong says which).
// The same `base` deals the same games to every rule set, so differences can be paired.
import { fork } from 'node:child_process';
import { unlinkSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

/** The handicap of the weaker player: Dame Ivy Sprocket's `sees` in data.js. */
const WEAK = 0.19;

const rng = (s) => () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

export function run(rules, job) {
  const of = availableParallelism();
  return Promise.all(Array.from({ length: of }, (_, me) => new Promise((resolve, reject) => {
    let got;
    const child = fork(fileURLToPath(import.meta.url), [], { env: { ...process.env, RULES: JSON.stringify(rules), PLAY: JSON.stringify({ ...job, me, of }) } });
    child.on('message', (m) => { got = m; });
    child.on('exit', (code) => (code || !got ? reject(new Error('a shard failed')) : resolve(got)));
  }))).then((parts) => parts.flat().sort((a, b) => a.game - b.game));
}

if (process.env.PLAY && process.argv[1] === fileURLToPath(import.meta.url)) {
  const { me, of, games, base = 70_000_000, players = 'net', tension = false, sizes = [2, 3, 4] } = JSON.parse(process.env.PLAY);
  await import('./rules.mjs');
  const E = await import('../../../src/airtight/engine.js');
  const { thinkMove } = await import('../../../src/airtight/bot.js');
  const { newRecord, observe } = await import('./record.mjs');
  const choice = await import('./choice.mjs');
  const { load } = await import('../judge.mjs');
  const { weights } = await import('./weights.mjs');
  // MIND=<mind.json> plays another network than the shipped one, such as one from retrain.sh.
  const tmp = `${tmpdir()}/airtight-mind-${process.pid}.json`;
  if (!process.env.MIND) writeFileSync(tmp, JSON.stringify(weights()));
  const judge = load(process.env.MIND || tmp);
  if (!process.env.MIND) unlinkSync(tmp);
  const records = [];
  for (let g = me; g < games; g += of) {
    const duel = players === 'duel';
    const n = duel ? 2 : sizes[g % sizes.length];
    const deal = duel ? Math.floor(g / 2) : g;
    const random = rng(deal * 31 + 7);
    let s = E.newGame({ seats: Array.from({ length: n }, (_, i) => ({ name: `${i}`, bot: true })), seed: base + deal });
    const rec = newRecord(s);
    rec.game = g;
    if (duel) rec.strong = g % 2;
    while (s.phase !== 'end') {
      const seat = s.players.findIndex((_, i) => E.mustAct(s, i));
      const v = E.view(s, seat);
      const sees = duel && seat !== rec.strong ? WEAK : 1;
      const extra = tension && !duel && s.phase === 'build' && !s.did.any ? choice.tension(judge, v, seat) : {};
      const action = await thinkMove(v, seat, judge, { random, sees });
      const next = E.apply(s, seat, action);
      observe(rec, s, seat, action, next, extra);
      s = next;
    }
    records.push(rec);
  }
  process.send(records, () => process.exit());
}
