// The words and constants of Airtight. Pure data. Modules are designed at random in
// modules.js, the rules are in engine.js, the drawings in art.js.

/** The five types of module, and what each does at the moment it becomes airtight. */
export const TYPES = {
  quarters: { name: 'Quarters', seal: '1 point for everything touching it, up to 4' },
  garden: { name: 'Garden', seal: '1 point for every empty cell beside it, up to 4' },
  tank: { name: 'Tank', seal: 'a free tube, now or later' },
  engine: { name: 'Engine', seal: '2 coins per hatch' },
  reactor: { name: 'Reactor', seal: 'one more action this turn' },
};
/**
 * The order is a ring: each type gets on with its two neighbours in it and is bothered by
 * the two others. So every type is liked and disliked equally often.
 */
export const TYPE_IDS = Object.keys(TYPES);
const step = (type, n) => TYPE_IDS[(TYPE_IDS.indexOf(type) + n) % 5];
export const friends = (type) => [step(type, 1), step(type, 4)];
export const foes = (type) => [step(type, 2), step(type, 3)];
/** Why, for each pair, in the order of the ring. */
export const PAIRS = [
  ['quarters', 'garden', 'fresh air'], ['garden', 'tank', 'water'], ['tank', 'engine', 'coolant'], ['engine', 'reactor', 'power'], ['reactor', 'quarters', 'heating'],
  ['quarters', 'tank', 'damp'], ['garden', 'engine', 'fumes'], ['tank', 'reactor', 'steam'], ['engine', 'quarters', 'noise'], ['reactor', 'garden', 'scorching'],
];

/** What a module can be: [name, what it says about itself]. art.js has a drawing for each. */
export const KINDS = {
  quarters: [
    ['Bunks', 'Forty winks, sixteen sunrises a day.'],
    ['Library', 'The fines are now older than the station.'],
    ['Post Room', 'Dear Sir or Madam or Satellite,'],
    ['Sulking Pod', 'Fine. FINE. It is over there if anyone cares.'],
    ['Whisper Booth', 'Speak up. No, down. Further down.'],
    ['Blanket Store', 'Bring one, take one, never leave.'],
  ],
  garden: [
    ['Orchard', 'The apples fall up. Wear a hat anyway.'],
    ['Fern Deck', 'Quietly plotting since the Jurassic.'],
    ['Moss Lounge', 'The sofa is growing on us.'],
    ['Cactus Bay', 'No hugs.'],
    ['Beehive', 'The tenants are busy.'],
    ['Hedge Maze', 'The installers are still in there.'],
  ],
  tank: [
    ['Bath', 'The water stays in if nobody sneezes.'],
    ['Eel Tank', 'Please do not feed the lighting.'],
    ['Sponge Farm', 'Soaks up the atmosphere.'],
    ['Frog Pool', 'Order! Order! Ribbit.'],
    ['Rain Room', 'Umbrellas are by the airlock.'],
    ['Mop Cupboard', 'It has seen things.'],
  ],
  engine: [
    ['Drum Engine', 'It goes. You can tell.'],
    ['Tuba Drive', 'Thrust, in B flat.'],
    ['Karaoke Turbine', 'Runs on ballads.'],
    ['Echo Thruster', 'Hello? Hello? Hello? No.'],
    ['Skittle Pump', 'Mind your ankles.'],
    ['Shouting Motor', 'It is not angry. It is just loud.'],
  ],
  reactor: [
    ['Toaster Core', 'Results are consistent, and golden.'],
    ['Soup Reactor', 'It runs on leeks. It also leaks.'],
    ['Candle Pile', 'Smells of vanilla and lawsuits.'],
    ['Dragon Cell', 'He moved out. He left the heating on.'],
    ['Pepper Furnace', 'Bless you.'],
    ['Glass Kiln', 'Take a deep breath. Not that way.'],
  ],
};
export const ADJECTIVES = [
  'Second-Hand', 'Slightly Dented', 'Ex-Navy', 'Unlicensed', 'Refurbished', 'Experimental', 'Haunted', 'Discount',
  'Two-Owner', 'Untested', 'Vintage', 'Collapsible', 'Imported', 'Ex-Display', 'Recalled', 'Nearly New',
  'Unlabelled', 'Repainted', 'Award-Losing', 'Inflatable', 'Self-Taught', 'Regional', 'Emergency', 'Budget',
];

/** Contracts are races. The first to do it gets 5 points, everyone after gets 2. */
export const CONTRACTS = {
  rainbow: { name: 'One of Each', text: 'Have modules of all five types' },
  cluster: { name: 'Birds of a Feather', text: 'Have three modules of one type in a group, touching' },
  tight: { name: 'Hold Your Breath', text: 'Have six airtight modules' },
  span: { name: 'Wingspan', text: 'Make your station 11 cells long, in either direction' },
  ring: { name: 'Going in Circles', text: 'Build two rings you can walk around without turning back' },
  hug: { name: 'Group Hug', text: 'Have a module that touches four others' },
};

/** Computer opponents. They all play the same way; they do not all lose the same way. */
/**
 * The computer players, from easy to hard. They share one network; `sees` is the share of its options each
 * one notices in a turn. The ratings are measured, in each mode: scripts/airtight/ladder.mjs (MODE=classic for Classic).
 */
export const RIVALS = [
  { name: 'Mr. Pemble', sees: 0.034, rating: 540, classic: 670, build: ['Sorry. Is this in the way? Sorry.', 'I have put a module there. If that is all right.', 'It wobbles, but politely.'], pay: ['Oh. That much? No, no, it is fine.'], rest: ['I will just float here, if nobody minds.'], seal: ['It holds air! I did not expect that.'] },
  { name: 'Captain Umber', sees: 0.078, rating: 930, classic: 1070, build: ['Load-bearing? Nothing is, up here.', 'I measured once. Oxygen is short.', 'The manual was upside down. So was I.'], pay: ['Robbery! Which I respect.'], rest: ['I am not idle. I am in orbit.'], seal: ['Snug as a bug in a hull.'] },
  { name: 'Dame Ivy Sprocket', sees: 0.137, rating: 1120, classic: 1300, build: ['Mine has ONE more window than yours. Count them.', 'Note the elegance. Note it louder.', 'I drew this in a dream, and in biro.'], pay: ['Bill it to my late husband. He is only running late.'], rest: ['Tea. Then triumph.'], seal: ['Every hatch leads to me.'] },
  { name: 'Contessa Grout', sees: 0.29, rating: 1370, classic: 1460, build: ['Darling, tubes are for people without ideas.', 'More is more. This is more.', 'Do not touch it. It is wet. It will always be wet.'], pay: ['Money is only ballast.'], rest: ['I am between masterpieces.'], seal: ['Finished! Never look at it again.'] },
  { name: 'Professor Nought', sees: 1, rating: 1570, classic: 1590, build: ['As predicted.', 'There were 49 options. I was thorough.', 'You may take notes.'], pay: ['A rounding error.'], rest: ['Even I need spare parts.'], seal: ['Airtight. As is my argument.'] },
];
/** The computer players with their ratings in this mode. */
export const rivalsIn = (mode) => (mode === 'classic' ? RIVALS.map((r) => ({ ...r, rating: r.classic })) : RIVALS);
