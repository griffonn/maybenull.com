// How things move on the table: tags fly, coins jump, numbers count and cards make room. Nothing here knows the rules.
//
// Everything that leaves its place is a copy in one layer over the page, so no box clips it and nothing has to wait for it.
// The page itself always shows the real state already, at most a moment early or late: a movement that is cut short leaves
// nothing behind.

export const calm = matchMedia('(prefers-reduced-motion: reduce)');
/** No movement: the reader asked for none, or isn't looking. */
export const still = () => calm.matches || document.hidden;

const OUT = 'cubic-bezier(.2,.7,.3,1)';
const SPRING = 'cubic-bezier(.3,1.5,.5,1)';
let layer;
function air() {
  if (!layer) {
    layer = document.createElement('div');
    layer.className = 'air';
    layer.setAttribute('aria-hidden', 'true');
    document.body.append(layer);
  }
  return layer;
}
const mid = (r) => [r.left + r.width / 2, r.top + r.height / 2];
export const rectOf = (el) => el?.getBoundingClientRect();
/** Whether `el` can be seen inside a box that scrolls. */
export function within(el, box) {
  const [a, b] = [rectOf(el), rectOf(box)];
  return a.right > b.left + 8 && a.left < b.right - 8;
}

export function animate(el, frames, options) {
  if (!el || still()) return null;
  return el.animate(frames, { easing: OUT, ...options });
}

/** A copy of an element, in the air exactly above it (or above `rect`). */
export function lift(el, rect = rectOf(el)) {
  const copy = el.cloneNode(true);
  for (const n of [copy, ...copy.querySelectorAll('[id],[data-key]')]) { n.removeAttribute('id'); n.removeAttribute('data-key'); }
  copy.tabIndex = -1;
  Object.assign(copy.style, { position: 'fixed', left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`, margin: 0, visibility: 'visible', transition: 'none' });
  air().append(copy);
  return copy;
}
/** Animates a copy and throws it away. The clock decides, not the animation: that one stands still in a hidden tab. */
function fling(copy, frames, options, then) {
  const { duration, delay = 0 } = options;
  copy.animate(frames, { easing: OUT, fill: 'both', ...options });
  setTimeout(() => { copy.remove(); then?.(); }, delay + duration);
}

/** `el` is already in its place: show it coming from `from`, and swing when it lands. */
export function flyIn(el, from, { delay = 0, ms = 520, land } = {}) {
  if (!el || !from || still()) { land?.(); return; }
  const to = rectOf(el);
  const copy = lift(el, to);
  const [[ax, ay], [bx, by]] = [mid(from), mid(to)];
  const [dx, dy] = [ax - bx, ay - by];
  el.style.visibility = 'hidden';
  fling(copy, [
    { transform: `translate(${dx}px, ${dy}px) scale(.7)`, opacity: 0 },
    { transform: `translate(${dx}px, ${dy}px) scale(1.2)`, opacity: 1, offset: 0.15 },
    { transform: `translate(${dx * 0.3}px, ${dy * 0.3 - 36}px) scale(1.5) rotate(${dx > 0 ? 12 : -12}deg)`, opacity: 1, offset: 0.65 },
    { transform: 'none', opacity: 1 },
  ], { duration: ms, delay }, () => {
    el.style.visibility = '';
    animate(el, [{ transform: 'rotate(-22deg) scale(1.15)' }, { transform: 'rotate(14deg)' }, { transform: 'rotate(-8deg)' }, { transform: 'rotate(4deg)' }, { transform: 'none' }], { duration: 620, easing: 'ease-out' });
    land?.();
  });
}

/** A copy of `el` (which was at `rect`) flies to another element and is gone. */
export function flyTo(el, rect, target, { delay = 0, ms = 560, land } = {}) {
  if (!el || !target || !rect || still()) { land?.(); return; }
  const copy = lift(el, rect);
  const [[ax, ay], [bx, by]] = [mid(rect), mid(rectOf(target))];
  const [dx, dy] = [bx - ax, by - ay];
  fling(copy, [
    { transform: 'none', opacity: 1 },
    { transform: `translate(${dx * 0.2}px, ${dy * 0.2 - 30}px) scale(1.5) rotate(-10deg)`, opacity: 1, offset: 0.35 },
    { transform: `translate(${dx}px, ${dy}px) scale(.6)`, opacity: 0.6 },
  ], { duration: ms, delay }, () => { pop(target); land?.(); });
}

/** What falls off the table: `el` as it was at `rect` tips over and drops. */
export function fall(el, rect, { delay = 0, ms = 620, turn = 14 } = {}) {
  if (!el || !rect || still()) return null;
  const copy = lift(el, rect);
  fling(copy, [
    { transform: 'none', opacity: 1 },
    { transform: `translateY(-6px) rotate(${-turn / 4}deg)`, opacity: 1, offset: 0.2 },
    { transform: `translateY(${60 + rect.height * 0.5}px) rotate(${turn}deg)`, opacity: 0 },
  ], { duration: ms, delay, easing: 'cubic-bezier(.5,0,.9,.6)' });
  return copy;
}

export const pop = (el, delay = 0) => animate(el, [{ transform: 'none' }, { transform: 'scale(1.18)', offset: 0.35 }, { transform: 'none' }], { duration: 320, delay });

/** Coins jump from one place to another, one after the other. */
export function coins(from, target, n, { delay = 0, land } = {}) {
  if (!from || !target || still()) { land?.(); return; }
  const [[ax, ay], [bx, by]] = [mid(from), mid(rectOf(target))];
  const many = Math.min(n, 6);
  for (let i = 0; i < many; i++) {
    const c = document.createElement('span');
    c.className = 'coin';
    Object.assign(c.style, { position: 'fixed', left: `${ax - 11}px`, top: `${ay - 11}px` });
    air().append(c);
    const side = (i - (many - 1) / 2) * 16;
    fling(c, [
      { transform: 'scale(.3)', opacity: 0 },
      { transform: `translate(${side}px, -34px) scale(1.1)`, opacity: 1, offset: 0.35 },
      { transform: `translate(${bx - ax}px, ${by - ay}px) scale(.6)`, opacity: 0.8 },
    ], { duration: 640, delay: delay + i * 55 }, i === many - 1 ? () => { pop(target); land?.(); } : undefined);
  }
}

/** A word that rises from a place, or sinks, and fades: "+4", "−1". */
export function rise(text, rect, { delay = 0, cls = '', down = false, ms = 1300 } = {}) {
  if (!rect || still()) return;
  const el = document.createElement('span');
  el.className = `rise ${cls}`;
  el.textContent = text;
  const [x, y] = mid(rect);
  Object.assign(el.style, { left: `${x}px`, top: `${y}px` });
  air().append(el);
  const far = down ? 26 : -34;
  fling(el, [
    { transform: 'translate(-50%,-50%) scale(.5)', opacity: 0 },
    { transform: `translate(-50%, calc(-50% + ${far * 0.4}px)) scale(1.15)`, opacity: 1, offset: 0.2 },
    { transform: `translate(-50%, calc(-50% + ${far * 0.7}px))`, opacity: 1, offset: 0.7 },
    { transform: `translate(-50%, calc(-50% + ${far}px))`, opacity: 0 },
  ], { duration: ms, delay });
}

const rolls = new WeakMap();
/** Counts the number in `el` from one value to another. `show` turns it into text. */
export function roll(el, from, to, { delay = 0, ms = 420, show = String } = {}) {
  if (!el) return;
  clearTimeout(rolls.get(el));
  if (from === to || still()) { el.textContent = show(to); return; }
  el.textContent = show(from);
  const steps = Math.min(Math.abs(to - from), 12);
  let k = 0;
  const next = () => {
    k++;
    el.textContent = show(Math.round(from + ((to - from) * k) / steps));
    if (k < steps) rolls.set(el, setTimeout(next, ms / steps));
  };
  rolls.set(el, setTimeout(next, delay + ms / steps));
}

/** Things in a row moved from where they were (`before`: element → left edge) to where they are: slide them there. */
export function slide(before, { delay = 0, ms = 420 } = {}) {
  for (const [el, left] of before) {
    const dx = left - el.offsetLeft;
    if (dx) animate(el, [{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: ms, delay, fill: 'backwards' });
  }
}
export const deal = (el, delay) => animate(el, [{ transform: 'translateX(70px) rotate(4deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 460, delay, easing: SPRING, fill: 'backwards' });
