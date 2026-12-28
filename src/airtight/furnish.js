// Furnishes a room: finds a place for everything rooms.js wants in it. The same room is always furnished the same way.
//
// Everything stands against a wall or around the middle, nothing stands in front of a hatch, and you can always walk from
// any hatch to any other. Units are cells; x to the right, y down.

import { KINDS } from './data.js';
import { FIXED, PASSAGES, ROOMS } from './rooms.js';
import SPRITES from './sprites.js';

const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
const WALL = 0.085; // how far furniture stays from the grid line a wall is on
const CURVE = 0.13; // and further in from the circle of a round room, whose wall stands inside it
const GRID = 8; // steps per cell when looking for a way through
const slug = (name) => name.toLowerCase().replace(/'/g, '').replace(/ /g, '-');

/** The ground a thing covers. h: quarter turns clockwise from facing the viewer; s: its scale. */
export function ground({ name, x, y, h, s = 1 }) {
  const { w, d } = SPRITES[name];
  let [a, b] = h % 2 ? [d * s, w * s] : [w * s, d * s];
  if (name === 'saladbed') [a, b] = [a - 0.32, b - 0.32]; // a quarter of a ring is not square
  return [x - a / 2, y - b / 2, x + a / 2, y + b / 2];
}
const overlap = (a, b, gap = 0) => a[0] < b[2] + gap && b[0] < a[2] + gap && a[1] < b[3] + gap && b[1] < a[3] + gap;

function random(text) {
  let s = 2166136261;
  for (const c of text) s = Math.imul(s ^ c.charCodeAt(0), 16777619);
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

class Room {
  constructor(def) {
    this.def = def;
    this.w = Math.max(...def.cells.map((c) => c[0])) + 1;
    this.h = Math.max(...def.cells.map((c) => c[1])) + 1;
    this.is = new Set(def.cells.map(([x, y]) => y * 16 + x));
    this.things = [];
    this.taken = [];
    // In front of every hatch, a piece of floor stays free.
    this.doors = def.hatches.map(([x, y, d]) => {
      const [mx, my] = [x + 0.5 + DX[d] * 0.5, y + 0.5 + DY[d] * 0.5];
      const [ex, ey] = [mx - DX[d] * 0.3, my - DY[d] * 0.3];
      const side = 0.2;
      return [Math.min(mx, ex) - (d % 2 ? 0 : side), Math.min(my, ey) - (d % 2 ? side : 0), Math.max(mx, ex) + (d % 2 ? 0 : side), Math.max(my, ey) + (d % 2 ? side : 0)];
    });
  }

  has(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h && this.is.has(Math.floor(y) * 16 + Math.floor(x)); }

  inside([x0, y0, x1, y1], margin = WALL) {
    if (this.def.round) return [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].every(([x, y]) => Math.hypot(x - 1.5, y - 1.5) <= 1.5 - CURVE - margin);
    const e = margin - 1e-6;
    for (let y = Math.floor(y0 - e); y <= Math.floor(y1 + e); y++) for (let x = Math.floor(x0 - e); x <= Math.floor(x1 + e); x++) if (!this.has(x, y)) return false;
    return true;
  }

  fits(box, thing) {
    // Something round fits where a box of its size would not.
    if (this.def.round && SPRITES[thing.name].at.length === 1) { if (Math.hypot(thing.x - 1.5, thing.y - 1.5) + (box[2] - box[0]) / 2 > 1.5 - CURVE - WALL) return false; }
    else if (!this.inside(box)) return false;
    return !this.taken.some((t) => overlap(box, t, 0.03)) && !this.doors.some((t) => overlap(box, t));
  }

  /** Can you still walk between all the hatches, with `box` in the way? */
  open(box) {
    if (this.def.hatches.length < 2) return true;
    const [W, H] = [this.w * GRID, this.h * GRID];
    const free = new Uint8Array(W * H);
    const boxes = [...this.taken, box];
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const [x, y] = [(i + 0.5) / GRID, (j + 0.5) / GRID];
      const step = [x - 0.07, y - 0.07, x + 0.07, y + 0.07];
      free[j * W + i] = (this.inside(step, 0.03) || this.doors.some((d) => overlap(step, d))) && this.has(x, y) && !boxes.some((b) => overlap(step, b)) ? 1 : 0;
    }
    const at = this.def.hatches.map(([x, y, d]) => Math.floor((y + 0.5 + DY[d] * 0.3) * GRID) * W + Math.floor((x + 0.5 + DX[d] * 0.3) * GRID));
    const queue = [at[0]];
    free[at[0]] = 2;
    for (const k of queue) for (const [n, ok] of [[k - 1, k % W > 0], [k + 1, k % W < W - 1], [k - W, k >= W], [k + W, k < W * (H - 1)]]) if (ok && free[n] === 1) { free[n] = 2; queue.push(n); }
    return at.every((k) => free[k] === 2);
  }

  put(thing) {
    this.things.push(thing);
    if (!SPRITES[thing.name].flat) this.taken.push(ground(thing));
  }

  /** Puts the thing at the best spot that works. */
  best(spots) {
    const blocked = []; // spots that close off a hatch; right next to them it is no different
    for (const t of spots.sort((a, b) => a.score - b.score)) {
      const box = ground(t);
      if (blocked.some((b) => b.h === t.h && Math.abs(b.x - t.x) < 0.2 && Math.abs(b.y - t.y) < 0.2) || !this.fits(box, t)) continue;
      if (!this.open(box)) { if (blocked.push(t) > 24) return false; continue; }
      delete t.score;
      this.put(t);
      return true;
    }
    return false;
  }

  /** The middle of the biggest open part of the room. */
  middle() {
    if (this.def.round) return [1.5, 1.5];
    const spots = [];
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) for (const [w, h] of [[4, 3], [3, 3], [4, 2], [3, 2], [2, 3], [2, 2], [4, 1], [3, 1], [1, 3], [2, 1], [1, 2]]) {
      let all = true;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) all &&= this.is.has((y + j) * 16 + x + i);
      if (all) spots.push([x + w / 2, y + h / 2, w * h + Math.min(w, h) * 3]);
    }
    return spots.sort((a, b) => b[2] - a[2])[0] ?? [0.5, 0.5];
  }

  hero(names) {
    const [name, other] = names.split('|');
    const [mx, my] = this.middle();
    const { w, d, at: { length: turns } } = SPRITES[name];
    for (const s of [1, 0.88, 0.76, 0.66, 0.57, 0.5, 0.43]) {
      if (s < 0.66 && Math.max(w, d) * s < 0.42) break; // too small to be what the room is about
      const spots = [];
      for (let j = 0; j <= this.h * GRID; j++) for (let i = 0; i <= this.w * GRID; i++) for (const h of turns > 1 ? [0, 1, 3] : [0]) {
        const [x, y] = [i / GRID, j / GRID];
        spots.push({ name, x, y, h, s, score: Math.hypot(x - mx, y - my) + (h ? 0.12 : 0) });
      }
      if (this.best(spots)) return true;
    }
    return other ? this.hero(other) : this.wall(name);
  }

  flat(name) {
    const [mx, my] = this.middle();
    const { w, d } = SPRITES[name];
    for (const s of [1, 0.85, 0.7, 0.6]) for (const h of [0, 1]) {
      const t = { name, x: mx, y: my, h: h % SPRITES[name].at.length, s };
      if ((h && w === d) || !this.inside(ground(t), this.def.round ? -0.1 : WALL)) continue;
      this.put(t);
      return;
    }
  }

  wall(name, s = 1) {
    const { h: tall, at } = SPRITES[name];
    const [w, d] = [SPRITES[name].w * s, SPRITES[name].d * s];
    const spots = [];
    const last = this.things.at(-1);
    const add = (x, y, h, flush) => spots.push({ name, x, y, h, s, score:
      flush + this.rnd() * 0.45
      + (h === 2 && at.length > 1 ? 0.5 + tall : 0) // from behind there is little to see
      + (last?.name === name && Math.hypot(last.x - x, last.y - y) < Math.max(w, d) + 0.15 ? -0.6 : 0)
      + 0.5 * Math.max(0, 0.9 - Math.min(...this.doors.map((b) => Math.hypot((b[0] + b[2]) / 2 - x, (b[1] + b[3]) / 2 - y)))) });
    if (this.def.round) {
      for (let j = 0; j <= 24; j++) for (let i = 0; i <= 24; i++) {
        const [x, y] = [i / 8, j / 8];
        const [ox, oy] = [x - 1.5, y - 1.5];
        const h = Math.abs(ox) > Math.abs(oy) ? (ox > 0 ? 1 : 3) : oy > 0 ? 2 : 0;
        add(x, y, h, 0);
        spots.at(-1).score -= Math.hypot(ox, oy) * 2;
      }
      return this.best(spots);
    }
    for (const [cx, cy] of this.def.cells) for (let side = 0; side < 4; side++) {
      if (this.has(cx + DX[side], cy + DY[side])) continue;
      const h = side; // its back to the wall: north → facing down (0), east → facing left (1), …
      const along = side % 2 ? cy : cx;
      const deep = WALL + d / 2;
      for (const [t, flush] of [[along + WALL + w / 2, 0], [along + 1 - WALL - w / 2, 0], [along + 0.5, 0.3], ...[1, 2, 3, 5, 6, 7].map((k) => [along + k / 8, 0.5])]) {
        const x = side === 1 ? cx + 1 - deep : side === 3 ? cx + deep : t;
        const y = side === 0 ? cy + deep : side === 2 ? cy + 1 - deep : t;
        add(x, y, h, flush);
      }
    }
    return this.best(spots);
  }

  full() {
    const area = this.taken.reduce((a, b) => a + (b[2] - b[0]) * (b[3] - b[1]), 0);
    return area / this.def.cells.length > 0.48;
  }
}

function arrange(def) {
  const room = new Room(def);
  if (def.type === 'tube' || def.type === 'hub') {
    for (const [name, x, y, h, s = 1] of PASSAGES[def.id]) room.put({ name, x: room.w / 2 + x, y: room.h / 2 + y, h, s });
    return room.things;
  }
  room.rnd = random(def.id);
  const key = def.classic ? def.id : `${def.type}.${slug(KINDS[def.type][def.look][0])}`;
  const [type, kind] = key.split('.');
  if (def.classic) for (const [name, x, y, h, s = 1] of FIXED[key] ?? []) room.put({ name, x: room.w / 2 + x, y: room.h / 2 + y, h, s });
  const [first, more] = ROOMS[type][kind].split('~').map((list) => list.trim().split(' ').filter(Boolean));
  for (const word of first) {
    if (word[0] === '_') room.flat(word.slice(1));
    else if (word[0] === '!') room.hero(word.slice(1));
    else if (!room.full()) room.wall(word) || room.wall(word, 0.8);
  }
  // Then more of the same while there is space, but not a shop full of it.
  const most = (name) => (SPRITES[name].w * SPRITES[name].d < 0.13 ? 2 : def.cells.length > 6 ? def.cells.length : def.cells.length > 4 ? 4 : 3);
  for (let i = 0, misses = 0; more?.length && misses < more.length && !room.full(); i++) {
    const name = more[i % more.length];
    misses = room.things.filter((t) => t.name === name).length < most(name) && room.wall(name) ? 0 : misses + 1;
  }
  // Hatches on all sides of a tiny room: something small, then.
  if (!room.taken.length) first.some((word) => /^\w/.test(word) && (room.wall(word, 0.65) || room.wall(word, 0.5))) || room.wall('extinguisher');
  return room.things;
}

let known = new Map();
/** What stands where in a piece, turned r quarter turns and flipped if f, like orient in engine.js. */
export function furnish(def, r = 0, f = 0) {
  const key = `${def.id}/${r}${f}`;
  if (known.has(key)) return known.get(key);
  let all;
  if (!r && !f) all = arrange(def);
  else {
    let w = Math.max(...def.cells.map((c) => c[0])) + 1;
    let h = Math.max(...def.cells.map((c) => c[1])) + 1;
    all = furnish(def).map((t) => ({ ...t }));
    // A corner bed is round on one side, so in a mirror it is a different quarter.
    if (f) for (const t of all) { t.x = w - t.x; t.h = t.name === 'saladbed' ? 3 - t.h : (4 - t.h) % 4; }
    for (let i = 0; i < r; i++) {
      for (const t of all) [t.x, t.y, t.h] = [h - t.y, t.x, (t.h + 1) % 4];
      [w, h] = [h, w];
    }
  }
  if (known.size > 3000) known = new Map();
  known.set(key, all);
  return all;
}

/** What is wrong with a furnished room, for scripts/airtight/test-rooms.mjs. */
export function faults(def) {
  const room = new Room(def);
  const out = [];
  for (const t of arrange(def)) {
    const box = ground(t);
    if (SPRITES[t.name].flat) continue;
    if (!room.fits(box, t)) out.push(`${t.name} is in a wall, a hatch or something else`);
    room.put(t);
  }
  if (!room.open([0, 0, 0, 0])) out.push('there is no way through');
  if (def.type in KINDS && !room.taken.length) out.push('it is empty');
  return out;
}
