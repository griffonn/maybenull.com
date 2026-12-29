// Placing a module: finding it a spot, and moving it by button, finger or key. Also zooming the board.

import * as E from '../engine.js';
import { piece } from '../modules.js';
import { calm, rectOf } from '../motion.js';
import { play } from '../sound.js';
import { gainOf, worth } from './advice.js';
import { camera, renderBoard } from './board.js';
import { $ } from './dom.js';
import { renderBar, renderInfo } from './panels.js';
import { move } from './session.js';
import { cur, prefs, ui } from './state.js';
import { complain, redraw } from './widgets.js';

const legal = (g) => E.problem(cur.game.players[cur.viewer].rooms, g);
/** Moves a ghost to the closest legal spot within reach, if there is one. */
function snap(g, reach) {
  let best = null;
  for (let dx = -reach; dx <= reach; dx++) for (let dy = -reach; dy <= reach; dy++) {
    const d = Math.hypot(dx, dy);
    if (d <= reach && (!best || d < best.d) && !legal({ ...g, x: g.x + dx, y: g.y + dy })) best = { d, x: g.x + dx, y: g.y + dy };
  }
  return best ? { ...g, x: best.x, y: best.y } : g;
}
function setGhost(g, reach = 0) {
  const to = snap(g, reach);
  // Space has no edge, but the board does: don't lose it out there.
  const o = E.orient(to.id, to.r, to.f);
  // Under a finger, stay on screen. Otherwise the camera can follow.
  const v = drag ? camera.to : camera.fit;
  to.x = Math.max(Math.ceil(v.x), Math.min(Math.floor(v.x + v.w) - o.w, to.x));
  to.y = Math.max(Math.ceil(v.y), Math.min(Math.floor(v.y + v.h) - o.h, to.y));
  to.bad = legal(to);
  ui.placing = to;
  ui.info = null;
  renderBoard();
  if (!drag) followGhost();
  renderInfo();
  renderBar();
}
/** Zoomed in, the module being placed can be off screen: bring it into view. */
function followGhost() {
  const g = ui.placing;
  if (!g || camera.zoom <= 1) return;
  const o = E.orient(g.id, g.r, g.f);
  camera.reveal({ x0: g.x - 0.25, y0: g.y - 0.75, x1: g.x + o.w + 0.25, y1: g.y + o.h + 0.25 }); // with room for its sign
  renderBoard();
}
export function startPlacing(id, slot) {
  const p = cur.game.players[cur.viewer];
  // The one that adds the most points first, unless you want no hints. A tube seldom adds any, so there it is the one that blocks the fewest hatches.
  const blocked = (rooms) => E.readStation(rooms).reduce((a, r) => a + r.blocked, 0);
  const spots = slot === undefined
    ? E.placements(p.rooms, id).map((s) => ({ ...s, gain: gainOf(cur.viewer, s).total, blocked: blocked([...p.rooms, s]) })).sort((a, b) => b.gain - a.gain || a.blocked - b.blocked)
    : prefs.hints === 'none' ? worth(cur.viewer)[slot].toSorted((a, b) => a.blocked - b.blocked || a.y - b.y || a.x - b.x) : worth(cur.viewer)[slot];
  if (!spots.length) { complain(`The ${piece(id).name} doesn't fit anywhere on your station.`); return; }
  Object.assign(ui, { shown: cur.viewer, room: null, peek: null, held: false });
  ui.spots = spots;
  ui.spot = 0;
  const { x, y, r, f } = spots[0];
  play('tick');
  ui.placing = { id, slot, x, y, r, f, bad: null };
  redraw.all();
  followGhost();
  const box = $('stage').getBoundingClientRect();
  if (box.top < $('roster').offsetHeight || box.top > innerHeight * 0.4) $('stage').scrollIntoView({ block: 'start', behavior: calm.matches ? 'auto' : 'smooth' });
}
export function turnGhost(dr, flip) {
  const g = ui.placing;
  const a = E.orient(g.id, g.r, g.f);
  // A flipped piece turns the other way round.
  const to = { ...g, r: (g.r + dr + 4) % 4, f: flip ? 1 - g.f : g.f };
  if (flip) to.r = (4 - g.r) % 4;
  const b = E.orient(to.id, to.r, to.f);
  to.x += Math.round((a.w - b.w) / 2);
  to.y += Math.round((a.h - b.h) / 2);
  play('turn');
  setGhost(to, 2);
}
/** On to the next best spot. */
export function nextSpot() {
  ui.spot = (ui.spot + 1) % ui.spots.length;
  const { x, y, r, f } = ui.spots[ui.spot];
  play('tick');
  setGhost({ ...ui.placing, x, y, r, f });
}
export function cancelPlacing() { ui.placing = null; redraw.all(); }
/** Build where the module is now. */
export function place() {
  const { id, slot, x, y, r, f, bad } = ui.placing;
  if (bad) return;
  const held = ui.placing;
  ui.placing = null;
  if (!move(slot === undefined ? { type: 'tube', id, x, y, r, f } : { type: 'build', slot, x, y, r, f })) { ui.placing = held; redraw.all(); }
}
// Dragging: the module follows the finger, and drops into the closest spot that fits.
const stage = $('stage');
const cellAt = (e) => camera.cell(e, rectOf($('space')));
let drag = null;
let pan = null; // the board itself being dragged
let panned = false;
/** Zoom, from the buttons, the keys or a pinch. */
function zoomBoard(by, at) {
  if (!cur.game || !camera?.to) return;
  if (by) camera.closer(by, at); else camera.reset();
  stage.classList.toggle('zoomed', camera.zoom !== 1);
  renderBoard();
}
$('zoom-in').addEventListener('click', () => zoomBoard(1.35));
$('zoom-out').addEventListener('click', () => zoomBoard(1 / 1.35));
$('zoom-fit').addEventListener('click', () => zoomBoard(0));
// A plain wheel scrolls the page, as anywhere. With Ctrl (which is what a pinch on a trackpad sends) it zooms.
stage.addEventListener('wheel', (e) => {
  if (!e.ctrlKey && !e.metaKey) return;
  e.preventDefault();
  const box = rectOf($('space'));
  zoomBoard(Math.exp(-Math.max(-50, Math.min(50, e.deltaY)) / 200), [(e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height]);
}, { passive: false });
stage.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.zoom') || !cur.game) return;
  const [x, y] = cellAt(e);
  panned = false;
  if (!ui.placing) {
    if (e.button === 0) pan = { id: e.pointerId, x: e.clientX, y: e.clientY };
    return;
  }
  e.preventDefault();
  stage.setPointerCapture(e.pointerId);
  const g = ui.placing;
  const o = E.orient(g.id, g.r, g.f);
  const on = x >= g.x - 0.6 && y >= g.y - 0.6 && x <= g.x + o.w + 0.6 && y <= g.y + o.h + 0.6;
  drag = on ? { dx: x - g.x, dy: y - g.y } : { dx: o.w / 2, dy: o.h / 2 };
  if (!on) setGhost({ ...g, x: Math.round(x - drag.dx), y: Math.round(y - drag.dy) });
});
stage.addEventListener('pointermove', (e) => {
  if (pan?.id === e.pointerId) {
    const [dx, dy] = [e.clientX - pan.x, e.clientY - pan.y];
    if (!panned && Math.hypot(dx, dy) < 6) return;
    if (!panned) stage.setPointerCapture(e.pointerId);
    panned = true;
    const k = camera.scale(rectOf($('space')));
    camera.slide(-dx / k, -dy / k);
    Object.assign(pan, { x: e.clientX, y: e.clientY });
    stage.classList.add('zoomed');
    return;
  }
  if (!drag || !ui.placing) return;
  const [x, y] = cellAt(e);
  const to = { ...ui.placing, x: Math.round(x - drag.dx), y: Math.round(y - drag.dy) };
  if (to.x !== ui.placing.x || to.y !== ui.placing.y) setGhost(to);
});
const drop = () => { const held = drag; drag = null; pan = null; if (held && ui.placing) setGhost(ui.placing, 1.5); };
stage.addEventListener('pointerup', drop);
stage.addEventListener('pointercancel', drop);
stage.addEventListener('click', (e) => {
  if (ui.placing || !cur.game || panned || e.target.closest('.zoom')) return;
  const [x, y] = cellAt(e).map(Math.floor);
  const rooms = cur.game.players[ui.shown].rooms;
  const i = rooms.findIndex((p) => E.orient(p.id, p.r, p.f).cells.some(([cx, cy]) => p.x + cx === x && p.y + cy === y));
  ui.room = i < 0 || i === ui.room ? null : i;
  Object.assign(ui, { info: null, peek: null });
  redraw.all();
});
stage.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const by = { '+': 1.35, '=': 1.35, '-': 1 / 1.35, 0: 0 }[e.key];
  if (by !== undefined) { e.preventDefault(); zoomBoard(by); return; }
  if (!ui.placing) return;
  const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (step) setGhost({ ...ui.placing, x: ui.placing.x + step[0], y: ui.placing.y + step[1] });
  else if (e.key === 'r') turnGhost(1);
  else if (e.key === 'f') turnGhost(0, true);
  else if (e.key === 'n') nextSpot();
  else if (e.key === 'Enter') place();
  else if (e.key === 'Escape') cancelPlacing();
  else return;
  e.preventDefault();
});
