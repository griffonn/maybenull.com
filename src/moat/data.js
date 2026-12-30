// The words and constants of Moat Point. Pure data: the rules are in engine.js, the
// drawings in art.js.

export const W = 11; // the island, in cells
export const H = 12;
export const END_COINS = 30; // holding this many ends the game
export const CARTS = 6;
export const TOLL = 2; // coins left on every cart you walk past
export const RENT = 5;
export const PASSAGE_COST = 2;
export const START_COINS = 9;
export const COINS_PER_POINT = 4;

/** Who lives in a room, and what they give you at the moment it is finished. */
export const GUILDS = {
  cooks: { name: 'Cooks', one: 'Cook', gift: '4 coins' },
  ghosts: { name: 'Ghosts', one: 'Ghost', gift: '1 point per door on the way from the gate, up to 5' },
  knights: { name: 'Knights', one: 'Knight', gift: '1 point per open door left in the castle, up to 4' },
  scholars: { name: 'Scholars', one: 'Scholar', gift: 'one more wish: read two, keep one' },
  beasts: { name: 'Beasts', one: 'Beast', gift: 'they dig: a free passage' },
  gardeners: { name: 'Gardeners', one: 'Gardener', gift: 'one cart without toll' },
};
export const GUILD_IDS = Object.keys(GUILDS);

export const SHAPES = {
  duo: ['11'],
  row: ['111'],
  square: ['11', '11'],
  nook: ['10', '11'],
  koon: ['01', '11'],
  slab: ['111', '111'],
  bend: ['100', '100', '111'],
  dneb: ['001', '001', '111'],
  hall: ['1111', '1111'],
  court: ['111', '111', '111'],
};

/** Doors are written as x, y and the side they are on. */
const room = (guild) => ([name, line, shape, doors, value, taste, n]) => ({ guild, name, line, shape, doors, value, taste: { guild: taste, n } });
const LIST = [
  ...[
    ['Soup Vault', 'Withdrawals by ladle only.', 'duo', '00W 10E', 2, 'gardeners', 2],
    ['Pickle Gallery', 'Some of the exhibits are staring.', 'row', '00W 10S', 2, 'ghosts', 2],
    ['Bread Court', 'All rise.', 'square', '00N 11S', 3, 'knights', 2],
    ['Onion Chapel', 'Not a dry eye in the house.', 'nook', '00N 11E', 3, 'scholars', 1],
    ['Gravy Boathouse', 'It has sprung a lump.', 'slab', '00W 10N 21E', 6, 'beasts', -2],
    ['Crumb Cloister', 'Follow the trail. Everybody else did.', 'bend', '00N 02W 22E', 4, 'knights', 2],
    ['Feast of Some', 'Bring a plate. And the food.', 'hall', '00W 10N 31E 21S', 6, 'gardeners', 2],
  ].map(room('cooks')),
  ...[
    ['Moaning Closet', 'Occupied.', 'duo', '00W', 1, 'scholars', 2],
    ['Cold Spot', 'Bring a cardigan.', 'row', '00N 20S', 2, 'gardeners', 2],
    ['Séance Parlour', 'Knock once for tea.', 'square', '00W 10E', 3, 'cooks', 2],
    ['Room Thirteen', 'We count twelve.', 'koon', '01W 11S', 5, 'beasts', -2],
    ['Slamming Hall', 'That was the wind. So was that.', 'slab', '00N 20N 21E 11S', 5, 'ghosts', 2],
    ['Weeping Stair', 'Mind the puddle.', 'bend', '00N 22S', 4, 'cooks', 2],
    ['Late Ballroom', 'They were due at eight, in 1642.', 'court', '10N 01W 12S', 7, 'knights', 2],
  ].map(room('ghosts')),
  ...[
    ['Sock Armoury', 'Every left one is missing.', 'duo', '00W 10N', 2, 'cooks', 2],
    ['Lance Rack', 'Duck.', 'row', '00W 20E', 2, 'beasts', 2],
    ['Table Repairs', 'It wobbles. So did the quest.', 'square', '00N 11E', 3, 'scholars', 2],
    ['Squire Storage', 'Stackable.', 'nook', '00N 01W', 2, 'cooks', 2],
    ['Dragon Lobby', 'He is running late. Keep the door shut.', 'slab', '00W 20E 11S', 4, 'beasts', 2],
    ['Surrender Office', 'Forms in triplicate. White only.', 'dneb', '20N 02W', 4, 'scholars', 2],
    ['Indoor Joust', 'Please mind the chandelier.', 'hall', '00W 31E', 8, 'gardeners', -2],
  ].map(room('knights')),
  ...[
    ['Overdue Nook', 'The book is a century late. So is its reader.', 'duo', '10E', 1, 'ghosts', 2],
    ['Map Drawer', 'You are here. Probably.', 'row', '00N 20N', 2, 'gardeners', 2],
    ['Owl Registry', 'Who?', 'square', '00N 10E 11S', 3, 'beasts', 2],
    ['Wrong Answers', 'Fully indexed.', 'koon', '10N 01W', 5, 'knights', -2],
    ['Arguing Room', 'No it isn’t.', 'slab', '00N 21S', 6, 'knights', -2],
    ['Ink Cellar', 'Everything here is blue, including Martin.', 'bend', '00W 02S 22S', 4, 'cooks', 2],
    ['Half Observatory', 'It has a fine view of the ceiling.', 'court', '10N 21E 12S 01W', 7, 'gardeners', 2],
  ].map(room('scholars')),
  ...[
    ['Hedgehog Hotel', 'No balloons.', 'duo', '00S 10S', 2, 'gardeners', 2],
    ['Long Kennel', 'For one very long dog.', 'row', '00W 20E', 2, 'knights', 2],
    ['Goose Senate', 'Order! Honk! Order!', 'square', '00W 11E', 5, 'scholars', -2],
    ['Bat Cloakroom', 'Everything hangs here.', 'nook', '00N 11S', 3, 'ghosts', 2],
    ['Moth Theatre', 'Tonight: The Lamp.', 'slab', '00N 21E 01S', 4, 'ghosts', 2],
    ['Badger Baths', 'Stripes only after six.', 'dneb', '20N 02W 12S', 4, 'cooks', 2],
    ['Bear With Us', 'Your cave is important to us.', 'hall', '00N 30E 31S', 6, 'cooks', 2],
  ].map(room('beasts')),
  ...[
    ['Turnip Nursery', 'Shh. They have only just gone down.', 'duo', '00N 10S', 2, 'cooks', 2],
    ['Gnome Barracks', 'At ease.', 'row', '10N 20E', 2, 'knights', 2],
    ['Moss Museum', 'Please do touch.', 'square', '10N 01S', 3, 'scholars', 2],
    ['Compost Shrine', 'What goes in must come up.', 'koon', '01W 11E', 3, 'beasts', 2],
    ['Topiary Ward', 'The swan has lost a wing. We have a ladder.', 'slab', '00W 10N 21E', 6, 'beasts', -2],
    ['Dark Rhubarb', 'You can hear it grow.', 'bend', '00N 02S 22S', 4, 'ghosts', 2],
    ['Indoor Meadow', 'Somebody has to mow it.', 'court', '10N 01W 21E', 7, 'gardeners', 2],
  ].map(room('gardeners')),
];

/** Not rooms: no points, no guild, and the sea can't get in. */
const PASSAGES = {
  'p-cupboard': { name: 'Cupboard', line: 'One door. It closes off another.', cells: ['1'], doors: '00S' },
  'p-corner': { name: 'Corner', line: 'Two doors, round a bend.', cells: ['1'], doors: '00S 00E' },
  'p-landing': { name: 'Landing', line: 'Three doors.', cells: ['1'], doors: '00S 00E 00W' },
  'p-passage': { name: 'Passage', line: 'Two doors, two cells apart.', cells: ['11'], doors: '00W 10E' },
};
export const PASSAGE_IDS = Object.keys(PASSAGES);
export const GATE = 'gate';

const parse = (rows, doors) => ({
  cells: rows.flatMap((row, y) => [...row].flatMap((c, x) => (c === '1' ? [[x, y]] : []))),
  doors: doors.split(' ').map((d) => [Number(d[0]), Number(d[1]), 'NESW'.indexOf(d[2])]),
});
/** Every piece by id. */
export const PIECES = {
  [GATE]: { name: 'Gatehouse', line: 'Everybody comes in this way.', ...parse(['11', '11'], '00N 10E 11S 01W') },
};
for (const [id, p] of Object.entries(PASSAGES)) PIECES[id] = { name: p.name, line: p.line, ...parse(p.cells, p.doors) };
LIST.forEach((r, i) => { PIECES[`r${i}`] = { ...r, ...parse(SHAPES[r.shape], r.doors) }; });
export const ROOM_IDS = LIST.map((_, i) => `r${i}`);

/** What the Duchess wants. engine.js counts them. */
export const WISHES = {
  cooks: { name: 'Second Breakfast', text: '2 points per Cook room' },
  ghosts: { name: 'Good Company', text: '2 points per Ghost room' },
  knights: { name: 'Clanking About', text: '2 points per Knight room' },
  scholars: { name: 'Quiet, Please', text: '2 points per Scholar room' },
  beasts: { name: 'Who Let Them In', text: '2 points per Beast room' },
  gardeners: { name: 'Green Fingers', text: '2 points per Gardener room' },
  all: { name: 'Everyone Is Invited', text: '7 points for rooms of all six guilds' },
  walk: { name: 'A Long Walk to Bed', text: '1 point per door between the gate and the farthest room, up to 8' },
  sand: { name: 'Sandcastle', text: '2 points per finished room on the sand' },
  dry: { name: 'Dry Feet', text: '6 points if no room stands on the sand' },
  bent: { name: 'Nothing Straight', text: '2 points per room that goes round a corner' },
  small: { name: 'Cosy', text: '2 points per room of 2 or 3 cells, up to 8' },
  big: { name: 'Room for the Harp', text: '2 points per room of 6 cells or more' },
  loop: { name: 'Round and Round', text: '3 points per loop you can walk, up to 9' },
  yard: { name: 'A Secret Courtyard', text: '4 points per empty space with castle all around it, up to 8' },
  done: { name: 'Finish What You Start', text: '1 point per finished room' },
  gold: { name: 'Something for the Roof', text: '1 point per 2 coins left at the end, up to 6' },
  pairs: { name: 'Odd Couples', text: '2 points per room that touches three other guilds' },
};

/** What the Duchess says, by points. The numbers come from scripts/moat/test-engine.mjs. */
export const RANKS = [
  [0, 'A shed with ambitions', 'The Duchess has asked which end is the front.'],
  [60, 'A respectable ruin', 'The Duchess calls it “weathered”. It is a day old.'],
  [80, 'A proper castle', 'The Duchess has stopped looking at brochures.'],
  [100, 'A splendid castle', 'The Duchess is telling people it was her idea.'],
  [140, 'The talk of the coast', 'Ships have begun to steer by it, and into it.'],
  [190, 'A wonder of the wet world', 'The tide went out to get a better look.'],
];
