// Keeping score of the rating in this browser. rating-view.js draws it.

import { rivalsIn } from '../data.js';
import * as E from '../engine.js';
import { newRating, rate, readRating, results, START } from '../rating.js';
import { store } from './dom.js';
import { rivalAt } from './state.js';

export const rating = { me: readRating(store.get('airtight-rating')) ?? newRating(), onChange: () => {} };
/** Only one person against computers. Anything else can't be checked, or has no rating to compare with. */
export const canRate = (table) => table.host && table.seats.length > 1 && table.seats.every((s, i) => (i ? s.kind === 'bot' : s.kind === 'here'));
export function record(next) {
  rating.me = next;
  store.set('airtight-rating', next);
  rating.onChange();
}
/** The game is over: move the rating. Returns the new one and by how much it moved, or null. */
export function settle(table) {
  if (!table.rated) return null;
  const { moves, thumbs } = table.rated;
  record(rate(rating.me, results(table.state, 0).map(({ seat, result }) => {
    // Without its network a computer plays by the rules of thumb, which are the 1000 on this scale.
    const plain = (thumbs[seat] ?? 0) * 2 > (moves[seat] ?? 0);
    return { name: table.seats[seat].name, rating: plain ? START : rivalsIn(table.state.mode).find((r) => r.name === rivalAt(seat)?.name)?.rating ?? START, result };
  })));
  table.rated = null;
  return { rating: rating.me.rating, change: rating.me.games.at(-1).change };
}
/** The game in progress. One from before the rules or Classic's modules last changed can't go on. */
export const stored = () => { const t = store.get('airtight-table'); return t?.state && (t.state.rules !== E.RULES || (t.state.mode === 'classic' && t.state.set !== E.SET_VERSION)) ? null : t; };
/** A rated game that was left for a new one is lost, or nobody would ever lose. The first round is free. */
export const left = () => { const old = stored(); return old?.rated && old.state?.round > 1 ? old : null; };
export function giveUp() {
  const old = left();
  if (!old) return;
  record(rate(rating.me, old.seats.slice(1).map((s) => ({ name: s.name, rating: rivalsIn(old.state.mode).find((r) => r.name === s.name)?.rating ?? START, result: 0 })), { quit: true }));
  store.set('airtight-table', null);
}
