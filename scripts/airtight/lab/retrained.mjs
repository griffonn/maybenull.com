// Today's prices against others, each played by a network retrained under its own rules.
//   node scripts/airtight/lab/retrained.mjs <folder>   with <folder>/<name>/{rules.json,mind3.json}, one of them "today"
import { readdirSync, readFileSync } from 'node:fs';
import { seats, unfair } from './ludi.mjs';
import { perGame } from './metrics.mjs';
import { run } from './play.mjs';

const KEYS = ['drama', 'lead changes %', 'dead turns %', 'killer move %', 'modules within reach per turn', 'winning margin'];
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const paired = (a, b) => {
  const d = a.map((x, i) => x - b[i]);
  const m = mean(d);
  return `${m >= 0 ? '+' : ''}${m.toFixed(1)} ±${(1.96 * Math.sqrt(mean(d.map((x) => (x - m) ** 2)) / (d.length - 1))).toFixed(1)}`;
};

const dir = process.argv[2];
const results = {};
for (const name of readdirSync(dir).sort((a) => (a === 'today' ? -1 : 1))) {
  const rules = JSON.parse(readFileSync(`${dir}/${name}/rules.json`, 'utf8'));
  process.env.MIND = `${dir}/${name}/mind3.json`;
  const net = await run(rules, { games: 6000, base: 90_000_000 });
  const duel = await run(rules, { games: 2000, base: 95_000_000, players: 'duel' });
  results[name] = {
    measured: net.map(perGame), seats: seats(net),
    skill: duel.map((r) => 100 * (r.winners.includes(r.strong) ? 1 / r.winners.length : 0)),
  };
  console.error(`done: ${name}`);
}
const today = results.today;
console.log(`Today: ${KEYS.map((k) => `${k} ${mean(today.measured.map((g) => g[k])).toFixed(1)}`).join(', ')}, full network wins ${mean(today.skill).toFixed(1)}%`);
for (const [name, r] of Object.entries(results)) {
  if (name !== 'today') console.log(`${name} against today: ${KEYS.map((k) => `${k} ${paired(r.measured.map((g) => g[k]), today.measured.map((g) => g[k]))}`).join(', ')}, skill gap ${paired(r.skill, today.skill)}`);
  console.log(`${name} wins by order in round one: ${Object.entries(r.seats).map(([n, s]) => `${n}p ${s.rate.map((p) => (100 * p).toFixed(1)).join('/')}`).join('; ')}; unfair at: ${unfair(r.seats).join(', ') || 'none'}`);
}
