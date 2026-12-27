// Many games of the network against itself under other prices, on the same deals.
//   node scripts/airtight/lab/sim.mjs [games] [variants.json]
// variants.json: { "name": { "tags": [3, 1], "rest": 6 }, ... }. PLAYERS=3 for one table size.
// The network learned the game at today's prices: far from them, trust it less.
import { fork } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import './rules.mjs';
import { byProperty, summarize, table } from './metrics.mjs';
import { weights } from './weights.mjs';

export const VARIANTS = {
  today: {},
  'tags 3+1': { tags: [3, 1] },
  'tags 5+3': { tags: [5, 3] },
  'tags 3+3': { tags: [3, 3] },
  'no tags': { tags: [0, 0] },
  'rest 4': { rest: 4 },
  'rest 6': { rest: 6 },
  'stipend 1': { stipend: 1 },
  'stipend 3': { stipend: 3 },
  'markdown 2': { dust: 2 },
};

if (process.env.SHARD) {
  const E = await import('../../../src/airtight/engine.js');
  const { thinkMove } = await import('../../../src/airtight/bot.js');
  const { newRecord, observe } = await import('./record.mjs');
  const { tension } = await import('./choice.mjs');
  const { load } = await import('../judge.mjs');
  const { writeFileSync, unlinkSync } = await import('node:fs');
  const tmp = `${process.env.TMPDIR ?? '/tmp'}/airtight-mind-${process.pid}.json`;
  writeFileSync(tmp, JSON.stringify(weights()));
  const judge = load(tmp);
  unlinkSync(tmp);
  const rng = (s) => () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const [me, of] = process.env.SHARD.split('/').map(Number);
  const records = [];
  for (let g = me; g < Number(process.env.GAMES); g += of) {
    const n = Number(process.env.PLAYERS) || 2 + (g % 3);
    const random = rng(g * 31 + 7);
    let s = E.newGame({ seats: Array.from({ length: n }, (_, i) => ({ name: `${i}`, bot: true })), seed: 70_000_000 + g });
    const rec = newRecord(s);
    while (s.phase !== 'end') {
      const seat = s.players.findIndex((_, i) => E.mustAct(s, i));
      const v = E.view(s, seat);
      const extra = s.phase === 'build' && !s.did.any ? tension(judge, v, seat) : {};
      const action = await thinkMove(v, seat, judge, { random });
      const next = E.apply(s, seat, action);
      observe(rec, s, seat, action, next, extra);
      s = next;
    }
    records.push(rec);
  }
  process.send(records, () => process.exit());
} else {
  const [games = '300', file] = process.argv.slice(2);
  const variants = file ? JSON.parse(readFileSync(file, 'utf8')) : VARIANTS;
  const columns = {};
  const run = (rules) => {
    const n = availableParallelism();
    return Promise.all(Array.from({ length: n }, (_, i) => new Promise((resolve, reject) => {
      let got;
      const child = fork(process.argv[1], [], { env: { ...process.env, SHARD: `${i}/${n}`, GAMES: games, RULES: JSON.stringify(rules) } });
      child.on('message', (m) => { got = m; });
      child.on('exit', (code) => (code || !got ? reject(new Error('a shard failed')) : resolve(got)));
    }))).then((a) => a.flat());
  };
  for (const [name, rules] of Object.entries(variants)) {
    const records = await run(rules);
    columns[name] = summarize(records);
    if (!Object.keys(rules).length) {
      for (const what of ['cost', 'type']) {
        console.log(`\nToday's prices, by ${what}:`);
        for (const r of byProperty(records, what)) console.log(`  ${r.key}: offered ${r.offered}, sold ${r.sold.toFixed(1)}%, in its first round ${r['first round'].toFixed(1)}%, markdown when sold ${r.dust.toFixed(2)}`);
      }
    }
    console.error(`done: ${name}`);
  }
  console.log(`\n${games} games per variant, mean ±95% interval\n`);
  console.log(table(columns));
}
