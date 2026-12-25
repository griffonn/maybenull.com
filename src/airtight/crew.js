// The crew. They have no effect on the game. They walk through connected hatches from module to module, around the
// furniture, and do in each what one does there. Their pictures are made by scripts/airtight/render.py: four directions
// next to each other (towards you, left, away, right), and under each other standing and two steps.

import { bounds, orient } from './engine.js';
import { furnish, ground } from './furnish.js';
import { piece } from './modules.js';
import { U } from './art.js';
import SPRITES from './sprites.js';

const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
const FINE = 8; // steps per cell
const DOES = {
  quarters: ['zzz', 'shh', '…'], engine: ['clang', 'LOUDER', 'hm?'], tank: ['drip', '≈', 'brr'], reactor: ['phew', 'ooh', 'ow!'],
  garden: ['achoo', '✿', 'bzz'], tube: ['excuse me', '→', '←'], hub: ['hello!', 'shoes?'],
};
const PEOPLE = Object.keys(SPRITES).filter((n) => n.startsWith('crew-'));
const calm = matchMedia('(prefers-reduced-motion: reduce)');

/** Where people can walk: for each small square under the station what a step on it costs, or 0. */
function groundPlan(rooms, info) {
  // A square of the grid with the whole station in it. ox, oy: its corner, in cells. Everything below counts from there.
  const b = bounds(rooms);
  const [ox, oy] = [b.x0 - 1, b.y0 - 1];
  const SIDE = (Math.max(b.x1 - b.x0, b.y1 - b.y0) + 3) * FINE;
  const cost = new Uint8Array(SIDE * SIDE);
  const room = new Int16Array(SIDE * SIDE).fill(-1);
  const each = ([x0, y0, x1, y1], fn) => {
    for (let j = Math.max(0, Math.floor((y0 - oy) * FINE)); j < Math.min(SIDE, Math.ceil((y1 - oy) * FINE)); j++) {
      for (let i = Math.max(0, Math.floor((x0 - ox) * FINE)); i < Math.min(SIDE, Math.ceil((x1 - ox) * FINE)); i++) fn(j * SIDE + i, (i + 0.5) / FINE + ox, (j + 0.5) / FINE + oy);
    }
  };
  rooms.forEach((p, k) => {
    const def = piece(p.id);
    const o = orient(p.id, p.r, p.f);
    const has = (x, y) => o.cells.some((c) => c[0] === x && c[1] === y);
    for (const [cx, cy] of o.cells) {
      const [x, y] = [p.x + cx, p.y + cy];
      const wall = [0, 1, 2, 3].map((d) => !has(cx + DX[d], cy + DY[d]));
      each([x, y, x + 1, y + 1], (at, px, py) => {
        const [a, b] = [px - x, py - y];
        room[at] = k;
        const near = def.round ? Math.hypot(px - p.x - 1.5, py - p.y - 1.5) > 1.32 : (wall[3] && a < 0.13) || (wall[1] && a > 0.87) || (wall[0] && b < 0.13) || (wall[2] && b > 0.87);
        // The wall in front of you hides your feet.
        cost[at] = near ? 0 : wall[2] && b > 0.74 ? 5 : 1;
      });
    }
    for (const t of furnish(def, p.r, p.f)) {
      const s = SPRITES[t.name];
      if (s.flat) continue;
      const [x0, y0, x1, y1] = ground(t);
      const [a, b, c, d] = [p.x + x0, p.y + y0, p.x + x1, p.y + y1];
      // Right behind something tall you would be standing on it, from here.
      each([a, b - s.h * t.s * 0.5, c, b], (at) => { if (cost[at] && room[at] === k) cost[at] = 9; });
      each([a - 0.02, b, c + 0.02, d + 0.02], (at) => { if (room[at] === k) cost[at] = 0; });
    }
  });
  // Open hatches in the walls.
  for (const it of info) for (const h of it.hatches) {
    if (h.state !== 'link') continue;
    const [mx, my] = [h.x + 0.5 + DX[h.d] / 2, h.y + 0.5 + DY[h.d] / 2];
    const [a, b] = h.d % 2 ? [0.2, 0.13] : [0.13, 0.2];
    each([mx - a, my - b, mx + a, my + b], (at) => { cost[at] = 1; });
  }
  return { cost, room, side: SIDE, ox, oy };
}
/** The middle of a small square, in cells, and the square that a place is in. */
const middle = ({ side, ox, oy }, at) => [((at % side) + 0.5) / FINE + ox, (Math.floor(at / side) + 0.5) / FINE + oy];
const squareAt = ({ side, ox, oy }, [x, y]) => Math.floor((y - oy) * FINE) * side + Math.floor((x - ox) * FINE);

export class Crew {
  constructor(layer) {
    this.layer = layer;
    this.people = [];
    this.plan = null;
    this.last = 0;
    const loop = (t) => {
      const dt = Math.min(0.1, (t - this.last) / 1000);
      this.last = t;
      if (this.plan && !document.hidden && this.layer.isConnected) this.step(dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  /** What the board shows, in cells from left to right, so that nobody talks off its edge. */
  setView(x0, x1) { this.view = [x0, x1]; }

  /** Call when the station on show changes. `who` names the station, so people stay put when it only grows. */
  setStation(who, rooms, info) {
    const key = `${who}:${rooms.map((p) => [p.id, p.x, p.y, p.r, p.f]).join()}`;
    if (key === this.key) return;
    this.key = key;
    this.rooms = rooms;
    const old = this.plan;
    this.plan = groundPlan(rooms, info);
    if (who !== this.who) { this.people = []; this.layer.textContent = ''; }
    this.who = who;
    // The plan grew with the station, so its squares have other numbers now.
    const same = (at) => squareAt(this.plan, middle(old, at));
    for (const p of this.people) { p.at = same(p.at); p.path = p.path.map(same); }
    const want = Math.min(7, 1 + Math.floor(rooms.length / 2));
    while (this.people.length < want) this.add();
  }

  add() {
    const n = this.people.length;
    const name = PEOPLE[n % PEOPLE.length];
    const { w, h, x, y } = SPRITES[name];
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('class', 'person');
    g.innerHTML = `<svg x="${-x}" y="${-y}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><image href="/airtight/sprites/${name}.webp" width="${w * 4}" height="${h * 3}"/></svg><text class="says" y="-13"></text>`;
    this.layer.append(g);
    const { cost, room } = this.plan;
    const free = [...cost.keys()].filter((k) => cost[k] === 1 && room[k] === 0);
    const at = free[Math.floor(((n * 0.37 + 0.2) % 1) * free.length)];
    const [x0, y0] = middle(this.plan, at);
    const p = { g, w, h, image: g.querySelector('image'), says: g.querySelector('text'), at, path: [], x: x0, y: y0, wait: 0.4 * n + 0.2, speed: 0.8 + 0.18 * (n % 4), gone: 0, turn: 0 };
    this.people.push(p);
    this.put(p, 0);
  }

  put(p, frame) {
    p.g.setAttribute('transform', `translate(${(p.x * U).toFixed(1)} ${(p.y * U).toFixed(1)})`);
    const look = p.turn + 4 * frame;
    if (look === p.look) return;
    p.look = look;
    p.image.setAttribute('x', -p.w * p.turn);
    p.image.setAttribute('y', -p.h * frame);
  }

  step(dt) {
    for (const p of this.people) {
      if (p.wait > 0) {
        p.wait -= dt;
        if (p.wait <= 0) {
          p.says.textContent = '';
          p.path = this.route(p.at);
          if (!p.path.length) p.wait = 2;
          if (calm.matches && p.path.length) { p.at = p.path.at(-1); p.path = []; [p.x, p.y] = middle(this.plan, p.at); p.wait = 1e9; this.put(p, 0); }
        }
        continue;
      }
      const next = p.path[0];
      const [nx, ny] = middle(this.plan, next);
      const [dx, dy] = [nx - p.x, ny - p.y];
      const d = Math.hypot(dx, dy);
      const go = p.speed * dt;
      if (d > 0.02) p.turn = Math.abs(dx) > Math.abs(dy) * 0.9 ? (dx < 0 ? 1 : 3) : dy < 0 ? 2 : 0;
      p.gone += go;
      if (d <= go) {
        [p.x, p.y, p.at] = [p.x + dx, p.y + dy, next];
        p.path.shift();
        if (!p.path.length) {
          p.wait = 1.5 + Math.random() * 4;
          if (Math.random() < 0.6) p.turn = 0;
          const does = DOES[piece(this.rooms[Math.max(0, this.plan.room[p.at])].id).type];
          if (Math.random() < 0.7) p.says.textContent = does[Math.floor(Math.random() * does.length)];
          p.says.setAttribute('x', Math.max(this.view[0] * U + 18, Math.min(this.view[1] * U - 18, p.x * U)) - p.x * U);
          this.put(p, 0);
          continue;
        }
      } else { p.x += (dx / d) * go; p.y += (dy / d) * go; }
      this.put(p, 1 + (Math.floor(p.gone * 7) % 2));
    }
  }

  /** A walk to a random spot in a random module, around the furniture. */
  route(from) {
    const { cost, room, side: SIDE } = this.plan;
    const best = new Float32Array(SIDE * SIDE).fill(Infinity);
    const back = new Int32Array(SIDE * SIDE).fill(-1);
    // Steps cost whole numbers up to 14, so a ring of lists does for a queue.
    const ring = Array.from({ length: 16 }, () => []);
    best[from] = 0;
    ring[0].push(from);
    const spots = new Map();
    for (let now = 0, left = 1; left > 0; now++) {
      const list = ring[now % 16];
      while (list.length) {
        const k = list.pop();
        left--;
        if (best[k] !== now) continue;
        if (cost[k] === 1 && room[k] >= 0) (spots.get(room[k]) ?? spots.set(room[k], []).get(room[k])).push(k);
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
          const [x, y] = [(k % SIDE) + i, Math.floor(k / SIDE) + j];
          const n = y * SIDE + x;
          if ((!i && !j) || x < 0 || y < 0 || x >= SIDE || y >= SIDE || !cost[n]) continue;
          if (i && j && (!cost[k + i] || !cost[k + j * SIDE])) continue;
          const to = now + (i && j ? 3 : 2) + (cost[n] - 1);
          if (to < best[n]) { best[n] = to; back[n] = k; ring[to % 16].push(n); left++; }
        }
      }
    }
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    if (!spots.size) return [];
    const path = [];
    for (let k = pick(spots.get(pick([...spots.keys()]))); k !== from && k >= 0; k = back[k]) path.unshift(k);
    // Straight ahead where nothing is in the way.
    const clear = (a, b) => {
      const [ax, ay, bx, by] = [a % SIDE, Math.floor(a / SIDE), b % SIDE, Math.floor(b / SIDE)];
      const n = Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * 2;
      for (let i = 0; i <= n; i++) if (cost[Math.round(ay + ((by - ay) * i) / n) * SIDE + Math.round(ax + ((bx - ax) * i) / n)] !== 1) return false;
      return true;
    };
    const out = [];
    for (let a = from, i = 0; i < path.length;) {
      let j = i;
      while (j + 1 < path.length && clear(a, path[j + 1])) j++;
      out.push(path[j]);
      a = path[j];
      i = j + 1;
    }
    return out;
  }
}
