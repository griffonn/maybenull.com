// The table of Moat Point: shows the game, and turns taps into moves for engine.js.

import { COINS_PER_POINT, END_COINS, GUILDS, PASSAGE_IDS, PIECES, RENT, WISHES } from './data.js';
import { apply, isOver, isRoom, newGame, orient, passageCost, placements, rank, readCastle, score, toll, wishPoints } from './engine.js';
import { U, VIEW, icon, island, middle, plan } from './art.js';

const $ = (id) => document.getElementById(id);
const SAVE = 'moat-game';
const BEST = 'moat-best';
const load = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window: the game works, it is just not kept */ } };

let game = null; // the state
let before = null; // the state before the last move
let island0 = null; // what to call this island
let played = 0; // tells one game from the next
let trying = null; // { kind: 'room' | 'passage', slot, id, spots, at }: a piece being placed
let digging = false; // the strip shows passages
let looked = null; // a room somebody tapped
let bits = [];
let message = '';
let isError = false;

const today = () => { const d = new Date(); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };
const coins = (n) => `${n} ${n === 1 ? 'coin' : 'coins'}`;
const points = (n) => `${n} ${Math.abs(n) === 1 ? 'point' : 'points'}`;
const signed = (n) => (n < 0 ? `−${-n}` : `+${n}`);
const taste = ({ taste: t }) => `${signed(t.n)} per ${GUILDS[t.guild].one}`;

// ---------- starting ----------

function start(seed, name) {
  game = newGame(seed);
  played = Date.now();
  before = null;
  island0 = name;
  open('The Duchess wants a castle by the spring tide. Pick a cart.');
}
function open(text) {
  reset();
  message = text;
  document.body.classList.add('at-table');
  $('table').hidden = false;
  render();
  $('table').scrollIntoView({ block: 'start' });
}
function leave() {
  document.body.classList.remove('at-table');
  $('table').hidden = true;
  lobby();
  scrollTo(0, 0);
}
function reset() {
  trying = null;
  digging = false;
  looked = null;
  bits = [];
  isError = false;
}
function lobby() {
  const saved = load(SAVE);
  $('resume').hidden = !saved || isOver(saved.game);
  if (saved) $('resume').textContent = `Go on with turn ${saved.game.turn}`;
  $('daily').classList.toggle('primary', $('resume').hidden);
  const b = load(BEST);
  const daily = b?.daily?.date === today() ? ` Today’s island: ${points(b.daily.points)}.` : '';
  $('record').textContent = b ? `Your best castle: ${points(b.best)}, in ${b.games} ${b.games === 1 ? 'game' : 'games'}.${daily}` : 'Today’s island is the same for everyone. The game is kept in this browser, so you can stop halfway.';
}

// ---------- moves ----------

function move(action) {
  let next;
  try { next = apply(game, action); } catch (e) { message = e.message; isError = true; render(); return; }
  before = game;
  game = next;
  reset();
  message = tell(next.events);
  bits = next.events.filter((e) => e.type === 'finished' && e.got).map((e) => [e.room, e.guild === 'cooks' ? '+4 coins' : /point/.test(e.got) ? `+${e.got}` : e.got]);
  store(SAVE, { game, before, name: island0, played });
  if (isOver(game)) finish();
  render();
  bits = [];
  $('carts').scrollLeft = 0;
}
function tell(events) {
  return events.map((e) => {
    if (e.type === 'build') return `Built the ${PIECES[e.id].name}${e.found ? `, and found ${coins(e.found)} on the cart` : ''}.`;
    if (e.type === 'rent') return `Collected ${coins(e.n)} of rent.`;
    if (e.type === 'finished' && e.got) return `${PIECES[e.id].name} is finished: ${e.got}.`;
    if (e.type === 'tide') return `The sea took the ${PIECES[e.id].name}${e.coins ? ` and ${coins(e.coins)}` : ''}.`;
    if (e.type === 'wish') return `The Duchess also wishes for “${WISHES[e.id].name}”.`;
    return '';
  }).filter(Boolean).join(' ');
}
function finish() {
  const { total } = score(game);
  const b = load(BEST) ?? { best: 0, games: 0 };
  const date = today();
  const daily = game.seed === date ? { date, points: Math.max(total, b.daily?.date === date ? b.daily.points : 0) } : b.daily;
  // Taking back the last move and ending again is still the same game.
  const again = b.last === played;
  store(BEST, { best: Math.max(b.best, total), games: b.games + (again ? 0 : 1), daily, last: played });
}

function attempt(kind, id, slot) {
  if (trying && trying.id === id) { trying = null; render(); return; }
  const spots = placements(game.rooms, id);
  looked = null;
  isError = false;
  if (!spots.length) {
    trying = null;
    message = `The ${PIECES[id].name} fits nowhere now.`;
    isError = true;
    render();
    return;
  }
  const from = trying ? middle(trying.at) : middle(game.rooms.at(-1));
  trying = { kind, id, slot, spots, at: null };
  trying.at = nearest(from, 0);
  render();
}
/** The spot closest to a point. Other turns count too, a little further away. */
function nearest([px, py], r, strict = false) {
  let best = null;
  let least = Infinity;
  for (const p of trying.spots) {
    if (strict && p.r !== r) continue;
    const [mx, my] = middle(p);
    const cell = Math.min(...orient(p.id, p.r).cells.map(([x, y]) => Math.hypot(p.x + x + 0.5 - px, p.y + y + 0.5 - py)));
    const d = cell + 0.4 * Math.hypot(mx - px, my - py) + (p.r === r ? 0 : 1.2);
    if (d < least) { least = d; best = p; }
  }
  return best;
}
const turnsLeft = () => [...new Set(trying.spots.map((p) => p.r))].sort();
function turnIt() {
  const all = turnsLeft();
  const r = all[(all.indexOf(trying.at.r) + 1) % all.length];
  trying.at = nearest(middle(trying.at), r, true);
  render();
}
function build() {
  const { kind, id, slot, at } = trying;
  move(kind === 'room' ? { type: 'build', slot, x: at.x, y: at.y, r: at.r } : { type: 'passage', id, x: at.x, y: at.y, r: at.r });
}
function cost() {
  return trying.kind === 'room' ? toll(game, trying.slot) : passageCost(game);
}

// ---------- drawing ----------

const worth = (s) => { const p = score(s); return p.total - p.coins; };

/** What the piece being tried would do, in a sentence or two. */
function forecast() {
  const { at, kind, slot, id } = trying;
  const next = apply(game, kind === 'room' ? { type: 'build', slot, ...at } : { type: 'passage', ...at });
  const i = game.rooms.length;
  const it = readCastle(next.rooms, next.sand)[i];
  const def = PIECES[id];
  const gain = worth(next) - worth(game);
  const wishes = (s) => score(s).wishes.reduce((a, n) => a + n, 0);
  const wished = wishes(next) - wishes(game);
  const parts = [`<b>${def.name}: ${signed(gain)} ${Math.abs(gain) === 1 ? 'point' : 'points'} now.</b>`];
  if (def.guild) parts.push(`${it.why.map(([n, why], k) => `${k ? signed(n) : n} ${why}`).join(', ')}.`);
  // What it does to the rooms that were there: tastes, and flags on the sand.
  const others = score(next).rooms - score(game).rooms - it.points;
  if (others) parts.push(`Other rooms: ${signed(others)}.`);
  if (wished) parts.push(`Wishes: ${signed(wished)}.`);
  for (const e of next.events) if (e.type === 'finished' && e.got) parts.push(`Finishes the ${PIECES[e.id].name}: ${e.got}.`);
  const shut = it.doors.filter((d) => d.state === 'bricked').length;
  if (it.floods) parts.push(shut ? 'It stands on the sand and can never be finished, so it will flood.' : 'It stands on the sand: finish it or it floods.');
  else if (shut && def.guild) parts.push('One of its doors is bricked up, so it can never be finished.');
  if (next.end) parts.push(next.end === 'coins' ? `<b>That makes ${END_COINS} coins, which ends the game.</b>` : '<b>Nothing could be built after this, so it ends the game.</b>');
  return parts.join(' ');
}
function describe(i, info) {
  const p = game.rooms[i];
  const def = PIECES[p.id];
  const it = info[i];
  if (!def.guild) return `<b>${def.name}.</b> ${def.line}`;
  const why = it.why.map(([n, w], k) => `${k ? signed(n) : n} ${w}`).join(', ');
  const todo = it.doors.filter((d) => d.state === 'open').length;
  const state = it.finished ? 'Finished.' : it.doors.some((d) => d.state === 'bricked') ? 'It can never be finished: a door is bricked up.' : `${todo} open ${todo === 1 ? 'door' : 'doors'} to go.`;
  return `<b>${def.name}</b> (${GUILDS[def.guild].name}): ${why}; ${taste(def)}. ${state}${it.floods ? (isOver(game) ? ' Flooded: 0 points.' : ' It is on the sand and would flood: 0 points.') : ''} <i>${def.line}</i>`;
}

function render() {
  const held = document.activeElement?.dataset?.key;
  const over = isOver(game);
  const rooms = trying ? [...game.rooms, trying.at] : game.rooms;
  const info = readCastle(rooms, game.sand);
  const now = score(game);

  $('stats').innerHTML = `<span><b>${over ? 'spring tide' : `turn ${game.turn}`}</b></span><span>${icon('coin')}<b>${game.coins}</b>/${END_COINS} coins</span><span><b>${now.total}</b> ${now.total === 1 ? 'point' : 'points'}</span>`
    + (game.digs ? `<span class="tag" data-kind="success">${game.digs} free ${game.digs === 1 ? 'passage' : 'passages'}</span>` : '')
    + (game.tollFree ? `<span class="tag" data-kind="success">${game.tollFree} without toll</span>` : '');

  $('board').innerHTML = island({ rooms, sand: game.sand }, info, { ghost: Boolean(trying), flood: over, bits });
  $('board').classList.toggle('placing', Boolean(trying));
  $('board').setAttribute('aria-label', `Your castle: ${game.rooms.filter((r) => isRoom(r.id)).map((r) => PIECES[r.id].name + (r.finished ? ' (finished)' : '')).join(', ') || 'only the gatehouse'}.`);

  $('info').dataset.kind = isError ? 'error' : '';
  if (trying) $('info').innerHTML = forecast();
  else if (looked !== null) $('info').innerHTML = describe(looked, info);
  else $('info').textContent = message;

  document.body.classList.toggle('at-end', over);
  $('ending').hidden = !over;
  if (over) $('ending').innerHTML = ending(now);
  $('carts').hidden = over;
  if (!over) $('carts').innerHTML = game.choices.length ? choices(info) : digging ? passages() : carts();
  $('bar').innerHTML = bar(over);
  $('wishes').innerHTML = game.wishes.map((id) => `<li><b class="m-worth">${wishPoints(id, game, trying ? readCastle(game.rooms, game.sand) : info)}</b><span><b>${WISHES[id].name}.</b> ${WISHES[id].text}</span></li>`).join('');
  if (held) (document.querySelector(`[data-key="${held}"]:not(:disabled)`) ?? $('bar').querySelector('button:not(:disabled)'))?.focus({ preventScroll: true });
}

function carts() {
  return game.carts.map((c, slot) => {
    const def = PIECES[c.id];
    const price = toll(game, slot);
    const pressed = trying?.kind === 'room' && trying.slot === slot;
    return `<li><button class="m-cart ${def.guild}" data-key="cart-${c.id}" data-do="cart" data-slot="${slot}" aria-pressed="${pressed}" ${price > game.coins ? 'disabled' : ''}>`
      + `<span class="m-pic"><b class="m-price">${price ? coins(price) : 'free'}</b>${plan(c.id)}</span><span class="m-about"><span class="m-title">${def.name}</span>`
      + `<span class="m-guild">${icon(def.guild)} ${GUILDS[def.guild].name}</span><span><b>${points(def.value)}</b></span><span class="${def.taste.n < 0 ? 'm-minus' : ''}">${taste(def)}</span>${c.coins || slot === 0 ? `<span class="m-tags">${c.coins ? `<span class="tag" data-kind="success">${signed(c.coins)} on it</span>` : ''}${slot === 0 ? '<span class="tag" data-kind="info">sea next</span>' : ''}</span>` : ''}</span></button></li>`;
  }).join('');
}
function passages() {
  return PASSAGE_IDS.map((id) => `<li><button class="m-cart" data-key="${id}" data-do="passage" data-id="${id}" aria-pressed="${trying?.id === id}"><span class="m-pic"><b class="m-price">${passageCost(game) ? coins(passageCost(game)) : 'free'}</b>${plan(id)}</span><span class="m-about"><span class="m-title">${PIECES[id].name}</span><span>${PIECES[id].line}</span></span></button></li>`).join('');
}
function choices(info) {
  return game.choices[0].map((id) => `<li class="wide"><button class="m-cart" data-key="wish-${id}" data-do="wish" data-id="${id}"><span class="m-title">${WISHES[id].name}</span><span>${WISHES[id].text}</span><span><b>${points(wishPoints(id, game, info))} now</b></span></button></li>`).join('');
}
function bar(over) {
  const undo = before ? '<button class="link" data-key="undo" data-do="undo">Undo</button>' : '';
  if (over) return `${undo}<button data-key="same" data-do="same">Same island again</button><button class="primary" data-key="fresh" data-do="fresh">New island</button>`;
  if (game.choices.length) return `${undo}<span class="m-ask">A Scholar brings two wishes. Keep one.</span>`;
  if (trying) {
    const price = cost();
    return `<button data-key="cancel" data-do="cancel">Cancel</button><button data-key="turn" data-do="turn" ${turnsLeft().length < 2 ? 'disabled' : ''}>Turn</button><button class="primary" data-key="build" data-do="build">Build${price ? ` for ${coins(price)}` : ' for free'}</button>`;
  }
  if (digging) return '<span class="m-ask">Pick a passage. It does not end your turn.</span><button data-key="cancel" data-do="cancel">Back</button>';
  const price = passageCost(game);
  return `${undo}<span class="m-gap"></span><button data-key="dig" data-do="dig" ${game.dug || price > game.coins ? 'disabled' : ''}>${game.dug ? 'Passage built' : `Passage, ${price ? coins(price) : 'free'}`}</button><button data-key="rent" data-do="rent">Collect rent, +${RENT}${game.coins + RENT >= END_COINS ? ' and end' : ''}</button>`;
}
function ending(p) {
  const [, title, line] = rank(p.total);
  const b = load(BEST);
  const rows = [['rooms', p.rooms], ['gifts of finished rooms', p.gifts], ...game.wishes.map((id, i) => [`wish: ${WISHES[id].name}`, p.wishes[i]]), [`coins left (1 per ${COINS_PER_POINT})`, p.coins]];
  const why = game.end === 'coins' ? `You reached ${END_COINS} coins. ` : game.end === 'full' ? 'No more rooms can be built. ' : '';
  return `<h2>${points(p.total)}: ${title.toLowerCase()}</h2><p>${why}${line}${p.flooded ? ` The sea took ${p.flooded} ${p.flooded === 1 ? 'room' : 'rooms'}.` : ' Every room stayed dry.'}</p>`
    + `<table><tbody>${rows.map(([k, n]) => `<tr><td>${k}</td><td>${n}</td></tr>`).join('')}<tr><th>total</th><th>${p.total}</th></tr></tbody></table>`
    + `<p class="note">${island0}. ${b ? `Your best: ${points(b.best)}.` : ''}</p>`;
}

// ---------- taps, drags and keys ----------

$('table').addEventListener('click', (e) => {
  const b = e.target.closest('[data-do]');
  if (!b || b.disabled) return;
  switch (b.dataset.do) {
    case 'cart': { const slot = Number(b.dataset.slot); attempt('room', game.carts[slot].id, slot); break; }
    case 'passage': attempt('passage', b.dataset.id); break;
    case 'wish': move({ type: 'wish', id: b.dataset.id }); break;
    case 'rent': move({ type: 'rent' }); break;
    case 'dig': reset(); digging = true; render(); $('carts').scrollLeft = 0; break;
    case 'cancel': if (trying) trying = null; else digging = false; render(); break;
    case 'turn': turnIt(); break;
    case 'build': build(); break;
    case 'undo': game = before; before = null; reset(); message = 'Taken back.'; store(SAVE, { game, before, name: island0, played }); render(); break;
    case 'same': start(game.seed, island0); break;
    case 'fresh': fresh(); break;
    case 'leave': leave(); break;
  }
});
const fresh = () => start(crypto.getRandomValues(new Int32Array(1))[0], 'A random island');

const board = $('board');
function cellAt(e) {
  const b = board.getBoundingClientRect();
  return [((e.clientX - b.left) / b.width * VIEW[2] + VIEW[0]) / U, ((e.clientY - b.top) / b.height * VIEW[3] + VIEW[1]) / U];
}
function follow(e) {
  const at = nearest(cellAt(e), trying.at.r);
  if (at !== trying.at) { trying.at = at; render(); }
}
let dragging = false;
board.addEventListener('pointerdown', (e) => {
  if (!trying || !e.isPrimary) return;
  dragging = true;
  board.setPointerCapture(e.pointerId);
  follow(e);
});
board.addEventListener('pointermove', (e) => { if (dragging && trying && e.isPrimary) follow(e); });
for (const type of ['pointerup', 'pointercancel']) board.addEventListener(type, () => { setTimeout(() => { dragging = false; }); });
board.addEventListener('click', (e) => {
  if (trying || dragging) return;
  const [x, y] = cellAt(e).map(Math.floor);
  const i = game.rooms.findIndex((p) => orient(p.id, p.r).cells.some(([cx, cy]) => p.x + cx === x && p.y + cy === y));
  looked = i < 0 ? null : i;
  isError = false;
  render();
});
document.addEventListener('keydown', (e) => {
  if (!trying || $('table').hidden || e.ctrlKey || e.metaKey || e.altKey) return;
  const way = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
  if (way) {
    const [mx, my] = middle(trying.at);
    let best = null;
    let least = Infinity;
    for (const p of trying.spots) {
      if (p.r !== trying.at.r) continue;
      const [x, y] = middle(p);
      const along = (x - mx) * way[0] + (y - my) * way[1];
      const across = Math.abs((x - mx) * way[1]) + Math.abs((y - my) * way[0]);
      if (along > 0.1 && along + 2 * across < least) { least = along + 2 * across; best = p; }
    }
    if (best) { trying.at = best; render(); }
  } else if (e.key === 'r' || e.key === 'R') turnIt();
  else if (e.key === 'Escape') { trying = null; render(); }
  else return;
  e.preventDefault();
});

$('daily').addEventListener('click', () => start(today(), `Today’s island, ${new Date().toLocaleDateString('en', { day: 'numeric', month: 'long' })}`));
$('random').addEventListener('click', fresh);
$('resume').addEventListener('click', () => {
  const saved = load(SAVE);
  ({ game, before, played } = saved);
  island0 = saved.name;
  open('Where were we?');
});
lobby();
$('starts').hidden = false;
