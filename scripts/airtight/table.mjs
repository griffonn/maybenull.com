// Airtight in a terminal, for playtesting. The game lives in a JSON file, so several
// people (or agents) can each play a seat from their own shell.
//
//   node scripts/airtight/table.mjs new game.json "Ann,Ben,bot:Mr. Pemble"    (MODE=classic for Airtight Classic)
//   node scripts/airtight/table.mjs look game.json 0            what seat 0 sees
//   node scripts/airtight/table.mjs spots game.json 0 2         where module 2 (or "cross", "long", "elbow") fits, best first
//   node scripts/airtight/table.mjs do game.json 0 '{"type":"rest"}'
//   node scripts/airtight/table.mjs wait game.json 0 540        waits (90 s, or as long as you say) until seat 0 must act
//
// Computers play by rules of thumb. With MIND=mind.json (from train.sh) at `new`, they use that network.
import { existsSync, mkdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from 'node:fs';
import { CONTRACTS, TYPES } from '../../src/airtight/data.js';
import * as E from '../../src/airtight/engine.js';
import { TUBES, piece } from '../../src/airtight/modules.js';
import { botMove, thinkMove } from '../../src/airtight/bot.js';
import { load as loadMind } from './judge.mjs';

const [cmd, file, a, b] = process.argv.slice(2);
const load = () => JSON.parse(readFileSync(file, 'utf8'));
const save = (s) => { writeFileSync(`${file}.tmp`, JSON.stringify(s)); renameSync(`${file}.tmp`, file); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bots = async (s) => {
  const mind = existsSync(`${file}.mind`) ? loadMind(readFileSync(`${file}.mind`, 'utf8')) : null;
  for (;;) {
    const i = s.phase === 'end' ? -1 : s.players.findIndex((p, k) => p.bot && E.mustAct(s, k));
    if (i < 0) return s;
    const v = E.view(s, i);
    s = E.apply(s, i, mind ? await thinkMove(v, i, mind) : botMove(v, i));
  }
};
async function locked(fn) {
  for (let i = 0; ; i++) {
    try { mkdirSync(`${file}.lock`); break; } catch { if (i > 100) throw new Error('The table is stuck: remove the .lock folder.'); await sleep(50); }
  }
  try { return await fn(); } finally { rmdirSync(`${file}.lock`); }
}

function draw(id, r = 0, f = 0) {
  const o = E.orient(id, r, f);
  const g = Array.from({ length: o.h * 2 + 1 }, () => Array(o.w * 2 + 1).fill(' '));
  for (const [x, y] of o.cells) g[y * 2 + 1][x * 2 + 1] = '#';
  for (const [x, y, d] of o.hatches) g[y * 2 + 1 + [-1, 0, 1, 0][d]][x * 2 + 1 + [0, 1, 0, -1][d]] = '^>v<'[d];
  return g.map((l) => l.join('').trimEnd()).filter(Boolean).join('\n');
}
function station(s, seat) {
  const { rooms } = s.players[seat];
  const info = E.readStation(rooms);
  const b = E.bounds(rooms);
  const [x0, y0] = [b.x0 - 4, b.y0 - 4]; // some space around it
  const g = Array.from({ length: b.y1 - y0 + 5 }, () => Array(b.x1 - x0 + 5).fill('.'));
  rooms.forEach((p, i) => E.orient(p.id, p.r, p.f).cells.forEach(([x, y]) => { g[p.y + y - y0][p.x + x - x0] = String.fromCharCode(97 + i); }));
  console.log('   ' + g[0].map((_, x) => String(x + x0).padStart(3)).join(''));
  g.forEach((l, y) => console.log(String(y + y0).padStart(3), l.map((ch) => '  ' + ch).join('')));
  info.forEach((r, i) => console.log(` ${String.fromCharCode(97 + i)} ${piece(rooms[i].id).name} (${piece(rooms[i].id).type}) ${r.points} pts${r.airtight ? ', airtight' : ''}; hatches ${r.hatches.map((d) => `${d.x},${d.y}${'NESW'[d.d]}:${d.state}`).join(' ')}`));
}

if (cmd === 'new') {
  const seats = a.split(',').map((n) => (n.startsWith('bot:') ? { name: n.slice(4), bot: true } : { name: n }));
  if (process.env.MIND) writeFileSync(`${file}.mind`, process.env.MIND);
  save(await bots(E.newGame({ seats, seed: Date.now(), mode: process.env.MODE })));
  console.log('ready');
} else if (cmd === 'do') {
  await locked(async () => {
    try {
      const before = load();
      const s = E.apply(before, Number(a), JSON.parse(b));
      const last = before.log.at(-1);
      const said = s.log.slice(s.log.findLastIndex((l) => l.seat === last?.seat && l.text === last?.text) + 1);
      save(await bots(s));
      console.log('done.', said.map((l) => `${l.seat === null ? '' : s.players[l.seat].name + ' '}${l.text}`).join(' '));
    } catch (e) { console.log('NOT ALLOWED:', e.message); }
  });
} else if (cmd === 'wait') {
  for (let i = 0; i < (Number(b) || 90); i++) {
    const s = load();
    if (s.phase === 'end' || E.mustAct(s, Number(a))) { console.log(s.phase === 'end' ? 'The game is over. Look at the table.' : `Your move (${s.phase}).`); process.exit(); }
    await sleep(1000);
  }
  console.log('Still waiting for the others. Run wait again.');
} else if (cmd === 'spots') {
  const s = E.view(load(), Number(a));
  const id = TUBES.some((t) => t.id === b) ? b : s.market[b]?.id;
  if (!id) { console.log(`There is no module ${b}.`); process.exit(1); }
  const p = s.players[a];
  const now = E.stationPoints(E.readStation(p.rooms));
  const list = E.placements(p.rooms, id).map((pl) => {
    const info = E.readStation([...p.rooms, pl]);
    const names = info.flatMap((r, i) => (r.airtight && !p.rooms[i]?.airtight ? [piece((p.rooms[i] ?? pl).id).name] : []));
    return { pl, gain: E.stationPoints(info) - now, seals: names.length, names };
  }).sort((x, y) => y.gain + 2 * y.seals - x.gain - 2 * x.seals);
  console.log(`${piece(id).name}: ${list.length} legal spots. The best 14 by points right now:`);
  for (const { pl, gain, names } of list.slice(0, 14)) {
    const o = E.orient(id, pl.r, pl.f);
    console.log(`"x":${pl.x},"y":${pl.y},"r":${pl.r},"f":${pl.f}  points ${gain >= 0 ? '+' : ''}${gain}, makes airtight ${names.join(' and ') || 'nothing'} | cells ${o.cells.map(([x, y]) => `${x + pl.x},${y + pl.y}`).join(' ')} | hatches ${o.hatches.map(([x, y, d]) => `${x + pl.x},${y + pl.y}${'NESW'[d]}`).join(' ')}`);
  }
} else if (cmd === 'look') {
  const seat = Number(a);
  const s = E.view(load(), seat);
  console.log(`ROUND ${s.round} of ${s.rounds}, phase: ${s.phase}${s.phase === 'build' ? `, turn: ${s.players[s.turn].name}` : ''}. ${E.mustAct(s, seat) ? 'YOU MUST ACT.' : 'Not your move.'}`);
  console.log(`Contracts (first ${E.FIRST} points, later ${E.LATER}):`);
  for (const q of s.contracts) console.log(` - ${CONTRACTS[q.id].name}: ${CONTRACTS[q.id].text}. Done by: ${q.by.map((i) => s.players[i].name).join(', ') || 'nobody'}`);
  console.log(`In demand (most modules of it at the end: ${E.DEMAND} points): ${s.demand.join(', ')}. First to build this round: ${s.players[s.first].name}.`);
  s.players.forEach((p, i) => {
    const sc = E.score(s, i);
    console.log(`\n=== seat ${i}: ${p.name}${i === seat ? ' (YOU)' : ''}: ${sc.total} points ${JSON.stringify(sc)}, ${p.coins} coins, ${p.free} free tubes`);
    station(s, i);
  });
  if (s.phase !== 'end') {
    console.log('\nModules for sale:');
    s.market.forEach((m, i) => {
      const r = piece(m.id);
      const pr = E.price(s, i);
      console.log(`[${i}] ${r.name}: ${r.type}, ${r.value} points, ${r.cells.length} cells, ${r.hatches.length} hatches. ${r.effect ? `${r.effect.n > 0 ? '+' : ''}${r.effect.n} per ${r.effect.reach === 'kinds' ? 'type touching it' : `${r.effect.type} ${r.effect.reach === 'station' ? 'anywhere in the station' : 'touching it'}`}. ` : ''}When airtight: ${r.flagship ? `FLAGSHIP, +${E.FLAGSHIP} points, and ` : ''}${TYPES[r.type].seal}. ${s.phase === 'tag' ? `Bank price ${pr.base}` : `Costs ${pr.total} (bank ${pr.base}, tags ${m.tags.map((t, k) => (t ? `${s.players[k].name}:${t}` : '')).filter(Boolean).join(' ') || 'none'})`}`);
      console.log(draw(m.id));
    });
    console.log(`Tubes (2 coins, one a turn): ${TUBES.map((r) => `${r.id} (${r.cells.length} cells, ${r.hatches.length} hatches)`).join(', ')}`);
  }
  console.log('\nLately:\n' + s.log.slice(-10).map((l) => `  ${l.seat === null ? '' : s.players[l.seat].name + ' '}${l.text}`).join('\n'));
} else console.log(existsSync(file ?? '') ? 'unknown command' : readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(0, 11).join('\n'));
