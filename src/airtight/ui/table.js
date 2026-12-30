// The game on screen: takes each new view, draws it, and does what the buttons say.

import { rivalsIn } from '../data.js';
import * as E from '../engine.js';
import { SHOUTS } from '../flavour.js';
import { still } from '../motion.js';
import { closest } from '../rating.js';
import { play } from '../sound.js';
import { mountBoard, renderBoard, resetBoard } from './board.js';
import { $, esc } from './dom.js';
import { act1, happen, readShelf } from './effects.js';
import { renderLobby, renderNet } from './lobby.js';
import { renderMarket } from './market.js';
import { renderBar, renderEnd, renderInfo, renderSide, renderTop, resetEnd } from './panels.js';
import { cancelPlacing, nextSpot, place, startPlacing, turnGhost } from './placing.js';
import { drawRating } from './rating-view.js';
import { canRate, rating } from './record.js';
import { move, putAway, replaceWithComputer, say, sendRound } from './session.js';
import { cur, here, NO_TAGS, table, trim, ui } from './state.js';
import { absent, canTube, mustI } from './widgets.js';

/** A new view of the game: draw it, and act out what happened. */
export function show(next) {
  const before = cur.game;
  const fresh = !before || next.v !== before.v;
  cur.game = next;
  if (!before || before.phase !== cur.game.phase || before.round !== cur.game.round) Object.assign(ui, { tags: NO_TAGS, placing: null, peek: null });
  if (fresh) ui.peek = null;
  $('setup').hidden = true;
  $('table').hidden = false;
  mountBoard();

  // Several people on this device: hide everything until the right one holds it.
  if (table.host && here().length > 1 && cur.game.phase !== 'end') {
    const next1 = here().find((i) => E.mustAct(table.state, i));
    if (next1 !== undefined && next1 !== cur.viewer) {
      cur.viewer = next1;
      Object.assign(ui, { curtain: next1, placing: null, peek: null, tags: NO_TAGS, held: false });
      cur.game = E.view(table.state, cur.viewer);
    }
  }

  const events = fresh ? cur.game.events : [];
  const has = (type) => events.find((e) => e.type === type);
  const actor = events.find((e) => e.seat !== null)?.seat;
  const mine = E.mustAct(cur.game, cur.viewer);
  if (mine && (!before || !E.mustAct(before, cur.viewer) || before.seat !== cur.viewer)) {
    ui.held = false;
    if (cur.game.phase === 'build') { play('yours'); ui.info = null; }
  }

  if (has('reveal')) ui.held = false;

  // Whose station to look at: the one being worked on, unless you chose another. Let the tags land first.
  if (!before) ui.shown = cur.viewer;
  if (cur.game.phase === 'end') { if (before?.phase !== 'end') ui.shown = cur.game.winners[0]; }
  else if (actor !== undefined) follow(actor);
  else if (cur.game.phase === 'build') follow(cur.game.turn, has('reveal') && !still() ? 1500 : 0);
  else if (has('round')) follow(cur.viewer, before && !still() ? 500 : 0);

  // A module that someone else buys flies from the shelf to their station, and is only there once it lands.
  const built = has('build');
  const landing = built && before && built.seat !== cur.viewer && ui.shown === built.seat && !still() ? 720 : 0;
  ui.flight = landing ? { v: cur.game.v, seat: built.seat, until: performance.now() + landing } : null;
  ui.scene = before && fresh && !still() ? { before, events, landing } : null;
  const { scene } = ui;
  const shelf = scene && readShelf();
  render();
  if (scene) act1(scene, shelf);
  if (!before) $('table').scrollIntoView({ block: 'start' });
  events.forEach((e, i) => setTimeout(() => happen(e), landing + i * 420));

  // Nothing left to decide this turn: end it.
  if (mine && cur.viewer !== null && ui.curtain === null && cur.game.phase === 'build' && cur.game.did.any && !cur.game.did.acts && !canTube()) {
    const v = cur.game.v;
    setTimeout(() => { if (cur.game.v === v && !ui.busy) move({ type: 'end' }); }, 1700);
  }
}
let following;
/** Turns to a station, now or in a moment. */
function follow(seat, delay = 0) {
  clearTimeout(following);
  const go = () => {
    if (ui.placing || ui.held || ui.shown === seat) return;
    Object.assign(ui, { shown: seat, room: null, peek: null });
    return true;
  };
  if (!delay) { go(); return; }
  following = setTimeout(() => { if (cur.game && cur.game.phase !== 'end' && go()) render(); }, delay);
}
export function render() {
  if (!cur.game) return;
  if (ui.placing && !mustI()) ui.placing = null;
  if (ui.peek && !cur.game.market[ui.peek.slot]) ui.peek = null;
  renderTop();
  renderBoard();
  renderInfo();
  renderMarket();
  renderBar();
  renderSide();
  renderEnd();
  renderNet();
}
const DO = {
  uncover() { ui.curtain = null; ui.shown = cur.viewer; cur.game.events = []; show(cur.game); },
  untag() { const k = ui.tags.findLastIndex((x) => x !== null); ui.tags = trim(ui.tags.map((x, i) => (i === k ? null : x))); render(); },
  tag() { const slots = ui.tags; if (!move({ type: 'tag', slots })) ui.tags = slots; },
  rest() { play('coin'); move({ type: 'rest' }); },
  end() { ui.room = null; ui.info = null; move({ type: 'end' }); },
  turn() { turnGhost(1); },
  flip() { turnGhost(0, true); },
  next: nextSpot,
  cancel: cancelPlacing,
  place,
  replace() {
    const gone = absent();
    if (gone !== undefined) replaceWithComputer(gone);
  },
};
$('bar').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.do?.startsWith('p-')) startPlacing(b.dataset.do.slice(2));
  else DO[b.dataset.do]?.();
});
$('players').addEventListener('click', (e) => {
  const seat = e.target.closest('[data-seat]')?.dataset.seat;
  if (seat === undefined) return;
  clearTimeout(following);
  Object.assign(ui, { shown: Number(seat), placing: null, peek: null, room: null });
  // It stays there, unless it is the station where something is going on.
  ui.held = cur.game.phase === 'build' ? ui.shown !== cur.game.turn : ui.shown !== cur.viewer;
  render();
});
$('shouts').innerHTML = SHOUTS.map((s, i) => `<button class="small" data-shout="${i}">${esc(s)}</button>`).join('');
$('shouts').addEventListener('click', (e) => {
  const n = e.target.dataset?.shout;
  if (n === undefined) return;
  say(Number(n));
});
$('again').addEventListener('click', () => {
  $('table').hidden = true;
  $('setup').hidden = false;
  $('resume').hidden = true;
  resetBoard();
  resetEnd();
  putAway();
  if (canRate(table) && table.seats[1].auto) table.seats[1].name = closest(rating.me.rating, rivalsIn(table.mode).filter((r) => !table.seats.some((s, i) => i > 1 && s.name === r.name))).name;
  sendRound();
  renderLobby();
  drawRating();
  $('setup').scrollIntoView({ block: 'start' });
});
