// Draws stations: SVG strings, put together in code. One cell is U units.
//
// The pictures of furniture, hatches, crew and floors are rendered from models by scripts/airtight/render.py, all seen from
// above and a little from the front. So a square of floor is a square, and what is high shows its front and covers what is
// behind it. Everything here is drawn in that order: floors, then from the back of the station to the front. The walls are
// drawn here, because every station has its own.

import { orient } from './engine.js';
import { furnish, ground } from './furnish.js';
import { piece } from './modules.js';
import SPRITES from './sprites.js';

export const U = 20;
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
const FILES = '/airtight/sprites';
const THICK = 2.6; // a wall, from above
const HIGH = 3.6; // how far up the screen its top is
const GAP = 0.25; // where in the side of a cell a hatch begins

const TYPE_ICON = {
  quarters: 'M3 19V6M3 15h18v4M21 15v-2a3 3 0 0 0-3-3h-8v5M6.5 11h.01',
  garden: 'M5 19c0-10 5-14 15-14 0 10-4 15-12 14M5 21c1-5 4-8 9-10',
  tank: 'M12 3c5 6 7 9 7 12a7 7 0 0 1-14 0c0-3 2-6 7-12',
  engine: 'M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M18.4 5.6l-2.2 2.2M7.8 16.2l-2.2 2.2',
  reactor: 'M13 2L5 14h6l-1 8 8-12h-6z',
};
const line = (d, x, y, size, cls) => `<path class="${cls}" d="${d}" transform="translate(${x} ${y}) scale(${size / 24})"/>`;
export const typeIcon = (type) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${TYPE_ICON[type]}"/></svg>`;

const n2 = (n) => Math.round(n * 100) / 100;

/** A picture of a thing. x, y: the middle of its footprint, in units. */
function sprite(name, x, y, h = 0, s = 1) {
  const { at } = SPRITES[name];
  const k = h % at.length;
  const [dx, dy, w, high] = at[k];
  return `<image href="${FILES}/${name}-${k}.webp" x="${n2(x + dx * s)}" y="${n2(y + dy * s)}" width="${n2(w * s)}" height="${n2(high * s)}"/>`;
}

const circle = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
/** The floor of a placed piece. */
const outline = ({ def, o, x, y }) => (def.round ? circle((x + 1.5) * U, (y + 1.5) * U, 1.5 * U) : o.cells.map(([cx, cy]) => `M${(x + cx) * U} ${(y + cy) * U}h${U}v${U}h-${U}z`).join(''));

const WALLED = ['quarters', 'garden', 'tank', 'engine', 'reactor']; // types with walls of their own

/** Straight walls: [x, y, length, up and down?, type on the north or west side, type on the south or east side] in units. */
const slabs = (list) => {
  const t = THICK / 2;
  const face = {};
  const top = {};
  const add = (to, type, d) => { to[type] = (to[type] ?? '') + d; };
  const rect = (x, y, w, h) => `M${n2(x)} ${n2(y)}h${n2(w)}v${n2(h)}h${n2(-w)}z`;
  for (const [x, y, l, v, a, b] of list) {
    // Two rooms share a wall: each gets the half on its side. A wall with space behind it is all one colour.
    const halves = a && b && a !== b ? [[a, 0, t], [b, t, t]] : [[a || b, 0, THICK]];
    for (const [type, from, thick] of halves) {
      if (v) {
        add(face, type, rect(x - t + from, y - t - HIGH, thick, l + THICK + HIGH));
        add(top, type, rect(x - t + from, y - t - HIGH, thick, l + THICK));
      } else add(top, type, rect(x - t, y - t - HIGH + from, l + THICK, thick));
    }
    // The side that faces us belongs to the room on this side of the wall.
    if (!v) add(face, b || a, rect(x - t, y - t - HIGH, l + THICK, THICK + HIGH));
  }
  const paths = (of, cls) => Object.entries(of).map(([type, d]) => `<path class="${cls} ${type}" d="${d}"/>`).join('');
  // The side of a module's wall is its material again, in shadow.
  const shade = Object.entries(face).filter(([type]) => WALLED.includes(type)).map(([, d]) => d).join('');
  const shine = list.map(([x, y, l, v]) => (v ? `M${n2(x - t + 0.35)} ${n2(y - t - HIGH + 0.35)}v${n2(l + THICK - 0.7)}` : `M${n2(x - t + 0.35)} ${n2(y - t - HIGH + 0.35)}h${n2(l + THICK - 0.7)}`)).join('');
  return `<g class="walls">${paths(face, 'wall-face')}<path class="wall-shade" d="${shade}"/>${paths(top, 'wall-top')}<path class="wall-shine" d="${shine}"/></g>`;
};
/** Part of the wall of a round room, from angle a to b, in degrees clockwise from the right. */
const bend = (x, y, a, b) => {
  const at = (d) => `${n2((x + 1.5) * U + 1.5 * U * Math.cos((d * Math.PI) / 180))} ${n2((y + 1.5) * U + 1.5 * U * Math.sin((d * Math.PI) / 180))}`;
  return `M${at(a)}A${1.5 * U} ${1.5 * U} 0 0 1 ${at(b)}`;
};
const bends = (d, type) => `<g class="walls ${type}">${[0, 0.9, 1.8, 2.7].map((up) => `<path class="bend-face" d="${d}" transform="translate(0 ${-up})"/>`).join('')}<path class="bend-top" d="${d}" transform="translate(0 ${-HIGH})"/></g>`;

/** The light something throws on the floor around it. */
const spill = (t, x, y) => {
  const { light, w, d } = SPRITES[t.name];
  if (!light) return '';
  const [a, b] = (t.h % 2 ? [d, w] : [w, d]).map((n) => (n * t.s * 0.5 + 0.3) * U);
  return `<ellipse fill="url(#light-${light})" cx="${n2((x + t.x) * U)}" cy="${n2((y + t.y) * U)}" rx="${n2(a)}" ry="${n2(b)}"/>`;
};

/** Points, with the icon of the type, on the piece of floor with the least on it. */
function tag({ def, o, x, y, r, f }, points) {
  const wide = `${points}`.length > 1 ? 10.6 : 8.6;
  const icon = def.type in TYPE_ICON;
  const w = wide + (icon ? 8.4 : 0);
  let spot = [(x + 3) * U - w / 2 - 1.5, (y + 3) * U - 5.2];
  if (!def.round) {
    const full = furnish(def, r, f).filter((t) => !SPRITES[t.name].flat).map((t) => { const b = ground(t); return [b[0] * U, b[1] * U - SPRITES[t.name].h * U * 0.6, b[2] * U, b[3] * U]; });
    let best = Infinity;
    for (const [cx, cy] of o.cells) for (const [sx, sy] of [[1, 1], [0, 1], [1, 0], [0, 0]]) {
      const [px, py] = [cx * U + (sx ? U - w / 2 - 2.2 : w / 2 + 2.2), cy * U + (sy ? U - 9.6 : 7)];
      const b = [px - w / 2, py - 3.9, px + w / 2, py + 3.9];
      const cost = full.reduce((a, q) => a + Math.max(0, Math.min(b[2], q[2]) - Math.max(b[0], q[0])) * Math.max(0, Math.min(b[3], q[3]) - Math.max(b[1], q[1])), 0) - 6 * sy - 3 * sx;
      if (cost < best) { best = cost; spot = [x * U + px, y * U + py]; }
    }
  }
  const [cx, cy] = spot.map(n2);
  const left = n2(cx - w / 2);
  return `<g class="module ${def.type}"><rect class="tag" x="${left}" y="${n2(cy - 3.9)}" width="${w}" height="7.8" rx="2.2"/>${icon ? `<path class="floor" d="M${n2(left + 2.2)} ${n2(cy - 3.6)}h6.4v7.2h-6.4a1.9 1.9 0 0 1-1.9-1.9v-3.4a1.9 1.9 0 0 1 1.9-1.9z"/>${line(TYPE_ICON[def.type], n2(left + 1.3), n2(cy - 3.2), 6.4, 'emblem')}` : ''}<text class="points" x="${n2(left + w - wide / 2)}" y="${n2(cy + 2.5)}">${points}</text></g>`;
}

/**
 * Draws pieces with their walls and furniture. rooms: { id, x, y, r, f, hatches?, points?, airtight?, cls? }.
 * `hatches` are the states from readStation; without them every hatch is drawn open.
 */
export function stationArt(rooms) {
  const all = rooms.map((p) => ({ ...p, def: piece(p.id), o: orient(p.id, p.r, p.f) }));
  let floors = '';
  let marks = '';
  const items = []; // [how far to the front, svg]
  const drawn = new Map(); // walls and hatches: two rooms share one
  const rows = new Map();
  const sides = new Map(); // which types of room are on the two sides of a wall
  const rounds = []; // [how far to the front, the walls on the grid around a round room]
  const put = (y, svg) => items.push([y, svg]);
  const wall = (x, y, from, to, v) => {
    const at = v ? (y + 1) * U - 0.02 : y * U;
    const key = `${v ? 'v' : 'h'}${y}`;
    if (!rows.has(key)) rows.set(key, { at, list: [] });
    rows.get(key).list.push({ edge: `${x},${y},${v}`, at: [(x + (v ? 0 : from)) * U + (v || !from ? 0 : THICK / 2), (y + (v ? from : 0)) * U + (v && from ? THICK / 2 : 0), (to - from) * U - (from ? THICK / 2 : 0) - (to < 1 ? THICK / 2 : 0), v] });
  };
  const lit = new Set(all.flatMap((m) => (m.airtight ? m.o.cells.map(([cx, cy]) => `${m.x + cx},${m.y + cy}`) : [])));
  const used = new Set(all.flatMap((m) => m.o.cells.map(([cx, cy]) => `${m.x + cx},${m.y + cy}`)));

  for (const m of all) {
    const { def, o, x, y, r, f } = m;
    const has = (cx, cy) => o.cells.some((c) => c[0] === cx && c[1] === cy);
    const d = outline(m);
    // The floor turns with the room, and starts at its corner.
    const [ox, oy] = [x * U, y * U];
    let shade = '';
    if (def.round) {
      shade += `<path fill="url(#shade-round)" d="${d}"/>`;
      const at = o.hatches.map((q) => [0, 90, 180, 270][(q[2] + 3) % 4]).sort((a, b) => a - b);
      const cuts = [];
      let from = 0;
      for (const a of [...at, 360]) {
        if (a > from) cuts.push([from + (at.includes(from) ? 9.6 : 0), a - (at.includes(a % 360) ? 9.6 : 0)]);
        from = a;
      }
      const cut = cuts.flatMap(([a, b]) => (a < 180 && b > 180 ? [[a, 180], [180, b]] : [[a, b]]));
      const part = (back) => cut.filter(([a]) => (a >= 180) === back).map(([a, b]) => bend(x, y, a, b)).join('');
      put(y * U + 0.01, bends(part(true), def.type));
      put((y + 3) * U - 0.01, bends(part(false), def.type));
      rounds.push([(y + 3) * U, new Set(o.cells.flatMap(([cx, cy]) => [0, 1, 2, 3].filter((s) => !has(cx + DX[s], cy + DY[s])).map((s) => `${x + cx + (s === 1 ? 1 : 0)},${y + cy + (s === 2 ? 1 : 0)},${s % 2}`)))]);
    }
    for (const [cx, cy] of o.cells) for (let side = 0; side < 4; side++) {
      if (has(cx + DX[side], cy + DY[side])) continue;
      const v = side % 2;
      const [wx, wy] = [x + cx + (side === 1 ? 1 : 0), y + cy + (side === 2 ? 1 : 0)];
      const i = o.hatches.findIndex((q) => q[0] === cx && q[1] === cy && q[2] === side);
      if (!def.round && side === 0) shade += `<rect fill="url(#shade-n)" x="${(x + cx) * U}" y="${wy * U}" width="${U}" height="7"/>`;
      if (!def.round && side === 3) shade += `<rect fill="url(#shade-w)" x="${wx * U}" y="${(y + cy) * U}" width="8" height="${U}"/>`;
      if (!def.round && side === 1) shade += `<rect fill="url(#shade-e)" x="${wx * U - 5}" y="${(y + cy) * U}" width="5" height="${U}"/>`;
      const key = `${wx},${wy},${v}`;
      // Sides 0 and 3 are the north and west of the room, so the room is south or east of that wall.
      if (!def.round) sides.set(key, Object.assign(sides.get(key) ?? [], { [side === 0 || side === 3 ? 1 : 0]: def.type }));
      const state = i < 0 ? 'wall' : m.hatches ? m.hatches[i].state : 'open';
      const before = drawn.get(key);
      const [hx, hy] = [(wx + (v ? 0 : 0.5)) * U, (wy + (v ? 0.5 : 0)) * U];
      if (before === undefined || (before === 'wall' && state === 'blocked')) {
        // A hatch leads out: down the screen when it is on the lower side.
        const turn = (side + 2) % 4;
        const front = v ? (wy + 0.78) * U : hy + (side === 2 ? 0.03 : 0.02);
        if (state === 'open') put(side === 0 ? hy - 0.1 : front, sprite('port', hx, hy, turn));
        if (state === 'blocked') put(front, sprite('shut', hx, hy, turn));
        if (state === 'link') put(front, sprite('sill', hx, hy, turn));
      }
      if (!def.round) {
        if (state === 'wall') { if (before === undefined || before === 'round') wall(wx, wy, 0, 1, v); }
        else if (before === undefined || before === 'round') { wall(wx, wy, 0, GAP, v); wall(wx, wy, 1 - GAP, 1, v); }
        // Portholes in the outside of a wall that faces us.
        if (state === 'wall' && side === 2 && !used.has(`${x + cx},${y + cy + 1}`)) for (const k of [0.27, 0.73]) put(wy * U + 0.05, `<rect class="porthole ${lit.has(`${x + cx},${y + cy}`) ? 'lit' : ''}" x="${n2((x + cx + k) * U - 2)}" y="${n2(wy * U - 1.6)}" width="4" height="1.9" rx="0.95"/>`);
      }
      if (before === undefined || state !== 'wall') drawn.set(key, def.round && state === 'wall' ? 'round' : state);
    }
    const things = furnish(def, r, f);
    const flats = things.filter((t) => SPRITES[t.name].flat).map((t) => sprite(t.name, (x + t.x) * U, (y + t.y) * U, t.h, t.s)).join('');
    floors += `<g transform="translate(${ox} ${oy})"><path fill="url(#floor-${def.type}${r % 2 ? '-turned' : ''})" d="${outline({ def, o, x: 0, y: 0 })}"/></g>${m.airtight ? `<path class="lamplight" d="${d}"/>` : ''}${shade}${flats}${things.map((t) => spill(t, x, y)).join('')}`;
    for (const t of things) if (!SPRITES[t.name].flat) put((y + ground(t)[3]) * U, sprite(t.name, (x + t.x) * U, (y + t.y) * U, t.h, t.s));
    if (m.cls) marks += `<path class="mark ${m.cls}" d="${def.round ? d : edge(m, has)}" transform="translate(0 ${-HIGH})"/>`;
    if (m.points !== undefined) marks += tag(m, m.points);
  }
  const typed = (w) => [...w.at, ...[0, 1].map((k) => sides.get(w.edge)?.[k])];
  for (const { at, list } of rows.values()) put(at, slabs(list.map(typed)));
  // A curved wall runs into the straight wall of a neighbour, and would be drawn over it: draw that one again, on top.
  const straight = [...rows.values()].flatMap((row) => row.list);
  for (const [at, around] of rounds) {
    const met = straight.filter((w) => around.has(w.edge));
    if (met.length) put(at, slabs(met.map(typed)));
  }
  return `<g class="floors">${floors}</g>${items.sort((a, b) => a[0] - b[0]).map((i) => i[1]).join('')}${marks}`;
}

/** The outside of a piece as separate lines, to mark it. */
const edge = ({ o, x, y }, has) => o.cells.flatMap(([cx, cy]) => [0, 1, 2, 3].filter((d) => !has(cx + DX[d], cy + DY[d])).map((d) =>
  `M${(x + cx + (d === 1 ? 1 : 0)) * U} ${(y + cy + (d === 2 ? 1 : 0)) * U}${d % 2 ? 'v' : 'h'}${U}`)).join('');

/** What readStation says about a station, in the form stationArt wants. */
export const drawable = (rooms, info, isModule) => rooms.map((p, i) => ({ ...p, hatches: info[i].hatches, airtight: info[i].airtight, points: isModule(p.id) || info[i].points ? info[i].points : undefined }));

/** A module on a card. */
export function planArt(id) {
  const o = orient(id);
  const pad = 9;
  return `<svg class="plan-art" viewBox="${-pad} ${-pad} ${o.w * U + 2 * pad} ${o.h * U + 2 * pad}" style="--w:${o.w * U + 2 * pad}" aria-hidden="true">${stationArt([{ id, x: 0, y: 0, r: 0, f: 0 }])}</svg>`;
}

/** The grid to build on, for the cells from x0, y0 to x1, y1. Space has no edge, so the page draws what it shows of it. */
export function gridArt({ x0, y0, x1, y1 }) {
  let full = '';
  let cross = '';
  for (let i = x0; i <= x1; i++) {
    full += `M${i * U} ${y0 * U}V${y1 * U}`;
    for (let j = y0; j <= y1; j++) cross += `M${i * U - 1.2} ${j * U}h2.4M${i * U} ${j * U - 1.2}v2.4`;
  }
  for (let j = y0; j <= y1; j++) full += `M${x0 * U} ${j * U}H${x1 * U}`;
  return `<path class="grid" d="${full}"/><path class="grid cross" d="${cross}"/>`;
}

/** The outside of a placed piece, for the light that runs around it when it becomes airtight. */
export function outlineOf(p) {
  const m = { def: piece(p.id), o: orient(p.id, p.r, p.f), x: p.x, y: p.y };
  return m.def.round ? outline(m) : edge(m, (x, y) => m.o.cells.some((c) => c[0] === x && c[1] === y));
}

/** A little sign with what a move is worth, above a piece that is `w` cells wide and drawn at 0,0. `big`: for when the camera is far away. */
export function flagArt(text, w, big = 1) {
  const wide = text.length * 6.2 + 7;
  return `<g class="flag" transform="translate(${(w * U) / 2} -4.6) scale(${n2(big)}) translate(0 4.6)"><path d="M${n2(-wide / 2)} -20h${n2(wide)}v12h${n2(-wide / 2 + 3)}l-3 3.4l-3 -3.4h${n2(-wide / 2 + 3)}z"/><text y="-10.4">${text}</text></g>`;
}

/** The hull around a station. It lights up around airtight modules. */
export function hullArt(rooms, info) {
  const hull = (lit) => rooms.flatMap((p, i) => (info[i].airtight === lit ? [outline({ def: piece(p.id), o: orient(p.id, p.r, p.f), x: p.x, y: p.y })] : [])).join('');
  const [dark, lit] = [hull(false), hull(true)];
  return `<path class="keel" d="${dark}${lit}" transform="translate(0 2.4)"/><path class="glow" d="${lit}"/><path class="hull" d="${dark}"/><path class="hull lit" d="${lit}"/>`;
}

const SIZE = 4 * U; // a floor picture covers 4 × 4 cells
const WALL_SIZE = 1.2 * U; // a wall material repeats this often: walls are thin, so it is small
/** Floors, walls and shadows, once per page. */
export const DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${['quarters', 'garden', 'tank', 'engine', 'reactor', 'tube', 'hub'].flatMap((t) => ['', '-turned'].map((turn) =>
  `<pattern id="floor-${t}${turn}" width="${SIZE}" height="${SIZE}" patternUnits="userSpaceOnUse"${turn ? ' patternTransform="rotate(90)"' : ''}><image href="${FILES}/floor-${t}.webp" width="${SIZE}" height="${SIZE}"/></pattern>`)).join('')}${WALLED.map((t) =>
  `<pattern id="wall-${t}" width="${WALL_SIZE}" height="${WALL_SIZE}" patternUnits="userSpaceOnUse"><image href="${FILES}/wall-${t}.webp" width="${WALL_SIZE}" height="${WALL_SIZE}"/></pattern>`).join('')}
<linearGradient id="shade-n" x2="0" y2="1"><stop offset="0.15" stop-color="#0a0d18" stop-opacity="0.42"/><stop offset="1" stop-color="#0a0d18" stop-opacity="0"/></linearGradient>
<linearGradient id="shade-w"><stop offset="0.1" stop-color="#0a0d18" stop-opacity="0.42"/><stop offset="1" stop-color="#0a0d18" stop-opacity="0"/></linearGradient>
<linearGradient id="shade-e" x1="1" x2="0"><stop offset="0.2" stop-color="#0a0d18" stop-opacity="0.24"/><stop offset="1" stop-color="#0a0d18" stop-opacity="0"/></linearGradient>
<radialGradient id="shade-round" cx="0.54" cy="0.53" r="0.55"><stop offset="0.68" stop-color="#0a0d18" stop-opacity="0"/><stop offset="1" stop-color="#0a0d18" stop-opacity="0.5"/></radialGradient>
${Object.entries({ grow: '#ff6fbe', warm: '#ffb45a', cool: '#7feaf5' }).map(([k, c]) => `<radialGradient id="light-${k}"><stop offset="0.45" stop-color="${c}" stop-opacity="0.6"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`).join('')}
</defs></svg>`;
