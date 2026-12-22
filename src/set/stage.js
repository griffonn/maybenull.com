// The home page's set: "maybe?null" as ten standing letters on a terrace, and a
// landmark for each post on the plaza in front. The dot of the "?" is a loose
// ball. It hops across the landmarks once and drops back in; press the "?" to
// send it off again. Frames are drawn only while something moves.

import * as THREE from 'three';
import data from './glyphs.json';
import { addLight, aim, boundsFrom, disposeScene, makeMaterials, makeRenderer, shadows } from './materials.js';
import { buildLandmark } from './landmarks.js';

const U = 1 / 500; // font units to scene units
const STEP = data.advance * U;
const DEPTH = 0.62;
const YAW = 0.27;
const PITCH = 0.46;
const BALL = 0.21;

const calm = matchMedia('(prefers-reduced-motion: reduce)');

function letter(ch, face, side) {
  const trace = (path, c) => {
    for (const [op, ...v] of c) {
      const p = v.map((n) => n * U);
      if (op === 'M') path.moveTo(...p);
      else if (op === 'L') path.lineTo(...p);
      else if (op === 'Q') path.quadraticCurveTo(...p);
      else path.bezierCurveTo(...p);
    }
    return path;
  };
  const [outer, ...holes] = data.glyphs[ch];
  const shape = trace(new THREE.Shape(), outer);
  shape.holes = holes.map((h) => trace(new THREE.Path(), h));
  const g = new THREE.ExtrudeGeometry(shape, { depth: DEPTH, bevelEnabled: false, curveSegments: 10 });
  return new THREE.Mesh(g, [face, side]);
}

/** Everything that stands still. Returns the pieces the animation needs. */
function build(items, narrow) {
  const scene = new THREE.Scene();
  const m = makeMaterials();
  const boxes = [];
  const add = (o) => {
    scene.add(shadows(o));
    boxes.push(new THREE.Box3().setFromObject(o));
    return o;
  };
  const block = (w, h, d, mats, x, y, z) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats);
    b.position.set(x, y + h / 2, z);
    return add(b);
  };
  // Siena stripes: a terrace is a stack of thin courses.
  const terrace = (w, d, x, z, courses, a, b, top) => {
    const h = 0.2;
    for (let i = 0; i < courses; i++) {
      const mat = i % 2 ? b : a;
      block(w, h, d, i === courses - 1 ? [mat, mat, top, mat, mat, mat] : mat, x, i * h, z);
    }
    return courses * h;
  };

  // Rows of letters: one on a wide screen, two on a phone.
  const rows = narrow
    ? [{ text: 'maybe?', z: -1.9, courses: 18 }, { text: 'null', z: 0, courses: 9 }]
    : [{ text: 'maybe?null', z: 0, courses: 8 }];
  const W = (narrow ? 6 : 10) * STEP + 1;
  let home;
  let asker;
  for (const row of rows) {
    const y = terrace(W, 1.7, 0, row.z - 0.62, row.courses, m.pink, m.white, m.pink);
    const x0 = (-row.text.length * STEP) / 2 + (narrow && row.text === 'null' ? (W - 1 - 4 * STEP) / 2 : 0);
    [...row.text].forEach((ch, i) => {
      const ask = ch === '?';
      const l = letter(ch, ask ? m.ember : m.blue, ask ? m.ember : m.mint);
      // The y's tail hangs over the edge of the terrace, so letters stand at the front.
      l.position.set(x0 + i * STEP, y + 0.02, row.z + 0.26 - DEPTH);
      add(l);
      if (ask) {
        asker = l;
        home = new THREE.Vector3(l.position.x + ((data.dot[0] + data.dot[2]) / 2) * U, y + BALL, row.z - 0.05);
      }
    });
  }

  // The plaza, with the landmarks on it.
  const perRow = narrow ? 3 : Math.max(items.length, 4);
  const lines = Math.ceil(items.length / perRow);
  const floor = 0.3;
  const pitch = W / perRow;
  const depth = lines * 2.3 + 0.5;
  const z0 = 0.23;
  const tiles = m.checker('white', 'yellow', Math.round(W / 0.62), Math.round(depth / 0.62));
  block(W, floor, depth, [m.mint, m.mint, tiles, m.mint, m.mint, m.mint], 0, 0, z0 + depth / 2);
  const size = Math.min(1, pitch / 2.35) * (narrow ? 0.84 : 1);
  const landmarks = items.map((item, i) => {
    const line = Math.floor(i / perRow);
    const inLine = Math.min(perRow, items.length - line * perRow);
    const g = buildLandmark(item.landmark, m);
    g.scale.setScalar(size);
    g.position.set(((i % perRow) - (inLine - 1) / 2) * pitch, floor, z0 + 0.35 + 1.15 * (line + 0.55) * 2 - 0.1);
    g.userData.item = i;
    g.userData.y = floor;
    add(g);
    return g;
  });

  const ball = shadows(new THREE.Mesh(new THREE.SphereGeometry(BALL, 40, 28), m.ember));
  ball.position.copy(home);
  scene.add(ball);

  addLight(scene, narrow ? 9 : 11);
  return { scene, boxes, landmarks, ball, home, asker, W };
}

/** The ball's trip: [seconds, from, to, height of the hop, landmark it lands on]. */
function trip(set) {
  const { home, landmarks, W } = set;
  const hops = [];
  let at = home.clone();
  const go = (to, lift, hit = null) => {
    hops.push({ time: 0.36 + 0.05 * at.distanceTo(to), from: at.clone(), to: to.clone(), lift, hit });
    at = to.clone();
  };
  const stops = landmarks.map((g) => ({
    g,
    p: new THREE.Vector3(...g.userData.top).multiplyScalar(g.scale.x).add(g.position).add(new THREE.Vector3(0, BALL, 0)),
  }));
  // Right to left, at most five, then off the edge of the set.
  stops.sort((a, b) => b.p.x - a.p.x);
  for (const s of stops.slice(0, 5)) go(s.p, 0.9, s.g);
  go(new THREE.Vector3(-W / 2 - 0.7, BALL, at.z), 0.7);
  return hops;
}

export function mountStage(el, items) {
  const canvas = el.querySelector('canvas');
  const label = el.querySelector('.set-label');
  const renderer = makeRenderer(canvas); // throws without WebGL
  const camera = new THREE.OrthographicCamera();
  const ray = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  const lean = { x: 0, y: 0, tx: 0, ty: 0 };
  const off = new AbortController();
  const on = (target, type, fn) => target.addEventListener(type, fn, { signal: off.signal, passive: true });
  let set;
  let narrow;
  let hot = -1;
  let hops = null;
  let clock = 0;
  let frame = 0;
  let last = 0;
  let seen = true;

  function rebuild() {
    if (set) disposeScene(set.scene);
    narrow = el.clientWidth < 640;
    set = build(items, narrow);
    set.bump = set.landmarks.map(() => ({ t: 1, amp: 0 }));
    hops = null;
    fit();
  }

  function fit() {
    const w = el.clientWidth;
    const h = el.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    // Frame the whole set, whatever the shape of the window.
    const target = new THREE.Vector3(0, 1, 1);
    aim(camera, target, YAW, PITCH);
    const b = boundsFrom(camera, set.boxes);
    const pad = narrow ? 1.04 : 1.1;
    const scale = Math.max(((b.r - b.l) * pad) / Math.min(w, 1240), ((b.t - b.b) * 1.1) / h);
    const cx = (b.l + b.r) / 2;
    const cy = (b.t + b.b) / 2;
    Object.assign(camera, {
      left: cx - (w * scale) / 2,
      right: cx + (w * scale) / 2,
      top: cy + (h * scale) / 2,
      bottom: cy - (h * scale) / 2,
      near: 0.1,
      far: 120,
    });
    camera.updateProjectionMatrix();
    wake();
  }

  function moveBall(dt) {
    const b = set.ball;
    clock += dt;
    let t = clock;
    for (const hop of hops) {
      if (t < hop.time) {
        const k = t / hop.time;
        b.position.lerpVectors(hop.from, hop.to, k);
        // A parabola through both ends that clears the higher one.
        const top = Math.max(hop.from.y, hop.to.y) + hop.lift;
        const a = Math.sqrt(top - hop.from.y);
        const z = Math.sqrt(top - hop.to.y);
        const peak = a / (a + z);
        const fall = k < peak ? (1 - k / peak) ** 2 * (top - hop.from.y) : ((k - peak) / (1 - peak)) ** 2 * (top - hop.to.y);
        b.position.y = top - fall;
        return;
      }
      t -= hop.time;
      if (!hop.done) {
        hop.done = true;
        if (hop.hit) set.bump[hop.hit.userData.item] = { t: 0, amp: -0.12 };
      }
    }
    // Gone for a moment (the value is null), then back from above.
    const gone = 0.45;
    if (t < gone) {
      b.visible = false;
      return;
    }
    b.visible = true;
    const d = (t - gone) / 0.5;
    b.position.copy(set.home);
    if (d < 1) b.position.z += 0.75; // falls in front of the hook, then rolls under it
    if (d < 1) b.position.y += 5 * (1 - d * d);
    else if (d < 1.6) b.position.z += 0.75 * (1 - (d - 1) / 0.6) ** 2;
    else hops = null;
  }

  function tick(now) {
    frame = 0;
    const dt = Math.min((now - last) / 1000 || 0, 0.05);
    last = now;
    let busy = false;
    if (hops) {
      moveBall(dt);
      busy = true;
    }
    set.landmarks.forEach((g, i) => {
      const b = set.bump[i];
      if (b.t >= 1) return;
      b.t = Math.min(1, b.t + dt / 0.55);
      const s = b.amp * Math.sin(b.t * Math.PI * 3) * (1 - b.t) ** 2;
      g.scale.y = g.scale.x * (1 + s);
      busy = true;
    });
    const ease = 1 - Math.exp(-dt * 7);
    lean.x += (lean.tx - lean.x) * ease;
    lean.y += (lean.ty - lean.y) * ease;
    if (Math.abs(lean.tx - lean.x) + Math.abs(lean.ty - lean.y) > 0.002) busy = true;
    aim(camera, new THREE.Vector3(0, 1, 1), YAW + lean.x * 0.1, PITCH - lean.y * 0.05);
    placeLabel();
    renderer.render(set.scene, camera);
    if (busy) wake();
  }

  function wake() {
    if (!frame && seen) {
      frame = requestAnimationFrame(tick);
    }
  }

  function play() {
    if (hops || calm.matches) return;
    hops = trip(set);
    clock = 0;
    last = performance.now();
    wake();
  }

  function placeLabel() {
    if (hot < 0) return;
    const g = set.landmarks[hot];
    const v = new THREE.Vector3(...g.userData.top).setX(0).multiplyScalar(g.scale.x).add(g.position).project(camera);
    const half = label.offsetWidth / 2 + 12;
    const x = ((v.x + 1) / 2) * el.clientWidth;
    label.style.left = `${Math.max(half, Math.min(el.clientWidth - half, x))}px`;
    label.style.top = `${((1 - v.y) / 2) * el.clientHeight - 14}px`;
  }

  function heat(i) {
    if (i === hot) return;
    hot = i;
    label.hidden = i < 0;
    items.forEach((it, k) => it.row?.toggleAttribute('data-hot', k === i));
    if (i >= 0) {
      label.textContent = items[i].title;
      if (!calm.matches) set.bump[i] = { t: 0, amp: 0.1 };
      last = performance.now();
    }
    wake();
  }

  /** What's under the pointer: a landmark's index, 'ask' for the "?" or its ball, or null. */
  function pick(e) {
    const r = canvas.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    ray.setFromCamera(mouse, camera);
    if (ray.intersectObjects([set.asker, set.ball]).length) return 'ask';
    const hit = ray.intersectObjects(set.landmarks)[0];
    if (!hit) return null;
    let o = hit.object;
    while (o.userData.item === undefined) o = o.parent;
    return o.userData.item;
  }

  on(canvas, 'pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const p = pick(e);
    canvas.style.cursor = p === null ? '' : 'pointer';
    heat(typeof p === 'number' ? p : -1);
    if (calm.matches) return;
    lean.tx = (e.clientX / innerWidth) * 2 - 1;
    lean.ty = (e.clientY / innerHeight) * 2 - 1;
    if (!frame) last = performance.now();
    wake();
  });
  on(canvas, 'pointerleave', () => {
    lean.tx = lean.ty = 0;
    heat(-1);
    wake();
  });
  on(canvas, 'click', (e) => {
    const p = pick(e);
    if (p === 'ask') play();
    else if (p !== null) location.href = items[p].href;
  });
  items.forEach((it, i) => {
    if (!it.row) return;
    on(it.row, 'pointerenter', () => heat(i));
    on(it.row, 'pointerleave', () => heat(-1));
    on(it.row, 'focusin', () => heat(i));
    on(it.row, 'focusout', () => heat(-1));
  });

  const sizes = new ResizeObserver(() => {
    if (!el.clientWidth) return;
    if (el.clientWidth < 640 !== narrow) rebuild();
    else fit();
  });
  const view = new IntersectionObserver(([e]) => {
    seen = e.isIntersecting;
    last = performance.now();
    wake();
  });

  rebuild();
  sizes.observe(el);
  view.observe(el);
  el.dataset.live = '';
  const first = setTimeout(play, 1100);

  return function unmount() {
    clearTimeout(first);
    cancelAnimationFrame(frame);
    seen = false;
    off.abort();
    sizes.disconnect();
    view.disconnect();
    heat(-1);
    cancelAnimationFrame(frame);
    disposeScene(set.scene);
    renderer.dispose();
    renderer.forceContextLoss();
    // A canvas can't get a second context once its first is lost.
    canvas.replaceWith(canvas.cloneNode());
    delete el.dataset.live;
  };
}
