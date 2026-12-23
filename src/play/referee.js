// The referee: watches the pointer, the wheel, the keyboard and the tab, and calls
// call(event) for things worth a mention. It keeps counts and positions, never what was typed.

const MINUTE = 1000; // a match minute is a second

export class Referee {
  constructor(call, button) {
    this.call = call;
    this.button = button;
    this.stop = new AbortController();
    this.points = []; // the last two seconds: [time, x, y]
    this.taps = []; // where the clicks and taps were
    this.path = [[]]; // the whole match, as fractions of the window, in unbroken strokes
    this.speed = 0; // windows per second, smoothed
    this.stats = { px: 0, top: 0, still: 0, wild: 0, nearly: 0, away: 0 };
    this.t0 = this.active = performance.now();
    this.idle = 0;
    this.clicks = [];
    this.lastPress = -Infinity;
    this.#watch();
  }

  #watch() {
    const on = (target, type, fn) => target.addEventListener(type, fn, { signal: this.stop.signal, passive: true });
    on(window, 'pointermove', (e) => this.#move(e));
    on(window, 'pointerdown', (e) => {
      this.taps.push([e.clientX / innerWidth, e.clientY / innerHeight]);
      if (e.pointerType === 'touch') {
        this.path.push([]);
        this.points = [];
        if (!this.touched) this.call('finger');
        this.touched = true;
      }
      this.#alive();
    });
    on(window, 'click', (e) => this.#click(e));
    on(window, 'contextmenu', () => this.call('menu'));
    on(window, 'keydown', () => this.#alive());
    on(document.documentElement, 'mouseleave', () => {
      this.path.push([]);
      this.points = [];
      this.call('edge');
    });
    on(document, 'selectionchange', () => {
      const s = getSelection();
      if (s && !s.isCollapsed && s.toString().length > 12) this.call('select');
    });
    let y = scrollY;
    let seen = scrollY;
    on(window, 'scroll', () => {
      this.#alive();
      this.stats.px += Math.abs(scrollY - seen);
      seen = scrollY;
      const end = scrollY + innerHeight >= document.documentElement.scrollHeight - 8;
      if (end && !this.sawBottom) {
        this.sawBottom = true;
        this.call('bottom');
      } else if (Math.abs(scrollY - y) > 160) this.call(scrollY > y ? 'scrolldown' : 'scrollup');
      else return;
      y = scrollY;
    });
    on(document, 'visibilitychange', () => {
      const t = performance.now();
      if (document.hidden) {
        this.leftAt = t;
        this.call('leave');
      } else if (this.leftAt) {
        this.stats.away += t - this.leftAt;
        this.t0 += t - this.leftAt; // the clock waits
        this.leftAt = null;
        this.#alive();
        this.call('back');
      }
    });
    on(this.button, 'pointerenter', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.tempted = true;
      this.call('hover');
    });
    on(this.button, 'pointerleave', () => {
      if (this.tempted) {
        this.stats.nearly++;
        this.call('miss');
      }
      this.tempted = false;
    });
  }

  #alive() {
    const t = performance.now();
    this.stats.still = Math.max(this.stats.still, t - this.active);
    this.active = t;
    this.idle = 0;
  }

  #move(e) {
    const t = performance.now();
    const [x, y] = [e.clientX, e.clientY];
    const prev = this.points.at(-1);
    if (prev) {
      const d = Math.hypot(x - prev[1], y - prev[2]);
      if (d < 2) return;
      this.stats.px += d;
      this.recent = (this.recent ?? 0) + d;
    }
    this.#alive();
    this.points.push([t, x, y]);
    const stroke = this.path.at(-1);
    const [fx, fy] = [x / innerWidth, y / innerHeight];
    const p = stroke.at(-1);
    if (!p || Math.hypot(fx - p[0], fy - p[1]) > 0.008) stroke.push([fx, fy]);
  }

  #click(e) {
    const t = performance.now();
    if (e.target.closest?.('button, a, input, label, select, summary')) return;
    this.stats.wild++;
    this.clicks = [...this.clicks.filter((c) => t - c < 1500), t];
    if (this.clicks.length >= 5) {
      this.clicks = [];
      this.call('rage');
    } else this.call('click');
  }

  press() {
    const t = performance.now();
    this.tempted = false;
    this.#alive();
    const ok = t - this.lastPress > 4000;
    this.lastPress = t;
    this.call(ok ? 'goal' : 'offside');
  }

  /** Match minutes gone. */
  get minute() {
    return ((this.leftAt ?? performance.now()) - this.t0) / MINUTE;
  }

  /** Looks at the last moments of movement. Call it about ten times a second. */
  tick() {
    const t = performance.now();
    if (this.leftAt) return;
    this.points = this.points.filter(([at]) => t - at < 2000);
    const size = Math.hypot(innerWidth, innerHeight);
    const dt = Math.max(0.05, (t - (this.ticked ?? t - 100)) / 1000);
    this.ticked = t;
    const v = (this.recent ?? 0) / dt;
    this.recent = 0;
    this.stats.top = Math.max(this.stats.top, v);
    this.speed += (v / size - this.speed) * Math.min(1, dt * 4);

    const still = t - this.active;
    if (still > 3000 && this.idle < 1) this.#wait(1, 'idle1');
    else if (still > 9500 && this.idle < 2) this.#wait(2, 'idle2');
    else if (still > 16000 + (this.idle - 2) * 24000 && this.idle >= 2) this.#wait(this.idle + 1, 'pagegoal');
    if (still > 300 || this.points.length < 3) return;
    if (!this.moved && this.minute > 2) {
      this.moved = true;
      return this.call('first');
    }

    // Shaking: many changes of direction sideways. Circling: the turns add up.
    let turns = 0, angle = 0, way = 0, from = this.points[0][1], prev = null;
    for (let i = 1; i < this.points.length; i++) {
      const [, x0, y0] = this.points[i - 1];
      const [at, x, y] = this.points[i];
      const h = Math.atan2(y - y0, x - x0);
      if (prev !== null) angle += Math.atan2(Math.sin(h - prev), Math.cos(h - prev));
      prev = h;
      const w = Math.sign(x - x0);
      if (w && w !== way) {
        if (way && t - at < 1000 && Math.abs(x0 - from) > 40) turns++;
        way = w;
        from = x0;
      }
    }
    if (turns >= 5) return this.#done('shake');
    if (Math.abs(angle) > Math.PI * 3.6 && turns < 5) return this.#done('circle');
    if (this.speed > 1.8) return this.call('fast');

    const [, x, y] = this.points.at(-1);
    const near = (a, max) => a < 36 || a > max - 36;
    if (near(x, innerWidth) && near(y, innerHeight)) return this.call('corner');
    const [, x0, y0] = this.points.find(([at]) => t - at < 700) ?? this.points.at(-1);
    const [dx, dy] = [(x - x0) / innerWidth, (y - y0) / innerHeight];
    if (Math.abs(dx) > 0.22 && Math.abs(dx) > 1.5 * Math.abs(dy)) this.call(dx < 0 ? 'left' : 'right');
    else if (Math.abs(dy) > 0.28) this.call(dy < 0 ? 'up' : 'down');
  }

  #done(event) {
    this.points = this.points.slice(-1);
    this.call(event);
  }

  #wait(level, event) {
    this.idle = level;
    this.call(event);
  }

  whistle() {
    this.#alive();
    this.stop.abort();
    return this.stats;
  }
}
