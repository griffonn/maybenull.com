// Before the game: who sits at the table, and how others get to it.

import { rivalsIn } from '../data.js';
import { closest, fromCode, toCode } from '../rating.js';
import { play, setSound, soundOn } from '../sound.js';
import { $, copy, esc, plural, store } from './dom.js';
import { drawRating, renderRating } from './rating-view.js';
import { canRate, left, rating, record, stored } from './record.js';
import { dismiss, invite, inviteLink, join, resume, sendRound, start } from './session.js';
import { cur, hash, invited, prefs, table } from './state.js';

export function joinStatus(text, kind) { const el = $('join-status'); el.textContent = text; el.dataset.kind = kind; }
export function renderNet() {
  for (const el of document.querySelectorAll('.net')) {
    el.hidden = !table.line;
    const direct = cur.net.direct.length;
    const lost = !table.host && table.hostId && Date.now() - table.heard > 25_000;
    el.textContent = lost ? "The host's browser has gone quiet. The game goes on when it comes back."
      : direct ? `Connected directly${table.host ? ` to ${plural(direct, 'player')}` : ' to the host'}.`
        : cur.net.relays ? `Connected through ${plural(cur.net.relays, 'relay')}.` : 'Connecting…';
    el.dataset.kind = lost ? 'warn' : '';
  }
}
export const myName = () => $('name').value.trim() || 'You';
export function ratingMoved({ rating: now, change }) {
  $('rating-change').innerHTML = `Your rating is <b>${now}</b>, ${change ? `${change > 0 ? 'up' : 'down'} ${Math.abs(change)}` : 'unchanged'}.`;
}
export function renderLobby() {
  const mine = table.host;
  $('seats').innerHTML = table.seats.map((s, i) => `<li>
    <span class="meta">${i + 1}</span>
    ${mine && s.kind === 'here' && i ? `<input type="text" maxlength="18" data-name="${i}" aria-label="Name of player ${i + 1}" value="${esc(s.name)}" autocomplete="off">` : mine && s.kind === 'bot' ? '' : `<b>${esc(i || !mine ? s.name : myName())}</b>`}
    ${mine && s.kind === 'bot' ? `<select data-rival="${i}" aria-label="Computer player ${i}">${rivalsIn(table.mode).map((r) => `<option ${r.name === s.name ? 'selected' : ''} ${r.name !== s.name && table.seats.some((o) => o.name === r.name) ? 'disabled' : ''} value="${esc(r.name)}">${esc(r.name)}, ${r.rating}</option>`).join('')}</select>` : ''}
    ${mine && s.kind === 'bot' ? '' : `<span class="tag" ${s.kind === 'net' ? 'data-kind="info"' : ''}>${{ here: mine ? (i ? 'on this device' : 'you') : 'host', bot: 'computer', net: 'online' }[s.kind]}</span>`}
    ${mine && i ? `<button class="link" data-remove="${i}" aria-label="Remove ${esc(s.name)}">Remove</button>` : ''}</li>`).join('');
  const full = table.seats.length >= 4;
  for (const id of ['add-bot', 'add-here', 'invite']) $(id).disabled = full && id !== 'invite';
  $('start').disabled = table.seats.length < 2;
  $('rate-box').hidden = !canRate(table);
}
export function openTable() {
  invite();
  $('invite-box').hidden = false;
  $('invite-link').value = inviteLink();
  $('share').hidden = !navigator.share;
  $('invite').hidden = true;
  renderNet();
}
export function setup() {
  $('name').value = store.get('airtight-name') ?? '';
  $('name').addEventListener('input', () => {
    store.set('airtight-name', $('name').value.trim());
    if (table.host && table.seats[0]) { table.seats[0].name = myName(); renderLobby(); }
  });
  // Guests hear of a new name once it is typed, not at every letter.
  $('name').addEventListener('change', () => { if (table.host) sendRound(); });
  for (const el of document.querySelectorAll('[name="mode"]')) {
    el.addEventListener('change', () => { table.mode = el.value; store.set('airtight-mode', el.value); sendRound(); renderLobby(); renderRating(); });
    if (el.value === (hash.has('classic') ? 'classic' : store.get('airtight-mode') ?? 'random')) { el.checked = true; table.mode = el.value; }
  }
  $('hints').value = prefs.hints;
  $('hints').addEventListener('change', (e) => { prefs.hints = e.target.value; store.set('airtight-hints', prefs.hints); });
  $('sound').checked = soundOn();
  $('sound').addEventListener('change', (e) => { setSound(e.target.checked); play('coin'); });

  if (invited) {
    for (const el of document.querySelectorAll('[data-host]')) el.hidden = true;
    $('join').hidden = false;
    $('join-button').hidden = false;
    table.secret = invited;
    $('join-button').addEventListener('click', () => {
      $('join-button').hidden = true;
      joinStatus('Looking for the table…', 'busy');
      play('yours');
      join();
    });
    renderLobby();
    return;
  }

  const rival = () => closest(rating.me.rating, rivalsIn(table.mode).filter((r) => !table.seats.some((s) => s.name === r.name)));
  table.seats = [{ name: myName(), kind: 'here' }];
  table.seats.push({ name: rival().name, kind: 'bot', auto: true }); // auto: nobody chose this one, so it may follow the rating
  renderRating();
  addEventListener('resize', drawRating);
  $('rating-copy').addEventListener('click', () => copy(toCode(rating.me), $('rating-copy')));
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
    $('resume-button').addEventListener('click', () => resume(saved));
  }
  $('seats').addEventListener('click', (e) => {
    const i = Number(e.target.dataset?.remove);
    if (!i) return;
    dismiss(i);
    renderLobby();
  });
  $('seats').addEventListener('change', (e) => {
    if (e.target.dataset?.name) sendRound();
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
  $('start').addEventListener('click', () => { table.seats[0].name = myName(); $('rating-change').textContent = ''; start($('rate').checked); });
  renderLobby();
}
