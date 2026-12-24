// The jokes. One line per room, what people shout, and the estate agent's listing at the end.

import { MOOD_IDS, ROOM } from './data.js';
import { distances } from './engine.js';

export const LINES = {
  nap: 'Forty winks, hung in order of size.',
  library: 'The fines alone could buy a better library.',
  letters: 'Dear Sir or Madam or Lighthouse,',
  sulk: 'Fine. FINE. It is upstairs if anyone cares.',
  snow: 'Do not shake the house.',
  blankets: 'Bring one, take one, never leave.',
  whisper: 'pssst.',
  drums: 'The walls are thick. The neighbours checked.',
  skittles: 'Mind your ankles, and your vases.',
  parrots: 'They repeat everything. They repeat everything.',
  ballroom: 'You lead.',
  echo: 'Hello? Hello? Hello? No.',
  tuba: 'Practice makes louder.',
  debate: 'This house believes this house is too big.',
  eels: 'Please do not feed the art.',
  rain: 'Umbrellas are by the sofa.',
  sponge: 'Soaks up the atmosphere.',
  bath: 'Bring eight friends, or one walrus.',
  frogs: 'Order! Order! Ribbit.',
  mops: 'Sticks and strings, 1702 to last Tuesday.',
  boats: 'One lump, or two oars?',
  toast: 'Results are consistent, and golden.',
  soup: 'It runs on leeks. It also leaks.',
  glass: 'Take a deep breath. Not that way.',
  pepper: 'Bless you.',
  candles: 'Smells of vanilla and lawsuits.',
  dragon: 'He moved out. He left the heating on.',
  ironing: 'A pressing need.',
  moss: 'The sofa is growing on us.',
  maze: 'The builders are still in there.',
  orchard: 'The apples fall up. Wear a hat anyway.',
  ferns: 'Quietly plotting since the Jurassic.',
  bees: 'The tenants are busy.',
  cactus: 'No hugs.',
  croquet: 'Long, narrow, and very competitive.',
  clocks: 'It is always some time.',
  shoes: 'The other half is at my sister’s.',
  nowhere: 'You are not here.',
  buttons: 'Four thousand. None of them match. One of them hums.',
  mirrors: 'It said WHAT about my hat?',
  moon: 'Open nightly. Moon not guaranteed.',
  stairs: 'Eleven steps and a bump.',
  gate: 'Wipe your feet. All of them.',
  landing: 'A good place to forget why you came.',
  corridor: 'It goes on a bit.',
  dogleg: 'Good boy.',
};

export const SHOUTS = ['Bravo!', 'Daylight robbery!', 'Is that load-bearing?', 'I had plans for that!', 'Hurry up, the plaster is setting', 'It leans. I like it.'];

const BEST = {
  quiet: ['Hushed', 'Lodge'], loud: ['Thundering', 'Hall'], damp: ['Dripping', 'Grange'],
  hot: ['Smouldering', 'Towers'], green: ['Overgrown', 'Manor'], odd: ['Questionable', 'Folly'],
};

/** Counts rooms by mood, most first. */
const tally = (rooms) => MOOD_IDS.map((m) => [m, rooms.filter((r) => ROOM[r.id].mood === m).length]).sort((a, b) => b[1] - a[1]);

export function houseName(rooms) {
  const [[a, n], [b]] = tally(rooms);
  return n ? `${BEST[a][0]} ${BEST[b][1]}` : 'A Hall and Big Ideas';
}

const GHOSTS = ['Great-Uncle Mortimer', 'the Grey Plumber', 'Lady Ermintrude, mostly', 'a cat, or part of one', 'the Man Who Came About the Roof', 'Nanny Fog', 'an unpaid bill', 'Sir Not-Quite-Gone'];
/** Who haunts a room. The same room keeps the same ghost. */
export const ghostName = (id) => GHOSTS[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % GHOSTS.length];

/** The estate agent does their best. */
export function listing(rooms, info) {
  const real = rooms.map((r, i) => ({ ...info[i], def: ROOM[r.id], i })).filter((r) => MOOD_IDS.includes(r.def.mood));
  const out = [];
  if (!real.length) return ['Compact residence comprising one hall. Low maintenance. No kitchen, no questions.'];
  const passages = rooms.filter((r) => ROOM[r.id].mood === 'passage').length;
  const [[mood, n]] = tally(rooms);
  const pitch = {
    quiet: 'ideal for librarians and burglars', loud: 'would suit a brass band, or its enemies', damp: 'rubber boots included',
    hot: 'heating never a concern again', green: 'garden located throughout', odd: 'viewing recommended, understanding optional',
  };
  out.push(`A ${real.length}-room residence with ${n} ${n === 1 ? 'room' : 'rooms'} on the ${mood} side: ${pitch[mood]}.`);
  const best = real.reduce((a, r) => (r.points > a.points ? r : a));
  const worst = real.reduce((a, r) => (r.points < a.points ? r : a));
  out.push(`The jewel of the house is the ${best.def.name}. “${LINES[best.def.id]}”`);
  if (worst.points < 1) out.push(`The ${worst.def.name} is being sold as seen, and as heard.`);
  const clash = real.flatMap((r) => r.near.filter((j) => j > r.i).map((j) => [r.def, ROOM[rooms[j].id]]))
    .find(([a, b]) => [a.mood, b.mood].sort().join() === 'loud,quiet' || [a.mood, b.mood].sort().join() === 'damp,hot');
  if (clash) out.push(`The ${clash[0].name} shares a wall with the ${clash[1].name}. They are in talks.`);
  const bricks = info.reduce((a, r) => a + r.bricks, 0);
  if (bricks) out.push(`${bricks} ${bricks === 1 ? 'door opens onto brick, a rare period feature' : 'doors open onto brick, for the easily disappointed'}.`);
  const open = info.reduce((a, r) => a + r.doors.filter((d) => d.state === 'open').length, 0);
  if (open) out.push(`${open} ${open === 1 ? 'door leads' : 'doors lead'} straight outside. Mind the step. There is no step.`);
  else out.push('Not one draught. We checked. It took all day.');
  const far = Math.max(...distances(info));
  out.push(far >= 5 ? `The furthest room is ${far} doors from the front hall. Pack a lunch.` : 'Everything is close to the front door, including escape.');
  if (passages > 4) out.push(`${passages} passages, some of them necessary.`);
  const ghosts = info.filter((r) => r.haunted).length;
  if (ghosts) out.push(`${ghosts} sitting ${ghosts === 1 ? 'tenant' : 'tenants'}, long deceased, no rent arrears.`);
  return out;
}

/** One silly prize each, so nobody goes home with nothing. */
export function prizes(state, read) {
  const houses = state.players.map((p) => ({ p, info: read(p) }));
  const list = [
    ['Longest walk to breakfast', (h) => Math.max(...distances(h.info)), (n) => `${n} doors`],
    ['Most doors to nowhere', (h) => h.info.reduce((a, r) => a + r.bricks, 0), (n) => `${n} bricked up`],
    ['Best insulated', (h) => h.info.filter((r) => r.settled).length, (n) => `${n} settled rooms`],
    ['Most money under the mattress', (h) => h.p.coins, (n) => `${n} coins`],
    ['Largest pile', (h) => h.p.rooms.reduce((a, r) => a + ROOM[r.id].cells.length, 0), (n) => `${n} cells`],
    ['Most corridor per person', (h) => h.p.rooms.filter((r) => ROOM[r.id].mood === 'passage').length, (n) => `${n} passages`],
  ].map(([title, f, unit]) => ({ title, unit, by: houses.map(f) }));
  const out = [];
  const left = new Set(houses.keys());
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
