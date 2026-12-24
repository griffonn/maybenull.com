// The /airtight/ page: the lobby, the table and who may do what. The rules are in engine.js.
//
// One browser, the host, holds the whole game (state). Everyone else, bots included,
// gets view(state, seat) and sends actions back. A local game is a host without guests.

import { CONTRACTS, LOT, RIVALS, TYPES, TYPE_IDS } from './data.js';
import * as E from './engine.js';
import { TUBES, TUBE_COST, piece } from './modules.js';
import { botMove } from './bot.js';
import { computerMove, mind, wakeMind } from './mind.js';
import { DEFS, SKY, hullArt, moduleArt, planArt, typeIcon } from './art.js';
import { START, closest, expected, fromCode, newRating, rate, readRating, results, settling, toCode } from './rating.js';
import { SHOUTS, prizes, report, stationName } from './flavour.js';
import { Line, randomId } from './net.js';
import { Crew } from './crew.js';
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
const calm = matchMedia('(prefers-reduced-motion: reduce)');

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
const ui = { shown: 0, tags: [], placing: null, room: null, curtain: null, info: null, busy: false };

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
  Object.assign(ui, { shown: viewer, tags: [], placing: null, room: null, curtain: here().length > 1 ? viewer : null, info: null });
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
  const pause = table.state.phase !== 'build' ? 300 : table.state.did.any ? 900 : 1300;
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
/** A rated game that was left for a new one is lost, or nobody would ever lose. The first round is free. */
const left = () => { const old = store.get('airtight-table'); return old?.rated && old.state?.round > 1 ? old : null; };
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
  document.body.insertAdjacentHTML('beforeend', DEFS);
  $('name').value = store.get('airtight-name') ?? '';
  $('name').addEventListener('input', () => {
    store.set('airtight-name', $('name').value.trim());
    if (table.host && table.seats[0]) { table.seats[0].name = myName(); renderLobby(); }
  });
  for (const el of document.querySelectorAll('[name="mode"]')) {
    el.addEventListener('change', () => { table.mode = el.value; store.set('airtight-mode', el.value); sendRound(); });
    if (el.value === (hash.has('classic') ? 'classic' : store.get('airtight-mode') ?? 'random')) { el.checked = true; table.mode = el.value; }
  }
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
  const saved = store.get('airtight-table');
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
let quietUntil = 0;

/** A new view of the game: play what happened, then draw it. */
function show(next) {
  const before = game;
  const fresh = !before || next.v !== before.v;
  game = next;
  if (!before || before.phase !== game.phase || before.round !== game.round) { ui.tags = []; ui.placing = null; }
  $('setup').hidden = true;
  $('table').hidden = false;
  crew ??= new Crew($('people'));

  // Several people on this device: hide everything until the right one holds it.
  if (table.host && here().length > 1 && game.phase !== 'end') {
    const next1 = here().find((i) => E.mustAct(table.state, i));
    if (next1 !== undefined && next1 !== viewer) {
      viewer = next1;
      ui.curtain = next1;
      ui.placing = null;
      ui.tags = [];
      game = E.view(table.state, viewer);
    }
  }

  const events = fresh ? game.events : [];
  const actor = events.find((e) => e.seat !== null)?.seat;
  const mine = E.mustAct(game, viewer);
  if (mine && (!before || !E.mustAct(before, viewer) || before.seat !== viewer)) {
    if (game.phase === 'build') { play('yours'); ui.info = null; }
    // Leave a rival's station on show for a moment before coming home.
    if (actor === undefined || actor === viewer) ui.shown = viewer;
    else setTimeout(() => { if (E.mustAct(game, viewer)) { ui.shown = viewer; render(); } }, 1200);
  }
  if (actor !== undefined && !ui.placing) { ui.shown = actor; ui.room = null; }
  if (game.phase === 'end' && before?.phase !== 'end') ui.shown = game.winners[0];
  render();
  if (!before) $('table').scrollIntoView({ block: 'start' });
  events.forEach((e, i) => setTimeout(() => happen(e), i * 420));

  // Nothing left to decide this turn: end it.
  if (mine && viewer !== null && ui.curtain === null && game.phase === 'build' && game.did.any && !game.did.acts && !canTube()) {
    const v = game.v;
    setTimeout(() => { if (game.v === v && !ui.busy) move({ type: 'end' }); }, 1500);
  }
}

function happen(e) {
  const who = e.seat === null ? null : game.players[e.seat];
  const rival = who?.bot && RIVALS.find((r) => r.name === who.name);
  if (e.type === 'round' && game.round > 1) banner(`Round ${game.round}${game.round === game.rounds ? ', the last' : ''}`);
  if (e.type === 'reveal') { play('coin'); banner('Price tags up!'); }
  if (e.type === 'build') {
    play('build');
    $('board').classList.remove('thud');
    void $('board').getBoundingClientRect();
    $('board').classList.add('thud');
    if (e.seat === viewer) { ui.info = { text: piece(e.id).line, kind: 'line' }; renderInfo(); }
    const toMe = e.paid.find((p) => p.to === viewer);
    if (toMe) { setTimeout(() => play('coin'), 300); banner(`${who.name} pays you ${plural(toMe.n, 'coin')}`); }
    if (rival) banter(who.name, pick(e.cost > 7 ? rival.pay : rival.build));
  }
  if (e.type === 'rest' && rival) banter(who.name, pick(rival.rest));
  if (e.type === 'seal') {
    play(e.kind);
    if (ui.shown === e.seat) burst(e.room, e.kind);
    if (e.got) banner(`${piece(e.id).name} airtight: ${e.got}`);
    if (rival && Math.random() < 0.5) banter(who.name, pick(rival.seal));
  }
  if (e.type === 'contract') { play('prize'); banner(`${e.seat === viewer ? 'You win' : `${who.name} wins`} “${CONTRACTS[e.id].name}”: ${plural(e.n, 'point')}`); if (ui.shown === e.seat) burst(0, 'hub'); }
  if (e.type === 'end') { play('win'); for (let i = 0; i < 6; i++) setTimeout(() => burst(Math.floor(Math.random() * game.players[ui.shown].rooms.length), pick(TYPE_IDS)), i * 260); }
}

function banner(text) {
  const el = document.createElement('div');
  el.className = 'banner';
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
  if (calm.matches) return;
  const p = game.players[ui.shown].rooms[room];
  if (!p) return;
  const o = E.orient(p.id, p.r, p.f);
  const bits = { quarters: 'z', garden: '✿', tank: '●', engine: '✱', reactor: '▲', tube: '·', hub: '★' }[type];
  for (let i = 0; i < (type === 'tube' ? 5 : 16); i++) {
    const el = document.createElement('span');
    el.className = `bit ${type}`;
    el.textContent = bits;
    el.style.left = `${((p.x + o.w / 2) / LOT) * 100}%`;
    el.style.top = `${((p.y + o.h / 2) / LOT) * 100}%`;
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
  renderTop();
  renderBoard();
  renderInfo();
  renderMarket();
  renderBar();
  renderSide();
  renderEnd();
  renderNet();
}

function renderTop() {
  fill($('round'), `<b>${game.phase === 'end' ? 'the end' : `round ${game.round}/${game.rounds}`}</b>${game.phase === 'end' ? '' : ` · in demand: ${game.demand.map((t) => TYPES[t].name.toLowerCase()).join(', ')}`}`);
  fill($('players'), game.players.map((p, i) => {
    const sc = game.phase === 'end' ? game.final[i] : E.score(game, i);
    const doing = game.phase === 'end' ? (game.winners.includes(i) ? 'winner' : '')
      : away.includes(i) ? 'away' : game.phase === 'tag' ? `${p.tags ? 'ready' : 'tagging'} · ${['1st', '2nd', '3rd', '4th'][(i - game.first + game.players.length) % game.players.length]}` : game.turn === i ? 'building' : '';
    return `<button data-key="p${i}" data-seat="${i}" aria-pressed="${ui.shown === i}" class="player ${doing === 'building' || doing === 'winner' ? 'active' : ''}">
      <span class="who">${esc(p.name)}</span><span class="nums"><b>${sc.total}</b> pts · ${p.coins} c</span><span class="doing">${doing || ' '}</span></button>`;
  }).join(''));
}

function renderBoard() {
  const p = game.players[ui.shown];
  const info = E.readStation(p.rooms);
  fill($('station'), SKY + hullArt(p.rooms, info) + p.rooms.map((r, i) =>
    moduleArt(r.id, r, { hatches: info[i].hatches, points: E.isModule(r.id) || info[i].points ? info[i].points : undefined, cls: `${info[i].airtight ? 'airtight' : ''} ${ui.room === i ? 'chosen' : ''}`, attrs: `data-room="${i}"` })).join(''));
  $('board').setAttribute('aria-label', `${p.name}'s station: ${p.rooms.map((r, i) => `${piece(r.id).name}, ${plural(info[i].points, 'point')}${info[i].airtight ? ', airtight' : ''}`).join('; ')}`);
  crew.setStation(`${ui.shown}`, p.rooms, info);
  const g = ui.placing;
  $('stage').classList.toggle('placing', !!g);
  fill($('ghost'), g ? moduleArt(g.id, g, { hatches: g.bad ? undefined : E.readStation([...game.players[viewer].rooms, g]).at(-1).hatches, cls: `ghost ${g.bad ? 'bad' : ''}` }) : '');
}

const reasons = (why) => why.map(([n, t]) => `${n > 0 ? '+' : ''}${n} ${t}`).join(', ');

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
      const p = game.players[viewer];
      const to = E.preview(game, viewer, g.slot === undefined ? { type: 'tube', ...g } : { type: 'build', ...g });
      const old = E.readStation(p.rooms);
      const gain = E.stationPoints(to.info) - E.stationPoints(old) + to.sealing - p.sealing;
      const why = reasons(to.info.at(-1).why);
      const sealed = to.info.flatMap((it, i) => (it.airtight && !p.rooms[i]?.airtight ? [piece(to.rooms[i].id)] : []));
      const got = sealed.map((d) => `<b>Airtight:</b> ${esc(d.name)}${TYPES[d.type] ? ` (${sealGain(d, to)})` : ''}.`).join(' ');
      const never = E.isModule(g.id) && to.info.at(-1).blocked > 0;
      html = `<b>${gain >= 0 ? '+' : ''}${plural(gain, 'point')}</b> for the ${esc(piece(g.id).name)}${why ? ` (${why})` : ''}. ${got}${never ? ' With a blocked hatch it can never become airtight.' : ''}`;
    }
  } else if (ui.room !== null && game.players[ui.shown].rooms[ui.room]) {
    const p = game.players[ui.shown];
    const r = E.readStation(p.rooms)[ui.room];
    const def = piece(p.rooms[ui.room].id);
    html = `<b>${esc(def.name)}</b>${TYPES[def.type] ? `, ${def.type}` : ''}. ${plural(r.points, 'point')}${r.why.length ? `: ${reasons(r.why)}` : ''}. ${def.effect ? `${cap(effectWords(def.effect))}. ` : ''}${r.airtight ? 'Airtight.' : r.blocked ? 'It can never become airtight.' : `${r.hatches.filter((d) => d.state === 'open').length} open ${r.hatches.filter((d) => d.state === 'open').length === 1 ? 'hatch' : 'hatches'}.`} <i>${esc(def.line)}</i>`;
  } else if (ui.info?.kind === 'line') html = `<i>${esc(ui.info.text)}</i>`;
  else if (game.phase === 'end') html = `${game.winners.map((i) => esc(game.players[i].name)).join(' and ')} ${game.winners.length > 1 ? 'share the win' : 'wins'}. Tap a name to visit their station.`;
  else if (ui.curtain !== null) html = 'No peeking.';
  else if (game.phase === 'tag') html = mustI() ? 'Tap the module that gets your 4, then the one that gets your 2. Whoever buys it pays you that. Buy it yourself and it goes to the bank.' : 'Your tags are pinned. Waiting for the others.';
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
  return { quarters: plural(n, 'point'), garden: plural(n, 'point'), tank: 'a free tube', engine: `${2 * def.hatches.length} coins`, reactor: 'one more action' }[def.type];
}

function renderMarket() {
  $('market-box').hidden = game.phase === 'end';
  if (game.phase === 'end') return;
  const mine = mustI();
  const buying = game.phase === 'build';
  fill($('market'), game.market.map((m, i) => {
    const def = piece(m.id);
    const cost = E.price(game, i);
    const tag = ui.tags.indexOf(i);
    const poor = buying && cost.total > game.players[viewer].coins;
    const parts = [`${cost.base} bank`, ...m.tags.flatMap((t, k) => (t ? [`${t} ${k === viewer ? 'your tag' : esc(game.players[k].name)}`] : []))];
    return `<li><button class="plan ${def.type}" data-key="m${m.id}" data-slot="${i}" aria-pressed="${ui.placing?.slot === i || tag >= 0}" ${mine && !(buying && (poor || !game.did.acts)) ? '' : 'disabled'}>
      <span class="plan-head"><span class="plan-name">${esc(def.name)}</span>${tag >= 0 ? `<span class="pinned">${E.TAGS[tag]}</span>` : ''}</span>
      <span class="plan-type">${typeIcon(def.type)} ${TYPES[def.type].name} · <b>${def.value}</b> pts</span>
      <span class="plan-price">${buying ? `<b>${plural(cost.total, 'coin')}</b><span class="hint">${parts.join(', ')}</span>` : `<b>${plural(cost.base, 'coin')}</b><span class="hint">plus tags</span>`}</span>
      <span class="plan-pic">${planArt(m.id)}</span>
      <span class="plan-text">${def.effect ? `<span><b class="${def.effect.n < 0 ? 'minus' : ''}">${def.effect.n > 0 ? '+' : '−'}${Math.abs(def.effect.n)}</b> per ${def.effect.reach === 'kinds' ? '<span class="m">different type</span> touching it' : `${typeIcon(def.effect.type)}<span class="m">${TYPES[def.effect.type].name}</span> ${def.effect.reach === 'station' ? '<b>anywhere</b>' : 'touching it'}`}</span>` : ''}<span class="hint">airtight: ${TYPES[def.type].seal}</span></span>
    </button></li>`;
  }).join(''));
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
  else if (game.phase === 'tag') html = `<span class="ask">${ui.tags.length < E.TAGS.length ? `Next tag: <b>${E.TAGS[ui.tags.length]}</b>` : 'Both pinned'}</span>${ui.tags.length ? b('untag', 'Undo') : ''}${b('tag', 'Pin the tags', 'primary', ui.tags.length < E.TAGS.length ? 'disabled' : '')}`;
  else if (ui.placing) html = `${b('turn', 'Turn')}${b('flip', 'Flip')}${b('next', 'Next')}${b('cancel', 'Cancel')}${b('place', ui.placing.slot === undefined ? (p.free ? 'Build, free' : `Build: ${TUBE_COST}`) : `Build: ${E.price(game, ui.placing.slot).total}`, 'primary', ui.placing.bad ? 'disabled' : '')}`;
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
  const order = game.players.map((_, i) => i).sort((a, b) => game.final[b].total - game.final[a].total || game.players[b].coins - game.players[a].coins);
  const rows = [['total', 'total'], ['modules', 'station'], ['airtight', 'airtight'], ['contracts', 'contracts'], ['demand', 'demand'], ['coins', 'coins']];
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
  const o = E.orient(to.id, to.r, to.f);
  to.x = Math.max(0, Math.min(LOT - o.w, to.x));
  to.y = Math.max(0, Math.min(LOT - o.h, to.y));
  to.bad = legal(to);
  ui.placing = to;
  ui.info = null;
  renderBoard();
  renderInfo();
  renderBar();
}
function startPlacing(id, slot) {
  const p = game.players[viewer];
  const blocked = (rooms) => E.readStation(rooms).reduce((a, r) => a + r.blocked, 0);
  const spots = E.placements(p.rooms, id).map((s) => ({ ...s, b: blocked([...p.rooms, s]) })).sort((a, b) => a.b - b.b);
  if (!spots.length) { complain(`The ${piece(id).name} doesn't fit anywhere on your station.`); return; }
  ui.shown = viewer;
  ui.room = null;
  ui.spots = spots;
  ui.spot = 0;
  const { x, y, r, f } = spots[0];
  play('tick');
  ui.placing = { id, slot, x, y, r, f, bad: null };
  render();
  const box = $('stage').getBoundingClientRect();
  if (box.top < 0 || box.top > innerHeight * 0.4) $('stage').scrollIntoView({ block: 'start', behavior: calm.matches ? 'auto' : 'smooth' });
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

const DO = {
  uncover() { ui.curtain = null; ui.shown = viewer; game.events = []; show(game); },
  untag() { ui.tags.pop(); render(); },
  tag() { const slots = ui.tags; ui.tags = []; if (!move({ type: 'tag', slots })) ui.tags = slots; },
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
  if (game.phase === 'tag') {
    const at = ui.tags.indexOf(slot);
    if (at >= 0) ui.tags.splice(at, 1);
    else if (ui.tags.length < E.TAGS.length) ui.tags.push(slot);
    play('tick');
    render();
  } else if (ui.placing?.slot === slot) DO.cancel();
  else startPlacing(game.market[slot].id, slot);
});
$('players').addEventListener('click', (e) => {
  const seat = e.target.closest('[data-seat]')?.dataset.seat;
  if (seat === undefined) return;
  Object.assign(ui, { shown: Number(seat), placing: null, room: null });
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
  prizesFor = null;
  save();
  if (canRate() && table.seats[1].auto) table.seats[1].name = closest(me.rating, RIVALS.filter((r) => !table.seats.some((s, i) => i > 1 && s.name === r.name))).name;
  sendRound();
  renderLobby();
  drawRating();
  $('setup').scrollIntoView({ block: 'start' });
});
$('copy-report').addEventListener('click', () => copy(`${$('report').innerText}\n\nhttps://maybenull.com/airtight/`, $('copy-report')));

// Dragging: the module follows the finger, and drops into the closest spot that fits.
const stage = $('stage');
const cellAt = (e) => {
  const box = $('board').getBoundingClientRect();
  return [((e.clientX - box.left) / box.width) * LOT, ((e.clientY - box.top) / box.height) * LOT];
};
let drag = null;
stage.addEventListener('pointerdown', (e) => {
  const [x, y] = cellAt(e);
  if (!ui.placing) return;
  e.preventDefault();
  stage.setPointerCapture(e.pointerId);
  const g = ui.placing;
  const o = E.orient(g.id, g.r, g.f);
  const on = x >= g.x - 0.6 && y >= g.y - 0.6 && x <= g.x + o.w + 0.6 && y <= g.y + o.h + 0.6;
  drag = on ? { dx: x - g.x, dy: y - g.y } : { dx: o.w / 2, dy: o.h / 2 };
  if (!on) setGhost({ ...g, x: Math.round(x - drag.dx), y: Math.round(y - drag.dy) });
});
stage.addEventListener('pointermove', (e) => {
  if (!drag || !ui.placing) return;
  const [x, y] = cellAt(e);
  const to = { ...ui.placing, x: Math.round(x - drag.dx), y: Math.round(y - drag.dy) };
  if (to.x !== ui.placing.x || to.y !== ui.placing.y) setGhost(to);
});
const drop = () => { if (drag && ui.placing) setGhost(ui.placing, 1.5); drag = null; };
stage.addEventListener('pointerup', drop);
stage.addEventListener('pointercancel', drop);
stage.addEventListener('click', (e) => {
  if (ui.placing || !game) return;
  const [x, y] = cellAt(e).map(Math.floor);
  const rooms = game.players[ui.shown].rooms;
  const i = rooms.findIndex((p) => E.orient(p.id, p.r, p.f).cells.some(([cx, cy]) => p.x + cx === x && p.y + cy === y));
  ui.room = i < 0 || i === ui.room ? null : i;
  ui.info = null;
  render();
});
stage.addEventListener('keydown', (e) => {
  if (!ui.placing || e.metaKey || e.ctrlKey || e.altKey) return;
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
