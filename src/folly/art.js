// All drawings: SVG strings in the look of an architect's plan, with the painted furniture
// of paintings.js in the rooms. One cell is U units.
// Colors come from the --room-* tokens through the classes in folly.astro.

import { LOT, ROOM } from './data.js';
import { orient } from './engine.js';
import { furniture, painted, thing } from './paintings.js';

export const U = 20;
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

/** Line drawings in a 24 × 24 box. */
const EMBLEM = {
  nap: 'M3 18V8M3 14h18v4M21 14a4 4 0 0 0-4-4h-6v4M7 11.5h.01M15 6h3l-3 -3h3',
  library: 'M4 5h3v14H4zM9 5h3v14H9zM14.5 5.8l2.9-.8 3.4 13.4-2.9.8z',
  letters: 'M3 6h18v12H3zM3 7l9 6 9-6',
  sulk: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M8.5 16.5c2-2.4 5-2.4 7 0M9 10h.01M15 10h.01M7 8l3-1M17 8l-3-1',
  snow: 'M12 3a7 7 0 0 0-5 12h10a7 7 0 0 0-5-12M6 15l-1 5h14l-1-5M12 6v6M9.4 7.5l5.2 3M14.6 7.5l-5.2 3',
  blankets: 'M5 9V7a2 2 0 0 1 2-2h13v4zM5 9v4h15V9M5 13v5h15v-5M8 11h4M8 15.5h4',
  whisper: 'M9 19c-3-1-4-4-4-7a6.5 6.5 0 0 1 13-1c0 4-4 4-4 7a2.5 2.5 0 0 1-5 1M9 12a2.7 2.7 0 0 1 5.4 0c0 1.6-1.9 1.8-1.9 3.4',
  drums: 'M4 10c0-4 16-4 16 0v7c0 4-16 4-16 0zM4 10c0 4 16 4 16 0M3 2l6 6M21 2l-6 6',
  skittles: 'M8 3a2 2 0 0 1 2 2.5c0 1.5-.6 2 .6 5 1.5 4 .8 7-.6 10H6c-1.4-3-2.1-6-.6-10 1.2-3 .6-3.5.6-5A2 2 0 0 1 8 3M17.5 13a3.5 3.5 0 1 0 0 7a3.5 3.5 0 0 0 0-7M17 15.5h.01M6 9h4',
  parrots: 'M8 21c-3-5-2-15 4-17 4-1 6 1 6 5h-3M18 9c0 3-2 3-3 0M13 7.5h.01M15 10c1 6-1 9-5 9M5 21h10M9 15c1-2 2-3 4-3',
  ballroom: 'M12 2v4M12 6a7 7 0 1 0 0 14a7 7 0 0 0 0-14M5 13h14M12 6c-4 4-4 10 0 14M12 6c4 4 4 10 0 14M6.5 9h11M6.5 17h11',
  echo: 'M5 12h.01M9 8a6 6 0 0 1 0 8M13 5.5a10 10 0 0 1 0 13M17 3a14 14 0 0 1 0 18',
  tuba: 'M4 10h3l10-6v14L7 14H4zM20 8a4 4 0 0 1 0 6M8 14v6h3v-4.5',
  debate: 'M3 4h11v8H8l-3 3v-3H3zM17 9h4v8h-2v3l-3-3h-6v-2',
  eels: 'M3 8c3-5 6 5 9 0s6 4 9-1M3 16c3-5 6 5 9 0s6 4 9-1M20 5h.01M20 13h.01',
  rain: 'M7 12a4 4 0 0 1 .5-8A5 5 0 0 1 17 5.5 3.3 3.3 0 0 1 17 12zM8 15l-1 4M12.5 15l-1 4M17 15l-1 4',
  sponge: 'M4 8c2-2 3 0 5-1s4 0 6-.5 4-.5 5 1.5v9c-2 2-4 0-6 1s-4 0-6 0-3 0-4-1zM8 11h.01M12 14h.01M16 10.5h.01M9 15h.01M16 15h.01',
  bath: 'M3 12h18v2a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zM6 12V6a2 2 0 0 1 4 0M7 19l-1 2M17 19l1 2M14 9h.01M17 7h.01',
  frogs: 'M5 11a2.5 2.5 0 1 1 4-3c2-.6 4-.6 6 0a2.5 2.5 0 1 1 4 3c3 4 0 8-7 8s-10-4-7-8M8 14c2 2 6 2 8 0M7 8.5h.01M17 8.5h.01',
  mops: 'M12 2v10M8 12h8l2 8H6zM9.5 14l-.8 6M12 14v6M14.5 14l.8 6',
  boats: 'M4 10h13v3a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6zM17 11h2a2 2 0 0 1 0 5h-2.5M10 10V3l5 4h-5M2 21c2-1.5 4 1.5 6.5 0s4 1.5 6.5 0 4 1.5 6.5 0',
  toast: 'M5 10a3.5 3.5 0 0 1 3-6h8a3.5 3.5 0 0 1 3 6v10H5zM9 11v2M12 14v2M15 11v2',
  soup: 'M4 10h16v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4zM2 12h2M20 12h2M9 7c-1.5-2 1.5-2 0-4M14 7c-1.5-2 1.5-2 0-4',
  glass: 'M10 3h4M11 3v6a6 6 0 1 0 2 0V3M9 15a3 3 0 0 1 2-2.5',
  pepper: 'M8 8h8l1.5 12h-11zM8 8a4 4 0 0 1 8 0M11 6h.01M13 6h.01M10 13h4',
  candles: 'M9 11h6v10H9zM12 11V9M12 3c2.5 3 2 5.5 0 5.5S9.5 6 12 3M9 14c2 0 1 3 2.5 3M6 21h12',
  dragon: 'M4 18c0-7 4-10 8-10l2-4 2 4c3 1 5 4 5 6h-6l-2 2 4 1c-3 3-9 3-13 1zM16.5 11h.01M6 13l-3-2M8.5 10L7 7',
  ironing: 'M4 17c0-5 4-7 8-7h7l2 7zM10 10V7h8l1 3M3 20h18',
  moss: 'M3 18c1-4 3-4 4-1 1-6 3-6 4 0 1-8 4-8 5 0 1-4 3-4 5 1zM9 7h.01M14 5h.01M18 9h.01',
  maze: 'M4 4h16v16H4V8h12v8H8v-4h4',
  orchard: 'M12 3v7M12 10a5 5 0 1 0 0 10a5 5 0 0 0 0-10M8 3h8M10 14h.01M14 14h.01M12 17h.01',
  ferns: 'M12 21V4M12 9c-3 0-5-1-6-4M12 9c3 0 5-1 6-4M12 13c-4 0-6-1-8-4M12 13c4 0 6-1 8-4M12 17c-3 0-6-1-8-4M12 17c3 0 6-1 8-4',
  bees: 'M7 20h10c3-2 3-5 1-6 1.5-2 .5-4.5-1-5 0-3-2-5-5-5S7 6 7 9c-1.5.5-2.5 3-1 5-2 1-2 4 1 6M7 9h10M6 14h12M11 20v-2.5h2V20M20 5h.01M3 7h.01',
  cactus: 'M10 19V6a2 2 0 0 1 4 0v13M10 14H8a2 2 0 0 1-2-2v-2M14 12h2a2 2 0 0 0 2-2V8M7 19h10l-1 3H8z',
  croquet: 'M4 20v-8a4 4 0 0 1 8 0v8M15 4h6v4h-6zM18 8l-2 12M8 19h.01',
  clocks: 'M12 4a8 8 0 1 0 0 16a8 8 0 0 0 0-16M12 12L8 9M12 12l1 5M12 6h.01M18 12h.01M6 13h.01M5 4l2 2M19 4l-2 2',
  shoes: 'M8 4h6v8l5 2.5c2 1 2 4.5 2 4.5H8zM8 16h13M11 7h3M11 10h3',
  nowhere: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14M10.8 10l2.4 3M13.2 10l-2.4 3',
  buttons: 'M12 4a8 8 0 1 0 0 16a8 8 0 0 0 0-16M10 10h.01M14 10h.01M10 14h.01M14 14h.01',
  mirrors: 'M12 3a5.5 7 0 1 0 0 14a5.5 7 0 0 0 0-14M12 17v4M8 21h8M10 8.5h.01M14 8.5h.01M9.5 11.5h5M12 11.5h2v1.5a1 1 0 0 1-2 0z',
  moon: 'M15 4a8 8 0 1 0 5 12A7 7 0 0 1 15 4M19 5h.01M21 10h.01',
  stairs: 'M3 20h4v-4h4v-4h4V8h4V4M16 2h6',
  gate: 'M7 21V8a5 5 0 0 1 10 0v13zM14 14h.01M4 21h16M12 3v2',
  landing: 'M6 9h12v6H6zM9 11v2M12 11v2M15 11v2',
  corridor: 'M3 9h18v6H3zM6 9v6M18 9v6M9 12h6',
  dogleg: 'M5 19v-7l-2-3 3-3 3 3h7l3-3v13M9 19v-4h6v4M6.5 9h.01',
};

const MOOD_ICON = {
  quiet: 'M15 4a8 8 0 1 0 5 12A7 7 0 0 1 15 4',
  loud: 'M9 18V5l10-2v13M9 18a3 2.5 0 1 1-6 0a3 2.5 0 0 1 6 0M19 16a3 2.5 0 1 1-6 0a3 2.5 0 0 1 6 0',
  damp: 'M12 3c5 6 7 9 7 12a7 7 0 0 1-14 0c0-3 2-6 7-12',
  hot: 'M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-2 1-4 3-5 0 2 1 3 2 3 1-3 0-6 1-9',
  green: 'M5 19c0-10 5-14 15-14 0 10-4 15-12 14M5 21c1-5 4-8 9-10',
  odd: 'M2 12c5-8 15-8 20 0-5 8-15 8-20 0M12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6',
  passage: 'M7 21V8a5 5 0 0 1 10 0v13zM14 14h.01',
};
const FEATURE = {
  boulder: 'M4 19c-2-4 0-9 4-11 5-3 10 0 12 5 1 3 0 6-1 6zM9 12l3-2M14 15l3-1',
  oak: 'M12 21v-7M12 17l3-3M12 14c-7 1-9-5-5-7 0-4 7-5 8-2 5 0 6 8 1 9z',
  spring: 'M3 10c2-2 4 2 6 0s4 2 6 0 4 2 6 0M5 15c2-2 4 2 6 0s4 2 6 0M12 6V3M8 6L6.5 4M16 6l1.5-2',
  vent: 'M5 20h14M8 20l1-4h6l1 4M9 12c-2-2.5 2-3.5 0-7M13 12c-2-2.5 2-3.5 0-7M17 12c-2-2.5 2-3.5 0-7',
};

const line = (d, x, y, size, cls) => `<path class="${cls}" d="${d}" transform="translate(${x} ${y}) scale(${size / 24})"/>`;
const icon = (d, title, cls = '') =>
  `<svg class="icon ${cls}" viewBox="0 0 24 24" ${title ? `role="img" aria-label="${title}"` : 'aria-hidden="true"'}><path d="${d}"/></svg>`;
export const moodIcon = (mood, title) => icon(MOOD_ICON[mood], title);
export const featureIcon = (f, title) => icon(FEATURE[f], title);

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

/**
 * A room at x, y (cells). `doors`: states from readHouse, or nothing for a plan on a card,
 * where every door is drawn open.
 */
export function roomArt(id, { x = 0, y = 0, r = 0, f = 0 }, { doors, points, haunted, cls = '', attrs = '' } = {}) {
  const def = ROOM[id];
  const o = orient(id, r, f);
  const has = (cx, cy) => o.cells.some((c) => c[0] === cx && c[1] === cy);
  let floor = '';
  let walls = '';
  let shade = '';
  let openings = '';
  for (const [cx, cy] of o.cells) {
    floor += `M${(x + cx) * U} ${(y + cy) * U}h${U}v${U}h-${U}z`;
    for (let d = 0; d < 4; d++) {
      if (has(cx + DX[d], cy + DY[d])) continue;
      if (d === 0) shade += `M${(x + cx) * U} ${(y + cy) * U}h${U}v3h-${U}z`;
      if (d === 3) shade += `M${(x + cx) * U} ${(y + cy) * U}h3v${U}h-3z`;
      const i = o.doors.findIndex((q) => q[0] === cx && q[1] === cy && q[2] === d);
      if (i < 0) { walls += edge(x + cx, y + cy, d, 0, 1, 'wall'); continue; }
      const state = doors ? doors[i].state : 'open';
      walls += edge(x + cx, y + cy, d, 0, 0.24, 'wall') + edge(x + cx, y + cy, d, 0.76, 1, 'wall');
      if (state === 'brick') openings += edge(x + cx, y + cy, d, 0.24, 0.76, 'bricks');
      if (state === 'open') {
        // The quarter circle an architect draws for a door, swinging outward.
        const turn = [0, 90, 180, 270][d];
        openings += `<path class="leaf" d="M-5 0V-10A10 10 0 0 1 5 0" transform="translate(${(x + cx + 0.5 + DX[d] / 2) * U} ${(y + cy + 0.5 + DY[d] / 2) * U}) rotate(${turn})"/>`;
      }
    }
  }
  const spot = emblemSpot(o.cells);
  const size = spot.size * U;
  const things = furniture(id, r, f, U);
  // The furniture, or a line drawing on a rug until the picture is here.
  let marks = things ? `<g class="things" transform="translate(${x * U} ${y * U})">${things}</g>`
    : `<ellipse class="rug" cx="${(x + spot.x + 0.5) * U}" cy="${(y + spot.y + 0.5) * U}" rx="${size * 0.56}" ry="${size * 0.52}"/>${line(EMBLEM[id], (x + spot.x + 0.5) * U - size / 2, (y + spot.y + 0.5) * U - size / 2, size, 'emblem')}`;
  if (points !== undefined && things) {
    const [px, py] = [...o.cells].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
    const [cx, cy] = [(x + px + 1) * U - 5.6, (y + py + 1) * U - 5.2];
    const half = `${points}`.length > 1 ? 5.4 : 4.4;
    marks += `<rect class="tag" x="${cx - half}" y="${cy - 3.6}" width="${half * 2}" height="7.2" rx="2"/><text class="points" x="${cx}" y="${cy + 2}">${points}</text>`;
  } else if (points !== undefined && o.cells.length > 1) {
    const [px, py] = [...o.cells].sort((a, b) => Math.hypot(b[0] - spot.x, b[1] - spot.y) - Math.hypot(a[0] - spot.x, a[1] - spot.y))[0];
    const big = spot.size > 1 && o.cells.length === 4;
    marks += `<text class="points" x="${(x + px + (big ? (px > spot.x ? 0.8 : 0.2) : 0.5)) * U}" y="${(y + py + (big ? (py > spot.y ? 0.92 : 0.36) : 0.65)) * U}">${points}</text>`;
  }
  if (haunted) marks += line('M5 21V11a7 7 0 0 1 14 0v10l-3-2-2 2-2-2-2 2-2-2zM10 11h.01M14 11h.01', (x + o.cells[0][0]) * U + 1, (y + o.cells[0][1]) * U + 1, 9, 'ghost-mark');
  return `<g class="room ${def.mood} ${cls}" ${attrs}><path class="floor" d="${floor}"/><path class="pattern" d="${floor}" fill="url(#floor-${def.mood})"/><path class="inner" d="${shade}"/>${walls}${openings}${marks}</g>`;
}

/** A plan on a card. */
export function planArt(id) {
  const o = orient(id);
  const pad = 11;
  return `<svg class="plan-art" viewBox="${-pad} ${-pad} ${o.w * U + 2 * pad} ${o.h * U + 2 * pad}" style="--w:${o.w * U + 2 * pad}" aria-hidden="true">${roomArt(id, {})}</svg>`;
}

/** The garden: mown squares, tufts, flowers and pebbles, always in the same places. */
const GARDEN = (() => {
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let mown = '';
  let grass = '';
  let flowers = '';
  for (let y = 0; y < LOT; y++) for (let x = 0; x < LOT; x++) {
    if ((x + y) % 2) mown += `M${x * U} ${y * U}h${U}v${U}h-${U}z`;
    const px = (x * U + 3 + rnd() * 14).toFixed(1);
    const py = (y * U + 5 + rnd() * 12).toFixed(1);
    const kind = rnd();
    if (kind < 0.4) grass += `M${px} ${py}l-1.6-3.4M${px} ${py}v-4.4M${px} ${py}l1.6-3.4`;
    else if (kind < 0.52) grass += `M${px} ${py}a1.6 1.2 0 1 0 .1 0M${+px + 3.6} ${+py + 1}a1 .8 0 1 0 .1 0`;
    else if (kind < 0.62) flowers += `<circle class="flower f${Math.floor(rnd() * 3)}" cx="${px}" cy="${py}" r="1.5"/>`;
  }
  return `<path class="mown" d="${mown}"/><path class="grass" d="${grass}"/>${flowers}`;
})();

export function lotArt(ground) {
  let out = `<rect class="lot" width="${LOT * U}" height="${LOT * U}"/>${painted('lot') ? `<g class="lawn">${thing('lot', 0, 0, LOT * U)}</g>` : GARDEN}`;
  for (const [k, f] of Object.entries(ground)) out += painted(f) ? `<g class="things">${thing(f, (k % LOT) * U - 1, Math.floor(k / LOT) * U - 2, U + 2)}</g>` : line(FEATURE[f], (k % LOT) * U + 1, Math.floor(k / LOT) * U + 1, 18, `feature ${f}`);
  return out;
}

/** The shadow the house throws on the grass. */
export function shadowArt(rooms) {
  const d = rooms.flatMap((p) => orient(p.id, p.r, p.f).cells.map(([x, y]) => `M${(p.x + x) * U} ${(p.y + y) * U}h${U}v${U}h-${U}z`)).join('');
  return `<path class="shade" d="${d}" transform="translate(3 4)"/>`;
}

/** Floor patterns, once per page. */
export const DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${Object.entries({
  quiet: ['M0 2.5H10M0 7.5H10M3 2.5V7.5M8 7.5V12.5M8 -2.5V2.5', 10],
  loud: ['M0 0h5v5H0zM5 5h5v5H5z', 10, 1],
  damp: ['M0 3c2.5-3 2.5 3 5 0s2.5 3 5 0M0 8c2.5-3 2.5 3 5 0s2.5 3 5 0', 10],
  hot: ['M0 0H10M0 5H10M2.5 0V5M7.5 5V10', 10],
  green: ['M2 4l1-3 1 3M7 9l1-3 1 3', 10],
  odd: ['M5 0L10 5L5 10L0 5z', 10],
  passage: ['M0 10L10 0', 10],
  hall: ['M0 0H10V10H0zM0 5H10M5 0V10', 10],
}).map(([m, [d, s, solid]]) => `<pattern id="floor-${m}" width="${s}" height="${s}" patternUnits="userSpaceOnUse"><path class="${solid ? 'weave-solid' : 'weave'}" d="${d}"/></pattern>`).join('')}</defs></svg>`;
