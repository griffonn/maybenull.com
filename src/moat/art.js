// The drawings of Moat Point: strings of SVG, colored by the classes in moat.astro.
// The page uses them live, and at build time for the rules.

import { H, PIECES, W } from './data.js';
import { DX, DY, key, orient } from './engine.js';

export const U = 32; // a cell
const PAD = 12; // sea around the island
export const VIEW = [-PAD, -PAD, W * U + 2 * PAD, H * U + 2 * PAD];

const ICONS = {
  cooks: 'M5 10h14v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z M3 10h18 M9 6.500c0-1.500 1.200-1.500 1.200-3 M14 6.500c0-1.500 1.200-1.500 1.200-3',
  ghosts: 'M6 20v-9a6 6 0 0 1 12 0v9l-2-2-2 2-2-2-2 2-2-2z M10 10.500v1 M14 10.500v1',
  knights: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z M12 7.500v9 M8.500 11h7',
  scholars: 'M12 6c-2-1.500-5-2-8-2v14c3 0 6 .5 8 2 2-1.500 5-2 8-2V4c-3 0-6 .5-8 2z M12 6v14',
  beasts: 'M8 17c0-2.500 2-4.500 4-4.500s4 2 4 4.500c0 2-2 2.500-4 2.500s-4-.5-4-2.500z M5.500 12v-1.500 M9.500 8V6 M14.500 8V6 M18.500 12v-1.500',
  gardeners: 'M12 20v-9 M12 12.500c0-4-3-6-7.500-6 0 4 3 6 7.500 6z M12 10.500c0-3.500 2.500-5.500 7-5.500 0 3.500-2.500 5.500-7 5.500z',
  coin: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16z M12 8.500v7',
};
export const icon = (name) => `<svg class="m-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
const iconAt = (name, x, y, size) => `<path class="m-emblem" transform="translate(${x - size / 2} ${y - size / 2}) scale(${size / 24})" d="${ICONS[name]}"/>`;

/** The floors. Once per page: every drawing refers to them. */
const FLOORS = {
  cooks: [16, '<path d="M0 0h8v8H0zM8 8h8v8H8z"/>'],
  ghosts: [16, '<path class="line" d="M0 5q4-4 8 0t8 0M0 13q4-4 8 0t8 0"/>'],
  knights: [16, '<path class="line" d="M0 0h16M0 8h16M5 0v8M12 8v8"/>'],
  scholars: [16, '<path class="line" d="M8 0l8 8-8 8-8-8z"/>'],
  beasts: [16, '<path class="line" d="M2 4l4 2M10 3l3-2M5 12l4-2M12 13l3 1M9 7l1 3"/>'],
  gardeners: [16, '<path class="line" d="M3 6l1-3 1 3M11 14l1-3 1 3M10 5l1-2M3 13l1-2"/>'],
};
export const DEFS = `<svg class="m-defs" width="0" height="0" aria-hidden="true"><defs>${
  Object.entries(FLOORS).map(([g, [n, art]]) => `<pattern id="m-${g}" class="m-pattern" width="${n}" height="${n}" patternUnits="userSpaceOnUse">${art}</pattern>`).join('')
}<pattern id="m-waves" class="m-wave" width="32" height="16" patternUnits="userSpaceOnUse"><path d="M2 6q4-4 8 0t8 0M18 14q4-4 8 0"/></pattern></defs></svg>`;

const box = (cells, x = 0, y = 0) => cells.map(([cx, cy]) => `M${(x + cx) * U} ${(y + cy) * U}h${U}v${U}h${-U}z`).join('');
/** The side d of a cell as a line, moved `out` units outwards. */
function side(x, y, d, out = 0) {
  const [ax, ay, bx, by] = [[0, 0, 1, 0], [1, 0, 1, 1], [1, 1, 0, 1], [0, 1, 0, 0]][d];
  const ox = DX[d] * out;
  const oy = DY[d] * out;
  return `M${(x + ax) * U + ox} ${(y + ay) * U + oy}L${(x + bx) * U + ox} ${(y + by) * U + oy}`;
}
function door({ x, y, d, state }) {
  const at = `translate(${(x + 0.5) * U + (DX[d] * U) / 2} ${(y + 0.5) * U + (DY[d] * U) / 2}) rotate(${d * 90})`;
  if (state === 'link') return `<rect class="m-way" transform="${at}" x="-6" y="-2.600" width="12" height="5.200"/>`;
  if (state === 'bricked') return `<g transform="${at}"><rect class="m-bricks" x="-7" y="-3" width="14" height="6"/><path class="m-mortar" d="M-7 0H7M-2.500 -3V0M2.500 0V3"/></g>`;
  return `<g transform="${at}"><path class="m-step" d="M-7 -1a7 7 0 0 1 14 0z"/><rect class="m-door" x="-6" y="-2.600" width="12" height="5.200"/></g>`;
}

/** Where the name of a room fits: the longest straight run of cells, the upper one. */
function run(cells) {
  let best = { n: 0 };
  for (const [x, y] of cells) {
    let n = 1;
    while (cells.some((c) => c[0] === x + n && c[1] === y)) n++;
    if (n > best.n || (n === best.n && (y < best.y || (y === best.y && x < best.x)))) best = { x, y, n };
  }
  // Two rows of it: the middle is between them.
  const deep = Array.from({ length: best.n }, (_, i) => cells.some((c) => c[0] === best.x + i && c[1] === best.y + 1)).every(Boolean);
  return { ...best, deep };
}

/** One piece. `it` is its line from readCastle, or nothing for a plan. */
function piece({ id, x, y, r }, it, { label = true, extra = '' } = {}) {
  const def = PIECES[id];
  const { cells } = orient(id, r);
  const has = (cx, cy) => cells.some((c) => c[0] === cx && c[1] === cy);
  let walls = '';
  for (const [cx, cy] of cells) for (let d = 0; d < 4; d++) if (!has(cx + DX[d], cy + DY[d])) walls += side(x + cx, y + cy, d);
  const doors = it ? it.doors : orient(id, r).doors.map(([cx, cy, d]) => ({ x: x + cx, y: y + cy, d, state: 'open' }));
  const floor = box(cells, x, y);
  const spot = run(cells);
  const mx = (x + spot.x + spot.n / 2) * U;
  const my = (y + spot.y + (spot.deep ? 1 : 0.5)) * U;
  let text = '';
  if (label && def.guild) {
    const words = def.name.split(' ');
    const lines = words.length > 2 ? [words.slice(0, -1).join(' '), words.at(-1)] : words;
    const wide = Math.max(...lines.map((w) => w.length)) * 4.7 < spot.n * U - 6;
    if (spot.deep) text = iconAt(def.guild, mx, my - 13, 21) + (wide ? lines.map((w, i) => `<text class="m-name" x="${mx}" y="${my + 8 + i * 9}">${w}</text>`).join('') : '');
    else if (spot.n > 1 && wide) text = iconAt(def.guild, (x + spot.x) * U + 14, my, 15) + (spot.n > 2 ? lines.map((w, i) => `<text class="m-name" x="${mx + 9}" y="${my - 1.500 + i * 9}">${w}</text>`).join('') : '');
    else text = iconAt(def.guild, mx, my, 20);
  } else if (def.guild) text = iconAt(def.guild, mx, my, 21);
  else if (id === 'gate') text = `<path class="m-emblem" d="M${mx - 11} ${my + 9}v-10a11 11 0 0 1 22 0v10M${mx - 5} ${my + 9}v-19M${mx + 5} ${my + 9}v-19M${mx} ${my + 9}v-21M${mx - 11} ${my}h22"/>`;
  const [fx, fy] = cells.reduce((a, c) => (c[1] < a[1] || (c[1] === a[1] && c[0] > a[0]) ? c : a));
  const px = (x + fx + 1) * U - 11;
  const py = (y + fy) * U + 5;
  const flag = it?.finished && def.guild ? `<path class="m-flag" d="M${px} ${py}l7 2.500-7 2.500z"/><path class="m-pole" d="M${px} ${py - 1}v11"/>` : '';
  return `<g class="m-piece ${def.guild ?? 'plain'}${it?.finished && def.guild ? ' finished' : ''}${extra}"><path class="m-floor" d="${floor}"/>${def.guild ? `<path fill="url(#m-${def.guild})" d="${floor}"/>` : ''}`
    + `<path class="m-wall" d="${walls}"/>${doors.map(door).join('')}${text}${flag}</g>`;
}

/** A room on its own, for a cart: as large as fits. */
export function plan(id, r = 0) {
  const { w, h } = orient(id, r);
  const m = 9;
  return `<svg class="m-plan" style="--w:${w * U + 2 * m}" viewBox="${-m} ${-m} ${w * U + 2 * m} ${h * U + 2 * m}" aria-hidden="true">${piece({ id, x: 0, y: 0, r }, null, { label: false })}</svg>`;
}

/** The island with the castle on it. `ghost`: the last room is only being tried. `flood`: the spring tide is in. */
export function island({ rooms, sand }, info, { ghost = false, flood = false, view = VIEW, bits = [] } = {}) {
  const all = Array.from({ length: W * H }, (_, i) => [i % W, Math.floor(i / W)]);
  const beach = new Set(sand);
  const rock = all.filter(([x, y]) => !beach.has(key(x, y)));
  const taken = new Set(rooms.flatMap((p) => orient(p.id, p.r).cells.map(([x, y]) => key(p.x + x, p.y + y))));
  let merlons = '';
  for (const [x, y] of all) if (taken.has(key(x, y))) for (let d = 0; d < 4; d++) {
    const nx = x + DX[d];
    const ny = y + DY[d];
    if (nx < 0 || ny < 0 || nx >= W || ny >= H || !taken.has(key(nx, ny))) merlons += side(x, y, d, 2.2);
  }
  let grid = '';
  for (let x = 1; x < W; x++) grid += `M${x * U} 0V${H * U}`;
  for (let y = 1; y < H; y++) grid += `M0 ${y * U}H${W * U}`;
  const [vx, vy, vw, vh] = view;
  const full = `x="${vx}" y="${vy}" width="${vw}" height="${vh}"`;
  const drawn = rooms.map((p, i) => piece(p, info[i], { extra: ghost && i === rooms.length - 1 ? ' trying' : '' }));
  const last = ghost ? drawn.pop() : '';
  let water = '';
  if (flood) {
    const wet = all.filter(([x, y]) => beach.has(key(x, y)) && !taken.has(key(x, y)));
    const lost = rooms.filter((_, i) => info[i].floods);
    water = `<g class="m-flood"><path class="deep" d="${box(wet)}"/>${lost.map((p) => { const d = box(orient(p.id, p.r).cells, p.x, p.y); return `<path class="shallow" d="${d}"/><path fill="url(#m-waves)" d="${d}"/>`; }).join('')}</g>`;
  }
  let outline = '';
  if (ghost) {
    const p = rooms.at(-1);
    const { cells } = orient(p.id, p.r);
    for (const [cx, cy] of cells) for (let d = 0; d < 4; d++) if (!cells.some((c) => c[0] === cx + DX[d] && c[1] === cy + DY[d])) outline += side(p.x + cx, p.y + cy, d);
    outline = `<path class="m-outline" d="${outline}"/>`;
  }
  return `<svg viewBox="${view.join(' ')}" aria-hidden="true"><rect class="m-sea" ${full}/><rect fill="url(#m-waves)" ${full}/>`
    + `<path class="m-sand" d="${box(all)}"/><path class="m-rock" d="${box(rock)}"/><path class="m-grid" d="${grid}"/>`
    + `<path class="m-merlons" d="${merlons}"/>${drawn.join('')}${last}${water}${outline}`
    + bits.map(([i, text]) => { const c = middle(rooms[i]); return `<text class="m-bit" x="${c[0] * U}" y="${c[1] * U}">${text}</text>`; }).join('')
    + '</svg>';
}
/** The middle of a piece, in cells. */
export function middle(p) {
  const o = orient(p.id, p.r);
  return [p.x + o.w / 2, p.y + o.h / 2];
}
/** A view of some cells only, for the rules. */
export const crop = (x, y, w, h) => [x * U, y * U, w * U, h * U];
