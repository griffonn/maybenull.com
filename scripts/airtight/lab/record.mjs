// What happens to money in a game. observe() is called with every move; the record is
// plain JSON, and metrics.mjs reads it.
import * as E from '../../../src/airtight/engine.js';
import { piece } from '../../../src/airtight/modules.js';

export const newRecord = (s) => ({ players: s.players.map((p) => p.name), rounds: s.rounds, first: s.first, offers: {}, tags: [], turns: [], scores: [], halfway: null });

export function observe(rec, before, seat, action, after, extra = {}) {
  if (before.phase === 'tag' && after.phase === 'build') {
    after.market.forEach((m) => {
      const { cost, type } = piece(m.id);
      rec.offers[m.id] ??= { cost, type, rounds: 0, sold: null };
      rec.offers[m.id].rounds++;
      m.tags.forEach((value, by) => { if (value) rec.tags.push({ round: after.round, id: m.id, by, value, buyer: null }); });
    });
  }
  if (before.phase === 'build' && !before.did.any && (action.type === 'build' || action.type === 'rest')) {
    const coins = before.players[seat].coins;
    const prices = before.market.map((_, i) => E.price(before, i));
    const turn = {
      round: before.round, seat, coins, type: action.type,
      offered: prices.length, affordable: prices.filter((p) => p.total <= coins).length,
      pricedOut: prices.filter((p) => p.base <= coins && p.total > coins).length,
      score: before.players.map((_, i) => E.score(before, i).total), ...extra,
    };
    if (action.type === 'build') Object.assign(turn, bought(before, action.slot));
    rec.turns.push(turn);
  } else if (action.type === 'build') rec.turns.push({ round: before.round, seat, type: 'extra', ...bought(before, action.slot) });
  if (action.type === 'build') {
    const { id } = before.market[action.slot];
    rec.offers[id].sold = { seat, round: before.round, dust: before.market[action.slot].dust };
    for (const t of rec.tags) if (t.id === id && t.round === before.round) t.buyer = seat;
  }
  // What the table sees at the end of every round: the measures of ludi.mjs read this.
  if (after.round > before.round || after.phase === 'end') rec.scores.push(after.players.map((_, i) => E.score(after, i).total));
  if (before.round === Math.ceil(before.rounds / 2) && after.round > before.round) rec.halfway = after.players.map((_, i) => E.score(after, i).total);
  if (after.phase === 'end') Object.assign(rec, { final: after.final.map((f) => f.total), left: after.players.map((p) => p.coins), winners: after.winners });
}

function bought(s, slot) {
  const m = s.market[slot];
  const { total, tags } = E.price(s, slot);
  return { id: m.id, cost: piece(m.id).cost, module: piece(m.id).type, dust: m.dust, paid: total, tagged: tags };
}
