// Restricted play (after Jaffe): one seat keeps a fixed habit, everyone else plays the network freely.
// The habit goes round every seat of the same deals, so that without one it wins exactly its fair share.
//   node scripts/airtight/lab/probes.mjs <folder> <out.json> [games]   <folder>/<name>/{rules.json,mind3.json}
// A habit that wins more than a fair share is a strategy the network misses or one that is too strong;
// a habit that costs nothing is a choice that does not matter.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { rng, share, table, worker } from './pool.mjs';

/** allow(move, v): which builds and rests the probe may make. tags(v, random): how it pins them. */
export const PROBES = {
  'no habit (control)': {},
  'always scavenges': { allow: (m) => m.type !== 'build' },
  'scavenges only when forced': { allow: (m) => m.type !== 'rest' },
  'never pays a rival\'s tag': { allow: (m, v, seat) => m.type !== 'build' || v.market[m.slot].tags.every((t, i) => i === seat || !t) },
  'waits for a markdown': { allow: (m, v) => m.type !== 'build' || v.market[m.slot].dust > 0 },
  'only cheap modules (cost 1-2)': { allow: (m, v, seat, cost) => m.type !== 'build' || cost(v.market[m.slot].id) <= 2 },
  'only dear modules (cost 4+)': { allow: (m, v, seat, cost) => m.type !== 'build' || cost(v.market[m.slot].id) >= 4 },
  'tags at random': { tags: (v, random) => v.market.map((_, i) => [random(), i]).sort((a, b) => a[0] - b[0]).slice(0, 2).map((x) => x[1]) },
  'tags the dearest modules': { tags: (v, random, base) => v.market.map((_, i) => [base(i), i]).sort((a, b) => b[0] - a[0]).slice(0, 2).map((x) => x[1]) },
  'tags the cheapest modules': { tags: (v, random, base) => v.market.map((_, i) => [base(i), i]).sort((a, b) => a[0] - b[0]).slice(0, 2).map((x) => x[1]) },
};

const child = await worker(import.meta.url, async (job, g, { judge, E, bot, choice, modules }) => {
  const probe = PROBES[job.probe];
  // g runs over (deal, seat of the probe); the sizes take turns deal by deal.
  let deal = 0;
  let seatOfProbe = g;
  while (seatOfProbe >= 2 + (deal % 3)) seatOfProbe -= 2 + (deal++ % 3);
  const n = 2 + (deal % 3);
  const random = rng(deal * 31 + 7);
  let s = E.newGame({ seats: table(Array(n).fill()), seed: job.base + deal });
  let kept = 0;
  while (s.phase !== 'end') {
    const seat = s.players.findIndex((_, i) => E.mustAct(s, i));
    const v = E.view(s, seat);
    let action;
    if (seat === seatOfProbe && s.phase === 'tag' && probe.tags) {
      action = { type: 'tag', slots: probe.tags(v, random, (i) => E.price(v, i).base) };
    } else if (seat === seatOfProbe && s.phase === 'build' && probe.allow) {
      const all = bot.moves(v, seat);
      let list = all.filter((m) => probe.allow(m, v, seat, (id) => modules.piece(id).cost));
      // With nothing left to do under the habit, it scavenges, or if even that is barred, plays freely.
      if (!list.length) list = all.filter((m) => m.type === 'rest');
      if (!list.length) list = all;
      action = choice.rate(judge, v, seat, list).reduce((a, b) => (b.value > a.value ? b : a)).move;
      if (action.type !== 'end') kept++;
    } else action = await bot.thinkMove(v, seat, judge, { random });
    s = E.apply(s, seat, action);
  }
  return { n, deal, built: s.players[seatOfProbe].rooms.length - 1, others: s.final.reduce((a, f, i) => a + (i === seatOfProbe ? 0 : f.total), 0) / (n - 1), win: s.winners.includes(seatOfProbe) ? 1 / s.winners.length : 0, points: s.final[seatOfProbe].total, kept };
});

if (!child && process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dir, file, games = '1500'] = process.argv.slice(2);
  const out = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  for (const name of readdirSync(dir).sort()) {
    const rules = JSON.parse(readFileSync(`${dir}/${name}/rules.json`, 'utf8'));
    out[name] ??= {};
    for (const probe of Object.keys(PROBES)) {
      if (out[name][probe]) continue;
      const r = await share(import.meta.url, rules, `${dir}/${name}/mind3.json`, { games: Number(games), probe, base: 110_000_000 });
      // Wins over the fair share, in points of win rate, with one sample per deal.
      const deals = Object.values(Object.groupBy(r, (x) => x.deal)).filter((d) => d.length === d[0].n);
      const edge = deals.map((d) => 100 * (d.reduce((a, x) => a + x.win, 0) / d.length - 1 / d[0].n));
      const m = edge.reduce((a, b) => a + b, 0) / edge.length;
      const ci = 1.96 * Math.sqrt(edge.reduce((a, x) => a + (x - m) ** 2, 0) / (edge.length - 1) / edge.length);
      const bySize = Object.fromEntries([2, 3, 4].map((n) => { const x = r.filter((y) => y.n === n); return [n, 100 * (x.reduce((a, y) => a + y.win, 0) / x.length - 1 / n)]; }));
      out[name][probe] = { edge: m, ci, bySize, games: r.length };
      writeFileSync(file, JSON.stringify(out));
      console.error(`done: ${name}, ${probe}: ${m.toFixed(1)} ±${ci.toFixed(1)}`);
    }
  }
  const names = Object.keys(out);
  console.log(`Win rate over a fair share, in points (2 / 3 / 4 players in brackets)\n| habit | ${names.join(' | ')} |\n|---|${names.map(() => '---').join('|')}|`);
  for (const probe of Object.keys(PROBES)) console.log(`| ${probe} | ${names.map((n) => { const x = out[n][probe]; return `${x.edge >= 0 ? '+' : ''}${x.edge.toFixed(1)} ±${x.ci.toFixed(1)} (${[2, 3, 4].map((k) => x.bySize[k].toFixed(0)).join('/')})`; }).join(' | ')} |`);
}
