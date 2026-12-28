// The board: whose station is on it, what is being placed on it and where the camera looks. The crew walk here.

import { drawable, flagArt, hullArt, stationArt, U } from '../art.js';
import { Camera } from '../camera.js';
import { Crew } from '../crew.js';
import * as E from '../engine.js';
import { piece } from '../modules.js';
import { animate, rectOf, still } from '../motion.js';
import { gainOf, worth } from './advice.js';
import { $, esc, fill, plural, signed } from './dom.js';
import { cur, ui } from './state.js';
import { badge, seatStyle } from './widgets.js';

let crew;
export let camera;
export const mountBoard = () => {
  crew ??= new Crew($('people'));
  camera ??= new Camera($('board'), $('grid'), $('sky'));
};
/** Where a placed piece will be in the window once the camera stands still. */
export function roomRect(p) {
  const box = rectOf($('space'));
  const o = E.orient(p.id, p.r, p.f);
  const [x, y] = camera.share(p.x, p.y);
  const k = camera.scale(box);
  return new DOMRect(box.left + x * box.width, box.top + y * box.height, o.w * k, o.h * k);
}
let onBoard = null; // whose station is drawn
/** For a new game: nothing to fly on from. */
export function resetBoard() {
  onBoard = null;
  camera.to = null;
}
/** Fly on to another station: they lie next to each other in the order of the table. */
function travel(to) {
  const from = onBoard;
  onBoard = to;
  if (from === null || from === to || still()) return false;
  const way = to > from ? 1 : -1;
  for (const old of $('space').querySelectorAll('.leaving')) old.remove();
  const gone = $('board').cloneNode(true);
  for (const el of [gone, ...gone.querySelectorAll('[id]')]) el.removeAttribute('id');
  gone.setAttribute('class', 'leaving');
  gone.setAttribute('aria-hidden', 'true');
  $('board').before(gone);
  const options = { duration: 620, easing: 'cubic-bezier(.65,0,.2,1)', fill: 'both' };
  animate(gone, [{ transform: 'none' }, { transform: `translateX(${-100 * way}%)` }], options);
  setTimeout(() => gone.remove(), options.duration);
  $('board').animate([{ transform: `translateX(${100 * way}%)` }, { transform: 'none' }], { ...options, fill: 'none' });
  animate($('plate'), [{ transform: `translateX(${28 * way}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 360, delay: 260, fill: 'backwards' });
  return true;
}
/** Cells that a set of placed pieces takes up, with some space around it. */
function around(rooms, space) {
  const b = E.bounds(rooms);
  return { x0: b.x0 - space, y0: b.y0 - space, x1: b.x1 + 1 + space, y1: b.y1 + 1 + space };
}
const both = (a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
export function renderBoard() {
  const seat = ui.shown;
  const p = cur.game.players[seat];
  const jump = travel(seat);
  const flying = ui.flight && ui.flight.v === cur.game.v && ui.flight.seat === seat && performance.now() < ui.flight.until - 20;
  const standing = flying ? p.rooms.slice(0, -1) : p.rooms;
  const info = E.readStation(standing);
  const rooms = drawable(standing, info, E.isModule);
  if (rooms[ui.room]) rooms[ui.room].cls = 'chosen';
  fill($('station'), hullArt(standing, info) + stationArt(rooms));
  $('board').setAttribute('aria-label', `${p.name}'s station: ${p.rooms.map((r, i) => (info[i] ? `${piece(r.id).name}, ${plural(info[i].points, 'point')}${info[i].airtight ? ', airtight' : ''}` : piece(r.id).name)).join('; ')}`);
  fill($('plate'), `${badge(seat)} <b>${esc(p.name)}</b>${cur.game.phase === 'build' && cur.game.turn === seat ? '<span class="hint">building</span>' : ''}`);

  // What is being placed, or shown on its best spot.
  let g = ui.placing;
  let flag = '';
  let cls = '';
  if (g) {
    cls = g.bad ? 'bad' : 'good';
    if (!g.bad) flag = signed(gainOf(seat, g).total);
  } else if (ui.peek) {
    const [best] = worth(seat)[ui.peek.slot];
    if (best) { g = best; cls = 'good'; flag = signed(best.gain); }
  }
  let view = around(p.rooms, 3);
  // With room above for the sign.
  const near = ui.placing ? ui.spots : g ? [g] : null;
  if (near) { const b = around(near, 0.6); b.y0 -= Math.max(0.7, (b.y1 - b.y0) * 0.08); view = both(view, b); }
  camera.lane = seat;
  // Another station: see all of it where you left the zoom.
  if (jump) camera.pan = [0, 0];
  camera.aim(view, jump || !camera.to);
  crew.setView(camera.to.x, camera.to.x + camera.to.w);
  crew.setStation(`${seat}`, standing, info);

  $('stage').classList.toggle('placing', !!ui.placing);
  const ghost = $('ghost');
  const was = ghost.dataset.id;
  ghost.setAttribute('class', `ghost ${g ? cls : ''} ${ui.placing ? '' : 'peek'} ${g && was === g.id ? 'glide' : ''}`);
  ghost.setAttribute('style', g ? `transform: translate(${g.x * U}px, ${g.y * U}px); ${seatStyle(seat)}` : '');
  if (g) ghost.dataset.id = g.id; else delete ghost.dataset.id;
  fill(ghost, g ? `<g class="hold">${stationArt([{ ...g, x: 0, y: 0, cls, hatches: g.bad ? undefined : E.readStation([...p.rooms, g]).at(-1).hatches }])}${flag ? flagArt(flag, E.orient(g.id, g.r, g.f).w, camera.to.h / 10) : ''}</g>` : '');
}
// The board changes shape with the window.
new ResizeObserver(() => { if (cur.game && camera && $('space').clientWidth) renderBoard(); }).observe($('space'));
