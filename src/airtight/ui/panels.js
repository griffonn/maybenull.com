// The words around the board: who is who, the line under it, the buttons, the contracts and the verdict.

import { typeIcon } from '../art.js';
import { CONTRACTS, TYPES } from '../data.js';
import * as E from '../engine.js';
import { prizes, report, stationName } from '../flavour.js';
import { piece, TUBE_COST, TUBES } from '../modules.js';
import { gainOf, worth } from './advice.js';
import { $, cap, copy, esc, fill, plural, signed } from './dom.js';
import { cur, table, ui } from './state.js';
import { absent, badge, canTube, isMe, mustI, pinHtml, seatStyle } from './widgets.js';

export function renderTop() {
  const over = cur.game.phase === 'end';
  fill($('round'), `<b>${over ? 'the end' : `round ${cur.game.round}/${cur.game.rounds}`}</b> <span class="pips" aria-hidden="true">${Array.from({ length: cur.game.rounds }, (_, i) => `<i class="${over || i + 1 < cur.game.round ? 'done' : i + 1 === cur.game.round ? 'now' : ''}"></i>`).join('')}</span>${over ? '' : ` in demand: ${cur.game.demand.map((t) => TYPES[t].name.toLowerCase()).join(', ')}`}`);
  const n = cur.game.players.length;
  fill($('players'), cur.game.players.map((p, i) => {
    const sc = over ? cur.game.final[i] : E.score(cur.game, i);
    const doing = over ? (cur.game.winners.includes(i) ? 'winner' : '')
      : cur.away.includes(i) ? 'away' : cur.game.phase === 'tag' ? `${['1st', '2nd', '3rd', '4th'][(i - cur.game.first + n) % n]}${p.tags ? ' ✓' : ''}<span class="more">${p.tags ? ' ready' : ' · tagging'}</span>` : cur.game.turn === i ? 'building' : (i - cur.game.first + n) % n === cur.game.taken + 1 ? 'next' : '';
    return `<button data-key="p${i}" data-seat="${i}" aria-pressed="${ui.shown === i}" class="player ${doing === 'building' || doing === 'winner' ? 'active' : ''}" style="${seatStyle(i)}">
      <span class="who">${badge(i)}<span class="name">${esc(p.name)}</span></span><span class="nums"><span><b class="pts">${sc.total}</b> pts</span> <span class="purse"><span class="coin" aria-hidden="true"></span><b>${p.coins}</b><span class="visually-hidden"> coins</span></span></span><span class="doing">${doing || '&nbsp;'}</span></button>`;
  }).join(''));
  const roster = $('roster');
  roster.style.setProperty('--n', n);
  roster.classList.toggle('full', n === 4);
  roster.style.setProperty('--turn', cur.game.turn);
  roster.classList.toggle('building', cur.game.phase === 'build');
}
const reasons = (why) => why.map(([n, t]) => `${n > 0 ? '+' : ''}${n} ${t}`).join(', ');
/** One line about a legal placement: the points, where they come from, and what becomes airtight. */
function placeWords(seat, g) {
  const p = cur.game.players[seat];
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
export function renderInfo() {
  const el = $('info');
  let html = '';
  let kind = '';
  if (ui.info?.kind === 'error') { html = esc(ui.info.text); kind = 'error'; }
  else if (ui.placing) {
    const g = ui.placing;
    if (g.bad) html = esc(g.bad);
    else {
      html = placeWords(cur.viewer, g);
    }
  } else if (ui.peek?.stay && worth(ui.shown)[ui.peek.slot]) {
    const { slot } = ui.peek;
    const [best] = worth(ui.shown)[slot];
    const { total } = E.price(cur.game, slot, ui.shown);
    const short = cur.game.phase === 'build' && total > cur.game.players[ui.shown].coins;
    html = best ? `${placeWords(ui.shown, { ...best, slot })}${short ? ` It costs ${total}, too much for ${isMe(ui.shown) ? 'you' : esc(cur.game.players[ui.shown].name)} now.` : ''}` : `The ${esc(piece(cur.game.market[slot].id).name)} doesn't fit anywhere on this station.`;
  } else if (ui.room !== null && cur.game.players[ui.shown].rooms[ui.room]) {
    const p = cur.game.players[ui.shown];
    const r = E.readStation(p.rooms)[ui.room];
    const def = piece(p.rooms[ui.room].id);
    html = `<b>${esc(def.name)}</b>${TYPES[def.type] ? `, ${def.type}` : ''}. ${plural(r.points, 'point')}${r.why.length ? `: ${reasons(r.why)}` : ''}. ${def.effect ? `${cap(effectWords(def.effect))}. ` : ''}${r.airtight ? 'Airtight.' : r.blocked ? 'It can never become airtight.' : `${r.hatches.filter((d) => d.state === 'open').length} open ${r.hatches.filter((d) => d.state === 'open').length === 1 ? 'hatch' : 'hatches'}.`} <i>${esc(def.line)}</i>`;
  } else if (ui.info?.kind === 'line') html = `<i>${esc(ui.info.text)}</i>`;
  else if (cur.game.phase === 'end') html = `${cur.game.winners.map((i) => esc(cur.game.players[i].name)).join(' and ')} ${cur.game.winners.length > 1 ? 'share the win' : 'wins'}. Tap a name to visit their station.`;
  else if (ui.curtain !== null) html = 'No peeking.';
  else if (cur.game.phase === 'tag') html = mustI() ? `Pin a price on every module: tap the one that gets your ${cur.game.market.length} first, then ${cur.game.market.length - 1}, down to 1. Whoever buys it pays you that. Your own tag costs you nothing.` : 'Your tags are pinned. Waiting for the others.';
  else if (mustI()) html = !cur.game.did.any ? 'Your turn: tap a module to buy it and build it, or go scavenging for coins.' : cur.game.did.acts ? '<b>The reactor gives you one more action.</b> Buy another module, or go scavenging.' : 'Add a tube if you like, or end your turn.';
  else html = `${esc(cur.game.players[cur.game.turn].name)} is building.`;
  fill(el, html);
  el.dataset.kind = kind;
}
const effectWords = ({ type, n, reach }) => `${n > 0 ? '+' : '−'}${Math.abs(n)} for every ${reach === 'kinds' ? 'different type touching it' : `${type} ${reach === 'station' ? 'in the station' : 'touching it'}`}`;
/** What a module that becomes airtight will pay. */
function sealGain(def, to) {
  const i = to.rooms.findIndex((r) => r.id === def.id);
  return E.sealReward(def, E.sealPoints(to.rooms, to.info, i)).text;
}
export function renderBar() {
  const bar = $('bar');
  if (cur.game.phase === 'end') { fill(bar, ''); return; }
  const p = cur.game.players[cur.viewer];
  const b = (act2, text, cls = '', extra = '') => `<button class="${cls}" data-key="${act2}" data-do="${act2}" ${extra}>${text}</button>`;
  const gone = absent();
  let html = '';
  if (ui.curtain !== null) html = `<span class="ask">Pass the device to <b>${esc(cur.game.players[ui.curtain].name)}</b>.</span>${b('uncover', `I'm ${esc(cur.game.players[ui.curtain].name)}`, 'primary')}`;
  else if (ui.busy) html = '<span class="ask">Sending…</span>';
  else if (!mustI()) html = `<span class="ask">${gone !== undefined ? `${esc(cur.game.players[gone].name)} is away. ${b('replace', 'Let the computer play for them')}` : cur.game.phase !== 'build' ? 'Waiting for the others…' : `${esc(cur.game.players[cur.game.turn].name)} is thinking…`}</span>`;
  else if (cur.game.phase === 'tag') {
    const values = E.tagValues(cur.game);
    const free = (k) => ui.tags[k] === undefined || ui.tags[k] === null;
    const at = values.findIndex((_, k) => free(k));
    html = `<span class="ask tray">${at < 0 ? 'All pinned' : 'Your tags'} ${values.map((t, k) => (free(k) ? pinHtml(t, cur.viewer).replace('class="pin"', `class="pin ${k === at ? 'next' : ''}"`) : '<span class="pin-gone"></span>')).join('')}</span>${ui.tags.some((x) => x !== null) ? b('untag', 'Undo') : ''}${b('tag', 'Pin the tags', 'primary', at < 0 ? '' : 'disabled')}`;
  }
  else if (ui.placing) html = `${b('turn', 'Turn')}${b('flip', 'Flip')}${b('next', 'Next')}${b('cancel', 'Cancel')}${b('place', ui.placing.slot === undefined ? (p.free ? 'Build, free' : `Build: ${TUBE_COST}`) : (({ total }) => (total < 0 ? `Build: get ${-total}` : `Build: ${total}`))(E.price(cur.game, ui.placing.slot, cur.viewer)), 'primary', ui.placing.bad ? 'disabled' : '')}`;
  else {
    const tubes = canTube() ? `<span class="group"><span class="hint">${p.free ? `${plural(p.free, 'free tube')}:` : `tube, ${TUBE_COST} coins:`}</span>${TUBES.map((t) => b(`p-${t.id}`, t.name, 'small')).join('')}</span>` : '';
    html = tubes + (cur.game.did.acts ? b('rest', `Scavenge, +${E.REST} coins`) : '') + (cur.game.did.any ? b('end', 'End turn', cur.game.did.acts ? '' : 'primary') : '');
  }
  fill(bar, html);
}
export function renderSide() {
  const p = cur.game.players[cur.viewer];
  const info = E.readStation(p.rooms);
  fill($('contracts'), cur.game.contracts.map((c) => {
    const [now, needed] = E.progress(c.id, p.rooms, info);
    return `<li><b>${esc(CONTRACTS[c.id].name)}</b> ${esc(CONTRACTS[c.id].text)}. ${c.by.length ? `Done by ${c.by.map((i) => esc(cur.game.players[i].name)).join(', ')}.${c.by.length < cur.game.players.length ? ` ${E.LATER} points for the next.` : ''}` : `${E.FIRST} points for the first.`}${c.by.includes(cur.viewer) ? '' : ` <span class="hint">You: ${Math.min(now, needed)} of ${needed}.</span>`}</li>`;
  }).join(''));
  fill($('demand'), cur.game.demand.map((t) => `<li><b>${typeIcon(t)} ${TYPES[t].name}</b> ${cur.game.players.map((q, i) => `${esc(q.name)} ${E.countType(cur.game.players[i], t)}`).join(', ')}.</li>`).join(''));
  fill($('log'), [...cur.game.log].reverse().map((l) => `<li>${l.seat === null ? '' : `<b>${esc(cur.game.players[l.seat].name)}</b> `}${esc(l.text)}</li>`).join(''));
  $('shouts').hidden = !table.line;
}
let prizesFor = null;
export const resetEnd = () => { prizesFor = null; };
export function renderEnd() {
  $('ending').hidden = cur.game.phase !== 'end';
  if (cur.game.phase !== 'end') return;
  const read = (q) => E.readStation(q.rooms);
  if (prizesFor?.v !== cur.game.v) prizesFor = { v: cur.game.v, list: prizes(cur.game, read) };
  const order = cur.game.players.map((_, i) => i).sort((a, b) => cur.game.final[b].total - cur.game.final[a].total );
  const rows = [['total', 'total'], ['modules', 'station'], ['airtight', 'airtight'], ['contracts', 'contracts'], ['demand', 'demand']];
  fill($('standings'), `<thead><tr><th>points</th>${order.map((i) => `<th scope="col">${esc(cur.game.players[i].name)}</th>`).join('')}</tr></thead><tbody>${rows.map(([name, k]) => `<tr><th scope="row">${name}</th>${order.map((i) => `<td>${k === 'total' ? `<b>${cur.game.final[i][k]}</b>` : cur.game.final[i][k]}</td>`).join('')}</tr>`).join('')}</tbody>`);
  fill($('awards'), order.map((i) => `<li><b>${esc(prizesFor.list[i].title)}</b>: ${esc(cur.game.players[i].name)}, ${esc(prizesFor.list[i].why)}.</li>`).join(''));
  const p = cur.game.players[ui.shown];
  fill($('report'), `<h3>${esc(stationName(p.rooms))}</h3><p class="meta">inspector's report · builder: ${esc(p.name)} · ${cur.game.final[ui.shown].total} points</p>${report(p.rooms, read(p)).map((l) => `<p>${esc(l)}</p>`).join('')}`);
  $('again').hidden = !table.host;
}
$('copy-report').addEventListener('click', () => copy(`${$('report').innerText}\n\nhttps://maybenull.com/airtight/`, $('copy-report')));
