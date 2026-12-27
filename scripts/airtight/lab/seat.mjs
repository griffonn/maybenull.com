// One seat of a game of Airtight as a numbered menu, small enough for a small model to play.
// Every move is recorded for metrics.mjs, with the player's reason and what the network
// thought of the other things it could have done.
//   node scripts/airtight/lab/seat.mjs new <game.json> "Ann,Ben,net:Professor" [seed]
//   node scripts/airtight/lab/seat.mjs next <game.json> <seat>                       waits for this seat's turn, shows the menu
//   node scripts/airtight/lab/seat.mjs play <game.json> <seat> <choice> "<reason>"   a menu number, or two module numbers for tags
// "net:" seats are played by the network. RULES (see rules.mjs) applies to all commands of a game.
import { existsSync, mkdirSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import './rules.mjs';
import { weights } from './weights.mjs';

const E = await import('../../../src/airtight/engine.js');
const B = await import('../../../src/airtight/bot.js');
const { TUBES, piece } = await import('../../../src/airtight/modules.js');
const { CONTRACTS, TYPES } = await import('../../../src/airtight/data.js');
const { load: loadMind } = await import('../judge.mjs');
const { newRecord, observe } = await import('./record.mjs');
const { rate, tension } = await import('./choice.mjs');

const [cmd, file, arg, choice, reason = ''] = process.argv.slice(2);
const read = () => JSON.parse(readFileSync(file, 'utf8'));
const save = (g) => { writeFileSync(`${file}.tmp`, JSON.stringify(g)); renameSync(`${file}.tmp`, file); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let mind;
const judge = (...a) => {
  if (!mind) {
    const tmp = `${file}.mind-${process.pid}`;
    writeFileSync(tmp, JSON.stringify(weights()));
    mind = loadMind(tmp);
    unlinkSync(tmp);
  }
  return mind(...a);
};
async function locked(fn) {
  for (let i = 0; ; i++) {
    try { mkdirSync(`${file}.lock`); break; } catch { if (i > 600) throw new Error('The table is stuck.'); await sleep(50); }
  }
  try { return await fn(); } finally { rmdirSync(`${file}.lock`); }
}

/** Applies a move and records it. */
function act(game, seat, action, extra = {}) {
  const next = E.apply(game.state, seat, action);
  observe(game.record, game.state, seat, action, next, extra);
  game.state = next;
}
async function bots(game) {
  for (;;) {
    const s = game.state;
    const i = s.phase === 'end' ? -1 : s.players.findIndex((p, k) => p.bot && E.mustAct(s, k));
    if (i < 0) return;
    const v = E.view(s, i);
    act(game, i, await B.thinkMove(v, i, judge));
  }
}

const gainText = (g) => `${g.total >= 0 ? '+' : ''}${g.total} points now${g.won.length ? ` (wins contract ${g.won.map((c) => CONTRACTS[c].name).join(', ')})` : ''}`;
const bestGain = (v, seat, slot) => {
  const spot = B.bestSpot(v, seat, v.market[slot].id);
  if (!spot) return null;
  const to = E.preview(v, seat, { type: 'build', slot, x: spot.x, y: spot.y, r: spot.r, f: spot.f });
  return { spot, to, gain: E.gain(v, seat, to) };
};
// A module keeps its number for as long as it is for sale: players misread labels that move.
const label = (v, slot) => `#${v.market[slot].id.split('.').at(-1)}`;
function card(v, slot) {
  const r = piece(v.market[slot].id);
  const likes = r.effect ? `${r.effect.n > 0 ? '+' : ''}${r.effect.n} per ${r.effect.type} touching it` : 'no neighbour effect';
  return `${r.name}: ${r.type}, ${r.value} printed points, ${likes}, ${r.hatches.length} hatches, ${r.cells.length} cells. If airtight: ${TYPES[r.type].seal}`;
}

/** The numbered things this seat can do now. */
function menu(v, seat) {
  const p = v.players[seat];
  const out = [];
  if (v.did.acts) {
    v.market.forEach((m, slot) => {
      const price = E.price(v, slot);
      const found = bestGain(v, seat, slot);
      if (!found) return;
      const { spot, to, gain } = found;
      const owners = m.tags.flatMap((t, i) => (t ? [`${t} is ${i === seat ? 'your own tag (goes to the bank)' : `${v.players[i].name}'s tag`}`] : []));
      const coins = to.coins - p.coins + price.total;
      const sealed = to.rooms.flatMap((r, i) => (to.info[i].airtight && !r.airtight ? [piece(r.id).name] : []));
      const text = `BUY ${label(v, slot)} for ${price.total} coins (bank ${price.base}${owners.length ? `, ${owners.join(', ')}` : ''}). ${gainText(gain)}${sealed.length ? `, makes airtight: ${sealed.join(', ')}` : ''}${coins ? `, earns ${coins} coins` : ''}.\n      ${card(v, slot)}`;
      out.push({ text, can: price.total <= p.coins, action: { type: 'build', slot, x: spot.x, y: spot.y, r: spot.r, f: spot.f } });
    });
    out.push({ text: `SCAVENGE: take ${E.REST} coins instead of buying.`, can: true, action: { type: 'rest' } });
  }
  const cost = E.tubeCost(v, seat);
  if (v.did.any && (!cost || (!v.did.tube && p.coins >= cost))) {
    for (const { id } of TUBES) {
      const spot = B.bestSpot(v, seat, id);
      if (!spot) continue;
      const to = E.preview(v, seat, { type: 'tube', id, x: spot.x, y: spot.y, r: spot.r, f: spot.f });
      const sealed = to.rooms.flatMap((r, i) => (to.info[i].airtight && !r.airtight ? [piece(r.id).name] : []));
      out.push({ text: `TUBE ${piece(id).name} for ${cost} coins: ${gainText(E.gain(v, seat, to))}${sealed.length ? `, makes airtight: ${sealed.join(', ')}` : ''}.`, can: true, action: { type: 'tube', id, x: spot.x, y: spot.y, r: spot.r, f: spot.f } });
    }
  }
  if (v.did.any) out.push({ text: 'END your turn.', can: true, action: { type: 'end' } });
  return out;
}

function show(game, seat) {
  const s = game.state;
  if (s.phase === 'end') {
    console.log(`GAME OVER. ${s.players.map((p, i) => `${p.name} ${s.final[i].total}`).join(', ')}. You are ${s.players[seat].name}.`);
    return;
  }
  const v = E.view(s, seat);
  console.log(`ROUND ${v.round} of ${v.rounds}. You are ${v.players[seat].name}. Turn order starts with ${v.players[v.first].name}.`);
  v.players.forEach((p, i) => {
    const types = p.rooms.map((r) => piece(r.id)).filter((r) => r.id.includes('.')).map((r) => r.type);
    console.log(`  ${p.name}${i === seat ? ' (you)' : ''}: ${E.score(v, i).total} points, ${p.coins} coins, modules: ${types.join(', ') || 'none'}`);
  });
  console.log(`Contracts (first to do it ${E.FIRST} points, later ${E.LATER}): ${v.contracts.map((c) => `${CONTRACTS[c.id].text} [done by ${c.by.map((i) => v.players[i].name).join(',') || 'nobody'}]`).join('; ')}. Most ${v.demand.join(' and most ')} modules at the end: ${E.DEMAND} points each. 3 coins = 1 point at the end.`);
  console.log('Lately: ' + s.log.slice(-5).map((l) => `${l.seat === null ? '' : s.players[l.seat].name + ' '}${l.text}`).join(' | '));
  if (v.phase === 'tag') {
    console.log(`\nPIN YOUR PRICE TAGS: one of ${E.TAGS[0]} coins and one of ${E.TAGS[1]} coins, on two different modules. Whoever buys a tagged module pays that much more, to you.`);
    v.market.forEach((m, slot) => {
      const worth = v.players.map((p, i) => { const f = bestGain(v, i, slot); return `${p.name} ${f ? `+${f.gain.total}` : 'no spot'}`; });
      console.log(`  ${label(v, slot)}: bank price ${E.price(v, slot).base}. ${card(v, slot)}\n      points it would add at once: ${worth.join(', ')}`);
    });
    console.log(`\nAnswer: play <file> ${seat} <two module numbers, the ${E.TAGS[0]}-tag first, e.g. 7,3> "<why>"`);
  } else {
    console.log('\nYOUR CHOICES:');
    menu(v, seat).forEach((o, i) => console.log(`  ${i + 1}. ${o.can ? '' : '[cannot afford] '}${o.text}`));
    console.log(`\nAnswer: play <file> ${seat} <number> "<why>"`);
  }
}

if (cmd === 'new') {
  const seats = arg.split(',').map((n) => (n.startsWith('net:') ? { name: n.slice(4), bot: true } : { name: n }));
  const state = E.newGame({ seats, seed: Number(choice) || Date.now() });
  const game = { state, record: newRecord(state), said: [], rules: process.env.RULES ?? '' };
  await bots(game);
  save(game);
  console.log('ready');
} else if (cmd === 'next') {
  const seat = Number(arg);
  for (let i = 0; i < 100; i++) {
    const { state } = read();
    if (state.phase === 'end' || E.mustAct(state, seat)) { show(read(), seat); process.exit(); }
    await sleep(1000);
  }
  console.log('The others are still thinking. Run next again.');
} else if (cmd === 'play') {
  await locked(async () => {
    const game = read();
    const seat = Number(arg);
    const s = game.state;
    if (!E.mustAct(s, seat)) { console.log('NOT ALLOWED: it is not your move. Run next.'); return; }
    const v = E.view(s, seat);
    let action;
    let extra = {};
    if (s.phase === 'tag') {
      action = { type: 'tag', slots: (String(choice).match(/\d+/g) ?? []).map((n) => v.market.findIndex((_, i) => label(v, i) === `#${n}`)) };
    } else {
      const option = menu(v, seat)[Number(choice) - 1];
      if (!option?.can) { console.log('NOT ALLOWED: pick a number from the menu that you can afford.'); return; }
      action = option.action;
      if (!s.did.any && (action.type === 'build' || action.type === 'rest')) {
        const rated = rate(judge, v, seat);
        const mine = rate(judge, v, seat, [action])[0].value;
        extra = { ...tension(judge, v, seat), regret: Math.max(0, Math.max(...rated.map((r) => r.value)) - mine) };
      }
    }
    try { act(game, seat, action, extra); } catch (e) { console.log('NOT ALLOWED:', e.message); return; }
    game.said.push({ round: s.round, seat, choice, reason });
    await bots(game);
    save(game);
    console.log('done. Run next.');
  });
} else console.log('new | next | play: see the top of this file.');
