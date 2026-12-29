// The /airtight/ page: the lobby, the table and who may do what. The rules are in engine.js.
//
// One browser, the host, holds the whole game (state). Everyone else, bots included,
// gets view(state, seat) and sends actions back. A local game is a host without guests.

import { CONTRACTS, RIVALS, TYPES, TYPE_IDS } from './data.js';
import * as E from './engine.js';
import { TUBES, TUBE_COST, piece } from './modules.js';
import { botMove } from './bot.js';
import { computerMove, mind, wakeMind } from './mind.js';
import { U, drawable, flagArt, hullArt, outlineOf, planArt, stationArt, typeIcon } from './art.js';
import { Camera } from './camera.js';
import { START, closest, expected, fromCode, newRating, rate, readRating, results, settling, toCode } from './rating.js';
import { SHOUTS, prizes, report, stationName } from './flavour.js';
import { Line, randomId } from './net.js';
import { Crew } from './crew.js';
import { animate, calm, coins, deal, fall, flyIn, flyTo, lift, pop, rectOf, rise, roll, slide, still, within } from './motion.js';
import { play, setSound, soundOn } from './sound.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } },
};
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const hash = new URLSearchParams(location.hash.slice(1));
const invited = hash.get('join');
const relays = hash.getAll('relay').filter((r) => /^wss?:\/\//.test(r));
const myId = store.get('airtight-id') ?? randomId();
store.set('airtight-id', myId);

// ---------- the table ----------

/** seats: { name, kind: 'here' | 'bot' | 'net', client? }. `state` is only on the host. */
const table = { host: !invited, mode: 'random', seats: [], state: null, secret: null, line: null };
let game = null; // the view on screen
let viewer = null; // the seat looking at it
let away = [];
let net = { relays: 0, direct: [] };
const seen = new Map(); // guest → { at, n }
const NO_TAGS = []; // none pinned yet
// tags: the modules you have tagged, in the order of E.tagValues: the highest tag first. peek: { slot, stay }, a module shown on its best spot. held: someone chose
// which station to look at, so it stays. scene: what the next render has to act out.
const ui = { shown: 0, tags: NO_TAGS, placing: null, peek: null, room: null, curtain: null, info: null, busy: false, held: false, scene: null, flight: null };

/** What the cards give away: 'star' (points and the best buy), 'points' or 'none'. Everyone chooses for their own screen. */
const HINTS = ['star', 'points', 'none'];
let hints = HINTS.find((h) => h === store.get('airtight-hints')) ?? 'star';

const people = () => table.seats.filter((s) => s.kind !== 'bot').length;
const here = () => table.seats.flatMap((s, i) => (s.kind === 'here' ? [i] : []));
const save = () => { if (table.host) store.set('airtight-table', table.state && table.state.phase !== 'end' ? { seats: table.seats, state: table.state, secret: table.secret, rated: table.rated } : null); };
const rivalAt = (seat) => (table.seats[seat]?.kind === 'bot' ? RIVALS.find((r) => r.name === table.seats[seat].name) : undefined);

function start() {
  giveUp();
  table.rated = canRate() && $('rate').checked ? { moves: {}, thumbs: {} } : null;
  $('rating-change').textContent = '';
  table.state = E.newGame({ seats: table.seats.map((s) => ({ name: s.name, bot: s.kind === 'bot' })), seed: crypto.getRandomValues(new Int32Array(1))[0], mode: table.mode });
  viewer = here()[0];
  Object.assign(ui, { shown: viewer, tags: NO_TAGS, placing: null, peek: null, held: false, room: null, curtain: here().length > 1 ? viewer : null, info: null });
  publish();
}

/** Host: the state changed. Save it, send it round, show it, let the bots think. */
function publish() {
  if (table.state.phase === 'end') settle();
  save();
  sendRound();
  show(E.view(table.state, viewer));
  bots();
}

function sendRound(only) {
  if (!table.line) return;
  away = table.seats.flatMap((s, i) => (s.kind === 'net' && Date.now() - (seen.get(s.client)?.at ?? 0) > 30_000 ? [i] : []));
  table.seats.forEach((s, i) => {
    if (s.kind !== 'net' || (only && s.client !== only)) return;
    if (table.state) table.line.send(s.client, { t: 'state', away, view: E.view(table.state, i) });
    else table.line.send(s.client, { t: 'lobby', mode: table.mode, seats: table.seats.map(({ name, kind }) => ({ name, kind })), you: i });
  });
}

function act(seat, action) {
  table.state = E.apply(table.state, seat, action);
  publish();
}

let thinking = false;
async function bots() {
  if (thinking || !table.state || table.state.phase === 'end') return;
  const seat = table.state.players.findIndex((p, i) => p.bot && E.mustAct(table.state, i));
  if (seat < 0) return;
  thinking = true;
  wakeMind(table.state.mode);
  const { v } = table.state;
  // Long enough to see what happened: the tags flying up, the last module landing.
  const just = (type) => table.state.events.some((e) => e.type === type);
  const pause = table.state.phase !== 'build' ? 300 : just('reveal') ? (still() ? 1300 : 2600) : table.state.did.any ? (still() ? 900 : 1500) : 1200;
  const [answer] = await Promise.all([
    computerMove(E.view(table.state, seat), seat, rivalAt(seat)?.sees).catch(() => null),
    new Promise((r) => { setTimeout(r, pause); }),
  ]);
  thinking = false;
  // Someone else may have moved, or the game was put away.
  if (!table.state?.players[seat]?.bot || !E.mustAct(table.state, seat)) { bots(); return; }
  if (table.state.phase === 'build' && table.state.v !== v) { bots(); return; }
  if (table.rated && answer) {
    const count = (of) => { of[seat] = (of[seat] ?? 0) + 1; };
    count(table.rated.moves);
    if (!answer.network) count(table.rated.thumbs);
  }
  try { act(seat, answer.action); } catch (e) {
    console.error(e);
    act(seat, table.state.phase === 'build' ? { type: table.state.did.any ? 'end' : 'rest' } : botMove(E.view(table.state, seat), seat));
  }
}

/** What a person at this browser does. */
let sent = null;
function move(action) {
  if (table.host) {
    try { act(viewer, action); return true; } catch (e) { complain(e.message); return false; }
  }
  // Check it here first, so mistakes are answered at once. The host has the last word.
  sent = { n: (sent?.n ?? 0) + 1, action, v: game.v, at: 0 };
  ui.busy = true;
  resend();
  render();
  return true;
}
function resend() {
  if (!sent?.action || Date.now() - sent.at < 2500) return;
  sent.at = Date.now();
  table.line.send(table.hostId ?? '*', { t: 'act', n: sent.n, v: sent.v, action: sent.action });
}
function complain(text) { ui.info = { text, kind: 'error' }; play('no'); render(); }

// ---------- the rating ----------

let me = readRating(store.get('airtight-rating')) ?? newRating();
/** Only one person against computers. Anything else can't be checked, or has no rating to compare with. */
const canRate = () => table.host && table.seats.length > 1 && table.seats.every((s, i) => (i ? s.kind === 'bot' : s.kind === 'here'));

function record(next) {
  me = next;
  store.set('airtight-rating', me);
  renderRating();
}
/** The game is over: move the rating. */
function settle() {
  if (!table.rated) return;
  const { moves, thumbs } = table.rated;
  record(rate(me, results(table.state, 0).map(({ seat, result }) => {
    // Without its network a computer plays by the rules of thumb, which are the 1000 on this scale.
    const plain = (thumbs[seat] ?? 0) * 2 > (moves[seat] ?? 0);
    return { name: table.seats[seat].name, rating: plain ? START : rivalAt(seat)?.rating ?? START, result };
  })));
  const { change } = me.games.at(-1);
  $('rating-change').innerHTML = `Your rating is <b>${me.rating}</b>, ${change ? `${change > 0 ? 'up' : 'down'} ${Math.abs(change)}` : 'unchanged'}.`;
  table.rated = null;
}
/** The game in progress. One from before the rules or Classic's modules last changed can't go on. */
const stored = () => { const t = store.get('airtight-table'); return t?.state && (t.state.rules !== E.RULES || (t.state.mode === 'classic' && t.state.set !== E.SET_VERSION)) ? null : t; };
/** A rated game that was left for a new one is lost, or nobody would ever lose. The first round is free. */
const left = () => { const old = stored(); return old?.rated && old.state?.round > 1 ? old : null; };
function giveUp() {
  const old = left();
  if (!old) return;
  record(rate(me, old.seats.slice(1).map((s) => ({ name: s.name, rating: RIVALS.find((r) => r.name === s.name)?.rating ?? START, result: 0 })), { quit: true }));
  store.set('airtight-table', null);
}

function renderRating() {
  const match = closest(me.rating, RIVALS);
  const odds = Math.round(expected(me.rating, match.rating) * 100);
  $('rating-now').innerHTML = me.count
    ? `<b class="big">${me.rating}</b> <span class="note">after ${plural(me.count, 'game')}.${settling(me) ? ' It still moves a lot, until it knows you better.' : ''} Your closest match is ${esc(match.name)} (${match.rating}): you should win about ${odds}% of your games.</span>`
    : `<b class="big">${START}</b> <span class="note">is where everyone starts. Beat a computer and it goes up, lose and it goes down.</span>`;
  $('rating-games').hidden = !me.games.length;
  const how = { 1: 'beat', 0.5: 'tied with', 0: 'lost to' };
  $('rating-table').innerHTML = `<thead><tr><th>date</th><th>game</th><th>rating</th></tr></thead><tbody>${me.games.slice(-10).reverse().map((g) => `<tr><td>${new Date(g.at).toLocaleDateString('en', { day: 'numeric', month: 'short' })}</td><td>${g.quit ? 'left the game against ' : ''}${g.rivals.map((r) => `${g.quit ? '' : `${how[r.result]} `}${esc(r.name)}`).join(', ')}</td><td>${g.rating} <span class="hint">${g.change > 0 ? '+' : g.change < 0 ? '−' : ''}${Math.abs(g.change)}</span></td></tr>`).join('')}</tbody>`;
  drawRating();
}

/** The rating after every game, with the computer players it passes as the grid. */
function drawRating() {
  const box = $('rating-chart');
  const first = me.games[0];
  box.hidden = me.games.length < 2;
  if (box.hidden) return;
  const all = [first.rating - first.change, ...me.games.map((g) => g.rating)];
  const wide = box.clientWidth || 320;
  const [high, top, right, bottom] = [150, 10, 44, 10];
  const low = Math.min(...all) - 40;
  const peak = Math.max(...all) + 40;
  const x = (i) => 5 + (i / (all.length - 1)) * (wide - right - 5);
  const y = (r) => top + ((peak - r) / (peak - low)) * (high - top - bottom);
  const lines = RIVALS.filter((r) => r.rating > low && r.rating < peak);
  box.innerHTML = `<svg width="${wide}" height="${high}" role="img" aria-label="Your rating over ${plural(me.games.length, 'game')}, from ${all[0]} to ${me.rating}.">
    ${lines.map((r) => `<line class="level" x1="0" x2="${wide}" y1="${y(r.rating)}" y2="${y(r.rating)}"/><text x="0" y="${y(r.rating) - 4}">${esc(r.name)} ${r.rating}</text>`).join('')}
    <line class="cross" y1="0" y2="${high}" visibility="hidden"/>
    <polyline points="${all.map((r, i) => `${x(i)},${y(r)}`).join(' ')}"/>
    <circle cx="${x(all.length - 1)}" cy="${y(me.rating)}" r="4"/><text class="now" x="${x(all.length - 1) + 8}" y="${y(me.rating) + 4}">${me.rating}</text></svg><p class="tip" hidden></p>`;
  const [cross, dot, tip] = ['.cross', 'circle', '.tip'].map((q) => box.querySelector(q));
  box.onpointermove = (e) => {
    const i = Math.max(0, Math.min(all.length - 1, Math.round(((e.clientX - box.getBoundingClientRect().left - 5) / (wide - right - 5)) * (all.length - 1))));
    for (const k of ['x1', 'x2']) cross.setAttribute(k, x(i));
    cross.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', x(i));
    dot.setAttribute('cy', y(all[i]));
    tip.hidden = false;
    tip.textContent = i ? `${all[i]} after ${me.games[i - 1].rivals.map((r) => r.name).join(', ')}` : `${all[0]} before`;
    tip.style.left = `${Math.max(0, Math.min(wide - tip.offsetWidth, x(i) - tip.offsetWidth / 2))}px`;
  };
  box.onpointerleave = drawRating;
}

// ---------- online ----------

function openLine() {
  table.line = new Line({
    secret: table.secret, me: myId, relays,
    onMessage: table.host ? fromGuest : fromHost,
    onChange: (n) => { net = n; renderNet(); },
  });
  table.line.onOpen = () => { if (!table.host) hello(); };
}
const inviteLink = () => `${location.origin}${location.pathname}#join=${table.secret}${relays.map((r) => `&relay=${encodeURIComponent(r)}`).join('')}`;

function fromGuest(from, body) {
  const known = seen.get(from) ?? { n: 0 };
  known.at = Date.now();
  seen.set(from, known);
  let seat = table.seats.findIndex((s) => s.client === from);
  if (body.t === 'hello') {
    const name = String(body.name ?? '').trim().slice(0, 18) || 'Nobody';
    // Same name from another device: they came back.
    if (seat < 0) {
      seat = table.seats.findIndex((s) => s.kind === 'net' && s.name === name && Date.now() - (seen.get(s.client)?.at ?? 0) > 20_000);
      if (seat >= 0) table.seats[seat].client = from;
    }
    if (seat < 0 && !table.state && table.seats.length < 4) {
      let unique = name;
      for (let i = 2; table.seats.some((s) => s.name === unique); i++) unique = `${name} ${i}`;
      table.seats.push({ name: unique, kind: 'net', client: from });
      play('yours');
    } else if (seat < 0) { table.line.send(from, { t: 'full', started: !!table.state }); return; }
    table.line.connect(from);
    if (table.state) { sendRound(from); save(); } else { sendRound(); renderLobby(); }
    return;
  }
  if (seat < 0) return;
  if (body.t === 'ping') {
    if (table.state ? body.v !== table.state.v : !body.lobby) sendRound(from);
    if (away.includes(seat)) { sendRound(); render(); }
  } else if (body.t === 'act' && table.state) {
    if (body.n === known.n) { sendRound(from); return; } // heard it, they missed the answer
    known.n = body.n;
    try { act(seat, body.action); } catch (e) { table.line.send(from, { t: 'no', n: body.n, error: e.message }); }
  } else if (body.t === 'shout') shout(seat, body.n);
  else if (body.t === 'bye' && !table.state) { table.seats.splice(seat, 1); sendRound(); renderLobby(); }
}

function fromHost(from, body) {
  if (body.t === 'lobby' || body.t === 'state' || body.t === 'full') { table.hostId = from; table.heard = Date.now(); }
  if (from !== table.hostId) return;
  table.heard = Date.now();
  if (body.t === 'full') joinStatus(body.started ? 'That game has already started without you. Ask the host for a new table.' : 'That table is full.', 'error');
  if (body.t === 'lobby') {
    Object.assign(table, { seats: body.seats, inside: true });
    game = null;
    joinStatus(`You're in. Waiting for ${body.seats[0].name} to start${body.mode === 'classic' ? ' a game of Airtight Classic' : ''}.`, 'busy');
    renderLobby();
    $('table').hidden = true;
    $('setup').hidden = false;
  }
  if (body.t === 'state') {
    away = body.away;
    const v = body.view;
    if (game && game.v === v.v) { render(); return; }
    if (sent?.action && v.v > sent.v) { sent.action = null; ui.busy = false; }
    viewer = v.seat;
    if (!game) ui.shown = viewer;
    show(v);
  }
  if (body.t === 'no' && body.n === sent?.n) { sent.action = null; ui.busy = false; complain(body.error); }
  if (body.t === 'shout') heard(body.seat, body.n);
}

const hello = () => { if (table.joining) table.line.send(table.hostId ?? '*', { t: 'hello', name: myName() }); };
function joinStatus(text, kind) { const el = $('join-status'); el.textContent = text; el.dataset.kind = kind; }

setInterval(() => {
  if (!table.line) return;
  if (table.host) {
    const before = away.join();
    away = table.seats.flatMap((s, i) => (s.kind === 'net' && Date.now() - (seen.get(s.client)?.at ?? 0) > 30_000 ? [i] : []));
    if (away.join() !== before) { if (table.state) { sendRound(); render(); } else renderLobby(); }
    return;
  }
  if (sent?.action) resend();
  if (!table.joining) return;
  const quiet = Date.now() - (table.heard ?? 0);
  if (!table.hostId) { if (!(table.ticks = ((table.ticks ?? 0) + 1) % 4)) hello(); }
  else if (!(table.ticks = ((table.ticks ?? 0) + 1) % 8)) {
    if (quiet > 40_000) hello();
    else table.line.send(table.hostId, { t: 'ping', v: game?.v ?? null, lobby: !game });
  }
  renderNet();
}, 1000);

function shout(seat, n) {
  if (!SHOUTS[n]) return;
  table.seats.forEach((s) => { if (s.kind === 'net') table.line.send(s.client, { t: 'shout', seat, n }); });
  heard(seat, n);
}
function heard(seat, n) { if (game && SHOUTS[n]) { banter(game.players[seat].name, SHOUTS[n]); play('tick'); } }

mind.onChange = () => {
  const el = $('mind');
  el.hidden = mind.state === 'off';
  el.textContent = { loading: 'The computer is loading its neural network and will play once it has it.', ready: 'The computer plays with its neural network.', failed: "The neural network can't run here, so the computer plays by rules of thumb." }[mind.state] ?? '';
};

function renderNet() {
  for (const el of document.querySelectorAll('.net')) {
    el.hidden = !table.line;
    const direct = net.direct.length;
    const lost = !table.host && table.hostId && Date.now() - table.heard > 25_000;
    el.textContent = lost ? "The host's browser has gone quiet. The game goes on when it comes back."
      : direct ? `Connected directly${table.host ? ` to ${plural(direct, 'player')}` : ' to the host'}.`
        : net.relays ? `Connected through ${plural(net.relays, 'relay')}.` : 'Connecting…';
    el.dataset.kind = lost ? 'warn' : '';
  }
}

// ---------- lobby ----------

const myName = () => $('name').value.trim() || 'You';

function renderLobby() {
  const mine = table.host;
  $('seats').innerHTML = table.seats.map((s, i) => `<li>
    <span class="meta">${i + 1}</span>
    ${mine && s.kind === 'here' && i ? `<input type="text" maxlength="18" data-name="${i}" aria-label="Name of player ${i + 1}" value="${esc(s.name)}" autocomplete="off">` : mine && s.kind === 'bot' ? '' : `<b>${esc(i || !mine ? s.name : myName())}</b>`}
    ${mine && s.kind === 'bot' ? `<select data-rival="${i}" aria-label="Computer player ${i}">${RIVALS.map((r) => `<option ${r.name === s.name ? 'selected' : ''} ${r.name !== s.name && table.seats.some((o) => o.name === r.name) ? 'disabled' : ''} value="${esc(r.name)}">${esc(r.name)}, ${r.rating}</option>`).join('')}</select>` : ''}
    ${mine && s.kind === 'bot' ? '' : `<span class="tag" ${s.kind === 'net' ? 'data-kind="info"' : ''}>${{ here: mine ? (i ? 'on this device' : 'you') : 'host', bot: 'computer', net: 'online' }[s.kind]}</span>`}
    ${mine && i ? `<button class="link" data-remove="${i}" aria-label="Remove ${esc(s.name)}">Remove</button>` : ''}</li>`).join('');
  const full = table.seats.length >= 4;
  for (const id of ['add-bot', 'add-here', 'invite']) $(id).disabled = full && id !== 'invite';
  $('start').disabled = table.seats.length < 2;
  $('rate-box').hidden = !canRate();
}

function openTable() {
  if (!table.secret) table.secret = randomId();
  if (!table.line) openLine();
  $('invite-box').hidden = false;
  $('invite-link').value = inviteLink();
  $('share').hidden = !navigator.share;
  $('invite').hidden = true;
  renderNet();
}

function setup() {
  $('name').value = store.get('airtight-name') ?? '';
  $('name').addEventListener('input', () => {
    store.set('airtight-name', $('name').value.trim());
    if (table.host && table.seats[0]) { table.seats[0].name = myName(); renderLobby(); }
  });
  for (const el of document.querySelectorAll('[name="mode"]')) {
    el.addEventListener('change', () => { table.mode = el.value; store.set('airtight-mode', el.value); sendRound(); });
    if (el.value === (hash.has('classic') ? 'classic' : store.get('airtight-mode') ?? 'random')) { el.checked = true; table.mode = el.value; }
  }
  $('hints').value = hints;
  $('hints').addEventListener('change', (e) => { hints = e.target.value; store.set('airtight-hints', hints); });
  $('sound').checked = soundOn();
  $('sound').addEventListener('change', (e) => { setSound(e.target.checked); play('coin'); });

  if (invited) {
    for (const el of document.querySelectorAll('[data-host]')) el.hidden = true;
    $('join').hidden = false;
    $('join-button').hidden = false;
    table.secret = invited;
    $('join-button').addEventListener('click', () => {
      table.joining = true;
      $('join-button').hidden = true;
      joinStatus('Looking for the table…', 'busy');
      play('yours');
      if (table.line) hello(); else openLine();
    });
    renderLobby();
    return;
  }

  const rival = () => closest(me.rating, RIVALS.filter((r) => !table.seats.some((s) => s.name === r.name)));
  table.seats = [{ name: myName(), kind: 'here' }];
  table.seats.push({ name: rival().name, kind: 'bot', auto: true }); // auto: nobody chose this one, so it may follow the rating
  renderRating();
  addEventListener('resize', drawRating);
  $('rating-copy').addEventListener('click', () => copy(toCode(me), $('rating-copy')));
  $('rating-load').addEventListener('click', () => {
    const found = fromCode($('rating-code').value);
    const say = $('rating-status');
    say.dataset.kind = found ? '' : 'error';
    say.textContent = found ? `Done. Your rating here is now ${found.rating}.` : "That isn't a rating code. Copy it again on the other device.";
    if (found) { record(found); $('rating-code').value = ''; }
  });
  const saved = stored();
  if (saved?.state?.v) {
    $('resume').hidden = false;
    $('resume-note').textContent = `${saved.seats.map((s) => s.name).join(', ')}, round ${saved.state.round} of ${saved.state.rounds}.${left() ? ' It counts towards your rating, so starting a new game instead counts as a loss.' : ''}`;
    $('resume-button').addEventListener('click', () => {
      Object.assign(table, saved);
      viewer = E.mustAct(table.state, here()[0]) ? here()[0] : here().find((i) => E.mustAct(table.state, i)) ?? here()[0];
      ui.shown = viewer;
      ui.curtain = here().length > 1 ? viewer : null;
      if (table.secret) openTable();
      table.state.events = [];
      publish();
    });
  }
  $('seats').addEventListener('click', (e) => {
    const i = Number(e.target.dataset?.remove);
    if (!i) return;
    const [gone] = table.seats.splice(i, 1);
    if (gone.client) table.line.send(gone.client, { t: 'full' });
    sendRound();
    renderLobby();
  });
  $('seats').addEventListener('change', (e) => {
    const i = Number(e.target.dataset?.rival);
    if (!i) return;
    table.seats[i] = { name: e.target.value, kind: 'bot' };
    sendRound();
    renderLobby();
  });
  $('seats').addEventListener('input', (e) => { const i = Number(e.target.dataset?.name); if (i) table.seats[i].name = e.target.value.trim() || `Player ${i + 1}`; });
  $('add-bot').addEventListener('click', () => { table.seats.push({ name: rival().name, kind: 'bot' }); play('tick'); sendRound(); renderLobby(); });
  $('add-here').addEventListener('click', () => { table.seats.push({ name: `Player ${table.seats.length + 1}`, kind: 'here' }); play('tick'); sendRound(); renderLobby(); });
  $('invite').addEventListener('click', openTable);
  $('copy-link').addEventListener('click', () => copy(inviteLink(), $('copy-link')));
  $('share').addEventListener('click', () => navigator.share({ title: 'Airtight', text: 'Build a space station out of scrap with me.', url: inviteLink() }).catch(() => {}));
  $('start').addEventListener('click', () => { table.seats[0].name = myName(); start(); });
  renderLobby();
}

async function copy(text, button) {
  const label = button.textContent;
  try { await navigator.clipboard.writeText(text); button.textContent = 'Copied'; } catch { button.textContent = "Couldn't copy"; }
  setTimeout(() => { button.textContent = label; }, 1600);
}

// ---------- the table on screen ----------

let crew;
let camera;
let quietUntil = 0;

/** A new view of the game: draw it, and act out what happened. */
function show(next) {
  const before = game;
  const fresh = !before || next.v !== before.v;
  game = next;
  if (!before || before.phase !== game.phase || before.round !== game.round) Object.assign(ui, { tags: NO_TAGS, placing: null, peek: null });
  if (fresh) ui.peek = null;
  $('setup').hidden = true;
  $('table').hidden = false;
  crew ??= new Crew($('people'));
  camera ??= new Camera($('board'), $('grid'), $('sky'));

  // Several people on this device: hide everything until the right one holds it.
  if (table.host && here().length > 1 && game.phase !== 'end') {
    const next1 = here().find((i) => E.mustAct(table.state, i));
    if (next1 !== undefined && next1 !== viewer) {
      viewer = next1;
      Object.assign(ui, { curtain: next1, placing: null, peek: null, tags: NO_TAGS, held: false });
      game = E.view(table.state, viewer);
    }
  }

  const events = fresh ? game.events : [];
  const has = (type) => events.find((e) => e.type === type);
  const actor = events.find((e) => e.seat !== null)?.seat;
  const mine = E.mustAct(game, viewer);
  if (mine && (!before || !E.mustAct(before, viewer) || before.seat !== viewer)) {
    ui.held = false;
    if (game.phase === 'build') { play('yours'); ui.info = null; }
  }

  if (has('reveal')) ui.held = false;

  // Whose station to look at: the one being worked on, unless you chose another. Let the tags land first.
  if (!before) ui.shown = viewer;
  if (game.phase === 'end') { if (before?.phase !== 'end') ui.shown = game.winners[0]; }
  else if (actor !== undefined) follow(actor);
  else if (game.phase === 'build') follow(game.turn, has('reveal') && !still() ? 1500 : 0);
  else if (has('round')) follow(viewer, before && !still() ? 500 : 0);

  // A module that someone else buys flies from the shelf to their station, and is only there once it lands.
  const built = has('build');
  const landing = built && before && built.seat !== viewer && ui.shown === built.seat && !still() ? 720 : 0;
  ui.flight = landing ? { v: game.v, seat: built.seat, until: performance.now() + landing } : null;
  ui.scene = before && fresh && !still() ? { before, events, landing } : null;
  const { scene } = ui;
  const shelf = scene && readShelf();
  render();
  if (scene) act1(scene, shelf);
  if (!before) $('table').scrollIntoView({ block: 'start' });
  events.forEach((e, i) => setTimeout(() => happen(e), landing + i * 420));

  // Nothing left to decide this turn: end it.
  if (mine && viewer !== null && ui.curtain === null && game.phase === 'build' && game.did.any && !game.did.acts && !canTube()) {
    const v = game.v;
    setTimeout(() => { if (game.v === v && !ui.busy) move({ type: 'end' }); }, 1700);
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
  following = setTimeout(() => { if (game && game.phase !== 'end' && go()) render(); }, delay);
}

// ---------- acting out what happened ----------

const chip = (seat, part = '.badge') => document.querySelector(`.player[data-seat="${seat}"] ${part}`);
/** Where every card, picture and tag is before the next render moves them. */
function readShelf() {
  const out = new Map();
  for (const [id, c] of cards) {
    if (within(c.li, $('market'))) out.set(id, { card: c.button.cloneNode(true), rect: rectOf(c.button), pic: rectOf(c.pic), pins: [...c.pins.children].map((el) => ({ seat: Number(el.dataset.by), el: el.cloneNode(true), rect: rectOf(el) })) });
  }
  return out;
}

const pointsOf = (g, seat) => E.score(g, seat).total;

function act1({ before, events, landing }, shelf) {
  // Every number at the top counts to its new value. What someone is paid counts when it arrives.
  const built = events.find((e) => e.type === 'build');
  const wait = game.players.map((_, i) => (built?.paid.some((p) => p.to === i) ? 700 : events.some((e) => e.type === 'rest' && e.seat === i) ? 760 : 0));
  game.players.forEach((p, i) => {
    const old = before.players[i];
    if (!old) return;
    const [a, b] = [E.score(before, i).total, (game.phase === 'end' ? game.final[i] : E.score(game, i)).total];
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
  const rest = events.find((e) => e.type === 'rest');
  if (rest) coins(ui.shown === rest.seat ? rectOf($('stage')) : rectOf(chip(rest.seat)), chip(rest.seat, '.purse'), E.REST);
  if (built) {
    const more = pointsOf(game, built.seat) - pointsOf(before, built.seat);
    setTimeout(() => { if (ui.shown === built.seat) { land(); if (more) rise(`${more > 0 ? '+' : '−'}${Math.abs(more)}`, roomRect(game.players[built.seat].rooms.at(-1)), { cls: 'score', ms: 1700 }); } }, landing);
  }
}

/** Where a placed piece will be in the window once the camera stands still. */
function roomRect(p) {
  const box = rectOf($('space'));
  const o = E.orient(p.id, p.r, p.f);
  const [x, y] = camera.share(p.x, p.y);
  const k = camera.scale(box);
  return new DOMRect(box.left + x * box.width, box.top + y * box.height, o.w * k, o.h * k);
}
/** A module on its way from the shelf to the newest place on the station on show. */
function haul(from, id) {
  const p = game.players[ui.shown].rooms.at(-1);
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
  const p = game.players[ui.shown].rooms[room];
  if (!p || still()) return;
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  el.setAttribute('class', 'pulse');
  el.setAttribute('d', outlineOf(p));
  $('pulses').append(el);
  setTimeout(() => el.remove(), 1200);
}

function happen(e) {
  if (!game) return;
  const who = e.seat === null ? null : game.players[e.seat];
  const rival = who?.bot && RIVALS.find((r) => r.name === who.name);
  if (e.type === 'round' && game.round > 1) banner(`Round ${game.round}${game.round === game.rounds ? ', the last' : ''}`, 'big');
  if (e.type === 'reveal') { play('coin'); banner('Price tags up!', 'big'); }
  if (e.type === 'build') {
    play('build');
    if (e.seat === viewer) { ui.info = { text: piece(e.id).line, kind: 'line' }; renderInfo(); }
    const toMe = e.paid.find((p) => p.to === viewer);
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
  if (e.type === 'contract') { play('prize'); banner(`${e.seat === viewer ? 'You win' : `${who.name} wins`} “${CONTRACTS[e.id].name}”: ${plural(e.n, 'point')}`); if (ui.shown === e.seat) burst(0, 'hub'); }
  if (e.type === 'end') { play('win'); for (let i = 0; i < 6; i++) setTimeout(() => { if (game) burst(Math.floor(Math.random() * game.players[ui.shown].rooms.length), pick(TYPE_IDS)); }, i * 260); }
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
  const p = game.players[ui.shown].rooms[room];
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

/** Sets HTML only if it changed, and keeps the keyboard focus where it was. */
function fill(el, html) {
  if (el.innerHTML === html || el.lastHtml === html) return;
  const focus = el.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  el.lastHtml = html;
  el.innerHTML = html;
  if (focus) el.querySelector(`[data-key="${focus}"]`)?.focus();
}

const mustI = () => ui.curtain === null && !ui.busy && viewer !== null && E.mustAct(game, viewer);
const canTube = () => {
  const p = game.players[viewer];
  return p.free > 0 || (!game.did.tube && p.coins >= TUBE_COST);
};

function render() {
  if (!game) return;
  if (ui.placing && !mustI()) ui.placing = null;
  if (ui.peek && !game.market[ui.peek.slot]) ui.peek = null;
  renderTop();
  renderBoard();
  renderInfo();
  renderMarket();
  renderBar();
  renderSide();
  renderEnd();
  renderNet();
}

/** Whose something is: a colour and a letter, the same everywhere on the table. */
const seatStyle = (i) => `--seat: var(--seat-${i + 1})`;
const letter = (i) => esc(game.players[i].name.trim().split(/\s+/).at(-1)[0]?.toUpperCase() ?? '?');
const badge = (i) => `<span class="badge" style="${seatStyle(i)}" aria-hidden="true">${letter(i)}</span>`;
/** A price tag of one player. Without a player it is just the number. */
const pinHtml = (n, i, said = '') => `<span class="pin" data-by="${i}" data-n="${n}" style="${seatStyle(i)}"${said ? ` title="${said}"` : ''}><b>${n}</b><i>${letter(i)}</i></span>`;
const isMe = (i) => i === viewer && here().length < 2;

function renderTop() {
  const over = game.phase === 'end';
  fill($('round'), `<b>${over ? 'the end' : `round ${game.round}/${game.rounds}`}</b> <span class="pips" aria-hidden="true">${Array.from({ length: game.rounds }, (_, i) => `<i class="${over || i + 1 < game.round ? 'done' : i + 1 === game.round ? 'now' : ''}"></i>`).join('')}</span>${over ? '' : ` in demand: ${game.demand.map((t) => TYPES[t].name.toLowerCase()).join(', ')}`}`);
  const n = game.players.length;
  fill($('players'), game.players.map((p, i) => {
    const sc = over ? game.final[i] : E.score(game, i);
    const doing = over ? (game.winners.includes(i) ? 'winner' : '')
      : away.includes(i) ? 'away' : game.phase === 'tag' ? `${['1st', '2nd', '3rd', '4th'][E.orderOf(game).indexOf(i)]}${p.tags ? ' ✓' : ''}<span class="more">${p.tags ? ' ready' : ' · tagging'}</span>` : game.turn === i ? 'building' : E.orderOf(game).indexOf(i) === game.taken + 1 ? 'next' : '';
    return `<button data-key="p${i}" data-seat="${i}" aria-pressed="${ui.shown === i}" class="player ${doing === 'building' || doing === 'winner' ? 'active' : ''}" style="${seatStyle(i)}">
      <span class="who">${badge(i)}<span class="name">${esc(p.name)}</span></span><span class="nums"><span><b class="pts">${sc.total}</b> pts</span> <span class="purse"><span class="coin" aria-hidden="true"></span><b>${p.coins}</b><span class="visually-hidden"> coins</span></span></span><span class="doing">${doing || '&nbsp;'}</span></button>`;
  }).join(''));
  const roster = $('roster');
  roster.style.setProperty('--n', n);
  roster.classList.toggle('full', n === 4);
  roster.style.setProperty('--turn', game.turn);
  roster.classList.toggle('building', game.phase === 'build');
}

let onBoard = null; // whose station is drawn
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

/** What each module for sale would add to a station now, on its best spot: { slot, spots, best }. */
let worthOf = { v: null, by: new Map() };
function worth(seat) {
  if (worthOf.v !== game.v || worthOf.game !== game) worthOf = { v: game.v, game, by: new Map() };
  if (!worthOf.by.has(seat)) worthOf.by.set(seat, game.market.map((_, slot) => E.spots(game, seat, slot)));
  return worthOf.by.get(seat);
}

/** Cells that a set of placed pieces takes up, with some space around it. */
function around(rooms, space) {
  const b = E.bounds(rooms);
  return { x0: b.x0 - space, y0: b.y0 - space, x1: b.x1 + 1 + space, y1: b.y1 + 1 + space };
}
const both = (a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });

function renderBoard() {
  const seat = ui.shown;
  const p = game.players[seat];
  const jump = travel(seat);
  const flying = ui.flight && ui.flight.v === game.v && ui.flight.seat === seat && performance.now() < ui.flight.until - 20;
  const standing = flying ? p.rooms.slice(0, -1) : p.rooms;
  const info = E.readStation(standing);
  const rooms = drawable(standing, info, E.isModule);
  if (rooms[ui.room]) rooms[ui.room].cls = 'chosen';
  fill($('station'), hullArt(standing, info) + stationArt(rooms));
  $('board').setAttribute('aria-label', `${p.name}'s station: ${p.rooms.map((r, i) => (info[i] ? `${piece(r.id).name}, ${plural(info[i].points, 'point')}${info[i].airtight ? ', airtight' : ''}` : piece(r.id).name)).join('; ')}`);
  fill($('plate'), `${badge(seat)} <b>${esc(p.name)}</b>${game.phase === 'build' && game.turn === seat ? '<span class="hint">building</span>' : ''}`);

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

const signed = (n) => (n < 0 ? `−${-n}` : `+${n}`);
const moveOf = (g) => (g.slot === undefined ? { type: 'tube', ...g } : { type: 'build', ...g });
/** What placing this adds to the score now, and what preview() says about it. */
function gainOf(seat, g) {
  const to = E.preview(game, seat, moveOf(g));
  return { ...E.gain(game, seat, to), to };
}

const reasons = (why) => why.map(([n, t]) => `${n > 0 ? '+' : ''}${n} ${t}`).join(', ');

/** One line about a legal placement: the points, where they come from, and what becomes airtight. */
function placeWords(seat, g) {
  const p = game.players[seat];
  const { total, to, won, demand } = gainOf(seat, g);
  const why = reasons(to.info.at(-1).why);
  const sealed = to.info.flatMap((it, i) => (it.airtight && !p.rooms[i]?.airtight ? [piece(to.rooms[i].id)] : []));
  const got = sealed.map((d) => ` <b>Airtight:</b> ${esc(d.name)}${TYPES[d.type] ? ` (${sealGain(d, to)})` : ''}.`).join('');
  const deal = won.map((id) => ` Wins “${esc(CONTRACTS[id].name)}”.`).join('');
  const most = demand ? ` ${signed(demand)} for modules in demand.` : '';
  const never = E.isModule(g.id) && to.info.at(-1).blocked > 0 ? ' With a blocked hatch it can never become airtight.' : '';
  return `<b>${signed(total)} ${Math.abs(total) === 1 ? 'point' : 'points'}</b>${isMe(seat) ? '' : ` for ${esc(p.name)}`} with the ${esc(piece(g.id).name)}${why ? ` (${why})` : ''}.${got}${deal}${most}${never}`;
}

/** The line under the board: the placement preview, a chosen room, or what to do next. */
function renderInfo() {
  const el = $('info');
  let html = '';
  let kind = '';
  if (ui.info?.kind === 'error') { html = esc(ui.info.text); kind = 'error'; }
  else if (ui.placing) {
    const g = ui.placing;
    if (g.bad) html = esc(g.bad);
    else {
      html = placeWords(viewer, g);
    }
  } else if (ui.peek?.stay && worth(ui.shown)[ui.peek.slot]) {
    const { slot } = ui.peek;
    const [best] = worth(ui.shown)[slot];
    const { total } = E.price(game, slot, ui.shown);
    const short = game.phase === 'build' && total > game.players[ui.shown].coins;
    html = best ? `${placeWords(ui.shown, { ...best, slot })}${short ? ` It costs ${total}, too much for ${isMe(ui.shown) ? 'you' : esc(game.players[ui.shown].name)} now.` : ''}` : `The ${esc(piece(game.market[slot].id).name)} doesn't fit anywhere on this station.`;
  } else if (ui.room !== null && game.players[ui.shown].rooms[ui.room]) {
    const p = game.players[ui.shown];
    const r = E.readStation(p.rooms)[ui.room];
    const def = piece(p.rooms[ui.room].id);
    html = `<b>${esc(def.name)}</b>${TYPES[def.type] ? `, ${def.type}` : ''}. ${plural(r.points, 'point')}${r.why.length ? `: ${reasons(r.why)}` : ''}. ${def.effect ? `${cap(effectWords(def.effect))}. ` : ''}${r.airtight ? 'Airtight.' : r.blocked ? 'It can never become airtight.' : `${r.hatches.filter((d) => d.state === 'open').length} open ${r.hatches.filter((d) => d.state === 'open').length === 1 ? 'hatch' : 'hatches'}.`} <i>${esc(def.line)}</i>`;
  } else if (ui.info?.kind === 'line') html = `<i>${esc(ui.info.text)}</i>`;
  else if (game.phase === 'end') html = `${game.winners.map((i) => esc(game.players[i].name)).join(' and ')} ${game.winners.length > 1 ? 'share the win' : 'wins'}. Tap a name to visit their station.`;
  else if (ui.curtain !== null) html = 'No peeking.';
  else if (game.phase === 'tag') html = mustI() ? `Pin a price on every module: tap the one that gets your ${game.market.length} first, then ${game.market.length - 1}, down to 1. Whoever buys it pays you that. Your own tag costs you nothing.` : 'Your tags are pinned. Waiting for the others.';
  else if (mustI()) html = !game.did.any ? 'Your turn: tap a module to buy it and build it, or go scavenging for coins.' : game.did.acts ? '<b>The reactor gives you one more action.</b> Buy another module, or go scavenging.' : 'Add a tube if you like, or end your turn.';
  else html = `${esc(game.players[game.turn].name)} is building.`;
  fill(el, html);
  el.dataset.kind = kind;
}

const effectWords = ({ type, n, reach }) => `${n > 0 ? '+' : '−'}${Math.abs(n)} for every ${reach === 'kinds' ? 'different type touching it' : `${type} ${reach === 'station' ? 'in the station' : 'touching it'}`}`;
/** What a module that becomes airtight will pay. */
function sealGain(def, to) {
  const i = to.rooms.findIndex((r) => r.id === def.id);
  const n = E.sealPoints(to.rooms, to.info, i);
  const got = { quarters: plural(n, 'point'), garden: plural(n, 'point'), tank: 'a free tube', engine: `${2 * def.hatches.length} coins`, reactor: 'one more action' }[def.type];
  return def.flagship && def.type !== 'quarters' && def.type !== 'garden' ? `${got} and ${plural(n, 'point')}` : got;
}

const cards = new Map(); // module id → the parts of its card that change
/** A card, with everything on it that never changes. */
function makeCard(id) {
  const def = piece(id);
  const li = document.createElement('li');
  li.innerHTML = `<button class="plan ${def.type}" data-key="m${id}">
    <span class="fit"><span class="fit-bar"></span><b class="fit-n"></b><span class="fit-word"></span></span>
    <span class="plan-price"><span class="coin"></span><span class="was" hidden></span><span class="pins"></span></span>
    <span class="plan-name">${esc(def.name)}</span>
    <span class="plan-type">${typeIcon(def.type)} ${TYPES[def.type].name}</span>
    <span class="plan-pic">${planArt(id)}</span>
    <span class="plan-text"><span><b>${def.value}</b> ${def.value === 1 ? 'point' : 'points'}</span>${def.effect ? `<span><b class="${def.effect.n < 0 ? 'minus' : ''}">${def.effect.n > 0 ? '+' : '−'}${Math.abs(def.effect.n)}</b> per ${def.effect.reach === 'kinds' ? '<span class="m">different type</span> touching it' : `<span class="kind">${typeIcon(def.effect.type)}<span class="m">${TYPES[def.effect.type].name}</span></span> ${def.effect.reach === 'station' ? '<b>anywhere</b>' : 'touching it'}`}</span>` : ''}<span class="hint">${def.flagship ? `<b>Flagship:</b> +${E.FLAGSHIP} points when airtight, and ` : ''}airtight: ${TYPES[def.type].seal}</span></span>
  </button>`;
  const q = (c) => li.querySelector(c);
  return { li, def, button: q('button'), fit: q('.fit'), n: q('.fit-n'), word: q('.fit-word'), coin: q('.plan-price .coin'), was: q('.was'), pins: q('.pins'), pic: q('.plan-pic'), points: null, price: null, due: 0, busy: 0 };
}

function renderMarket() {
  $('market-box').hidden = game.phase === 'end';
  const { scene } = ui;
  ui.scene = null;
  if (game.phase === 'end') { for (const c of cards.values()) c.li.remove(); cards.clear(); return; }
  const list = $('market');
  const mine = mustI();
  const buying = game.phase === 'build';
  const has = (type) => scene?.events.some((e) => e.type === type);
  const [reveal, round] = [has('reveal'), has('round')];

  // Which cards go, stay and come.
  const left = new Map([...cards.values()].map((c) => [c.li, c.li.offsetLeft]));
  for (const [id, c] of cards) {
    if (game.market.some((m) => m.id === id)) continue;
    if (round && within(c.li, list)) { // nobody wanted it, even for one coin
      const copy = fall(c.button, rectOf(c.button), { ms: 700 });
      copy?.insertAdjacentHTML('beforeend', '<span class="scrap">scrap</span>');
    }
    left.delete(c.li);
    c.li.remove();
    cards.delete(id);
  }
  let fresh = 0;
  game.market.forEach((m) => {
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
  const purse = game.players[ui.shown].coins;
  // Prices are for the builder on show: their own tag costs them nothing. There are none before the tags are up.
  const due = (i) => (buying ? E.price(game, i, ui.shown).total : 0);
  const cost = (i) => E.price(game, i, viewer).total;
  const most = Math.max(1, ...fits);
  let best = -1;
  if (hints === 'star') fits.forEach((n, i) => { if (n > 0 && due(i) <= purse && (best < 0 || n > fits[best] || (n === fits[best] && due(i) < due(best)))) best = i; });
  fill($('worth'), `${badge(ui.shown)} <span>Points for <b>${isMe(ui.shown) ? 'you' : esc(game.players[ui.shown].name)}</b><span class="more"> right now</span></span>${best < 0 ? '' : `<button class="link" data-key="best" data-best="${best}">★ ${esc(piece(game.market[best].id).name)}, ${signed(fits[best])}</button>`}`);
  $('worth').hidden = hints === 'none';
  list.classList.toggle('no-hints', hints === 'none');
  list.classList.toggle('tall', buying && game.players.length > 2);

  game.market.forEach((m, i) => {
    const c = cards.get(m.id);
    const n = fits[i];
    const expensive = due(i) > purse;
    const mineToBuy = buying && mine && game.did.acts > 0 && cost(i) <= game.players[viewer].coins;
    const own = game.players[viewer].tags ?? ui.tags;
    const values = E.tagValues(game);
    const tags = buying ? m.tags.flatMap((t, k) => (t ? [{ k, t }] : [])) : values.flatMap((t, k) => (own[k] === i && ui.curtain === null ? [{ k: viewer, t }] : []));
    c.button.dataset.slot = i;
    c.button.className = `plan ${c.def.type} ${i === best ? 'best' : ''} ${expensive ? 'expensive' : ''} ${mineToBuy || (mine && !buying) ? 'live' : ''} ${ui.peek?.stay && ui.peek.slot === i ? 'peeked' : ''}`;
    c.button.setAttribute('style', `${seatStyle(ui.shown)}; --fit: ${Math.max(0, (n ?? 0) / most).toFixed(3)}`);
    c.button.setAttribute('aria-pressed', ui.placing?.slot === i || (!buying && tags.length > 0));
    const whose = (k) => (isMe(k) ? 'you' : game.players[k].name);
    c.button.setAttribute('aria-label', `${c.def.name}, ${TYPES[c.def.type].name}, ${plural(c.def.value, 'point')} on the card. ${buying ? `${due(i) < 0 ? `Brings ${plural(-due(i), 'coin')}` : plural(due(i), 'coin')} for ${whose(ui.shown)}. ` : ''}${m.dust ? `The bank has put ${plural(m.dust, 'coin')} on it. ` : ''}${tags.length ? `Tags: ${tags.map(({ k, t }) => `${t} from ${whose(k)}`).join(', ')}` : 'No tag yet'}. ${hints === 'none' ? (expensive ? 'Too expensive. ' : '') : `${n === null ? 'Fits nowhere' : `${signed(n)} points now`} for ${whose(ui.shown)}${i === best ? ', the best buy' : expensive ? ', too expensive' : ''}. `}${c.button.querySelector('.plan-text').textContent}`);

    if (c.points !== n) {
      if (n === null || c.points === null) c.n.textContent = n === null ? '–' : signed(n);
      else roll(c.n, c.points, n, { show: signed, ms: 360 });
      c.points = n;
    }
    c.n.classList.toggle('minus', n < 0);
    c.word.textContent = n === null ? 'no room' : expensive ? 'too costly' : i === best ? '★ best' : '';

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
        const turn = E.orderOf(game).indexOf(k);
        c.busy++;
        const more = k === ui.shown ? 0 : t;
        flyIn(el, rectOf(chip(k)), { delay: 150 + turn * 230 + 110 * (values.indexOf(t) % 3), land: () => { c.busy--; count(c, c.busy ? Math.min(c.due, c.price + more) : c.due); play('tick'); } });
      } else if (ui.from) { flyIn(el, ui.from, { ms: 380 }); ui.from = null; }
    }
    c.was.hidden = !m.dust;
    if (m.dust) c.was.textContent = `bank +${m.dust}${m.dust < E.STALE ? '' : ', last round'}`;
    c.coin.hidden = !buying;
    if (!buying) c.price = null;
    else {
      if (reveal && c.price === null) { c.price = -m.dust; c.coin.textContent = money(c.price); }
      if (!c.busy && c.price !== c.due) count(c, c.due); // busy: tags are still on their way
    }
  });

  // Another station, another best: bring it into sight. Not while the shelf itself is moving.
  const now = best < 0 ? null : `${ui.shown} ${game.market[best].id}`;
  if (now && now !== starred && !reveal && !round && !ui.placing) showCard(best);
  starred = now;
}
let starred = null;
function showCard(slot) {
  const { li } = cards.get(game.market[slot].id);
  const list = $('market');
  const [a, b] = [li.offsetLeft - 4, li.offsetLeft + li.offsetWidth + 4 - list.clientWidth];
  const to = Math.max(b, Math.min(a, list.scrollLeft));
  if (Math.abs(to - list.scrollLeft) > 2) list.scrollTo({ left: to, behavior: calm.matches ? 'auto' : 'smooth' });
}
/** A price on a card. Below zero, the module brings coins. */
const money = (n) => (n < 0 ? `+${-n}` : `${n}`);
function count(c, to) {
  roll(c.coin, c.price ?? to, to, { ms: 240, show: money });
  if (c.price !== null) pop(c.coin);
  c.price = to;
}

function renderBar() {
  const bar = $('bar');
  if (game.phase === 'end') { fill(bar, ''); return; }
  const p = game.players[viewer];
  const b = (act2, text, cls = '', extra = '') => `<button class="${cls}" data-key="${act2}" data-do="${act2}" ${extra}>${text}</button>`;
  let html = '';
  if (ui.curtain !== null) html = `<span class="ask">Pass the device to <b>${esc(game.players[ui.curtain].name)}</b>.</span>${b('uncover', `I'm ${esc(game.players[ui.curtain].name)}`, 'primary')}`;
  else if (ui.busy) html = '<span class="ask">Sending…</span>';
  else if (!mustI()) html = `<span class="ask">${table.line && table.host && away.includes(game.turn) && game.phase === 'build' ? `${esc(game.players[game.turn].name)} is away. ${b('replace', 'Let the computer play for them')}` : game.phase !== 'build' ? 'Waiting for the others…' : `${esc(game.players[game.turn].name)} is thinking…`}</span>`;
  else if (game.phase === 'tag') {
    const values = E.tagValues(game);
    const next = ui.tags.findIndex((x) => x === null);
    const at = next < 0 ? ui.tags.length : next;
    const done = values.every((_, k) => ui.tags[k] !== undefined && ui.tags[k] !== null);
    html = `<span class="ask tray">${done ? 'All pinned' : 'Your tags'} ${values.map((t, k) => (ui.tags[k] === undefined || ui.tags[k] === null ? pinHtml(t, viewer).replace('class="pin"', `class="pin ${k === at ? 'next' : ''}"`) : '<span class="pin-gone"></span>')).join('')}</span>${ui.tags.some((x) => x !== null) ? b('untag', 'Undo') : ''}${b('tag', 'Pin the tags', 'primary', done ? '' : 'disabled')}`;
  }
  else if (ui.placing) html = `${b('turn', 'Turn')}${b('flip', 'Flip')}${b('next', 'Next')}${b('cancel', 'Cancel')}${b('place', ui.placing.slot === undefined ? (p.free ? 'Build, free' : `Build: ${TUBE_COST}`) : (({ total }) => (total < 0 ? `Build: get ${-total}` : `Build: ${total}`))(E.price(game, ui.placing.slot, viewer)), 'primary', ui.placing.bad ? 'disabled' : '')}`;
  else {
    const tubes = canTube() ? `<span class="group"><span class="hint">${p.free ? `${plural(p.free, 'free tube')}:` : `tube, ${TUBE_COST} coins:`}</span>${TUBES.map((t) => b(`p-${t.id}`, t.name, 'small')).join('')}</span>` : '';
    html = tubes + (game.did.acts ? b('rest', `Scavenge, +${E.REST} coins`) : '') + (game.did.any ? b('end', 'End turn', game.did.acts ? '' : 'primary') : '');
  }
  fill(bar, html);
}

function renderSide() {
  const p = game.players[viewer];
  const info = E.readStation(p.rooms);
  fill($('contracts'), game.contracts.map((c) => {
    const [now, needed] = E.progress(c.id, p.rooms, info);
    return `<li><b>${esc(CONTRACTS[c.id].name)}</b> ${esc(CONTRACTS[c.id].text)}. ${c.by.length ? `Done by ${c.by.map((i) => esc(game.players[i].name)).join(', ')}.${c.by.length < game.players.length ? ` ${E.LATER} points for the next.` : ''}` : `${E.FIRST} points for the first.`}${c.by.includes(viewer) ? '' : ` <span class="hint">You: ${Math.min(now, needed)} of ${needed}.</span>`}</li>`;
  }).join(''));
  fill($('demand'), game.demand.map((t) => `<li><b>${typeIcon(t)} ${TYPES[t].name}</b> ${game.players.map((q, i) => `${esc(q.name)} ${E.countType(game.players[i], t)}`).join(', ')}.</li>`).join(''));
  fill($('log'), [...game.log].reverse().map((l) => `<li>${l.seat === null ? '' : `<b>${esc(game.players[l.seat].name)}</b> `}${esc(l.text)}</li>`).join(''));
  $('shouts').hidden = !table.line;
}

let prizesFor = null;
function renderEnd() {
  $('ending').hidden = game.phase !== 'end';
  if (game.phase !== 'end') return;
  const read = (q) => E.readStation(q.rooms);
  if (prizesFor?.v !== game.v) prizesFor = { v: game.v, list: prizes(game, read) };
  const order = game.players.map((_, i) => i).sort((a, b) => game.final[b].total - game.final[a].total );
  const rows = [['total', 'total'], ['modules', 'station'], ['airtight', 'airtight'], ['contracts', 'contracts'], ['demand', 'demand']];
  fill($('standings'), `<thead><tr><th>points</th>${order.map((i) => `<th scope="col">${esc(game.players[i].name)}</th>`).join('')}</tr></thead><tbody>${rows.map(([name, k]) => `<tr><th scope="row">${name}</th>${order.map((i) => `<td>${k === 'total' ? `<b>${game.final[i][k]}</b>` : game.final[i][k]}</td>`).join('')}</tr>`).join('')}</tbody>`);
  fill($('awards'), order.map((i) => `<li><b>${esc(prizesFor.list[i].title)}</b>: ${esc(game.players[i].name)}, ${esc(prizesFor.list[i].why)}.</li>`).join(''));
  const p = game.players[ui.shown];
  fill($('report'), `<h3>${esc(stationName(p.rooms))}</h3><p class="meta">inspector's report · builder: ${esc(p.name)} · ${game.final[ui.shown].total} points</p>${report(p.rooms, read(p)).map((l) => `<p>${esc(l)}</p>`).join('')}`);
  $('again').hidden = !table.host;
}

// ---------- placing a module ----------

const legal = (g) => E.problem(game.players[viewer].rooms, g);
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
function startPlacing(id, slot) {
  const p = game.players[viewer];
  // The one that adds the most points first, unless you want no hints. A tube seldom adds any, so there it is the one that blocks the fewest hatches.
  const blocked = (rooms) => E.readStation(rooms).reduce((a, r) => a + r.blocked, 0);
  const spots = slot === undefined
    ? E.placements(p.rooms, id).map((s) => ({ ...s, gain: gainOf(viewer, s).total, blocked: blocked([...p.rooms, s]) })).sort((a, b) => b.gain - a.gain || a.blocked - b.blocked)
    : hints === 'none' ? worth(viewer)[slot].toSorted((a, b) => a.blocked - b.blocked || a.y - b.y || a.x - b.x) : worth(viewer)[slot];
  if (!spots.length) { complain(`The ${piece(id).name} doesn't fit anywhere on your station.`); return; }
  Object.assign(ui, { shown: viewer, room: null, peek: null, held: false });
  ui.spots = spots;
  ui.spot = 0;
  const { x, y, r, f } = spots[0];
  play('tick');
  ui.placing = { id, slot, x, y, r, f, bad: null };
  render();
  followGhost();
  const box = $('stage').getBoundingClientRect();
  if (box.top < $('roster').offsetHeight || box.top > innerHeight * 0.4) $('stage').scrollIntoView({ block: 'start', behavior: calm.matches ? 'auto' : 'smooth' });
}
function turnGhost(dr, flip) {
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

/** Without the gaps at the end, so that nothing pinned is an empty list. */
const trim = (tags) => tags.slice(0, tags.findLastIndex((x) => x !== null) + 1);

const DO = {
  uncover() { ui.curtain = null; ui.shown = viewer; game.events = []; show(game); },
  untag() { const k = ui.tags.findLastIndex((x) => x !== null); ui.tags = trim(ui.tags.map((x, i) => (i === k ? null : x))); render(); },
  tag() { const slots = ui.tags; if (!move({ type: 'tag', slots })) ui.tags = slots; },
  rest() { play('coin'); move({ type: 'rest' }); },
  end() { ui.room = null; ui.info = null; move({ type: 'end' }); },
  turn() { turnGhost(1); },
  flip() { turnGhost(0, true); },
  next() {
    ui.spot = (ui.spot + 1) % ui.spots.length;
    const { x, y, r, f } = ui.spots[ui.spot];
    play('tick');
    setGhost({ ...ui.placing, x, y, r, f });
  },
  cancel() { ui.placing = null; render(); },
  place() {
    const { id, slot, x, y, r, f, bad } = ui.placing;
    if (bad) return;
    const held = ui.placing;
    ui.placing = null;
    if (!move(slot === undefined ? { type: 'tube', id, x, y, r, f } : { type: 'build', slot, x, y, r, f })) { ui.placing = held; render(); }
  },
  replace() {
    const i = game.turn;
    Object.assign(table.seats[i], { kind: 'bot' });
    table.state.players[i].bot = true;
    table.state.v++;
    table.state.events = [];
    publish();
  },
};

$('bar').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.do?.startsWith('p-')) startPlacing(b.dataset.do.slice(2));
  else DO[b.dataset.do]?.();
});
$('market').addEventListener('click', (e) => {
  const slot = Number(e.target.closest('[data-slot]')?.dataset.slot ?? -1);
  if (slot < 0) return;
  if (game.phase === 'tag' && mustI()) {
    const at = ui.tags.indexOf(slot);
    const gap = ui.tags.indexOf(null);
    const k = at >= 0 ? at : gap >= 0 ? gap : ui.tags.length;
    if (at < 0) ui.from = rectOf(document.querySelector('.tray .pin.next')); // it comes from your hand
    const tags = [...ui.tags];
    tags[k] = at >= 0 ? null : slot;
    ui.tags = trim(tags);
    play('tick');
    render();
    ui.from = null;
  } else if (game.phase === 'build' && mustI() && game.did.acts && E.price(game, slot, viewer).total <= game.players[viewer].coins) {
    if (ui.placing?.slot === slot) DO.cancel(); else startPlacing(game.market[slot].id, slot);
  } else if (!ui.placing && hints !== 'none') {
    // Not for sale to you now: show where it would go on the station you are looking at.
    ui.peek = ui.peek?.stay && ui.peek.slot === slot ? null : { slot, stay: true };
    Object.assign(ui, { room: null, info: null });
    render();
  }
});
// Point at a card (or tab to it) to see its best spot on the station on show.
const peekAt = (e) => {
  const slot = Number(e.target.closest?.('[data-slot]')?.dataset.slot ?? -1);
  if (!game || hints === 'none' || ui.placing || ui.peek?.stay || (e.type === 'pointerover' && e.pointerType !== 'mouse') || (e.type === 'focusin' && !e.target.matches(':focus-visible'))) return;
  if ((ui.peek?.slot ?? -1) === slot) return;
  ui.peek = slot < 0 ? null : { slot };
  renderBoard();
};
const peekOff = () => { if (game && ui.peek && !ui.peek.stay) { ui.peek = null; renderBoard(); } };
$('worth').addEventListener('click', (e) => { const slot = e.target.dataset?.best; if (slot !== undefined) showCard(Number(slot)); });
$('market').addEventListener('pointerover', peekAt);
$('market').addEventListener('pointerleave', peekOff);
$('market').addEventListener('focusin', peekAt);
$('market').addEventListener('focusout', peekOff);
$('players').addEventListener('click', (e) => {
  const seat = e.target.closest('[data-seat]')?.dataset.seat;
  if (seat === undefined) return;
  clearTimeout(following);
  Object.assign(ui, { shown: Number(seat), placing: null, peek: null, room: null });
  // It stays there, unless it is the station where something is going on.
  ui.held = game.phase === 'build' ? ui.shown !== game.turn : ui.shown !== viewer;
  render();
});
$('shouts').innerHTML = SHOUTS.map((s, i) => `<button class="small" data-shout="${i}">${esc(s)}</button>`).join('');
$('shouts').addEventListener('click', (e) => {
  const n = e.target.dataset?.shout;
  if (n === undefined) return;
  if (table.host) shout(viewer, Number(n));
  else table.line.send(table.hostId, { t: 'shout', n: Number(n) });
});
$('again').addEventListener('click', () => {
  $('table').hidden = true;
  $('setup').hidden = false;
  $('resume').hidden = true;
  table.state = null;
  game = null;
  onBoard = null;
  camera.to = null;
  prizesFor = null;
  save();
  if (canRate() && table.seats[1].auto) table.seats[1].name = closest(me.rating, RIVALS.filter((r) => !table.seats.some((s, i) => i > 1 && s.name === r.name))).name;
  sendRound();
  renderLobby();
  drawRating();
  $('setup').scrollIntoView({ block: 'start' });
});
$('copy-report').addEventListener('click', () => copy(`${$('report').innerText}\n\nhttps://maybenull.com/airtight/`, $('copy-report')));

// The board changes shape with the window.
new ResizeObserver(() => { if (game && camera && $('space').clientWidth) renderBoard(); }).observe($('space'));

// Dragging: the module follows the finger, and drops into the closest spot that fits.
const stage = $('stage');
const cellAt = (e) => camera.cell(e, rectOf($('space')));
let drag = null;
let pan = null; // the board itself being dragged
let panned = false;

/** Zoom, from the buttons, the keys or a pinch. */
function zoomBoard(by, at) {
  if (!game || !camera?.to) return;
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
  if (e.target.closest('.zoom') || !game) return;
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
  if (ui.placing || !game || panned || e.target.closest('.zoom')) return;
  const [x, y] = cellAt(e).map(Math.floor);
  const rooms = game.players[ui.shown].rooms;
  const i = rooms.findIndex((p) => E.orient(p.id, p.r, p.f).cells.some(([cx, cy]) => p.x + cx === x && p.y + cy === y));
  ui.room = i < 0 || i === ui.room ? null : i;
  Object.assign(ui, { info: null, peek: null });
  render();
});
stage.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const by = { '+': 1.35, '=': 1.35, '-': 1 / 1.35, 0: 0 }[e.key];
  if (by !== undefined) { e.preventDefault(); zoomBoard(by); return; }
  if (!ui.placing) return;
  const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (step) setGhost({ ...ui.placing, x: ui.placing.x + step[0], y: ui.placing.y + step[1] });
  else if (e.key === 'r') DO.turn();
  else if (e.key === 'f') DO.flip();
  else if (e.key === 'n') DO.next();
  else if (e.key === 'Enter') DO.place();
  else if (e.key === 'Escape') DO.cancel();
  else return;
  e.preventDefault();
});
addEventListener('beforeunload', () => { if (table.line && !table.host && !game && table.inside) table.line.send(table.hostId, { t: 'bye' }); });

setup();
