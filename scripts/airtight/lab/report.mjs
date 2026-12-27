// The pricing figures of games played through seat.mjs.
//   node scripts/airtight/lab/report.mjs <game.json> [more.json ...]     HUMANS=1 leaves out the network's turns
import { readFileSync } from 'node:fs';
import { byProperty, summarize, table } from './metrics.mjs';

const games = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, 'utf8')));
const done = games.filter((g) => g.state.phase === 'end');
console.log(`${done.length} of ${games.length} games finished`);
console.log(table({ games: summarize(done.map((g) => g.record)) }));
for (const r of byProperty(done.map((g) => g.record), 'cost')) console.log(`  cost ${r.key}: offered ${r.offered}, sold ${r.sold.toFixed(0)}%`);
// Seat by seat, for the players who are not the network.
const seats = done.flatMap((g) => g.state.players.flatMap((p, i) => (p.bot ? [] : [{ g, i }])));
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const turns = seats.flatMap(({ g, i }) => g.record.turns.filter((t) => t.seat === i && t.regret != null));
const tags = seats.flatMap(({ g, i }) => g.record.tags.filter((t) => t.by === i));
if (turns.length) {
  console.log(`\nplayers at the menu: ${seats.length} seats, ${turns.length} turns, ${tags.length} tags`);
  console.log(`  points given up per turn against the network: ${mean(turns.map((t) => t.regret)).toFixed(2)}; turns matching its choice (< 0.1 points): ${(100 * mean(turns.map((t) => +(t.regret < 0.1)))).toFixed(0)}%`);
  console.log(`  paid a rival's tag in ${(100 * mean(turns.map((t) => +(t.tagged > 0)))).toFixed(0)}% of turns; their tags paid by a rival: ${(100 * mean(tags.map((t) => +(t.buyer !== null && t.buyer !== t.by)))).toFixed(0)}%`);
}
