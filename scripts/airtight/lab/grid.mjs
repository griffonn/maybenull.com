// Searches tag sizes, round income and scavenging pay, without adding the measures into one score.
//   node scripts/airtight/lab/grid.mjs screen <out.json> [games]   every combination
//   node scripts/airtight/lab/grid.mjs confirm <screen.json> <out.json> [games] the best few, on fresh deals
// A variant is rejected if it favours a seat or shrinks the gap between the network and a
// handicapped copy of itself (see ludi.mjs and SKILL_SLACK). The rest are compared with today's prices,
// game by game on the same deals, on the AIMS. It is resumable: what is in <out.json> is kept.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { perGame } from './metrics.mjs';
import { run } from './play.mjs';
import { seats, unfair } from './ludi.mjs';

const TAGS = [[2, 1], [3, 1], [3, 3], [4, 2], [5, 2], [5, 3]];
const REST = [4, 5, 6];
const STIPEND = [1, 2, 3];
/** Which way is better. Killer moves are shown but not aimed at: more is not clearly better. */
const AIMS = { 'drama': 1, 'lead changes %': 1, 'dead turns %': -1 };
const SHOWN = [...Object.keys(AIMS), 'killer move %', 'halfway leader wins %', 'modules within reach per turn', 'winning margin', 'coins left per player'];
/** Points of win rate the full network may lose against the handicapped one, beyond luck. */
const SKILL_SLACK = 3;
/** Confirmed besides the best five: the first sweep's candidate, and one with more drama. */
const ALSO = ['tags 3+1, rest 5, stipend 2', 'tags 3+1, rest 5, stipend 1'];
const TODAY = 'tags 4+2, rest 5, stipend 2';
const name = (r) => `tags ${r.tags.join('+')}, rest ${r.rest}, stipend ${r.stipend}`;
const GRID = TAGS.flatMap((tags) => REST.flatMap((rest) => STIPEND.map((stipend) => ({ tags, rest, stipend }))))
  .sort((a, b) => (name(b) === TODAY) - (name(a) === TODAY));

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const ci = (a) => { const m = mean(a); return 1.96 * Math.sqrt(mean(a.map((x) => (x - m) ** 2)) / (a.length - 1)); };

/** One variant under one kind of player: per game values, and seat fairness. */
async function play(rules, players, games, base) {
  const records = await run(rules, { games, base, players });
  const measured = records.map(perGame);
  return { games: Object.fromEntries(SHOWN.map((k) => [k, measured.map((g) => +g[k].toFixed(3))])), seats: seats(records) };
}
async function duel(rules, games, base) {
  const records = await run(rules, { games, base, players: 'duel' });
  return records.map((r) => +(r.winners.includes(r.strong) ? 1 / r.winners.length : 0));
}

/** Today's prices against a variant: paired differences, the gates, and whether it beats today. */
function judge(today, v, kinds) {
  const skill = v.duel.map((x, i) => 100 * (x - today.duel[i]));
  const rejected = [];
  if (mean(skill) + ci(skill) < -SKILL_SLACK) rejected.push('skill');
  const diff = {};
  for (const kind of kinds) {
    for (const n of unfair(v[kind].seats)) rejected.push(`seats at ${n} (${kind})`);
    diff[kind] = Object.fromEntries(SHOWN.map((k) => {
      const d = v[kind].games[k].map((x, i) => x - today[kind].games[k][i]);
      return [k, { mean: mean(d), ci: ci(d) }];
    }));
  }
  const aims = kinds.flatMap((kind) => Object.entries(AIMS).map(([k, way]) => ({ gain: way * diff[kind][k].mean, ci: diff[kind][k].ci })));
  return {
    rejected, diff, skill: { mean: mean(skill), ci: ci(skill) },
    better: aims.filter((a) => a.gain > a.ci).length, worse: aims.filter((a) => -a.gain > a.ci).length,
    // Only for ordering the shortlist: each aim's gain in units of its own interval.
    order: aims.reduce((a, x) => a + x.gain / (x.ci || 1), 0),
  };
}

function report(out, kinds) {
  const today = out.results[TODAY];
  const rows = Object.entries(out.results).filter(([n]) => n !== TODAY).map(([n, v]) => ({ n, ...judge(today, v, kinds) }));
  const open = rows.filter((r) => !r.rejected.length).sort((a, b) => a.worse - b.worse || b.better - a.better || b.order - a.order);
  const d = (x) => `${x.mean >= 0 ? '+' : ''}${x.mean.toFixed(1)} ±${x.ci.toFixed(1)}`;
  console.log(`\n${rows.length} variants against ${TODAY}; ${rows.length - open.length} rejected (${['seats', 'skill'].map((g) => `${g} ${rows.filter((r) => r.rejected.some((x) => x.startsWith(g))).length}`).join(', ')}); ${open.filter((r) => r.better && !r.worse).length} beat it (better somewhere, worse nowhere)`);
  for (const kind of kinds) {
    console.log(`\nPlayers: ${kind}. Today: ${SHOWN.map((k) => `${k} ${mean(today[kind].games[k]).toFixed(1)}`).join(', ')}`);
    console.log(`| change from today | ${SHOWN.join(' | ')} | skill gap | aims better/worse |\n|---|${SHOWN.map(() => '---').join('|')}|---|---|`);
    for (const r of open.slice(0, 10)) console.log(`| ${r.n} | ${SHOWN.map((k) => d(r.diff[kind][k])).join(' | ')} | ${d(r.skill)} | ${r.better}/${r.worse} |`);
  }
  return open;
}

const [cmd, a, b, c] = process.argv.slice(2);
if (cmd === 'screen' || cmd === 'confirm') {
  const screening = cmd === 'screen';
  const file = screening ? a : b;
  const out = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { results: {} };
  const games = Number((screening ? b : c) || (screening ? 450 : 3000));
  const kinds = ['net'];
  const base = screening ? 70_000_000 : 80_000_000; // fresh deals to confirm: a lucky screen does not count
  let list = GRID;
  if (!screening) {
    const first = JSON.parse(readFileSync(a, 'utf8'));
    const best = report(first, ['net']).slice(0, 5).map((r) => r.n);
    list = GRID.filter((r) => name(r) === TODAY || best.includes(name(r)) || ALSO.includes(name(r)));
  }
  for (const rules of list) {
    const n = name(rules);
    if (out.results[n]) continue;
    const v = {};
    for (const kind of kinds) v[kind] = await play(rules, kind, games, base);
    v.duel = await duel(rules, Math.round(games / 3) * 2, base + 5_000_000);
    out.results[n] = v;
    writeFileSync(file, JSON.stringify(out));
    console.error(`done: ${n} (${Object.keys(out.results).length}/${list.length})`);
  }
  report(out, kinds);
  if (!screening) for (const [n, v] of Object.entries(out.results)) for (const kind of kinds) console.log(`seats, ${n}, ${kind}: ${Object.entries(v[kind].seats).map(([k, s]) => `${k}p ${s.rate.map((p) => (100 * p).toFixed(1)).join('/')}`).join('; ')}`);
} else console.log('screen <out.json> [games] | confirm <screen.json> <out.json> [games]');
