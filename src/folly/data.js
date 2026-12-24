// Everything printed on the pieces of Folly Hill: rooms, visitors, commissions, weather.
// Pure data. The rules that read it are in engine.js, the drawings in art.js.

export const LOT = 12; // the lot is LOT × LOT cells

/** The six moods a room can have, and what each does the moment its last door is connected. */
export const MOODS = {
  quiet: { name: 'Quiet', settle: '1 point per room touching it that is not Loud' },
  loud: { name: 'Loud', settle: 'a party: 2 coins per door, and 1 from every rival' },
  damp: { name: 'Damp', settle: 'a free passage, any time' },
  hot: { name: 'Hot', settle: 'a voucher: 3 coins off your next plan' },
  green: { name: 'Green', settle: '1 point per empty cell beside it, up to 3' },
  odd: { name: 'Odd', settle: 'two visitors call; keep one' },
};
export const MOOD_IDS = Object.keys(MOODS);

// Effects: ['door', mood, n]  n points per room of that mood through a door
//          ['near', mood, n]  n points per room of that mood touching its walls (walls are thin)
//          ['alone', mood, n] n points if no room of that mood touches it
// Doors are "xyD": the cell and the side the door is on, before turning.
const room = (id, name, mood, shape, doors, value, cost, ...effects) => ({
  id, name, mood, value, cost, effects,
  cells: shape.split('/').flatMap((row, y) => [...row].flatMap((c, x) => (c === 'x' ? [[x, y]] : []))),
  doors: doors.split(' ').map((d) => [Number(d[0]), Number(d[1]), 'NESW'.indexOf(d[2])]),
});

export const ROOMS = [
  room('nap', 'Napping Gallery', 'quiet', 'xxxx', '00W 30E', 3, 3, ['near', 'loud', -3]),
  room('library', 'Library of Overdue Books', 'quiet', 'xxx/xxx', '00W 10N 21E', 5, 5, ['near', 'loud', -3], ['door', 'odd', 1]),
  room('letters', 'Letter-Writing Nook', 'quiet', 'x/x', '00N 01S', 1, 1, ['door', 'quiet', 2]),
  room('sulk', 'Attic for Sulking', 'quiet', 'xx/x.', '01S', 3, 2, ['alone', 'loud', 2]),
  room('snow', 'Snow Globe Room', 'quiet', 'xx/xx', '00N 11E', 2, 3, ['near', 'green', 2]),
  room('blankets', 'Blanket Exchange', 'quiet', 'xxx/x..', '01S 20E', 2, 2, ['door', 'hot', 3]),
  room('whisper', 'Whispering Gallery', 'quiet', 'xx./.xx', '00W 21E', 2, 3, ['near', 'loud', -2], ['door', 'quiet', 2]),

  room('drums', 'Drum Room', 'loud', 'xx/xx', '00W 11S', 3, 2, ['near', 'quiet', -2]),
  room('skittles', 'Indoor Skittles', 'loud', 'xxxx', '00W 20S 30N', 4, 3, ['near', 'quiet', -2]),
  room('parrots', 'Parrot Hall', 'loud', '.x./xxx', '01W 10N 21E', 2, 3, ['door', 'green', 2]),
  room('ballroom', 'Ballroom for One', 'loud', 'xxx/xxx', '00N 20E 01W 21S', 6, 5, ['near', 'quiet', -2]),
  room('echo', 'Echo Chamber (Chamber)', 'loud', 'xxx/x.x', '01S 21S', 2, 3, ['door', 'loud', 3]),
  room('tuba', 'Tuba Practice Room', 'loud', 'x/x/x', '00N 02S', 4, 2, ['near', 'quiet', -3]),
  room('debate', 'Debating Pit', 'loud', '.x./xxx/.x.', '10N 21E 12S 01W', 4, 4, ['door', 'odd', 2]),

  room('eels', 'Eel Gallery', 'damp', 'xxxx', '00N 30S', 3, 3, ['near', 'hot', -2], ['door', 'odd', 2]),
  room('rain', 'Indoor Rain Room', 'damp', 'xx/xx', '00N 10E 01W', 2, 3, ['near', 'green', 2]),
  room('sponge', 'Sponge Cellar', 'damp', 'xx/x.', '01W 10N', 2, 2, ['door', 'damp', 2]),
  room('bath', 'Bath for Nine', 'damp', 'xxx/xxx', '00W 11S', 5, 4, ['near', 'hot', -2]),
  room('frogs', 'Frog Parliament', 'damp', '.x./xxx', '01S 21S 10N', 3, 3, ['door', 'loud', 2]),
  room('mops', 'Mop Museum', 'damp', 'x/x', '00N 01E', 2, 1, ['near', 'hot', -1]),
  room('boats', 'Teacup Boathouse', 'damp', 'xxx/x../x..', '20E 02S', 4, 4, ['alone', 'hot', 3]),

  room('toast', 'Toast Laboratory', 'hot', 'xx/xx', '01S 10N', 3, 3, ['near', 'damp', -2], ['door', 'quiet', 1]),
  room('soup', 'Soup Engine', 'hot', 'xxx/xxx', '00W 20N 21E', 5, 5, ['near', 'damp', -2], ['door', 'loud', 1]),
  room('glass', "Glass-Blower's Loft", 'hot', 'xx./.xx', '00N 21S', 3, 3, ['door', 'hot', 2]),
  room('pepper', 'Pepper Pantry', 'hot', 'xx', '00W 10E', 2, 1, ['near', 'quiet', -1]),
  room('candles', 'Candle Vault', 'hot', 'xx/x.', '00N 10E 01S', 1, 2, ['door', 'odd', 2]),
  room('dragon', "Dragon's Old Room", 'hot', 'xxx/xx.', '00N 20E', 6, 5, ['near', 'green', -2]),
  room('ironing', 'Hall of Ironing', 'hot', 'xxx', '00W 10S 20E', 2, 2, ['alone', 'damp', 2]),

  room('moss', 'Moss Parlour', 'green', 'xx/xx', '00N 11S', 2, 3, ['door', 'damp', 3]),
  room('maze', 'Hedge Maze', 'green', 'xxx/x.x/xxx', '10N 12S', 6, 5, ['near', 'hot', -2]),
  room('orchard', 'Upside-Down Orchard', 'green', 'xxx/xxx', '00W 21E', 4, 4, ['near', 'odd', 2]),
  room('ferns', 'Fernery', 'green', 'xx/x.', '10E 01S', 2, 2, ['near', 'damp', 1], ['near', 'hot', -1]),
  room('bees', 'Beehive Balcony', 'green', 'x/x/x', '00E 02E', 3, 2, ['near', 'quiet', -1], ['door', 'green', 2]),
  room('cactus', 'Cactus Nursery', 'green', 'xx', '00S 10N', 1, 1, ['near', 'hot', 2]),
  room('croquet', 'Croquet Corridor', 'green', 'xxxx/x...', '01S 30E', 4, 4, ['alone', 'loud', 2]),

  room('clocks', 'Room of Wrong Clocks', 'odd', 'xx/xx', '00W 10N 11S', 3, 3, ['door', 'odd', 2]),
  room('shoes', 'Hall of Left Shoes', 'odd', 'xxxx', '00W 30E', 3, 3, ['door', 'loud', 2]),
  room('nowhere', 'Map Room of Nowhere', 'odd', 'xxx/xx.', '20E 01W 11S', 3, 4, ['door', 'quiet', 2]),
  room('buttons', 'Button Cabinet', 'odd', 'x', '00N 00S', 1, 1, ['door', 'quiet', 1]),
  room('mirrors', 'Closet of Rude Mirrors', 'odd', 'xx', '00N 10S', 1, 1, ['near', 'odd', 2]),
  room('moon', 'Moon Hatch', 'odd', '.x./xxx/.x.', '10N 01W 21E', 4, 4, ['near', 'hot', -1], ['door', 'green', 2]),
  room('stairs', 'Stairs to the Ceiling', 'odd', 'x../xx./.xx', '00N 22E', 4, 3, ['alone', 'odd', 2]),
];

/** Always for sale, from the bank. */
export const PASSAGES = [
  room('landing', 'Landing', 'passage', 'x', '00N 00E 00S 00W', 0, 2),
  room('corridor', 'Corridor', 'passage', 'xxx', '00W 10N 20E', 0, 2),
  room('dogleg', 'Dogleg', 'passage', 'xx/x.', '10E 01S', 0, 2),
];
export const GATE = room('gate', 'Front Hall', 'hall', 'xx/xx', '00W 10N 11E 01S', 0, 0);

export const ROOM = Object.fromEntries([...ROOMS, ...PASSAGES, GATE].map((r) => [r.id, r]));

/** Secret goals, worth at most VISITOR_CAP points each. */
export const VISITOR_CAP = 8;
export const VISITORS = {
  perpetua: { name: 'Aunt Perpetua', wants: '2 points per Quiet room', says: 'I can hear you thinking.' },
  brisket: { name: 'Colonel Brisket', wants: '2 points per Loud room', says: 'WHAT A CHARMING HOUSE.' },
  ottoline: { name: 'Ottoline Drake', wants: '2 points per Damp room', says: 'I shall be in the bath until Thursday.' },
  umber: { name: 'Chef Umber', wants: '2 points per Hot room', says: 'Something is burning. Good.' },
  tansy: { name: 'Tansy the Gardener', wants: '2 points per Green room', says: 'Do not water the carpet. I have.' },
  professor: { name: 'Professor Null', wants: '2 points per Odd room', says: 'Undefined! Marvelous.' },
  dachshund: { name: 'The Dachshund', wants: '1 point per passage', says: 'Long. As it should be.' },
  postman: { name: 'The Postman', wants: '1 point per settled room, not counting passages', says: 'One letterbox each, please.' },
  bricklayer: { name: 'The Bricklayer', wants: '1 point per bricked-up door, which makes them free', says: 'That one is on purpose, that one.' },
  accountant: { name: 'The Accountant', wants: '1 point per coin you have left', says: 'I found a penny in the soup.' },
  twins: { name: 'The Twins', wants: '2 points per door between two rooms of the same mood', says: 'We finish each other.' },
  goat: { name: 'The Goat', wants: '2 points per edge of the lot your house reaches', says: '(It has eaten the fence.)' },
  giantess: { name: 'The Giantess', wants: '2 points per room of 5 cells or more', says: 'Finally. Somewhere to stand up.' },
  mouse: { name: 'The Mouse', wants: '2 points per room of 3 cells or fewer, not counting passages', says: 'Roomy!' },
  collector: { name: 'The Collector', wants: '7 points if you have all six moods', says: 'I need the set.' },
  hermit: { name: 'The Hermit', wants: '2 points per room with exactly one connected door', says: 'Go away. This is lovely.' },
};

/** Races. The first to do it gets 5 points, everyone after gets 2. */
export const COMMISSIONS = {
  palette: { name: 'The Full Set of Moods', text: 'Have rooms of five different moods' },
  theme: { name: 'A Bit Much', text: 'Join three rooms of one mood by their doors' },
  settled: { name: 'Settled Down', text: 'Settle five rooms, passages not counted' },
  sprawl: { name: 'Sprawl', text: 'Build a house 11 cells wide or 11 cells deep' },
  walk: { name: 'Bring Sandwiches', text: 'Have a room, not a passage, seven doors from the front hall' },
  spree: { name: 'Money Is No Object', text: 'Pay 9 coins or more for one plan' },
  loop: { name: 'Going in Circles', text: 'Build a ring you can walk around without turning back' },
  crowd: { name: 'Elbow Room', text: 'Have a room that touches four others, passages not counted' },
  draught: { name: 'Shut That Door', text: 'Build eight rooms and passages, and have at most three open doors' },
};

/** Weather module: one card a round. `mood` rooms built this round score 3 more. */
export const WEATHER = {
  drizzle: { name: 'Personal Drizzle', text: 'Damp rooms built this round score 3 extra', mood: 'damp' },
  heat: { name: 'Heatwave Indoors', text: 'Hot rooms built this round score 3 extra', mood: 'hot' },
  hush: { name: 'A Sudden Hush', text: 'Quiet rooms built this round score 3 extra', mood: 'quiet' },
  thunder: { name: 'Applauding Thunder', text: 'Loud rooms built this round score 3 extra', mood: 'loud' },
  spring: { name: 'Spring, Briefly', text: 'Green rooms built this round score 3 extra', mood: 'green' },
  fishfall: { name: 'Falling Fish', text: 'Odd rooms built this round score 3 extra', mood: 'odd' },
  windfall: { name: 'Windfall', text: 'Everyone finds 3 coins in the hedge', coins: 3 },
  sale: { name: 'Everything Must Go', text: 'Everyone finds a voucher under a brick', vouchers: 1 },
  draughty: { name: 'Helpful Draught', text: 'Everyone gets a free passage', passages: 1 },
};

/** Rough-ground module: things already on the lot. */
export const FEATURES = {
  boulder: { name: 'Boulder', text: 'Cannot be built on.' },
  oak: { name: 'Old oak', text: 'Cannot be built on. Each Green room touching it scores 2.' },
  spring: { name: 'Spring', text: 'A Damp room built over it scores 3.' },
  vent: { name: 'Steam vent', text: 'A Hot room built over it scores 3.' },
};

/** Computer opponents. They all play the same way; they do not all lose the same way. */
export const RIVALS = [
  { name: 'Basil Crook', build: ['Load-bearing? Everything is load-bearing if you believe.', 'I measured once. Life is short.', 'The plans were upside down. I prefer it.'], pay: ['Robbery! Which I respect.'], rest: ['I am not idle. I am curing, like plaster.'], settle: ['Snug as a bug in a cavity wall.'] },
  { name: 'Dame Ivy Sprocket', build: ['Mine has ONE more window than yours. Count them.', 'Note the elegance. Note it louder.', 'I drew this in a dream, and in biro.'], pay: ['Bill it to my late husband. He is only running late.'], rest: ['Tea. Then triumph.'], settle: ['Every door leads to me.'] },
  { name: 'Mr. Pemble', build: ['Sorry. Is this in the way? Sorry.', 'I have put a room there. If that is all right.', 'It wobbles, but politely.'], pay: ['Oh. That much? No, no, it is fine.'], rest: ['I will just stand here, if nobody minds.'], settle: ['Everyone fits! I did not expect that.'] },
  { name: 'Contessa Grout', build: ['Darling, corridors are for people without ideas.', 'More is more. This is more.', 'Do not touch it. It is wet. It will always be wet.'], pay: ['Money is only wallpaper.'], rest: ['I am between masterpieces.'], settle: ['Finished! Never look at it again.'] },
];
