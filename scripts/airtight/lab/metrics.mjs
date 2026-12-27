// The figures of the pricing lab, from records of games (record.mjs).
import { drama, killerMove, leadChanges } from './ludi.mjs';

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const share = (a, f) => mean(a.map((x) => +f(x)));

/** One number per game for each metric, so that intervals respect that a game's turns are alike. */
export function perGame(r) {
  const n = r.players.length;
  const first = r.turns.filter((t) => t.type !== 'extra');
  const buys = r.turns.filter((t) => t.id);
  const offers = Object.values(r.offers);
  const tag = (v) => r.tags.filter((t) => t.value === v);
  const [big, small] = [...new Set(r.tags.map((t) => t.value))].sort((a, b) => b - a);
  const income = r.players.map((_, i) => r.tags.filter((t) => t.by === i && t.buyer !== null && t.buyer !== i).reduce((a, t) => a + t.value, 0));
  const order = r.halfway ? [...r.halfway.keys()].sort((a, b) => r.halfway[b] - r.halfway[a]) : null;
  const sorted = [...r.final].sort((a, b) => b - a);
  const rated = first.filter((t) => t.gap != null);
  const out = {
    'big tag paid by a rival %': 100 * share(tag(big), (t) => t.buyer !== null && t.buyer !== t.by),
    'small tag paid by a rival %': 100 * share(tag(small), (t) => t.buyer !== null && t.buyer !== t.by),
    'tagged module left unsold %': 100 * share(r.tags, (t) => t.buyer === null),
    'own tag bought back %': 100 * share(r.tags, (t) => t.buyer === t.by),
    'tag coins per player': mean(income),
    'tag coins gap (most - least)': Math.max(...income) - Math.min(...income),
    'turns a tag priced something out %': 100 * share(first, (t) => t.pricedOut > 0),
    'market affordable %': 100 * mean(first.filter((t) => t.offered).map((t) => t.affordable / t.offered)),
    'turns with an empty market %': 100 * share(first, (t) => !t.offered),
    'turns with nothing affordable %': 100 * share(first, (t) => t.affordable === 0),
    'modules sold %': 100 * share(offers, (o) => !!o.sold),
    'sales after a markdown %': 100 * share(buys, (t) => t.dust > 0),
    'coins left per player': mean(r.left),
    'winning margin': sorted[0] - sorted[1],
    'drama': 100 * drama(r.scores, r.winners),
    'lead changes %': 100 * leadChanges(r.scores),
    'killer move %': 100 * killerMove(r.scores),
    'dead turns %': 100 * share(first, (t) => t.type === 'rest'),
    'modules within reach per turn': mean(first.map((t) => t.affordable)),
    'halfway leader wins %': order ? 100 * (r.winners.includes(order[0]) ? 1 / r.winners.length : 0) : NaN,
    'halfway last wins %': order ? 100 * (r.winners.includes(order[n - 1]) ? 1 / r.winners.length : 0) : NaN,
  };
  if (rated.length) Object.assign(out, {
    'gap to second-best choice (pts)': mean(rated.map((t) => t.gap)),
    'turns with 2+ close choices %': 100 * share(rated, (t) => t.close > 1),
    'turns tags change the best choice %': 100 * share(rated, (t) => t.flipped),
  });
  const regrets = first.filter((t) => t.regret != null).map((t) => t.regret);
  if (regrets.length) out['points given up per turn (vs network)'] = mean(regrets);
  return out;
}

/** { metric: { mean, ci } } over games, with 95% intervals. */
export function summarize(records) {
  const games = records.map(perGame);
  return Object.fromEntries([...new Set(games.flatMap(Object.keys))].map((k) => {
    const a = games.map((g) => g[k]).filter(Number.isFinite);
    const m = mean(a);
    return [k, { mean: m, ci: (1.96 * Math.sqrt(mean(a.map((x) => (x - m) ** 2)) / Math.max(1, a.length - 1))), games: a.length }];
  }));
}

/** How often a module of each price (or type) is bought once offered, and how long it waits. */
export function byProperty(records, what) {
  const offers = records.flatMap((r) => Object.values(r.offers));
  return [...new Set(offers.map((o) => o[what]))].sort().map((key) => {
    const a = offers.filter((o) => o[what] === key);
    const sold = a.filter((o) => o.sold);
    return { key, offered: a.length, sold: 100 * share(a, (o) => !!o.sold), 'first round': 100 * share(a, (o) => !!o.sold && !o.sold.dust), dust: mean(sold.map((o) => o.sold.dust)) };
  });
}

export function table(columns) {
  const names = Object.keys(columns);
  const rows = [...new Set(names.flatMap((n) => Object.keys(columns[n])))];
  const cell = (v) => (v && Number.isFinite(v.mean) ? `${v.mean.toFixed(1)} ±${v.ci.toFixed(1)}` : '–');
  return [`| metric | ${names.join(' | ')} |`, `|---|${names.map(() => '---').join('|')}|`, ...rows.map((k) => `| ${k} | ${names.map((n) => cell(columns[n][k])).join(' | ')} |`)].join('\n');
}
