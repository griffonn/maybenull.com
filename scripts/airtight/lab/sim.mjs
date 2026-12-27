// Many games of the network against itself under other prices, on the same deals.
//   node scripts/airtight/lab/sim.mjs [games] [variants.json]
// variants.json: { "name": { "tags": [3, 1], "rest": 6 }, ... }. PLAYERS=3 for one table size.
// The network learned the game at today's prices: far from them, trust it less.
import { readFileSync } from 'node:fs';
import { byProperty, summarize, table } from './metrics.mjs';
import { run } from './play.mjs';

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

const [games = '300', file] = process.argv.slice(2);
const variants = file ? JSON.parse(readFileSync(file, 'utf8')) : VARIANTS;
const sizes = process.env.PLAYERS ? [Number(process.env.PLAYERS)] : undefined;
const columns = {};
for (const [name, rules] of Object.entries(variants)) {
  const records = await run(rules, { games: Number(games), tension: true, sizes });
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
