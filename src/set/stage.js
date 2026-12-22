// Life on the home page's map: links on the buildings, and the loose dot of the "?", a
// burning shot that bounces across them once and drops back in. Press the "?" for another.
// The map is a picture; wide.json and narrow.json (written by scripts/set/render.py) say
// where things are in it, in pixels from the middle of its top edge.

import wide from './wide.json';
import narrow from './narrow.json';

const phone = matchMedia('(max-width: 50rem)');
const dark = matchMedia('(prefers-color-scheme: dark)');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

/** An element over the map. box and at are in map pixels; they become percent, as the map can scale. */
function make(tag, className, map, box) {
  const e = document.createElement(tag);
  e.className = className;
  if (box) {
    const [x0, y0, x1, y1] = box;
    put(e, map, x0, y0);
    e.style.width = `${((x1 - x0) / map.width) * 100}%`;
    e.style.height = `${((y1 - y0) / map.height) * 100}%`;
  }
  return e;
}
function put(e, map, x, y) {
  e.style.left = `${(x / map.width) * 100 + 50}%`;
  e.style.top = `${(y / map.height) * 100}%`;
}

/** items: [{row, href, title, building}] from the page's lists. */
export function mountStage(stage, items) {
  const frame = stage.querySelector('.set-frame');
  const off = new AbortController();
  const on = (target, type, fn) => target.addEventListener(type, fn, { signal: off.signal });
  let layer;
  let flight = 0;
  let first = 0;

  function lay() {
    cancelAnimationFrame(flight);
    flight = 0;
    layer?.remove();
    layer = make('div', 'set-layer');
    const map = phone.matches ? narrow : wide;
    const file = `/empire/${phone.matches ? 'narrow' : 'wide'}-${dark.matches ? 'night' : 'day'}`;

    const gone = make('img', 'set-gone', map, map.patch); // the same spot, without the ball
    gone.src = `${file}-gone.webp`;
    const shade = make('span', 'set-shade');
    const r = map.ball.radius;
    const ball = make('img', 'set-ball', map, [0, 0, 2 * r, 2 * r]);
    ball.src = `/empire/ball-${dark.matches ? 'night' : 'day'}.webp`;
    gone.alt = ball.alt = '';
    gone.hidden = shade.hidden = ball.hidden = true;
    layer.append(gone);

    for (const [name, { box, foot }] of Object.entries(map.buildings)) {
      const item = items.find((i) => i.building === name);
      if (!item) continue;
      const a = make('a', 'set-spot', map, box);
      a.href = item.href;
      a.tabIndex = -1; // the list below has the same links for the keyboard
      const label = make('span', 'set-label');
      label.textContent = item.title;
      a.append(label);
      const pick = make('span', 'set-pick'); // the white outline of a selected building
      pick.style.left = `${((foot[0] - box[0]) / (box[2] - box[0])) * 100}%`;
      pick.style.top = `${((foot[1] - box[1]) / (box[3] - box[1])) * 100}%`;
      a.append(pick);
      const hot = (yes) => () => {
        a.toggleAttribute('data-hot', yes);
        item.row.toggleAttribute('data-hot', yes);
      };
      for (const target of [a, item.row]) {
        on(target, 'pointerenter', hot(true));
        on(target, 'pointerleave', hot(false));
      }
      on(item.row, 'focusin', hot(true));
      on(item.row, 'focusout', hot(false));
      layer.append(a);
    }

    const ask = make('button', 'set-ask', map, map.ask);
    ask.type = 'button';
    ask.tabIndex = -1;
    ask.addEventListener('click', () => play(map, { gone, shade, ball }));
    layer.append(shade, ball, ask);
    frame.append(layer);
    keepLabelsIn();
    return () => play(map, { gone, shade, ball });
  }

  /** Labels are centered on their building, but never leave the window. */
  function keepLabelsIn() {
    for (const label of layer.querySelectorAll('.set-label')) {
      label.style.setProperty('--nudge', '0px');
      const r = label.getBoundingClientRect();
      const w = document.documentElement.clientWidth;
      const nudge = Math.max(0, 12 - r.left) - Math.max(0, r.right - (w - 12));
      label.style.setProperty('--nudge', `${nudge}px`);
    }
  }

  async function play(map, { gone, shade, ball }) {
    if (flight || calm.matches) return;
    flight = -1;
    const mine = layer;
    try {
      await Promise.all([gone.decode(), ball.decode()]);
    } catch {
      flight = 0;
      return;
    }
    if (mine !== layer) return;

    const { home, radius, exit } = map.ball;
    const stops = Object.values(map.buildings).map((b) => b.top).sort((a, b) => b[0] - a[0]);
    const hops = [...stops, exit].map((to, i, all) => {
      const from = i ? all[i - 1] : home;
      return { from, to, time: 0.42 + 0.0005 * Math.abs(to[0] - from[0]) };
    });
    put(ball, map, ...home);
    gone.hidden = ball.hidden = shade.hidden = false;
    const start = performance.now();

    const step = (now) => {
      let t = (now - start) / 1000;
      for (const h of hops) {
        if (t >= h.time) {
          t -= h.time;
          continue;
        }
        const k = Math.max(0, t / h.time);
        // A parabola through both ends that clears the higher one (y runs down).
        const top = Math.min(h.from[1], h.to[1]) - 70;
        const a = Math.sqrt(h.from[1] - top);
        const peak = a / (a + Math.sqrt(h.to[1] - top));
        const f = k < peak ? 1 - k / peak : (k - peak) / (1 - peak);
        const y = top + f * f * ((k < peak ? h.from[1] : h.to[1]) - top);
        put(ball, map, h.from[0] + (h.to[0] - h.from[0]) * k, y);
        // Its shadow, on whichever building is closer.
        const spot = k < peak ? h.from : h.to;
        const close = h.to === exit && k > peak ? 0 : f ** 4;
        put(shade, map, spot[0] + 5, spot[1] + radius);
        shade.style.opacity = close * 0.7;
        flight = requestAnimationFrame(step);
        return;
      }
      shade.hidden = true;
      // Away for a moment (the value is null), then back from above, with one small bounce.
      t -= 0.4;
      const fall = 0.42;
      const bounce = 0.26;
      if (t < 0) ball.hidden = true;
      else if (t < fall + bounce) {
        ball.hidden = false;
        const b = (t - fall) / bounce;
        put(ball, map, home[0], t < fall ? home[1] - (1 - (t / fall) ** 2) * (home[1] + 30) : home[1] - 4 * b * (1 - b) * 14);
      } else {
        gone.hidden = ball.hidden = true;
        flight = 0;
        return;
      }
      flight = requestAnimationFrame(step);
    };
    flight = requestAnimationFrame(step);
  }

  const go = lay();
  on(phone, 'change', lay);
  on(dark, 'change', lay);
  on(window, 'resize', keepLabelsIn);
  const view = frame.querySelector('.set-view');
  const ready = () => (first = setTimeout(go, 900));
  if (view.complete && view.naturalWidth) ready();
  else view.addEventListener('load', ready, { once: true, signal: off.signal });

  return function unmount() {
    clearTimeout(first);
    cancelAnimationFrame(flight);
    off.abort();
    layer.remove();
    layer = null;
    for (const i of items) i.row.removeAttribute('data-hot');
  };
}
