// Acting out what happened: tags and modules that fly, numbers that count, banners, banter and confetti.

import { outlineOf, stationArt, U } from '../art.js';
import { CONTRACTS, RIVALS, TYPE_IDS } from '../data.js';
import * as E from '../engine.js';
import { SHOUTS } from '../flavour.js';
import { piece } from '../modules.js';
import { animate, coins, flyTo, lift, pop, rectOf, rise, roll, still, within } from '../motion.js';
import { play } from '../sound.js';
import { camera, renderBoard, roomRect } from './board.js';
import { $, esc, pick, plural } from './dom.js';
import { cards } from './market.js';
import { renderInfo } from './panels.js';
import { cur, ui } from './state.js';
import { chip } from './widgets.js';

export function heard(seat, n) { if (cur.game && SHOUTS[n]) { banter(cur.game.players[seat].name, SHOUTS[n]); play('tick'); } }
let quietUntil = 0;
/** Where every card, picture and tag is before the next render moves them. */
export function readShelf() {
  const out = new Map();
  for (const [id, c] of cards) {
    if (within(c.li, $('market'))) out.set(id, { card: c.button.cloneNode(true), rect: rectOf(c.button), pic: rectOf(c.pic), pins: [...c.pins.children].map((el) => ({ seat: Number(el.dataset.by), el: el.cloneNode(true), rect: rectOf(el) })) });
  }
  return out;
}
/** Points without coins, as they are in a view. */
const pointsOf = (g, seat) => { const s = E.score(g, seat); return s.total - s.coins; };
export function act1({ before, events, landing }, shelf) {
  // Every number at the top counts to its new value. What someone is paid counts when it arrives.
  const built = events.find((e) => e.type === 'build');
  const wait = cur.game.players.map((_, i) => (built?.paid.some((p) => p.to === i) ? 700 : events.some((e) => e.type === 'rest' && e.seat === i) ? 760 : 0));
  cur.game.players.forEach((p, i) => {
    const old = before.players[i];
    if (!old) return;
    const [a, b] = [E.score(before, i).total, (cur.game.phase === 'end' ? cur.game.final[i] : E.score(cur.game, i)).total];
    roll(chip(i, '.pts'), a, b, { delay: landing + wait[i] });
    if (a !== b) pop(chip(i, '.pts'), landing + wait[i]);
    roll(chip(i, '.purse b'), old.coins, p.coins, { delay: wait[i] });
    const got = p.coins - old.coins;
    if (got) rise(got > 0 ? `+${got}` : `−${-got}`, rectOf(chip(i, '.purse')), { delay: wait[i], cls: got > 0 ? 'gold' : '', down: got < 0 });
  });

  if (built && E.isModule(built.id)) {
    const was = shelf.get(built.id);
    if (was) {
      for (const pin of was.pins) if (built.paid.some((p) => p.to === pin.seat)) flyTo(pin.el, pin.rect, chip(pin.seat, '.purse'), { delay: 80, ms: 640 });
      if (landing) {
        haul(was.pic, built.id);
        was.card.querySelector('.plan-pic').style.visibility = 'hidden';
      }
      was.card.querySelector('.pins').style.visibility = 'hidden';
      const copy = lift(was.card, was.rect);
      animate(copy, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.92)' }], { duration: 260, fill: 'both' });
      setTimeout(() => copy.remove(), 260);
    }
  }
  if (built) {
    const more = pointsOf(cur.game, built.seat) - pointsOf(before, built.seat);
    setTimeout(() => { if (ui.shown === built.seat) { land(); if (more) rise(`${more > 0 ? '+' : '−'}${Math.abs(more)}`, roomRect(cur.game.players[built.seat].rooms.at(-1)), { cls: 'score', ms: 1700 }); } }, landing);
  }
  const rest = events.find((e) => e.type === 'rest');
  if (rest) coins(ui.shown === rest.seat ? rectOf($('stage')) : rectOf(chip(rest.seat)), chip(rest.seat, '.purse'), E.REST);
}
/** A module on its way from the shelf to the newest place on the station on show. */
function haul(from, id) {
  const p = cur.game.players[ui.shown].rooms.at(-1);
  const to = roomRect(p);
  const o = E.orient(id, p.r, p.f);
  const pad = 9;
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  el.setAttribute('viewBox', `${-pad} ${-pad} ${o.w * U + 2 * pad} ${o.h * U + 2 * pad}`);
  el.innerHTML = stationArt([{ id, x: 0, y: 0, r: p.r, f: p.f }]);
  const k = to.width / (o.w * U);
  const copy = lift(el, new DOMRect(to.left - pad * k, to.top - pad * k, to.width + 2 * pad * k, to.height + 2 * pad * k));
  copy.classList.add('haul');
  const [dx, dy] = [from.left + from.width / 2 - to.left - to.width / 2, from.top + from.height / 2 - to.top - to.height / 2];
  const small = Math.min(1, from.width / (to.width + 2 * pad * k), from.height / (to.height + 2 * pad * k));
  animate(copy, [
    { transform: `translate(${dx}px, ${dy}px) scale(${small})`, easing: 'cubic-bezier(.3,0,.3,1)' },
    { transform: 'translate(0, -14px) scale(1.12)', offset: 0.78, easing: 'cubic-bezier(.6,0,.9,.4)' },
    { transform: 'none' },
  ], { duration: 720, fill: 'both' });
  setTimeout(() => copy.remove(), 740);
}
/** The module is there: draw it, and let the station feel it. */
function land() {
  ui.flight = null;
  renderBoard();
  const g = $('station');
  g.classList.remove('thud');
  void g.getBoundingClientRect();
  g.classList.add('thud');
}
/** Light runs around a module that has become airtight. */
function shine(room) {
  const p = cur.game.players[ui.shown].rooms[room];
  if (!p || still()) return;
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  el.setAttribute('class', 'pulse');
  el.setAttribute('d', outlineOf(p));
  $('pulses').append(el);
  setTimeout(() => el.remove(), 1200);
}
export function happen(e) {
  if (!cur.game) return;
  const who = e.seat === null ? null : cur.game.players[e.seat];
  const rival = who?.bot && RIVALS.find((r) => r.name === who.name);
  if (e.type === 'round' && cur.game.round > 1) banner(`Round ${cur.game.round}${cur.game.round === cur.game.rounds ? ', the last' : ''}`, 'big');
  if (e.type === 'reveal') { play('coin'); banner('Price tags up!', 'big'); }
  if (e.type === 'build') {
    play('build');
    if (e.seat === cur.viewer) { ui.info = { text: piece(e.id).line, kind: 'line' }; renderInfo(); }
    const toMe = e.paid.find((p) => p.to === cur.viewer);
    if (toMe) { setTimeout(() => play('coin'), 300); banner(`${who.name} pays you ${plural(toMe.n, 'coin')}`); }
    if (rival) banter(who.name, pick(e.cost > 7 ? rival.pay : rival.build));
  }
  if (e.type === 'rest' && rival) banter(who.name, pick(rival.rest));
  if (e.type === 'seal') {
    play(e.kind);
    if (ui.shown === e.seat) { burst(e.room, e.kind); shine(e.room); }
    if (e.got) banner(`${piece(e.id).name} airtight: ${e.got}`);
    if (rival && Math.random() < 0.5) banter(who.name, pick(rival.seal));
  }
  if (e.type === 'contract') { play('prize'); banner(`${e.seat === cur.viewer ? 'You win' : `${who.name} wins`} “${CONTRACTS[e.id].name}”: ${plural(e.n, 'point')}`); if (ui.shown === e.seat) burst(0, 'hub'); }
  if (e.type === 'end') { play('win'); for (let i = 0; i < 6; i++) setTimeout(() => { if (cur.game) burst(Math.floor(Math.random() * cur.game.players[ui.shown].rooms.length), pick(TYPE_IDS)); }, i * 260); }
}
function banner(text, cls = '') {
  const el = document.createElement('div');
  el.className = `banner ${cls}`;
  el.textContent = text;
  $('banners').append(el);
  while ($('banners').children.length > 3) $('banners').firstChild.remove();
  setTimeout(() => el.remove(), 2600);
}
function banter(name, text) {
  if (Date.now() < quietUntil) return;
  quietUntil = Date.now() + 900;
  const el = $('banter');
  const again = el.cloneNode(); // a new element, so the pop starts over
  again.innerHTML = `<span><b>${esc(name)}:</b> ${esc(text)}</span>`;
  el.replaceWith(again);
}
/** Confetti that suits the module. */
function burst(room, type) {
  if (still()) return;
  const p = cur.game.players[ui.shown].rooms[room];
  if (!p) return;
  const o = E.orient(p.id, p.r, p.f);
  const [x, y] = camera.share(p.x + o.w / 2, p.y + o.h / 2);
  const bits = { quarters: 'z', garden: '✿', tank: '●', engine: '✱', reactor: '▲', tube: '·', hub: '★' }[type];
  for (let i = 0; i < (type === 'tube' ? 5 : 16); i++) {
    const el = document.createElement('span');
    el.className = `bit ${type}`;
    el.textContent = bits;
    el.style.left = `${x * 100}%`;
    el.style.top = `${y * 100}%`;
    $('stage').append(el);
    const a = Math.random() * Math.PI * 2;
    const d = 30 + Math.random() * 80;
    el.animate([
      { transform: 'translate(-50%,-50%) scale(.4)', opacity: 1 },
      { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d - 30}px) scale(1.2) rotate(${Math.random() * 180 - 90}deg)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${Math.cos(a) * d * 1.2}px, ${Math.sin(a) * d + 50}px) scale(.9) rotate(${Math.random() * 360 - 180}deg)`, opacity: 0 },
    ], { duration: 900 + Math.random() * 700, easing: 'cubic-bezier(.2,.7,.4,1)' }).onfinish = () => el.remove();
  }
}
