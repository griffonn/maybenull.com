// The crew. They have no effect on the game. They walk through connected hatches from
// module to module, and do in each what one does there.

import { LOT } from './data.js';
import { orient } from './engine.js';
import { piece } from './modules.js';
import { U } from './art.js';

const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
const DOES = {
  quarters: ['zzz', 'shh', '…'], engine: ['clang', 'LOUDER', 'hm?'], tank: ['drip', '≈', 'brr'], reactor: ['phew', 'ooh', 'ow!'],
  garden: ['achoo', '✿', 'bzz'], tube: ['excuse me', '→', '←'], hub: ['hello!', 'shoes?'],
};
const HATS = ['M-3 -9h6M-2 -9v-3h4v3', 'M-3 -9c0-4 6-4 6 0z', 'M0 -9.5l-2.5 0l2.5 -5l2.5 5z', 'M-2.5 -9l0-3l1.5 1.5l1-2l1 2l1.5-1.5l0 3z', '', 'M-4 -9h8M-1.5 -9a1.5 1.5 0 0 1 3 0'];
const calm = matchMedia('(prefers-reduced-motion: reduce)');

export class Crew {
  constructor(layer) {
    this.layer = layer;
    this.people = [];
    this.station = null;
    this.last = 0;
    const loop = (t) => {
      const dt = Math.min(0.1, (t - this.last) / 1000);
      this.last = t;
      if (this.station && !document.hidden && this.layer.isConnected) this.step(dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  /** Call when the station on show changes. `who` names the station, so people stay put when it only grows. */
  setStation(who, rooms, info) {
    const cells = new Map();
    rooms.forEach((p, i) => orient(p.id, p.r, p.f).cells.forEach(([x, y]) => cells.set((p.y + y) * LOT + p.x + x, { room: i, type: piece(p.id).type, to: [] })));
    const links = new Set(info.flatMap((r) => r.hatches.filter((d) => d.state === 'link').map((d) => `${d.y * LOT + d.x}/${d.d}`)));
    for (const [k, c] of cells) for (let d = 0; d < 4; d++) {
      const x = (k % LOT) + DX[d];
      const y = Math.floor(k / LOT) + DY[d];
      const n = x >= 0 && y >= 0 && x < LOT && y < LOT ? y * LOT + x : -1;
      if (cells.has(n) && (cells.get(n).room === c.room || links.has(`${k}/${d}`))) c.to.push(n);
    }
    this.station = cells;
    if (who !== this.who) { this.people = []; this.layer.textContent = ''; }
    this.who = who;
    const want = Math.min(7, 1 + Math.floor(rooms.length / 2));
    while (this.people.length < want) this.add();
  }

  add() {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    const n = this.people.length;
    g.setAttribute('class', `person cloth-${(n % 4) + 1}`);
    g.innerHTML = `<g class="bob"><path class="body" d="M-2.8 0L-1.2 -5.5h2.4L2.8 0z"/><circle class="head" cy="-7" r="2.3"/><path class="hat" d="${HATS[n % HATS.length]}"/></g><text class="says" y="-15"></text>`;
    this.layer.append(g);
    const at = [...this.station].find(([, c]) => c.room === 0)[0];
    const p = { g, says: g.querySelector('text'), at, path: [], x: (at % LOT) + 0.5, y: Math.floor(at / LOT) + 0.75, wait: 0.4 * n + 0.2, speed: 1.1 + 0.25 * (n % 4) };
    this.people.push(p);
    this.put(p);
  }

  put(p) { p.g.setAttribute('transform', `translate(${(p.x * U).toFixed(1)} ${(p.y * U).toFixed(1)})`); }

  step(dt) {
    for (const p of this.people) {
      if (p.wait > 0) {
        p.wait -= dt;
        if (p.wait <= 0) {
          p.says.textContent = '';
          p.path = this.route(p.at);
          if (!p.path.length) p.wait = 2;
          if (calm.matches) { p.at = p.path.at(-1) ?? p.at; p.path = []; p.x = (p.at % LOT) + 0.5; p.y = Math.floor(p.at / LOT) + 0.75; p.wait = 1e9; this.put(p); }
        }
        continue;
      }
      const next = p.path[0];
      const tx = (next % LOT) + 0.5;
      const ty = Math.floor(next / LOT) + 0.75;
      const d = Math.hypot(tx - p.x, ty - p.y);
      const go = p.speed * dt;
      p.g.classList.add('walks');
      if (d <= go) {
        [p.x, p.y, p.at] = [tx, ty, next];
        p.path.shift();
        if (!p.path.length) {
          p.g.classList.remove('walks');
          p.wait = 1.5 + Math.random() * 4;
          const does = DOES[this.station.get(p.at).type];
          if (Math.random() < 0.7) p.says.textContent = does[Math.floor(Math.random() * does.length)];
        }
      } else { p.x += ((tx - p.x) / d) * go; p.y += ((ty - p.y) / d) * go; }
      this.put(p);
    }
  }

  /** A walk to a random module, by the shortest way. */
  route(from) {
    const back = new Map([[from, null]]);
    const queue = [from];
    for (const k of queue) for (const n of this.station.get(k).to) if (!back.has(n)) { back.set(n, k); queue.push(n); }
    let k = queue[Math.floor(Math.random() * queue.length)];
    const path = [];
    while (k !== from) { path.unshift(k); k = back.get(k); }
    return path;
  }
}
