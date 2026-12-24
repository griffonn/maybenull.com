// Words that don't affect the game: shouts, names, and the inspector's report at the end.

import { TYPE_IDS, foes } from './data.js';
import { distances, isModule } from './engine.js';
import { piece } from './modules.js';

/** Things to shout at the others in an online game. */
export const SHOUTS = ['Lovely module!', 'You PAID for that?', 'I needed that one.', 'Is it meant to hiss?', 'Mind my antenna.', 'Hurry up, the air is going stale.', 'Well played.', 'Ha!'];

const tally = (rooms) => TYPE_IDS.map((t) => [t, rooms.filter((r) => piece(r.id).type === t).length]).sort((a, b) => b[1] - a[1]);

const FIRST = { quarters: 'Drowsy', garden: 'Leafy', tank: 'Soggy', engine: 'Rattling', reactor: 'Toasty' };
const LAST = { quarters: 'Dormitory', garden: 'Allotment', tank: 'Aquarium', engine: 'Racket', reactor: 'Kettle' };
/** The name a station has earned. */
export function stationName(rooms) {
  const [[a, n], [b, m]] = tally(rooms);
  if (!n) return 'The Lonely Hub';
  return `The ${FIRST[m ? b : a]} ${LAST[a]}`;
}

/** The inspector does their best. */
export function report(rooms, info) {
  const real = rooms.map((r, i) => ({ ...info[i], def: piece(r.id), i })).filter((r) => isModule(r.def.id));
  if (!real.length) return ['One hub. Clean, quiet, empty. I have no notes. Neither does the builder.'];
  const out = [];
  const [[type, n]] = tally(rooms);
  const remark = {
    quarters: 'Everyone was asleep, including the alarm', garden: 'I was asked to wipe my feet on the way out', tank: 'My boots are still drying',
    engine: 'I am writing this down because nobody could hear me', reactor: 'I came in a coat and left without eyebrows',
  };
  out.push(`${real.length} modules, ${n} of them ${type}. ${remark[type]}.`);
  const best = real.reduce((a, r) => (r.points > a.points ? r : a));
  const worst = real.reduce((a, r) => (r.points < a.points ? r : a));
  out.push(`Best in show: the ${best.def.name}. The plaque reads “${best.def.line}”`);
  if (worst.points < 1) out.push(`The ${worst.def.name} contributes ballast.`);
  const clash = real.flatMap((r) => r.near.filter((j) => j > r.i).map((j) => [r.def, piece(rooms[j].id)])).find(([a, b]) => foes(a.type).includes(b.type));
  if (clash) out.push(`The ${clash[0].name} shares a wall with the ${clash[1].name}. They communicate through lawyers.`);
  const blocked = info.reduce((a, r) => a + r.blocked, 0);
  if (blocked) out.push(`${blocked} ${blocked === 1 ? 'hatch opens' : 'hatches open'} onto a wall. The builder calls this “security”.`);
  const open = info.reduce((a, r) => a + r.hatches.filter((d) => d.state === 'open').length, 0);
  if (open) out.push(`${open} ${open === 1 ? 'hatch opens' : 'hatches open'} straight into space. Excellent ventilation.`);
  else out.push('No leaks whatsoever. I checked twice, because I did not believe it.');
  const far = Math.max(...distances(info));
  if (far >= 5) out.push(`The furthest module is ${far} hatches from the hub. I packed a lunch and ate it on the way.`);
  const tubes = rooms.filter((r) => piece(r.id).type === 'tube').length;
  if (tubes > 4) out.push(`${tubes} tubes, some of them necessary.`);
  out.push(open + blocked > 6 ? 'Passed, on the condition that I never have to return.' : 'Passed.');
  return out;
}

/** One silly prize each, so nobody goes home with nothing. */
export function prizes(state, read) {
  const stations = state.players.map((p) => ({ p, info: read(p) }));
  const list = [
    ['Longest walk to breakfast', (h) => Math.max(...distances(h.info)), (n) => `${n} hatches from the hub`],
    ['Most hatches to nowhere', (h) => h.info.reduce((a, r) => a + r.blocked, 0), (n) => `${n} blocked`],
    ['Best insulated', (h) => h.info.filter((r) => r.airtight).length, (n) => `${n} airtight pieces`],
    ['Heaviest piggy bank', (h) => h.p.coins, (n) => `${n} coins`],
    ['Largest pile', (h) => h.p.rooms.reduce((a, r) => a + piece(r.id).cells.length, 0), (n) => `${n} cells`],
    ['Most tube per person', (h) => h.p.rooms.filter((r) => piece(r.id).type === 'tube').length, (n) => `${n} tubes`],
  ].map(([title, f, unit]) => ({ title, unit, by: stations.map(f) }));
  const out = [];
  const left = new Set(stations.keys());
  // The clearest leader of any prize takes it, then the next, until everyone has one.
  while (left.size) {
    let top = null;
    for (const z of list) {
      if (z.used) continue;
      for (const i of left) {
        const lead = z.by[i] - Math.max(0, ...[...left].filter((j) => j !== i).map((j) => z.by[j]));
        if (!top || lead > top.lead) top = { z, i, lead };
      }
    }
    top.z.used = true;
    left.delete(top.i);
    out[top.i] = { title: top.z.title, why: top.z.unit(top.z.by[top.i]) };
  }
  return out;
}
