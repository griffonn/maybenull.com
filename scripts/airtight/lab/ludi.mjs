// Measures after Browne's Ludi, computed from the visible score at the end of each round.
// Taken from the formulas as restated by Rossato et al. (arXiv 2310.20008), for two players
// and a board heuristic; stretched here to 2 to 4 players and Airtight's score.

/** How far behind the eventual winner was, on average over the rounds they trailed: 0 never, towards 1 hopelessly. */
export function drama(scores, winners) {
  const behind = scores.slice(0, -1).flatMap((s) => {
    const lead = Math.max(...s);
    const won = Math.max(...winners.map((i) => s[i]));
    return won < lead ? [Math.sqrt((lead - won) / Math.max(1, lead))] : [];
  });
  return behind.length ? behind.reduce((a, b) => a + b, 0) / behind.length : 0;
}

/** Share of rounds after which somebody else leads. A shared lead stays with whoever had it. */
export function leadChanges(scores) {
  let leader = null;
  let changes = 0;
  let chances = 0;
  for (const s of scores) {
    const top = Math.max(...s);
    if (leader !== null && s[leader] === top) chances++;
    else {
      const next = s.indexOf(top);
      if (leader !== null) { chances++; changes++; }
      // A tie for first is nobody's lead yet.
      if (leader !== null || s.filter((v) => v === top).length === 1) leader = next;
    }
  }
  return chances ? changes / chances : 0;
}

/** The biggest swing one round made in anyone's margin over the best of the rest, as a share of the winning score. */
export function killerMove(scores) {
  const margins = (s) => s.map((v, i) => v - Math.max(...s.filter((_, j) => j !== i)));
  let most = 0;
  for (let t = 1; t < scores.length; t++) {
    const before = margins(scores[t - 1]);
    margins(scores[t]).forEach((m, i) => { most = Math.max(most, m - before[i]); });
  }
  return most / Math.max(1, ...scores.at(-1));
}

/**
 * Browne's advantage, for every seat: who wins, by the order of building in round one. `loss`
 * is RuleSmith's balance loss stretched to n seats, and `chi` tests it against a fair split.
 */
export function seats(records) {
  return Object.fromEntries([2, 3, 4].flatMap((n) => {
    const games = records.filter((r) => r.players.length === n);
    if (!games.length) return [];
    const wins = Array(n).fill(0);
    for (const r of games) for (const i of r.winners) wins[(i - r.first + n) % n] += 1 / r.winners.length;
    const rate = wins.map((w) => w / games.length);
    return [[n, {
      games: games.length, rate,
      worst: Math.max(...rate.map((p) => Math.abs(p - 1 / n))),
      loss: rate.reduce((a, p) => a + Math.abs(p - 1 / n), 0),
      chi: wins.reduce((a, w) => a + (w - games.length / n) ** 2 / (games.length / n), 0),
    }]];
  }));
}

const CHI99 = { 2: 6.63, 3: 9.21, 4: 11.34 };
/** The table sizes at which a seat is favoured by more than luck (99%) and by more than 3 points. */
export const unfair = (bySize) => Object.entries(bySize).filter(([n, s]) => s.chi > CHI99[n] && s.worst > 0.03).map(([n]) => Number(n));
