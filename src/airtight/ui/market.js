// The shelf: the modules for sale, their price tags and what each would add.

import { planArt, typeIcon } from '../art.js';
import { TYPES } from '../data.js';
import * as E from '../engine.js';
import { piece } from '../modules.js';
import { calm, deal, fall, flyIn, pop, rectOf, rise, roll, slide, within } from '../motion.js';
import { play } from '../sound.js';
import { worth } from './advice.js';
import { renderBoard } from './board.js';
import { $, esc, fill, plural, signed } from './dom.js';
import { cancelPlacing, startPlacing } from './placing.js';
import { cur, prefs, ui } from './state.js';
import { badge, chip, isMe, mustI, pinHtml, redraw, seatStyle } from './widgets.js';

export const cards = new Map(); // module id → the parts of its card that change
/** A card, with everything on it that never changes. */
function makeCard(id) {
  const def = piece(id);
  const li = document.createElement('li');
  li.innerHTML = `<button class="plan ${def.type}" data-key="m${id}">
    <span class="fit"><span class="fit-bar"></span><b class="fit-n"></b><span class="fit-word"></span></span>
    <span class="plan-price"><span class="coin"></span><s class="was" hidden></s><span class="pins"></span></span>
    <span class="plan-name">${esc(def.name)}</span>
    <span class="plan-type">${typeIcon(def.type)} ${TYPES[def.type].name}</span>
    <span class="plan-pic">${planArt(id)}</span>
    <span class="plan-text"><span><b>${def.value}</b> ${def.value === 1 ? 'point' : 'points'}</span>${def.effect ? `<span><b class="${def.effect.n < 0 ? 'minus' : ''}">${def.effect.n > 0 ? '+' : '−'}${Math.abs(def.effect.n)}</b> per ${def.effect.reach === 'kinds' ? '<span class="m">different type</span> touching it' : `<span class="kind">${typeIcon(def.effect.type)}<span class="m">${TYPES[def.effect.type].name}</span></span> ${def.effect.reach === 'station' ? '<b>anywhere</b>' : 'touching it'}`}</span>` : ''}<span class="hint">${def.flagship ? `<b>Flagship:</b> +${E.FLAGSHIP} points when airtight, and ` : ''}airtight: ${TYPES[def.type].seal}</span></span>
  </button>`;
  const q = (c) => li.querySelector(c);
  return { li, def, button: q('button'), fit: q('.fit'), n: q('.fit-n'), word: q('.fit-word'), coin: q('.plan-price .coin'), was: q('.was'), pins: q('.pins'), pic: q('.plan-pic'), points: null, price: null, due: 0, busy: 0 };
}
export function renderMarket() {
  $('market-box').hidden = cur.game.phase === 'end';
  const { scene } = ui;
  ui.scene = null;
  if (cur.game.phase === 'end') { for (const c of cards.values()) c.li.remove(); cards.clear(); return; }
  const list = $('market');
  const mine = mustI();
  const buying = cur.game.phase === 'build';
  const has = (type) => scene?.events.some((e) => e.type === type);
  const [reveal, round] = [has('reveal'), has('round')];

  // Which cards go, stay and come.
  const left = new Map([...cards.values()].map((c) => [c.li, c.li.offsetLeft]));
  for (const [id, c] of cards) {
    if (cur.game.market.some((m) => m.id === id)) continue;
    if (round && within(c.li, list)) { // nobody wanted it, even for one coin
      const copy = fall(c.button, rectOf(c.button), { ms: 700 });
      copy?.insertAdjacentHTML('beforeend', '<span class="scrap">scrap</span>');
    }
    left.delete(c.li);
    c.li.remove();
    cards.delete(id);
  }
  let fresh = 0;
  cur.game.market.forEach((m) => {
    if (cards.has(m.id)) return;
    const c = makeCard(m.id);
    cards.set(m.id, c);
    list.append(c.li);
    deal(c.li, (round ? 800 : 0) + 90 * fresh++);
  });
  slide(left, { delay: round ? 420 : 120 });
  if (round) list.scrollTo({ left: 0, behavior: calm.matches ? 'auto' : 'smooth' });

  // What each would add to the station on show, and which is the best that its builder can pay for.
  const fits = worth(ui.shown).map((spots) => spots[0]?.gain ?? null);
  const purse = cur.game.players[ui.shown].coins;
  const cost = cur.game.market.map((_, i) => E.price(cur.game, i));
  const due = (i) => (buying ? cost[i].total : cost[i].base);
  const most = Math.max(1, ...fits);
  let best = -1;
  if (prefs.hints === 'star') fits.forEach((n, i) => { if (n > 0 && due(i) <= purse && (best < 0 || n > fits[best] || (n === fits[best] && due(i) < due(best)))) best = i; });
  fill($('worth'), `${badge(ui.shown)} <span>Points for <b>${isMe(ui.shown) ? 'you' : esc(cur.game.players[ui.shown].name)}</b><span class="more"> right now</span></span>${best < 0 ? '' : `<button class="link" data-key="best" data-best="${best}">★ ${esc(piece(cur.game.market[best].id).name)}, ${signed(fits[best])}</button>`}`);
  $('worth').hidden = prefs.hints === 'none';
  list.classList.toggle('no-hints', prefs.hints === 'none');
  list.classList.toggle('tall', buying && cur.game.market.some((m) => m.tags.filter(Boolean).length > 2));

  cur.game.market.forEach((m, i) => {
    const c = cards.get(m.id);
    const n = fits[i];
    const dear = due(i) > purse;
    const mineToBuy = buying && mine && cur.game.did.acts > 0 && cost[i].total <= cur.game.players[cur.viewer].coins;
    const own = cur.game.players[cur.viewer].tags ?? ui.tags;
    const tags = buying ? m.tags.flatMap((t, k) => (t ? [{ k, t }] : [])) : E.TAGS.flatMap((t, k) => (own[k] === i && ui.curtain === null ? [{ k: cur.viewer, t }] : []));
    c.button.dataset.slot = i;
    c.button.className = `plan ${c.def.type} ${i === best ? 'best' : ''} ${dear ? 'dear' : ''} ${mineToBuy || (mine && !buying) ? 'live' : ''} ${ui.peek?.stay && ui.peek.slot === i ? 'peeked' : ''}`;
    c.button.setAttribute('style', `${seatStyle(ui.shown)}; --fit: ${Math.max(0, (n ?? 0) / most).toFixed(3)}`);
    c.button.setAttribute('aria-pressed', ui.placing?.slot === i || (!buying && tags.length > 0));
    const whose = (k) => (isMe(k) ? 'you' : cur.game.players[k].name);
    c.button.setAttribute('aria-label', `${c.def.name}, ${TYPES[c.def.type].name}, ${plural(c.def.value, 'point')} on the card. ${plural(buying ? cost[i].total : cost[i].base, 'coin')}${tags.length ? `: ${cost[i].base} for the bank, ${tags.map(({ k, t }) => `${t} for ${whose(k)}`).join(', ')}` : ''}. ${prefs.hints === 'none' ? (dear ? 'Too expensive. ' : '') : `${n === null ? 'Fits nowhere' : `${signed(n)} points now`} for ${whose(ui.shown)}${i === best ? ', the best buy' : dear ? ', too expensive' : ''}. `}${c.button.querySelector('.plan-text').textContent}`);

    if (c.points !== n) {
      if (n === null || c.points === null) c.n.textContent = n === null ? '–' : signed(n);
      else roll(c.n, c.points, n, { show: signed, ms: 360 });
      c.points = n;
    }
    c.n.classList.toggle('minus', n < 0);
    c.word.textContent = n === null ? 'no room' : dear ? 'too dear' : i === best ? '★ best' : '';

    // The tags, then the price they add up to.
    const wanted = new Set(tags.map(({ k, t }) => `${k}:${t}`));
    const there = new Set();
    for (const el of [...c.pins.children]) {
      const key = `${el.dataset.by}:${el.dataset.n}`;
      if (wanted.has(key)) { there.add(key); continue; }
      if (round || !buying) fall(el, rectOf(el), { ms: 480, turn: 40, delay: round ? 40 * i : 0 });
      el.remove();
    }
    c.due = due(i);
    for (const { k, t } of tags) {
      if (there.has(`${k}:${t}`)) continue;
      c.pins.insertAdjacentHTML('beforeend', pinHtml(t, k, `${t} for ${esc(whose(k))}`));
      const el = c.pins.lastElementChild;
      if (reveal && within(c.li, list)) {
        // Everyone's tags come flying, one builder after the other.
        const turn = (k - cur.game.first + cur.game.players.length) % cur.game.players.length;
        c.busy++;
        flyIn(el, rectOf(chip(k)), { delay: 150 + turn * 230 + (t === E.TAGS[0] ? 0 : 110), land: () => { c.busy--; count(c, c.busy ? Math.min(c.due, c.price + t) : c.due); play('tick'); } });
      } else if (ui.from) { flyIn(el, ui.from, { ms: 380 }); ui.from = null; }
    }
    const { dust } = m;
    c.was.hidden = !dust;
    if (dust) c.was.textContent = c.def.cost;
    if (round && c.price !== null) {
      // The tags are off, and it is a coin cheaper than it was.
      c.price = c.due + 1;
      c.coin.textContent = c.price;
      c.busy++;
      setTimeout(() => {
        c.busy--;
        count(c, c.due);
        c.coin.classList.add('cut');
        setTimeout(() => c.coin.classList.remove('cut'), 900);
        if (within(c.li, list)) rise('−1', rectOf(c.was), { cls: 'off', down: true });
        if (i === 0) play('tick');
      }, 950 + 90 * i);
    } else if (!c.busy && c.price !== c.due) count(c, c.due); // busy: tags are still on their way
  });

  // Another station, another best: bring it into sight. Not while the shelf itself is moving.
  const now = best < 0 ? null : `${ui.shown} ${cur.game.market[best].id}`;
  if (now && now !== starred && !reveal && !round && !ui.placing) showCard(best);
  starred = now;
}
let starred = null;
function showCard(slot) {
  const { li } = cards.get(cur.game.market[slot].id);
  const list = $('market');
  const [a, b] = [li.offsetLeft - 4, li.offsetLeft + li.offsetWidth + 4 - list.clientWidth];
  const to = Math.max(b, Math.min(a, list.scrollLeft));
  if (Math.abs(to - list.scrollLeft) > 2) list.scrollTo({ left: to, behavior: calm.matches ? 'auto' : 'smooth' });
}
function count(c, to) {
  roll(c.coin, c.price ?? to, to, { ms: 240 });
  if (c.price !== null) pop(c.coin);
  c.price = to;
}
$('market').addEventListener('click', (e) => {
  const slot = Number(e.target.closest('[data-slot]')?.dataset.slot ?? -1);
  if (slot < 0) return;
  if (cur.game.phase === 'tag' && mustI()) {
    const at = ui.tags.indexOf(slot);
    const k = at >= 0 ? at : ui.tags.indexOf(null);
    if (k >= 0) {
      if (at < 0) ui.from = rectOf(document.querySelector('.tray .pin.next')); // it comes from your hand
      ui.tags = ui.tags.map((x, i) => (i === k ? (at >= 0 ? null : slot) : x));
    }
    play('tick');
    redraw.all();
    ui.from = null;
  } else if (cur.game.phase === 'build' && mustI() && cur.game.did.acts && E.price(cur.game, slot).total <= cur.game.players[cur.viewer].coins) {
    if (ui.placing?.slot === slot) cancelPlacing(); else startPlacing(cur.game.market[slot].id, slot);
  } else if (!ui.placing && prefs.hints !== 'none') {
    // Not for sale to you now: show where it would go on the station you are looking at.
    ui.peek = ui.peek?.stay && ui.peek.slot === slot ? null : { slot, stay: true };
    Object.assign(ui, { room: null, info: null });
    redraw.all();
  }
});
// Point at a card (or tab to it) to see its best spot on the station on show.
const peekAt = (e) => {
  const slot = Number(e.target.closest?.('[data-slot]')?.dataset.slot ?? -1);
  if (!cur.game || prefs.hints === 'none' || ui.placing || ui.peek?.stay || (e.type === 'pointerover' && e.pointerType !== 'mouse') || (e.type === 'focusin' && !e.target.matches(':focus-visible'))) return;
  if ((ui.peek?.slot ?? -1) === slot) return;
  ui.peek = slot < 0 ? null : { slot };
  renderBoard();
};
const peekOff = () => { if (cur.game && ui.peek && !ui.peek.stay) { ui.peek = null; renderBoard(); } };
$('worth').addEventListener('click', (e) => { const slot = e.target.dataset?.best; if (slot !== undefined) showCard(Number(slot)); });
$('market').addEventListener('pointerover', peekAt);
$('market').addEventListener('pointerleave', peekOff);
$('market').addEventListener('focusin', peekAt);
$('market').addEventListener('focusout', peekOff);
