// A stronger player than the shipped one: it takes the network's best few moves, plays each of
// them on until its own next turn is over, several times with other modules to come and everyone
// playing the network, and keeps the one after which it stands best against the others.
//   node scripts/airtight/lab/deeper.mjs <folder> <out.json> [duel games] [table games]
// 'duel': one strong seat against one plain one, every deal from both seats. 'table': strong
// players only, to see whether the measures hold up when everybody plays better.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { perGame } from './metrics.mjs';
import { rng, share, table, worker } from './pool.mjs';

const TOP = Number(process.env.TOP ?? 4); // moves looked into
const TRIES = Number(process.env.TRIES ?? 6); // times each
const NEAR = 6; // points behind the network's favourite beyond which a move is not looked into

async function think(v, seat, { judge, E, bot, choice, modules, features }, random) {
  if (v.phase !== 'build') return bot.thinkMove(v, seat, judge, { random });
  const rated = choice.rate(judge, v, seat, bot.moves(v, seat)).sort((a, b) => b.value - a.value);
  const list = rated.filter((x) => x.value > rated[0].value - NEAR).slice(0, TOP);
  if (list.length < 2) return list[0].move;
  const seeds = Array.from({ length: TRIES }, () => Math.floor(random() * 2 ** 31));
  /** How good the position is for each player: points on show and those the network still expects. */
  const worth = (s) => {
    const x = new Float32Array(s.players.length * features.FEATURES);
    const now = s.players.map((_, i) => {
      const to = E.preview(s, i, { type: 'end' });
      features.features(s, i, to, x.subarray(i * features.FEATURES, (i + 1) * features.FEATURES));
      return features.shown(s, i, to);
    });
    return judge(x, s.players.length).reduce((a, w, i) => (a.push(now[i] + w), a), []);
  };
  let best = null;
  for (const { move } of list) {
    let total = 0;
    for (const seed of seeds) { // the same futures for every move
      const dice = rng(seed);
      // What the player cannot see is made up: other modules to come.
      let s = E.apply({ ...v, rng: seed, bags: modules.emptyBags(), made: 1000 }, seat, move);
      let mine = move.type === 'end';
      while (s.phase !== 'end') {
        const who = s.players.findIndex((_, i) => E.mustAct(s, i));
        const action = await bot.thinkMove(s, who, judge, { random: dice });
        const over = who === seat && action.type === 'end';
        s = E.apply(s, who, action);
        if (over && mine) break;
        if (over) mine = true; // this turn is finished; the next one of ours is the horizon
      }
      const all = s.phase === 'end' ? s.final.map((f) => f.total) : worth(s);
      total += all[seat] - Math.max(...all.filter((_, i) => i !== seat));
    }
    if (!best || total > best.total) best = { total, move };
  }
  return best.move;
}

const child = await worker(import.meta.url, async (job, g, tools) => {
  const { judge, E, bot } = tools;
  const { newRecord, observe } = await import('./record.mjs');
  const duel = job.kind === 'duel';
  const deal = duel ? Math.floor(g / 2) : g;
  const n = duel ? 2 : 2 + (g % 3);
  const random = rng(deal * 31 + 7);
  let s = E.newGame({ seats: table(Array(n).fill()), seed: job.base + deal });
  const rec = newRecord(s);
  while (s.phase !== 'end') {
    const seat = s.players.findIndex((_, i) => E.mustAct(s, i));
    const v = E.view(s, seat);
    const action = !duel || seat === g % 2 ? await think(v, seat, tools, random) : await bot.thinkMove(v, seat, judge, { random });
    const next = E.apply(s, seat, action);
    observe(rec, s, seat, action, next, {});
    s = next;
  }
  return duel ? { win: s.winners.includes(g % 2) ? 1 / s.winners.length : 0, margin: s.final[g % 2].total - s.final[1 - (g % 2)].total } : { rec };
});

if (!child && process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dir, file, duels = '400', tables = '240'] = process.argv.slice(2);
  const out = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const stat = (a) => { const m = mean(a); return [m, 1.96 * Math.sqrt(mean(a.map((x) => (x - m) ** 2)) / (a.length - 1))]; };
  const KEYS = ['drama', 'lead changes %', 'dead turns %', 'killer move %', 'winning margin', 'tags change the best choice %', 'sales after a markdown %', 'modules sold %'];
  const names = readdirSync(dir).sort();
  for (const kind of ['duel', 'table']) for (const name of names) {
    out[name] ??= {};
    if (out[name][kind]) continue;
    const rules = JSON.parse(readFileSync(`${dir}/${name}/rules.json`, 'utf8'));
    const games = Number(kind === 'duel' ? duels : tables);
    const r = await share(import.meta.url, rules, `${dir}/${name}/mind3.json`, { games, kind, base: 120_000_000 });
    if (kind === 'duel') out[name].duel = { win: stat(r.map((x) => 100 * x.win)), margin: stat(r.map((x) => x.margin)) };
    else {
      const g = r.map((x) => perGame(x.rec));
      out[name].table = Object.fromEntries(KEYS.filter((k) => g.some((x) => Number.isFinite(x[k]))).map((k) => [k, stat(g.map((x) => x[k]).filter(Number.isFinite))]));
    }
    writeFileSync(file, JSON.stringify(out));
    console.error(`done: ${name}, ${kind}`);
  }
  for (const [name, r] of Object.entries(out)) {
    console.log(`${name}: the looking-ahead player wins ${r.duel.win.map((x) => x.toFixed(1)).join(' ±')}% against the plain one, by ${r.duel.margin.map((x) => x.toFixed(1)).join(' ±')} points`);
    console.log(`  among strong players: ${Object.entries(r.table).map(([k, v]) => `${k} ${v[0].toFixed(1)} ±${v[1].toFixed(1)}`).join(', ')}`);
  }
}
