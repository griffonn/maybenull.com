// The pieces. Tubes and the hub are always the same. Airtight designs its modules at random when
// they come up for sale, and prices them so that no kind of module is a better buy than another.
// Airtight Classic has a fixed set of 75 (set.js), with ids like garden.moss-lounge.
//
// The id of a random module says everything about it, so that a game stays a small piece of JSON:
//   type.kind.adjective.shape.hatches.points.cost.other type.n.serial
//   garden.2.11.xxx-xoo.00W21E.3.4.tank.2.17      n points per tank touching it

import { ADJECTIVES, KINDS, TYPE_IDS, foes, friends } from './data.js';
import { DX, DY, has as hasCell } from './grid.js';
import { shuffled } from './random.js';
import { SET } from './set.js';

const shapeOf = (text) => text.split('-').flatMap((row, y) => [...row].flatMap((c, x) => (c === 'x' ? [[x, y]] : [])));
const hatchesOf = (text) => (text.match(/\d\d[NESW]/g) ?? []).map((d) => [Number(d[0]), Number(d[1]), 'NESW'.indexOf(d[2])]);
const fixed = (id, name, type, shape, hatches, cost, line) => ({ id, name, type, value: 0, cost, effect: null, line, look: 0, cells: shapeOf(shape), hatches: hatchesOf(hatches), form: `${shape}.${hatches}` });

export const TUBE_COST = 2;
/** Always for sale. */
export const TUBES = [
  fixed('cross', 'Crossing', 'tube', 'x', '00N00E00S00W', TUBE_COST, 'A good place to forget why you came.'),
  fixed('long', 'Long Tube', 'tube', 'xxx', '00W10N20E', TUBE_COST, 'It goes on a bit.'),
  fixed('elbow', 'Elbow', 'tube', 'xx-xo', '10E01S', TUBE_COST, 'Mind it.'),
];
export const HUB = fixed('hub', 'Hub', 'hub', 'xx-xx', '00W10N11E01S', 0, 'Wipe your feet. All of them.');

/**
 * The outlines in Airtight Classic. F1 to F5 are the Flagships. A circle has its hatches in the middles of its sides and touches others only
 * there. Nothing fits in the corners it leaves, so they belong to it too: see isCorner.
 */
export const SHAPES = {
  R2: 'xx', R3: 'xxx', L3: 'xx-xo', S4: 'xx-xx', I4: 'xxxx', P5: 'xxx-xxo', L6: 'xxxx-xoo-xoo', R7: 'xxxx-xxx', S9: 'xxx-xxx-xxx',
  T10: 'xxxxx-xxxxx', C9: 'xxx-xxx-xxx', X12: 'oxxo-xxxx-xxxx-oxxo',
  F1: 'oxxo-xxxx-xxxx-oxxo', F2: 'xxxx-xxxx-xxxx', F3: 'xxxxxx-xxxxxx', F4: 'xxxx-xoox-xoox-xxxx', F5: 'xxxx-xxxx-xxoo-xxoo',
};
/** Is this cell (0..2, 0..2) one of the four corners that a round room only just reaches into? */
export const isCorner = (p, x, y) => p.round && x !== 1 && y !== 1;
/**
 * Effects, as set.js writes them:
 *   '+2 tank'            2 points for every tank touching it (or minus, for a dislike)
 *   '+1 tank anywhere'   for every tank in the station
 *   '+2 kinds'           for every different type of module touching it
 */
function effectOf(text) {
  if (!text) return null;
  const [n, what, anywhere] = text.split(' ');
  return what === 'kinds' ? { n: Number(n), reach: what, type: null } : { n: Number(n), reach: anywhere ? 'station' : 'near', type: what };
}
export const slug = (name) => name.toLowerCase().replace(/'/g, '').replace(/ /g, '-');
/** The 75 modules of Airtight Classic. */
export const CLASSIC = Object.entries(SET).flatMap(([type, rows]) => rows.map(([name, shape, hatches, cost, value, effect, line]) =>
  ({ ...fixed(`${type}.${slug(name)}`, name, type, SHAPES[shape], hatches, cost, line), value, effect: effectOf(effect), shape, round: shape[0] === 'C', flagship: shape[0] === 'F', classic: true })));
const FIXED = new Map([...TUBES, HUB, ...CLASSIC].map((p) => [p.id, p]));

/**
 * The deck for a game of Airtight Classic: every module once, in random order, but dealt so that
 * each five in a row are of five types. `mix` shuffles a list.
 * The Flagships are left out for now (work in progress): they are defined, but never drawn.
 */
export function newDeck(mix) {
  const piles = TYPE_IDS.map((type) => mix(CLASSIC.filter((m) => m.type === type && !m.flagship).map((m) => m.id)));
  return piles[0].flatMap((_, i) => mix(piles.map((pile) => pile[i])));
}

const FORMAT = /^([a-z]+)\.([0-5])\.(\d+)\.([xo-]{1,24})\.((?:\d\d[NESW]){1,6})\.(\d+)\.(\d+)\.([a-z]*)\.(-?\d)\.(\d+)$/;
// The fixed pieces and the random ones met so far, in one Map: this is asked all the time.
let known = new Map(FIXED);
/** Everything about a piece, from its id. */
export function piece(id) {
  const p = known.get(id);
  if (p) return p;
  const m = FORMAT.exec(id);
  if (!m || !ADJECTIVES[m[3]] || !TYPE_IDS.includes(m[1]) || (m[8] && !TYPE_IDS.includes(m[8]))) throw new Error('There is no such module.');
  const [, type, look, adjective, shape, hatches, value, cost, other, n] = m;
  const [kind, line] = KINDS[type][look];
  const made = {
    id, type, line, look: Number(look), name: `${ADJECTIVES[adjective]} ${kind}`, value: Number(value), cost: Number(cost),
    effect: Number(n) ? { type: other, n: Number(n), reach: 'near' } : null, cells: shapeOf(shape), hatches: hatchesOf(hatches), form: `${shape}.${hatches}`,
  };
  if (known.size > 5000) known = new Map(FIXED);
  known.set(id, made);
  return made;
}

// ---------- designing a module ----------

/** What there is of everything, per bag. A bag is refilled when it is empty, so droughts are short. */
const BAGS = {
  type: TYPE_IDS,
  size: [2, 3, 3, 4, 4, 4, 5, 5, 6],
  hatches: [1, 2, 2, 2, 3, 3, 4],
  cost: [1, 2, 3, 3, 4, 5, 5, 6, 8],
  n: [2, 2, 2, 3, 3, -2, -2, -3, 0],
};
export const emptyBags = () => Object.fromEntries(Object.keys(BAGS).map((k) => [k, []]));

function take(rnd, bags, what) {
  if (!bags[what].length) bags[what] = shuffled(rnd, BAGS[what]);
  return bags[what].pop();
}

/** A shape of `size` cells that fits in 4 × 3, grown a cell at a time. */
function growShape(rnd, size) {
  for (;;) {
    const cells = [[0, 0]];
    const has = (x, y) => hasCell(cells, x, y);
    while (cells.length < size) {
      // Cells that would touch the shape twice are likelier: chunky modules, few snakes.
      const edge = [];
      for (const [x, y] of cells) for (let d = 0; d < 4; d++) if (!has(x + DX[d], y + DY[d])) edge.push([x + DX[d], y + DY[d]]);
      cells.push(edge[Math.floor(rnd() * edge.length)]);
    }
    const x0 = Math.min(...cells.map((c) => c[0]));
    const y0 = Math.min(...cells.map((c) => c[1]));
    const w = Math.max(...cells.map((c) => c[0])) - x0 + 1;
    const h = Math.max(...cells.map((c) => c[1])) - y0 + 1;
    if (Math.max(w, h) > 4 || Math.min(w, h) > 3) continue;
    const moved = cells.map(([x, y]) => (w >= h ? [x - x0, y - y0] : [y - y0, x - x0]));
    return moved.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  }
}

/** `count` hatches on the outside, each with its own cell in front, and on its own cell if there are enough. */
function cutHatches(rnd, cells, count) {
  const has = (x, y) => hasCell(cells, x, y);
  const touches = (x, y) => [0, 1, 2, 3].filter((d) => has(x + DX[d], y + DY[d])).length;
  const edges = shuffled(rnd, cells.flatMap(([x, y]) => [0, 1, 2, 3].flatMap((d) => (has(x + DX[d], y + DY[d]) || touches(x + DX[d], y + DY[d]) > 2 ? [] : [[x, y, d]]))));
  const out = [];
  for (const crowded of [false, true]) for (const [x, y, d] of edges) {
    if (out.length === count) break;
    if (out.some((o) => (o[0] === x && o[1] === y && (!crowded || o[2] === d)) || (o[0] + DX[o[2]] === x + DX[d] && o[1] + DY[o[2]] === y + DY[d]))) continue;
    out.push([x, y, d]);
  }
  return out.sort((a, b) => a[1] - b[1] || a[0] - b[0] || a[2] - b[2]);
}

/**
 * What a module is worth to an average station apart from its printed points: its bonus when
 * airtight, its neighbours, the trouble its hatches make and the space it takes. Measured, not
 * guessed: scripts/airtight/calibrate.mjs places thousands of random modules in the network's
 * own games and asks the network how much better each made the station.
 */
export const WORTH = {
  type: { quarters: 8.6, garden: 9, tank: 6.8, engine: 7.55, reactor: 12 },
  hatches: [0, -0.6, 0, -0.2, -0.25],
  size: -0.13, // per cell over 4
  like: 0.55, // per n
  likeSize: 0.04, // big modules touch more
  dislike: 0.36,
  base: 13.3, // what every module is worth: there is no price for its points to make up for
};
export function worth({ type, size, hatches, n }) {
  return WORTH.type[type] + WORTH.hatches[hatches] + WORTH.size * (size - 4)
    + (n > 0 ? n * (WORTH.like + WORTH.likeSize * (size - 4)) : n * WORTH.dislike);
}

export function idOf({ type, look, adjective, cells, doors, value, cost, other, n, serial }) {
  const w = Math.max(...cells.map((c) => c[0])) + 1;
  const h = Math.max(...cells.map((c) => c[1])) + 1;
  const shape = Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => (hasCell(cells, x, y) ? 'x' : 'o')).join('')).join('-');
  return [type, look, adjective, shape, doors.map(([x, y, d]) => `${x}${y}${'NESW'[d]}`).join(''), value, cost, n ? other : '', n, serial].join('.');
}

/** Designs a module. `given` fixes parts of it, for calibrate.mjs. */
export function design(rnd, bags, serial, given = {}) {
  const type = take(rnd, bags, 'type');
  const size = take(rnd, bags, 'size');
  const cells = growShape(rnd, size);
  const doors = cutHatches(rnd, cells, take(rnd, bags, 'hatches'));
  const cost = given.cost ?? take(rnd, bags, 'cost');
  let n = take(rnd, bags, 'n');
  // The printed points make up the difference between what it is worth without them and what every module should be worth.
  const points = () => Math.round(WORTH.base - worth({ type, size, hatches: doors.length, n }));
  while (points() < 0) n--;
  const value = given.value ?? points();
  const other = (n > 0 ? friends : foes)(type)[Math.floor(rnd() * 2)];
  return idOf({ type, look: Math.floor(rnd() * 6), adjective: Math.floor(rnd() * ADJECTIVES.length), cells, doors, value, cost, other, n, serial });
}
