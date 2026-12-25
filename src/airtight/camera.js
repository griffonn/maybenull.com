// What the board shows of space. There is no edge, so the camera steps back when a station grows, or when a module could go
// somewhere that is out of sight.

import { U, gridArt } from './art.js';
import { still } from './motion.js';

const LEAST = 10; // cells: it never comes closer than this
const ease = (t) => 1 - (1 - t) ** 3;

export class Camera {
  constructor(svg, grid, sky) {
    Object.assign(this, { svg, grid, sky, lane: 0, now: null, to: null, seen: null });
  }

  /** Look at a part of the grid: cells x0, y0 up to but not including x1, y1. */
  aim({ x0, y0, x1, y1 }, jump = false) {
    const size = Math.max(LEAST, x1 - x0, y1 - y0);
    const to = { x: (x0 + x1 - size) / 2, y: (y0 + y1 - size) / 2, size };
    if (this.to && ['x', 'y', 'size'].every((k) => this.to[k] === to[k]) && !jump) return;
    const from = this.now;
    this.to = to;
    cancelAnimationFrame(this.frame);
    if (jump || !from || still()) { this.look(to); return; }
    this.draw(from, to);
    const start = performance.now();
    const step = (t) => {
      const k = ease(Math.max(0, Math.min(1, (t - start) / 420)));
      this.look(Object.fromEntries(['x', 'y', 'size'].map((q) => [q, from[q] + (to[q] - from[q]) * k])), k === 1);
      if (k < 1) this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  look(at, last = true) {
    this.now = at;
    this.svg.setAttribute('viewBox', [at.x, at.y, at.size, at.size].map((n) => Math.round(n * U * 100) / 100).join(' '));
    if (last) this.draw(at);
    // The stars are far away: they hardly move, and never run out. lane: which station, seen
    // from left to right.
    const far = (n) => Math.max(-8, Math.min(8, n * -0.5));
    this.sky.style.transform = `translate(${far(at.x + at.size / 2 - 6) - 3 * this.lane}%, ${far(at.y + at.size / 2 - 6)}%)`;
  }

  /** The grid behind everything these views show. */
  draw(...views) {
    const area = {
      x0: Math.floor(Math.min(...views.map((v) => v.x))) - 1, y0: Math.floor(Math.min(...views.map((v) => v.y))) - 1,
      x1: Math.ceil(Math.max(...views.map((v) => v.x + v.size))) + 1, y1: Math.ceil(Math.max(...views.map((v) => v.y + v.size))) + 1,
    };
    const key = Object.values(area).join();
    if (key === this.seen) return;
    this.seen = key;
    this.grid.innerHTML = gridArt(area);
  }

  /** The cell under a point of the window. `box`: where the board is. */
  cell(e, box) {
    const { x, y, size } = this.now;
    return [((e.clientX - box.left) / box.width) * size + x, ((e.clientY - box.top) / box.height) * size + y];
  }
  /** Where a place on the grid will be once the camera stands still, from 0 to 1. */
  share(x, y) { return [(x - this.to.x) / this.to.size, (y - this.to.y) / this.to.size]; }
  /** How many pixels a cell is then. */
  scale(box) { return box.width / this.to.size; }
}
