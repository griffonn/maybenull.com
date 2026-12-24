// A rating for the person at this browser: Glicko, which is Elo that
// also knows how unsure it is, so it finds a new player quickly. On the scale where the rules of thumb in
// bot.js are 1000. Kept in localStorage and nowhere else, so it is as honest as its owner.

export const START = 1000;
const [UNSURE, SURE] = [350, 65]; // how far off the rating may well be, for a new player and at best
const STEP = 250; // the most one game can move it
const Q = Math.log(10) / 400;
const FLOOR = 100;
const KEEP = 200; // games remembered

export const newRating = () => ({ rating: START, spread: UNSURE, count: 0, games: [] });

/** The share of games a player this much stronger should win. */
export const expected = (mine, theirs) => 1 / (1 + 10 ** ((theirs - mine) / 400));

/**
 * The rating after a game. rivals: [{ name, rating, result }], where result is 1 for beating them,
 * 0.5 for a tie and 0 for a loss. A bigger table counts as a small match against each,
 * scaled down so that the whole game weighs the same. The computers' ratings are taken as certain.
 */
export function rate(me, rivals, { at = Date.now(), quit = false } = {}) {
  const mean = (f) => rivals.reduce((a, r) => a + f(r, expected(me.rating, r.rating)), 0) / rivals.length;
  const known = 1 / me.spread ** 2 + Q * Q * mean((r, e) => e * (1 - e));
  const rating = Math.max(FLOOR, Math.round(me.rating + Math.max(-STEP, Math.min(STEP, (Q / known) * mean((r, e) => r.result - e)))));
  const game = { at, rating, change: rating - me.rating, rivals: rivals.map(({ name, result }) => ({ name, result })), ...(quit ? { quit } : {}) };
  return { rating, spread: Math.max(SURE, Math.round(Math.sqrt(1 / known))), count: me.count + 1, games: [...me.games, game].slice(-KEEP) };
}

/** Is there still too little to go on? About ten games. */
export const settling = (me) => me.spread > 100;

/** How seat did against every other seat of a finished game. */
export const results = (game, seat) => game.players.flatMap((_, i) => {
  if (i === seat) return [];
  const [a, b] = [seat, i].map((k) => game.final[k].total + (game.winners.includes(k) ? 0.5 : 0)); // a tie broken by coins is a win
  return [{ seat: i, result: a > b ? 1 : a < b ? 0 : 0.5 }];
});

/** The closest match among the rivals that aren't taken. */
export const closest = (rating, rivals) => rivals.reduce((a, r) => (Math.abs(r.rating - rating) < Math.abs(a.rating - rating) ? r : a));

/** A rating from storage or from a code someone pasted. null if it isn't one. */
export function readRating(x) {
  const whole = (n, low, high) => Number.isInteger(n) && n >= low && n <= high;
  if (!x || !whole(x.rating, FLOOR, 4000) || !whole(x.spread, SURE, UNSURE) || !whole(x.count, 0, 1e6) || !Array.isArray(x.games)) return null;
  const games = x.games.slice(-KEEP).flatMap((g) => (whole(g?.at, 0, 8e15) && whole(g.rating, FLOOR, 4000) && whole(g.change, -4000, 4000) && Array.isArray(g.rivals)
    ? [{ at: g.at, rating: g.rating, change: g.change, rivals: g.rivals.slice(0, 3).map((r) => ({ name: String(r?.name).slice(0, 18), result: [0, 0.5, 1].includes(r?.result) ? r.result : 0 })), ...(g.quit ? { quit: true } : {}) }]
    : []));
  return { rating: x.rating, spread: x.spread, count: x.count, games };
}

/** To carry a rating to another browser. The names in it can be anything, so: UTF-8 first. */
export const toCode = (me) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify({ ...me, games: me.games.slice(-30) }))));
export function fromCode(code) {
  try { return readRating(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(code.trim()), (c) => c.charCodeAt(0))))); } catch { return null; }
}
