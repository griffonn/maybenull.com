// The painted pictures in public/folly/art, cut from sheets by scripts/folly/cut.py.
// A room's file holds 4 or 6 things in squares, in reading order. Until a picture
// has arrived (or if it never does) the game shows the line drawings of art.js.

import { VISITORS } from './data.js';
import { orient } from './engine.js';

const WIDE = new Set(['ballroom', 'bath', 'croquet', 'debate', 'dragon', 'maze', 'moon', 'orchard', 'soup', 'stairs']);
const FACE = { 'Basil Crook': 'basil', 'Dame Ivy Sprocket': 'ivy', 'Mr. Pemble': 'pemble', 'Contessa Grout': 'grout' };
const url = (name) => `/folly/art/${name}.webp`;

const seen = new Map(); // name → the loaded picture, kept so that the browser keeps it decoded
let changed = () => {};
/** `then` runs when pictures that were asked for have arrived. */
export const onPainted = (then) => { changed = then; };

let soon = 0;
/** Is this picture here? If not, it is fetched. */
export function painted(name) {
  if (seen.has(name)) return seen.get(name).here;
  const img = new Image();
  const entry = { img, here: false };
  seen.set(name, entry);
  img.src = url(name);
  img.decode().then(() => {
    entry.here = true;
    clearTimeout(soon);
    soon = setTimeout(() => changed(), 30);
  }, () => {});
  return false;
}

const square = (id, i, x, y, size) => {
  const cols = WIDE.has(id) ? 3 : 2;
  const n = i % (cols * 2);
  return `<svg x="${(x - size / 2).toFixed(2)}" y="${(y - size / 2).toFixed(2)}" width="${size}" height="${size}" viewBox="${(n % cols) * 160} ${Math.floor(n / cols) * 160} 160 160"><image href="${url(id)}" width="${cols * 160}" height="320"/></svg>`;
};

/** The furniture of a room, upright however the room is turned, or null if its picture is not here. */
export function furniture(id, r, f, U) {
  if (!painted(id)) return null;
  const { cells } = orient(id, r, f); // in the same order as before turning
  const at = (x, y) => cells.findIndex((c) => c[0] === x && c[1] === y);
  const things = [];
  let rest = cells.map((_, i) => i);
  // Around a 2 × 2 patch there is space for one big thing, with smaller ones at its feet.
  const patch = cells.find(([x, y]) => at(x + 1, y) >= 0 && at(x, y + 1) >= 0 && at(x + 1, y + 1) >= 0);
  if (patch) {
    const [x, y] = patch;
    things.push([x + 0.86, y + 0.78, 1.42], [x + 1.55, y + 1.42, 0.86], [x + 0.46, y + 1.58, 0.68]);
    rest = rest.filter((i) => cells[i][0] < x || cells[i][0] > x + 1 || cells[i][1] < y || cells[i][1] > y + 1);
  }
  for (const i of rest) things.push([cells[i][0] + 0.5, cells[i][1] + 0.5, 0.86]);
  return things.map(([x, y, s], i) => square(id, i, x * U, y * U, s * U)).join('');
}

export const thing = (name, x, y, size) => `<image href="${url(name)}" x="${x}" y="${y}" width="${size}" height="${size}"/>`;

const img = (name, cls) => `<img class="face ${cls}" src="${url(name)}" alt="" width="160" height="160" loading="lazy">`;
export const visitorFace = (v) => (VISITORS[v] ? img(v, '') : '');
export const rivalFace = (name) => (FACE[name] ? img(FACE[name], 'small') : '');

/** Fetch what a game shows and will show, so that rooms do not pop in. */
export function fetchFor(game) {
  const rooms = [...game.market, ...game.players.flatMap((p) => p.rooms)].map((r) => r.id);
  for (const name of new Set(['lot', 'gate', 'landing', 'corridor', 'dogleg', ...Object.values(game.ground), ...rooms])) painted(name);
}
