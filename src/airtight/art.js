// All drawings: SVG strings, made in code. One cell is U units.
// Colors come from the --module-*, --sky* and --hull tokens through the classes in airtight.astro.

import { LOT } from './data.js';
import { orient } from './engine.js';
import { piece } from './modules.js';

export const U = 20;
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

/** Line drawings in a 24 × 24 box, in the order of KINDS in data.js. */
const EMBLEM = {
  quarters: [
    'M3 18V8M3 14h18v4M21 14a4 4 0 0 0-4-4h-6v4M7 11.5h.01M15 6h3l-3 -3h3',
    'M4 5h3v14H4zM9 5h3v14H9zM14.5 5.8l2.9-.8 3.4 13.4-2.9.8z',
    'M3 6h18v12H3zM3 7l9 6 9-6',
    'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M8.5 16.5c2-2.4 5-2.4 7 0M9 10h.01M15 10h.01M7 8l3-1M17 8l-3-1',
    'M9 19c-3-1-4-4-4-7a6.5 6.5 0 0 1 13-1c0 4-4 4-4 7a2.5 2.5 0 0 1-5 1M9 12a2.7 2.7 0 0 1 5.4 0c0 1.6-1.9 1.8-1.9 3.4',
    'M5 9V7a2 2 0 0 1 2-2h13v4zM5 9v4h15V9M5 13v5h15v-5M8 11h4M8 15.5h4',
  ],
  garden: [
    'M12 3v7M12 10a5 5 0 1 0 0 10a5 5 0 0 0 0-10M8 3h8M10 14h.01M14 14h.01M12 17h.01',
    'M12 21V4M12 9c-3 0-5-1-6-4M12 9c3 0 5-1 6-4M12 13c-4 0-6-1-8-4M12 13c4 0 6-1 8-4M12 17c-3 0-6-1-8-4M12 17c3 0 6-1 8-4',
    'M3 18c1-4 3-4 4-1 1-6 3-6 4 0 1-8 4-8 5 0 1-4 3-4 5 1zM9 7h.01M14 5h.01M18 9h.01',
    'M10 19V6a2 2 0 0 1 4 0v13M10 14H8a2 2 0 0 1-2-2v-2M14 12h2a2 2 0 0 0 2-2V8M7 19h10l-1 3H8z',
    'M7 20h10c3-2 3-5 1-6 1.5-2 .5-4.5-1-5 0-3-2-5-5-5S7 6 7 9c-1.5.5-2.5 3-1 5-2 1-2 4 1 6M7 9h10M6 14h12M11 20v-2.5h2V20M20 5h.01M3 7h.01',
    'M4 4h16v16H4V8h12v8H8v-4h4',
  ],
  tank: [
    'M3 12h18v2a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zM6 12V6a2 2 0 0 1 4 0M7 19l-1 2M17 19l1 2M14 9h.01M17 7h.01',
    'M3 8c3-5 6 5 9 0s6 4 9-1M3 16c3-5 6 5 9 0s6 4 9-1M20 5h.01M20 13h.01',
    'M4 8c2-2 3 0 5-1s4 0 6-.5 4-.5 5 1.5v9c-2 2-4 0-6 1s-4 0-6 0-3 0-4-1zM8 11h.01M12 14h.01M16 10.5h.01M9 15h.01M16 15h.01',
    'M5 11a2.5 2.5 0 1 1 4-3c2-.6 4-.6 6 0a2.5 2.5 0 1 1 4 3c3 4 0 8-7 8s-10-4-7-8M8 14c2 2 6 2 8 0M7 8.5h.01M17 8.5h.01',
    'M7 12a4 4 0 0 1 .5-8A5 5 0 0 1 17 5.5 3.3 3.3 0 0 1 17 12zM8 15l-1 4M12.5 15l-1 4M17 15l-1 4',
    'M12 2v10M8 12h8l2 8H6zM9.5 14l-.8 6M12 14v6M14.5 14l.8 6',
  ],
  engine: [
    'M4 10c0-4 16-4 16 0v7c0 4-16 4-16 0zM4 10c0 4 16 4 16 0M3 2l6 6M21 2l-6 6',
    'M4 10h3l10-6v14L7 14H4zM20 8a4 4 0 0 1 0 6M8 14v6h3v-4.5',
    'M12 2v4M12 6a7 7 0 1 0 0 14a7 7 0 0 0 0-14M5 13h14M12 6c-4 4-4 10 0 14M12 6c4 4 4 10 0 14M6.5 9h11M6.5 17h11',
    'M5 12h.01M9 8a6 6 0 0 1 0 8M13 5.5a10 10 0 0 1 0 13M17 3a14 14 0 0 1 0 18',
    'M8 3a2 2 0 0 1 2 2.5c0 1.5-.6 2 .6 5 1.5 4 .8 7-.6 10H6c-1.4-3-2.1-6-.6-10 1.2-3 .6-3.5.6-5A2 2 0 0 1 8 3M17.5 13a3.5 3.5 0 1 0 0 7a3.5 3.5 0 0 0 0-7M17 15.5h.01M6 9h4',
    'M3 4h11v8H8l-3 3v-3H3zM17 9h4v8h-2v3l-3-3h-6v-2',
  ],
  reactor: [
    'M5 10a3.5 3.5 0 0 1 3-6h8a3.5 3.5 0 0 1 3 6v10H5zM9 11v2M12 14v2M15 11v2',
    'M4 10h16v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4zM2 12h2M20 12h2M9 7c-1.5-2 1.5-2 0-4M14 7c-1.5-2 1.5-2 0-4',
    'M9 11h6v10H9zM12 11V9M12 3c2.5 3 2 5.5 0 5.5S9.5 6 12 3M9 14c2 0 1 3 2.5 3M6 21h12',
    'M4 18c0-7 4-10 8-10l2-4 2 4c3 1 5 4 5 6h-6l-2 2 4 1c-3 3-9 3-13 1zM16.5 11h.01M6 13l-3-2M8.5 10L7 7',
    'M8 8h8l1.5 12h-11zM8 8a4 4 0 0 1 8 0M11 6h.01M13 6h.01M10 13h4',
    'M10 3h4M11 3v6a6 6 0 1 0 2 0V3M9 15a3 3 0 0 1 2-2.5',
  ],
  cross: 'M6 9h12v6H6zM9 11v2M12 11v2M15 11v2',
  long: 'M3 9h18v6H3zM6 9v6M18 9v6M9 12h6',
  elbow: 'M5 19v-7l-2-3 3-3 3 3h7l3-3v13M9 19v-4h6v4M6.5 9h.01',
  hub: 'M7 21V8a5 5 0 0 1 10 0v13zM14 14h.01M4 21h16M12 3v2',
};

const TYPE_ICON = {
  quarters: 'M3 19V6M3 15h18v4M21 15v-2a3 3 0 0 0-3-3h-8v5M6.5 11h.01',
  garden: 'M5 19c0-10 5-14 15-14 0 10-4 15-12 14M5 21c1-5 4-8 9-10',
  tank: 'M12 3c5 6 7 9 7 12a7 7 0 0 1-14 0c0-3 2-6 7-12',
  engine: 'M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M18.4 5.6l-2.2 2.2M7.8 16.2l-2.2 2.2',
  reactor: 'M13 2L5 14h6l-1 8 8-12h-6z',
};

const emblem = (def) => (def.classic ? TYPE_ICON[def.type] : Array.isArray(EMBLEM[def.type]) ? EMBLEM[def.type][def.look] : EMBLEM[def.id]);

/** The types of Airtight Classic that have paintings, in public/airtight/art (scripts/airtight/paint-set.py). */
const PAINTED = new Set(['garden']);

/** A painting, turned and flipped with its module, and cut to its outline. x, y: the module's top left cell. */
function painting(def, o, x, y, r, f, floor) {
  const { w, h } = orient(def.id);
  const [cx, cy] = [(x + o.w / 2) * U, (y + o.h / 2) * U];
  const cut = def.round || def.shape[0] === 'L' ? `cut-${def.id}-${x}-${y}-${r}${f}`.replace(/\./g, '-') : '';
  return `${cut ? `<clipPath id="${cut}">${def.round ? `<circle cx="${cx}" cy="${cy}" r="${(o.w / 2) * U}"/>` : `<path d="${floor}"/>`}</clipPath>` : ''}<g${cut ? ` clip-path="url(#${cut})"` : ''}><image class="painting" href="/airtight/art/${def.id}.webp" width="${w * U}" height="${h * U}" transform="translate(${cx} ${cy}) rotate(${r * 90}) scale(${f ? -1 : 1} 1) translate(${(-w * U) / 2} ${(-h * U) / 2})"/></g>`;
}

const line = (d, x, y, size, cls) => `<path class="${cls}" d="${d}" transform="translate(${x} ${y}) scale(${size / 24})"/>`;
export const typeIcon = (type) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${TYPE_ICON[type]}"/></svg>`;

/** Where the emblem goes: in the middle of a 2 × 2 patch if there is one, or on the middle cell. */
function emblemSpot(cells) {
  const has = (x, y) => cells.some((c) => c[0] === x && c[1] === y);
  const cx = cells.reduce((a, c) => a + c[0], 0) / cells.length;
  const cy = cells.reduce((a, c) => a + c[1], 0) / cells.length;
  const near = (a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy);
  const patch = cells.filter(([x, y]) => has(x + 1, y) && has(x, y + 1) && has(x + 1, y + 1)).map(([x, y]) => [x + 0.5, y + 0.5]).sort(near)[0];
  if (patch) return { x: patch[0], y: patch[1], size: 1.35 };
  const [x, y] = [...cells].sort(near)[0];
  return { x, y, size: 0.76 };
}

/** One edge of a cell, from a to b (0..1 along it). */
function edge(x, y, d, a, b, cls) {
  const px = (x + (d === 1 ? 1 : 0)) * U;
  const py = (y + (d === 2 ? 1 : 0)) * U;
  const [dx, dy] = d % 2 ? [0, U] : [U, 0];
  return `<path class="${cls}" d="M${px + dx * a} ${py + dy * a}L${px + dx * b} ${py + dy * b}"/>`;
}

const outline = (o, x, y) => o.cells.map(([cx, cy]) => `M${(x + cx) * U} ${(y + cy) * U}h${U}v${U}h-${U}z`).join('');

/**
 * A module at x, y (cells). `hatches`: states from readStation, or nothing for a card,
 * where every hatch is drawn open.
 */
export function moduleArt(id, { x = 0, y = 0, r = 0, f = 0 }, { hatches, points, cls = '', attrs = '' } = {}) {
  const def = piece(id);
  const o = orient(id, r, f);
  const has = (cx, cy) => o.cells.some((c) => c[0] === cx && c[1] === cy);
  let walls = '';
  let openings = '';
  for (const [cx, cy] of o.cells) for (let d = 0; d < 4; d++) {
    if (has(cx + DX[d], cy + DY[d])) continue;
    const i = o.hatches.findIndex((q) => q[0] === cx && q[1] === cy && q[2] === d);
    if (i < 0) { if (!def.round) walls += edge(x + cx, y + cy, d, 0, 1, 'wall'); continue; }
    const state = hatches ? hatches[i].state : 'open';
    const middle = `translate(${(x + cx + 0.5 + DX[d] / 2) * U} ${(y + cy + 0.5 + DY[d] / 2) * U}) rotate(${d * 90})`;
    // A round room reaches its hatches through a short neck.
    if (def.round) walls += `<path class="neck" d="M-5.2 0V7H5.2V0z" transform="${middle}"/><path class="wall" d="M-5.2 0V5M5.2 0V5" transform="${middle}"/>`;
    else walls += edge(x + cx, y + cy, d, 0, 0.24, 'wall') + edge(x + cx, y + cy, d, 0.76, 1, 'wall');
    if (state === 'blocked') openings += edge(x + cx, y + cy, d, 0.2, 0.8, 'blocked');
    // An open hatch: a docking collar that sticks out into space.
    if (state === 'open') openings += `<path class="collar" d="M-4.6 0V-5H4.6V0M-6.2 -5H6.2" transform="${middle}"/>`;
  }
  const spot = emblemSpot(o.cells);
  const size = spot.size * U;
  const [ex, ey] = [(x + spot.x + 0.5) * U, (y + spot.y + 0.5) * U];
  const floor = outline(o, x, y);
  const painted = def.classic && PAINTED.has(def.type);
  let marks = painted ? '' : `<ellipse class="rug" cx="${ex}" cy="${ey}" rx="${size * 0.56}" ry="${size * 0.52}"/>${line(emblem(def), ex - size / 2, ey - size / 2, size, 'emblem')}`;
  if (points !== undefined) {
    // In a corner of the cell furthest from the drawing.
    const [px, py] = [...o.cells].sort((a, b) => Math.hypot(b[0] - spot.x, b[1] - spot.y) - Math.hypot(a[0] - spot.x, a[1] - spot.y) || b[1] - a[1] || b[0] - a[0])[0];
    const [cx, cy] = [(x + px + 1) * U - 6, (y + py + 1) * U - 5.4];
    const half = `${points}`.length > 1 ? 5.4 : 4.4;
    // A painting has no pattern to tell its type by, so the type's icon stands next to the points.
    if (painted) marks += `<rect class="tag floor" x="${cx - half - 8}" y="${cy - 3.8}" width="10" height="7.6" rx="2"/>${line(TYPE_ICON[def.type], cx - half - 7.2, cy - 3.2, 6.4, 'emblem')}`;
    marks += `<rect class="tag" x="${cx - half}" y="${cy - 3.8}" width="${half * 2}" height="7.6" rx="2"/><text class="points" x="${cx}" y="${cy + 2.4}">${points}</text>`;
  }
  let ground = `<path class="floor" d="${floor}"/><path class="pattern" d="${floor}" fill="url(#floor-${def.type})"/>`;
  if (def.round) {
    const circle = `cx="${(x + o.w / 2) * U}" cy="${(y + o.h / 2) * U}" r="${(o.w / 2) * U - 0.6}"`;
    ground = `<path class="corners" d="${floor}"/><circle class="floor" ${circle}/><circle class="pattern" ${circle} fill="url(#floor-${def.type})"/>`;
    walls = `<circle class="wall" ${circle}/>${walls}`;
  }
  if (painted) ground += painting(def, o, x, y, r, f, floor);
  return `<g class="module ${def.type} ${cls}" ${attrs}>${ground}${walls}${openings}${marks}</g>`;
}

/** A module on a card. */
export function planArt(id) {
  const o = orient(id);
  const pad = 9;
  return `<svg class="plan-art" viewBox="${-pad} ${-pad} ${o.w * U + 2 * pad} ${o.h * U + 2 * pad}" style="--w:${o.w * U + 2 * pad}" aria-hidden="true">${moduleArt(id, {})}</svg>`;
}

/** The sky: a grid to build on, and stars, always the same ones. */
export const SKY = (() => {
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let grid = '';
  for (let i = 1; i < LOT; i++) grid += `M${i * U} 0V${LOT * U}M0 ${i * U}H${LOT * U}`;
  let stars = '';
  for (let i = 0; i < 110; i++) stars += `<circle cx="${(rnd() * LOT * U).toFixed(1)}" cy="${(rnd() * LOT * U).toFixed(1)}" r="${(0.3 + rnd() ** 3 * 1.1).toFixed(2)}"/>`;
  return `<rect class="sky" width="${LOT * U}" height="${LOT * U}"/><path class="grid" d="${grid}"/><g class="stars">${stars}</g>`;
})();

/** The hull around a station. It lights up around airtight modules. */
export function hullArt(rooms, info) {
  const hull = (lit) => rooms.flatMap((p, i) => (info[i].airtight === lit ? [outline(orient(p.id, p.r, p.f), p.x, p.y)] : [])).join('');
  return `<path class="hull" d="${hull(false)}"/><path class="hull lit" d="${hull(true)}"/>`;
}

/** Floor patterns, once per page. */
export const DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${Object.entries({
  quarters: ['M0 2.5H10M0 7.5H10M3 2.5V7.5M8 7.5V12.5M8 -2.5V2.5', 10],
  garden: ['M2 4l1-3 1 3M7 9l1-3 1 3', 10],
  tank: ['M0 3c2.5-3 2.5 3 5 0s2.5 3 5 0M0 8c2.5-3 2.5 3 5 0s2.5 3 5 0', 10],
  engine: ['M0 0h5v5H0zM5 5h5v5H5z', 10, 1],
  reactor: ['M0 0H10M0 5H10M2.5 0V5M7.5 5V10', 10],
  tube: ['M0 10L10 0', 10],
  hub: ['M0 0H10V10H0zM0 5H10M5 0V10', 10],
}).map(([m, [d, s, solid]]) => `<pattern id="floor-${m}" width="${s}" height="${s}" patternUnits="userSpaceOnUse"><path class="${solid ? 'weave-solid' : 'weave'}" d="${d}"/></pattern>`).join('')}</defs></svg>`;
