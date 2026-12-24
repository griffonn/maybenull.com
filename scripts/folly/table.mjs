// Folly Hill in a terminal, for playtesting. The game lives in a JSON file, so several
// people (or agents) can each play a seat from their own shell.
//
//   node scripts/folly/table.mjs new game.json "Ann,Ben,bot:Mr. Pemble" full weather,ghosts,ground
//   node scripts/folly/table.mjs look game.json 0            what seat 0 sees
//   node scripts/folly/table.mjs spots game.json 0 2         where plan 2 (or "landing") fits, best first
//   node scripts/folly/table.mjs do game.json 0 '{"type":"rest"}'
//   node scripts/folly/table.mjs wait game.json 0 540        waits (90 s, or as long as you say) until seat 0 must act
//
// Computers play by rules of thumb. With MIND=mind.json (from train.sh) at `new`, they use that network.
import { existsSync, mkdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from 'node:fs';
import { COMMISSIONS, FEATURES, LOT, MOODS, PASSAGES, ROOM, VISITORS, WEATHER } from '../../src/folly/data.js';
import * as E from '../../src/folly/engine.js';
import { botMove, thinkMove } from '../../src/folly/bot.js';
import { load as loadMind } from './judge.mjs';

const [cmd, file, a, b, c] = process.argv.slice(2);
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

const effect = ([kind, mood, n]) => {
  const N = n > 0 ? `+${n}` : n;
  return kind === 'door' ? `${N} per ${mood} room through a door` : kind === 'near' ? `${N} per ${mood} room touching` : `${N} if no ${mood} room touches`;
};
function draw(id, r = 0, f = 0) {
  const o = E.orient(id, r, f);
  const g = Array.from({ length: o.h * 2 + 1 }, () => Array(o.w * 2 + 1).fill(' '));
  for (const [x, y] of o.cells) g[y * 2 + 1][x * 2 + 1] = '#';
  for (const [x, y, d] of o.doors) g[y * 2 + 1 + [-1, 0, 1, 0][d]][x * 2 + 1 + [0, 1, 0, -1][d]] = '^>v<'[d];
  return g.map((l) => l.join('').trimEnd()).filter(Boolean).join('\n');
}
function house(s, seat) {
  const { rooms } = s.players[seat];
  const info = E.readHouse(rooms, s.ground, s.modules);
  const g = Array.from({ length: LOT }, (_, y) => Array.from({ length: LOT }, (_, x) => ({ boulder: 'O', oak: 'T', spring: '~', vent: '^' })[s.ground[E.key(x, y)]] ?? '.'));
  rooms.forEach((p, i) => E.orient(p.id, p.r, p.f).cells.forEach(([x, y]) => { g[p.y + y][p.x + x] = String.fromCharCode(97 + i); }));
  console.log('   ' + [...Array(LOT).keys()].map((x) => String(x).padStart(2)).join(''));
  g.forEach((l, y) => console.log(String(y).padStart(2), l.map((ch) => ' ' + ch).join('')));
  info.forEach((r, i) => console.log(` ${String.fromCharCode(97 + i)} ${ROOM[rooms[i].id].name} (${ROOM[rooms[i].id].mood}) ${r.points} pts${r.settled ? ', settled' : ''}${r.haunted ? ', haunted' : ''}; doors ${r.doors.map((d) => `${d.x},${d.y}${'NESW'[d.d]}:${d.state}`).join(' ')}`));
}

if (cmd === 'new') {
  const seats = a.split(',').map((n) => (n.startsWith('bot:') ? { name: n.slice(4), bot: true } : { name: n }));
  const modules = Object.fromEntries((c ?? '').split(',').filter(Boolean).map((m) => [m, true]));
  if (process.env.MIND) writeFileSync(`${file}.mind`, process.env.MIND);
  save(await bots(E.newGame({ seats, length: b, modules, seed: Date.now() })));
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
  const id = ROOM[b] ? b : s.market[b]?.id;
  if (!id) { console.log(`There is no plan ${b}.`); process.exit(1); }
  const p = s.players[a];
  const now = E.housePoints(E.readHouse(p.rooms, s.ground, s.modules));
  const list = E.placements(p.rooms, s.ground, id).map((pl) => {
    const info = E.readHouse([...p.rooms, pl], s.ground, s.modules);
    const names = info.flatMap((r, i) => (r.settled && !p.rooms[i]?.settled ? [ROOM[(p.rooms[i] ?? pl).id].name] : []));
    return { pl, gain: E.housePoints(info) - now, settles: names.length, names };
  }).sort((x, y) => y.gain + 2 * y.settles - x.gain - 2 * x.settles);
  console.log(`${ROOM[id].name}: ${list.length} legal spots. The best 14 by points right now (not counting visitors):`);
  for (const { pl, gain, names } of list.slice(0, 14)) {
    const o = E.orient(id, pl.r, pl.f);
    console.log(`"x":${pl.x},"y":${pl.y},"r":${pl.r},"f":${pl.f}  points ${gain >= 0 ? '+' : ''}${gain}, settles ${names.join(' and ') || 'nothing'} | cells ${o.cells.map(([x, y]) => `${x + pl.x},${y + pl.y}`).join(' ')} | doors ${o.doors.map(([x, y, d]) => `${x + pl.x},${y + pl.y}${'NESW'[d]}`).join(' ')}`);
  }
} else if (cmd === 'look') {
  const seat = Number(a);
  const s = E.view(load(), seat);
  const me = s.players[seat];
  console.log(`ROUND ${s.round} of ${s.rounds}, phase: ${s.phase}${s.phase === 'build' ? `, turn: ${s.players[s.turn].name}` : ''}. ${E.mustAct(s, seat) ? 'YOU MUST ACT.' : 'Not your move.'}`);
  if (s.weather) console.log(`Weather: ${WEATHER[s.weather].name}. ${WEATHER[s.weather].text}.`);
  console.log('Commissions (first 5 points, later 2):');
  for (const q of s.commissions) console.log(` - ${COMMISSIONS[q.id].name}: ${COMMISSIONS[q.id].text}. Done by: ${q.by.map((i) => s.players[i].name).join(', ') || 'nobody'}`);
  console.log(`In fashion (most rooms of it at the end: ${E.FASHION} points): ${s.fashion.join(', ')}. First to build this round: ${s.players[s.first].name}.`);
  s.players.forEach((p, i) => {
    const sc = E.score(s, i, s.phase === 'end');
    console.log(`\n=== seat ${i}: ${p.name}${i === seat ? ' (YOU)' : ''}: ${sc.total} points ${JSON.stringify(sc)}, ${p.coins} coins, ${p.free} free passages, ${p.vouchers} vouchers`);
    house(s, i);
  });
  console.log('\nYour visitors (secret, scored at the end):');
  for (const v of me.visitors) console.log(` - ${VISITORS[v].name}: ${VISITORS[v].wants}`);
  if (s.phase === 'greet') console.log(me.visitors.length > 2 ? `Turn one away: {"type":"greet","id":"..."} with one of ${me.visitors.join(', ')}` : 'Waiting for the others.');
  if (me.offer) console.log('AT THE DOOR, keep one: ' + me.offer.map((v) => `${v} (${VISITORS[v].name}: ${VISITORS[v].wants})`).join(' or '));
  if (s.phase !== 'end') {
    console.log('\nPlans for sale:');
    s.market.forEach((m, i) => {
      const r = ROOM[m.id];
      const pr = E.price(s, seat, i);
      console.log(`[${i}] ${r.name} — ${r.mood}, ${r.value} points, ${r.cells.length} cells, ${r.doors.length} doors. ${r.effects.map(effect).join('; ')}. ${s.phase === 'tag' ? `Base price ${pr.base}` : `Costs you ${pr.total} (bank ${pr.base}, tags ${m.tags.map((t, k) => (t ? `${s.players[k].name}:${t}` : '')).filter(Boolean).join(' ') || 'none'}${pr.off ? `, voucher -${pr.off}` : ''})`}`);
      console.log(draw(m.id));
    });
    console.log(`Passages (2 coins): ${PASSAGES.map((r) => `${r.id} (${r.cells.length} cells, ${r.doors.length} doors)`).join(', ')}`);
  }
  console.log('\nLately:\n' + s.log.slice(-10).map((l) => `  ${l.seat === null ? '' : s.players[l.seat].name + ' '}${l.text}`).join('\n'));
} else console.log(existsSync(file ?? '') ? 'unknown command' : readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(0, 11).join('\n'));
