// Who holds the game and who may do what. It never touches the page: what there is to show goes through `hooks`.
//
// One browser, the host, holds the whole game (state). Everyone else, bots included,
// gets view(state, seat) and sends actions back. A local game is a host without guests.

import { botMove } from '../bot.js';
import * as E from '../engine.js';
import { SHOUTS } from '../flavour.js';
import { computerMove, wakeMind } from '../mind.js';
import { still } from '../motion.js';
import { Line, randomId } from '../net.js';
import { store } from './dom.js';
import { canRate, giveUp, settle } from './record.js';
import { cur, here, myId, NO_TAGS, relays, rivalAt, table, ui } from './state.js';

/** What the page wants to hear about. app.js fills it in. */
export const hooks = {};
const seen = new Map(); // guest → { at, n }
const save = () => { if (table.host) store.set('airtight-table', table.state && table.state.phase !== 'end' ? { seats: table.seats, state: table.state, secret: table.secret, rated: table.rated } : null); };
/** `rated`: whether a game that could count towards the rating should. */
export function start(rated) {
  giveUp(table);
  table.rated = canRate(table) && rated ? { moves: {}, thumbs: {} } : null;
  table.state = E.newGame({ seats: table.seats.map((s) => ({ name: s.name, bot: s.kind === 'bot' })), seed: crypto.getRandomValues(new Int32Array(1))[0], mode: table.mode });
  cur.viewer = here()[0];
  Object.assign(ui, { shown: cur.viewer, tags: NO_TAGS, placing: null, peek: null, held: false, room: null, curtain: here().length > 1 ? cur.viewer : null, info: null });
  publish();
}
/** Host: the state changed. Save it, send it round, show it, let the bots think. */
function publish() {
  if (table.state.phase === 'end') {
    const moved = settle(table);
    if (moved) hooks.rated(moved);
  }
  save();
  sendRound();
  hooks.show(E.view(table.state, cur.viewer));
  bots();
}
/** The seats of guests who haven't been heard from in a while. */
const quietSeats = () => table.seats.flatMap((s, i) => (s.kind === 'net' && Date.now() - (seen.get(s.client)?.at ?? 0) > 30_000 ? [i] : []));
export function sendRound(only) {
  if (!table.line) return;
  cur.away = quietSeats();
  table.seats.forEach((s, i) => {
    if (s.kind !== 'net' || (only && s.client !== only)) return;
    if (table.state) table.line.send(s.client, { t: 'state', away: cur.away, view: E.view(table.state, i) });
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
export function move(action) {
  if (table.host) {
    try { act(cur.viewer, action); return true; } catch (e) { hooks.complain(e.message); return false; }
  }
  // Check it here first, so mistakes are answered at once. The host has the last word.
  sent = { n: (sent?.n ?? 0) + 1, action, v: cur.game.v, at: 0 };
  ui.busy = true;
  resend();
  hooks.render();
  return true;
}
function resend() {
  if (!sent?.action || Date.now() - sent.at < 2500) return;
  sent.at = Date.now();
  table.line.send(table.hostId ?? '*', { t: 'act', n: sent.n, v: sent.v, action: sent.action });
}
function openLine() {
  table.line = new Line({
    secret: table.secret, me: myId, relays,
    onMessage: table.host ? fromGuest : fromHost,
    onChange: (n) => { cur.net = n; hooks.net(); },
  });
  table.line.onOpen = () => { if (!table.host) hello(); };
}
export const inviteLink = () => `${location.origin}${location.pathname}#join=${table.secret}${relays.map((r) => `&relay=${encodeURIComponent(r)}`).join('')}`;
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
      hooks.joined();
    } else if (seat < 0) { table.line.send(from, { t: 'full', started: !!table.state }); return; }
    table.line.connect(from);
    if (table.state) { sendRound(from); save(); } else { sendRound(); hooks.lobby(); }
    return;
  }
  if (seat < 0) return;
  if (body.t === 'ping') {
    if (table.state ? body.v !== table.state.v : !body.lobby) sendRound(from);
    if (cur.away.includes(seat)) { sendRound(); hooks.render(); }
  } else if (body.t === 'act' && table.state) {
    if (body.n === known.n) { sendRound(from); return; } // heard it, they missed the answer
    known.n = body.n;
    try { act(seat, body.action); } catch (e) { table.line.send(from, { t: 'no', n: body.n, error: e.message }); }
  } else if (body.t === 'shout') shout(seat, body.n);
  else if (body.t === 'bye' && !table.state) { table.seats.splice(seat, 1); sendRound(); hooks.lobby(); }
}
function fromHost(from, body) {
  if (body.t === 'lobby' || body.t === 'state' || body.t === 'full') { table.hostId = from; table.heard = Date.now(); }
  if (from !== table.hostId) return;
  table.heard = Date.now();
  if (body.t === 'full') hooks.joinStatus(body.started ? 'That game has already started without you. Ask the host for a new table.' : 'That table is full.', 'error');
  if (body.t === 'lobby') {
    Object.assign(table, { seats: body.seats, inside: true });
    cur.game = null;
    hooks.joinStatus(`You're in. Waiting for ${body.seats[0].name} to start${body.mode === 'classic' ? ' a game of Airtight Classic' : ''}.`, 'busy');
    hooks.lobby();
    hooks.waiting();
  }
  if (body.t === 'state') {
    cur.away = body.away;
    const v = body.view;
    if (cur.game && cur.game.v === v.v) { hooks.render(); return; }
    if (sent?.action && v.v > sent.v) { sent.action = null; ui.busy = false; }
    cur.viewer = v.seat;
    if (!cur.game) ui.shown = cur.viewer;
    hooks.show(v);
  }
  if (body.t === 'no' && body.n === sent?.n) { sent.action = null; ui.busy = false; hooks.complain(body.error); }
  if (body.t === 'shout') hooks.heard(body.seat, body.n);
}
const hello = () => { if (table.joining) table.line.send(table.hostId ?? '*', { t: 'hello', name: hooks.myName() }); };
setInterval(() => {
  if (!table.line) return;
  if (table.host) {
    const before = cur.away.join();
    cur.away = quietSeats();
    if (cur.away.join() !== before) { if (table.state) { sendRound(); hooks.render(); } else hooks.lobby(); }
    return;
  }
  if (sent?.action) resend();
  if (!table.joining) return;
  const quiet = Date.now() - (table.heard ?? 0);
  if (!table.hostId) { if (!(table.ticks = ((table.ticks ?? 0) + 1) % 4)) hello(); }
  else if (!(table.ticks = ((table.ticks ?? 0) + 1) % 8)) {
    if (quiet > 40_000) hello();
    else table.line.send(table.hostId, { t: 'ping', v: cur.game?.v ?? null, lobby: !cur.game });
  }
  hooks.net();
}, 1000);
function shout(seat, n) {
  if (!SHOUTS[n]) return;
  table.seats.forEach((s) => { if (s.kind === 'net') table.line.send(s.client, { t: 'shout', seat, n }); });
  hooks.heard(seat, n);
}
/** Host: make the table something others can join. */
export function invite() {
  if (!table.secret) table.secret = randomId();
  if (!table.line) openLine();
}
/** Guest: look for the table. */
export function join() {
  table.joining = true;
  if (table.line) hello(); else openLine();
}
/** Host: a saved game comes back. */
export function resume(saved) {
  Object.assign(table, saved);
  cur.viewer = E.mustAct(table.state, here()[0]) ? here()[0] : here().find((i) => E.mustAct(table.state, i)) ?? here()[0];
  ui.shown = cur.viewer;
  ui.curtain = here().length > 1 ? cur.viewer : null;
  if (table.secret) hooks.invited();
  table.state.events = [];
  publish();
}
/** Host: the game is put away, and everyone is back at the lobby. */
export function putAway() {
  table.state = null;
  cur.game = null;
  save();
}
/** Host: take a seat away. */
export function dismiss(i) {
  const [gone] = table.seats.splice(i, 1);
  if (gone.client) table.line.send(gone.client, { t: 'full' });
  sendRound();
}
/** Host: a computer plays on for someone who is away. */
export function replaceWithComputer(i) {
  Object.assign(table.seats[i], { kind: 'bot' });
  table.state.players[i].bot = true;
  table.state.v++;
  table.state.events = [];
  publish();
}
/** What a person at this browser shouts. */
export function say(n) {
  if (table.host) shout(cur.viewer, n);
  else table.line.send(table.hostId, { t: 'shout', n });
}
/** A guest who closes the page before the game starts gives up their seat. */
export function goodbye() { if (table.line && !table.host && !cur.game && table.inside) table.line.send(table.hostId, { t: 'bye' }); }
