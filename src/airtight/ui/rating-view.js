// Your rating, in words and as a chart.

import { rivalsIn } from '../data.js';
import { closest, expected, settling, START } from '../rating.js';
import { $, esc, plural } from './dom.js';
import { rating } from './record.js';
import { table } from './state.js';

export function renderRating() {
  const { me } = rating;
  const match = closest(me.rating, rivalsIn(table.mode));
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
export function drawRating() {
  const { me } = rating;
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
  const lines = rivalsIn(table.mode).filter((r) => r.rating > low && r.rating < peak);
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
