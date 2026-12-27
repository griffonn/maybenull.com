// The rules as pictures. Every example is a real position, drawn by art.js and scored by
// engine.js, so the examples can't disagree with the game. airtight.astro runs this at build time.

import { PAIRS, TYPES, TYPE_IDS } from './data.js';
import * as E from './engine.js';
import { TUBE_COST, piece } from './modules.js';
import { U, drawable, hullArt, planArt, stationArt, typeIcon } from './art.js';

const at = (id, x, y, r = 0, f = 0) => ({ id, x, y, r, f });
const HUB = at('hub', 5, 5);
/** A price tag, as on the table. */
const pin = (n, seat, letter) => `<span class="pin" style="--seat: var(--seat-${seat})"><b>${n}</b><i>${letter}</i></span>`;
const coin = (n, who = '') => `<span class="coin">${n}</span>${who ? `<span class="hint">${who}</span>` : ''}`;
const sum = (...parts) => `<p class="sum">${parts.join(' ')}</p>`;
const yes = '<b class="yes">✓</b>';
const no = '<b class="minus">✗</b>';

/** Part of a station. `bad`: draws the last piece as one that may not go there. */
function scene(rooms, label, bad = false) {
  const info = E.readStation(rooms);
  const b = E.bounds(rooms);
  const pad = 14;
  const [x, y, w, h] = [b.x0 * U - pad, b.y0 * U - pad, (b.x1 - b.x0 + 1) * U + 2 * pad, (b.y1 - b.y0 + 1) * U + 2 * pad];
  const drawn = drawable(rooms, info, E.isModule);
  const last = bad ? stationArt([{ ...drawn.pop(), points: undefined, cls: 'bad' }]) : '';
  return `<svg class="scene" viewBox="${x} ${y} ${w} ${h}" style="--w:${w}" role="img" aria-label="${label}"><rect class="sky" x="${x}" y="${y}" width="${w}" height="${h}"/>${hullArt(rooms.slice(0, drawn.length), info)}${stationArt(drawn)}${last && `<g class="ghost bad">${last}</g>`}</svg>`;
}
const example = (title, pictures, text) => `<figure class="example"><h3>${title}</h3><div class="scenes">${pictures}</div><figcaption>${text}</figcaption></figure>`;

const GARDEN = 'garden.0.0.xx.00W10E.3.3.quarters.2.1';
const TALL = 'garden.4.0.x-x.00W01W.4.3..0.2';
const BUNKS = 'quarters.0.0.x-x.00N00W01W.2.3..0.3';
const LIBRARY = 'quarters.1.0.xx.10E.4.3..0.4';
const TUBA = 'engine.1.0.xx.00W10E.3.3..0.5';
/** One of each type, for the list of bonuses. */
const SAMPLES = { quarters: 'quarters.0.0.xx.00W10E.3.3..0.6', garden: 'garden.4.0.xx.00W10E.3.3..0.7', tank: 'tank.1.0.xx.00W10E.3.3..0.8', engine: TUBA, reactor: 'reactor.0.0.xx.00W10E.3.3..0.9' };

/** Who gets on with whom: friends along the ring, foes across it. */
function ring() {
  const spot = (type) => { const a = (TYPE_IDS.indexOf(type) / 5) * 2 * Math.PI - Math.PI / 2; return [150 + 92 * Math.cos(a), 118 + 88 * Math.sin(a)]; };
  const lines = PAIRS.map(([a, b, why], i) => {
    const [[x1, y1], [x2, y2]] = [spot(a), spot(b)];
    return `<path class="${i < 5 ? 'friends' : 'foes'}" d="M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}"><title>${a} and ${b}: ${why}</title></path>`;
  }).join('');
  const nodes = TYPE_IDS.map((t) => {
    const [x, y] = spot(t);
    const icon = typeIcon(t).match(/ d="([^"]+)"/)[1];
    return `<g class="module ${t}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><circle class="floor node" r="28"/><path class="emblem" d="${icon}" transform="translate(-9 -17) scale(.75)"/><text class="points" y="13">${t}</text></g>`;
  }).join('');
  return `<svg class="ring" viewBox="0 0 300 226" role="img" aria-label="${PAIRS.map(([a, b, why], i) => `${a} and ${b} are ${i < 5 ? 'friends' : 'foes'}: ${why}`).join('. ')}">${lines}${nodes}</svg>`;
}

const equation = (rooms, i) => {
  const it = E.readStation(rooms)[i];
  return sum(...it.why.map(([n, why], k) => `<b class="${n < 0 ? 'minus' : ''}">${n < 0 ? '−' : k ? '+' : ''}${Math.abs(n)}</b><span class="hint">${why}</span>`), `= <b>${it.points}</b>`);
};

const DOME = at('garden.salad-dome', 7, 5);
// The square fills the big corner.
const fit = [HUB, at('quarters.sun-lounge', 7, 6), at('quarters.grandmas-parlour', 8, 7)];
const dome = [HUB, DOME, at('tank.mop-cupboard', 10, 5, 3), at('quarters.sock-exchange', 8, 8, 1), at('quarters.whisper-booth', 9, 4)];

const tagged = piece(GARDEN).cost;
const [big, small] = E.TAGS;
const met = [HUB, at(GARDEN, 7, 6)];
const missed = [HUB, at(GARDEN, 7, 5)];
const touching = [HUB, at(GARDEN, 7, 6), at(BUNKS, 9, 6), at(LIBRARY, 7, 7)];
const blocked = [HUB, at(TALL, 7, 5)];
const leaky = [HUB, at(TUBA, 7, 6)];
const sealed = [...leaky, at('cross', 9, 6)];

export const GUIDE = `
<ol class="steps">
  <li><b>Tag</b><span>everyone, in secret</span></li>
  <li><b>Build or scavenge</b><span>one by one</span></li>
  <li><b>Add a tube</b><span>if you like, ${TUBE_COST} coins</span></li>
  <li><b>+${E.STIPEND} coins</b><span>and the next round</span></li>
</ol>
<div class="examples">
${example('Pin your tags', `<div class="tagged">${planArt(GARDEN)}${pin(big, 2, 'A')}${pin(small, 1, 'Y')}</div>`,
    `${sum(coin(tagged, 'bank'), '+', `${pin(big, 2, 'A')}<span class="hint">Ann</span>`, '+', `${pin(small, 1, 'Y')}<span class="hint">you</span>`, '=', `<b>${tagged + big + small} coins</b>`)}
    <p>Ben buys it: Ann gets ${big}, you get ${small}. If you buy it, your own ${small} go to the bank. The price is the same for everybody.</p>`)}
${example('Make hatches meet', `<div>${scene(met, 'A garden whose hatch meets a hatch of the hub')}${yes}</div><div>${scene(missed, 'A garden beside the hub, with its hatch against a wall', true)}${no}</div>`,
    '<p>Turn it, flip it, put it anywhere. One of its hatches has to meet a hatch of your station.</p>')}
${example('Mind the neighbors', scene(touching, 'A garden that touches two quarters'),
    `${equation(touching, 1)}<p>The garden likes quarters. Touching is enough: only one of these two shares a hatch with it.</p>`)}
${example("Don't block a hatch", scene(blocked, 'A garden with one hatch facing the wall of the hub'),
    `${equation(blocked, 1)}<p>A hatch against a wall costs a point. A hatch open to space costs nothing, and space has no edge.</p>`)}
${example('Close every hatch', `${scene(leaky, 'An engine with one open hatch')}<span class="arrow" aria-label="then">→</span>${scene(sealed, 'The same engine with a tube on its last hatch: the hull lights up')}`,
    `<p>The tube closes the last hatch, so the engine is <b>airtight</b>. It lights up and pays its bonus once: ${2 * piece(TUBA).hatches.length} coins.</p>`)}
${example('Shop around', `<div class="fading">${[3, 2, 1].map((n) => coin(n)).join('<span class="arrow">→</span>')}<span class="arrow">→</span><s>scrap</s></div>`,
    `<p>What nobody buys gets a coin cheaper every round. Too poor? Scavenge for ${coin(E.REST)} instead of building.</p>`)}
</div>
<h3>What each type pays when it becomes airtight</h3>
<ul class="bonuses">${TYPE_IDS.map((t) => `<li>${planArt(SAMPLES[t]).replace('class="module', 'class="airtight module')}<span><b>${TYPES[t].name}</b><br>${TYPES[t].seal}</span></li>`).join('')}</ul>
<div class="examples">
${example('Friends and foes', ring(), '<p><span class="key friends"></span> Friends: some modules gain points for touching one. <span class="key foes"></span> Foes: some lose points. It is on the card.</p>')}
${example('Only in Airtight Classic', `${scene(dome, 'A round garden that touches a tank and two quarters')}`,
    `${equation(dome, 1)}<p>Every type counts once, so it wants a mixed crowd. A round room touches others only in the middles of its sides.</p>`)}
${example('Docking, in Classic too', scene(fit, 'A square room filling the notch of a corner room, two hatches on each of two walls'),
    `${equation(fit, 1)}${equation(fit, 2)}<p>Two hatches side by side are a door. Door against door is a <b>dock</b>, and some modules score for each one. The square fills the corner and docks twice. A Crossing fills the small corner.</p>`)}
${example('What is it worth to you?', `<div class="worthy">${[[9, 1, '★ best'], [6, 0.67, ''], [11, 1, 'too dear']].map(([n, w, word], i) => `<span class="fit ${['best', '', 'dear'][i]}" style="--seat: var(--seat-1); --fit: ${w}"><span class="fit-bar"></span><b>+${n}</b><span class="fit-word">${word}</span></span>`).join('')}</div>`,
    '<p>On top of every card: the points it adds right now, on its best spot of the station you are looking at. The best one that its builder can pay for has a star. Tap a name to see what the others want, then pin your tag on it.</p>')}
${example('Then add it up', `<div class="endgame">
    <p>Contract, first <b>+${E.FIRST}</b></p><p>Contract, later <b>+${E.LATER}</b></p>
    <p>Most in demand <span>${typeIcon('tank').repeat(3)}</span> <b>+${E.DEMAND}</b></p>
    <p>${coin(1).repeat(E.COINS_PER_POINT)} <b>+1</b></p></div>`,
    '<p>If several have the most, each of them scores. The hub and tubes pay no bonus and don\'t count as modules. Most points wins, then most coins. If that is a tie too, you share it.</p>')}
</div>`;
