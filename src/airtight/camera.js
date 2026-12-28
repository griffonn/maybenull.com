// What the board shows of space. There is no edge, so the camera steps back when a station grows, or when a module could go
// somewhere that is out of sight.

import { U, gridArt } from './art.js';
import { still } from './motion.js';

const LEAST = 10; // cells: it never comes closer than this
const KEYS = ['x', 'y', 'w', 'h'];
const ZOOM = [0.5, 2.5]; // how far in and out you can go from the view that fits
const ease = (t) => 1 - (1 - t) ** 3;

export class Camera {
  constructor(svg, grid, sky) {
    Object.assign(this, { svg, grid, sky, lane: 0, now: null, to: null, seen: null, area: null, fit: null, zoom: 1, pan: [0, 0] });
  }

  /** Look at a part of the grid: cells x0, y0 up to but not including x1, y1. */
  aim(area, jump = false) {
    this.area = area;
    const { x0, y0, x1, y1 } = area;
    // The view has the shape of the board, which is as wide as the window.
    const shape = this.svg.clientWidth / this.svg.clientHeight || 1;
    const h = Math.max(LEAST, y1 - y0, Math.max(LEAST, x1 - x0) / shape);
    const w = h * shape;
    this.fit = { x: (x0 + x1 - w) / 2, y: (y0 + y1 - h) / 2, w, h };
    // What you chose to look at: closer or further than what fits, and off to a side.
    const z = this.zoom;
    const to = { x: this.fit.x + (w - w / z) / 2 + this.pan[0], y: this.fit.y + (h - h / z) / 2 + this.pan[1], w: w / z, h: h / z };
    if (this.to && KEYS.every((k) => this.to[k] === to[k]) && !jump) return;
    const from = this.now;
    this.to = to;
    cancelAnimationFrame(this.frame);
    if (jump || !from || still()) { this.look(to); return; }
    this.draw(from, to);
    const start = performance.now();
    const step = (t) => {
      const k = ease(Math.max(0, Math.min(1, (t - start) / 420)));
      this.look(Object.fromEntries(KEYS.map((q) => [q, from[q] + (to[q] - from[q]) * k])), k === 1);
      if (k < 1) this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  /** Closer (by > 1) or further away, keeping the place at `at` (0 to 1 across and down the board) where it is. */
  closer(by, at = [0.5, 0.5]) {
    const zoom = Math.max(ZOOM[0], Math.min(ZOOM[1], this.zoom * by));
    const v = this.to;
    const [w, h] = [(v.w * this.zoom) / zoom, (v.h * this.zoom) / zoom];
    const [x, y] = [v.x + (v.w - w) * at[0], v.y + (v.h - h) * at[1]];
    this.zoom = zoom;
    this.put(x + w / 2, y + h / 2);
  }

  /** Move the view by a number of cells. */
  slide(dx, dy) { this.put(this.to.x + this.to.w / 2 + dx, this.to.y + this.to.h / 2 + dy); }

  /** Move just enough to see all of a rectangle of cells. */
  reveal({ x0, y0, x1, y1 }) {
    const v = this.to;
    const shift = (from, size, a, b) => (b - a > size ? (a + b - size) / 2 - from : Math.min(0, a - from) + Math.max(0, b - from - size));
    const dx = shift(v.x, v.w, x0, x1);
    const dy = shift(v.y, v.h, y0, y1);
    if (dx || dy) this.slide(dx, dy);
  }

  /** Back to the view that fits. */
  reset() {
    this.zoom = 1;
    this.pan = [0, 0];
    this.aim(this.area, true);
  }

  put(cx, cy) {
    const f = this.fit;
    // Never so far that the middle of the screen leaves what fits.
    const keep = (d, size) => Math.max(-size / 2, Math.min(size / 2, d));
    this.pan = [keep(cx - f.x - f.w / 2, f.w), keep(cy - f.y - f.h / 2, f.h)];
    this.aim(this.area, true);
  }

  look(at, last = true) {
    this.now = at;
    this.svg.setAttribute('viewBox', [at.x, at.y, at.w, at.h].map((n) => Math.round(n * U * 100) / 100).join(' '));
    if (last) this.draw(at);
    // The stars are far away: they hardly move, and never run out. lane: which station, seen
    // from left to right.
    const far = (n) => Math.max(-8, Math.min(8, n * -0.5));
    this.sky.style.transform = `translate(${far(at.x + at.w / 2 - 6) - 3 * this.lane}%, ${far(at.y + at.h / 2 - 6)}%)`;
  }

  /** The grid behind everything these views show. */
  draw(...views) {
    const area = {
      x0: Math.floor(Math.min(...views.map((v) => v.x))) - 1, y0: Math.floor(Math.min(...views.map((v) => v.y))) - 1,
      x1: Math.ceil(Math.max(...views.map((v) => v.x + v.w))) + 1, y1: Math.ceil(Math.max(...views.map((v) => v.y + v.h))) + 1,
    };
    const key = Object.values(area).join();
    if (key === this.seen) return;
    this.seen = key;
    this.grid.innerHTML = gridArt(area);
  }

  /** The cell under a point of the window. `box`: where the board is. */
  cell(e, box) {
    const { x, y, w, h } = this.now;
    return [((e.clientX - box.left) / box.width) * w + x, ((e.clientY - box.top) / box.height) * h + y];
  }
  /** Where a place on the grid will be once the camera stands still, from 0 to 1. */
  share(x, y) { return [(x - this.to.x) / this.to.w, (y - this.to.y) / this.to.h]; }
  /** How many pixels a cell is then. */
  scale(box) { return box.width / this.to.w; }
}
