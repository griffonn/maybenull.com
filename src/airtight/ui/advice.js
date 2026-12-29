// What a move would be worth: the numbers on the cards, the sign over the module and the words under the board.

import * as E from '../engine.js';
import { cur } from './state.js';

/** What each module for sale would add to a station now, on its best spot: { slot, spots, best }. */
let worthOf = { v: null, by: new Map() };
export function worth(seat) {
  if (worthOf.v !== cur.game.v || worthOf.game !== cur.game) worthOf = { v: cur.game.v, game: cur.game, by: new Map() };
  if (!worthOf.by.has(seat)) worthOf.by.set(seat, cur.game.market.map((_, slot) => E.spots(cur.game, seat, slot)));
  return worthOf.by.get(seat);
}
const moveOf = (g) => (g.slot === undefined ? { type: 'tube', ...g } : { type: 'build', ...g });
/** What placing this adds to the score now, and what preview() says about it. */
export function gainOf(seat, g) {
  const to = E.preview(cur.game, seat, moveOf(g));
  return { ...E.gain(cur.game, seat, to), to };
}
