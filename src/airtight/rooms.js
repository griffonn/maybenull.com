// What stands in each kind of room. furnish.js finds a place for it, whatever the shape of the room.
//
//   _carpet      lies on the floor, in the middle
//   !drum        the thing the room is about: goes near the middle, a little smaller if it has to be (a|b: or else b)
//   bunk         stands against a wall, facing the room
//   ~            what comes after this is added over and over while there is space
//
// The things themselves are modeled in scripts/airtight/props.py. Airtight's random rooms use the rooms with the names
// in data.js; Airtight Classic has all of them. In FIXED, some rooms say exactly where a few things go:
// [thing, cells right of the middle, cells below it, quarter turns, size].

export const ROOMS = {
  quarters: {
    'bunks': '_mat-blue bunk lamp bunk-red ~ bunk bunk-red lamp parcels',
    'library': '_carpet bookshelf desk bookshelf armchair ~ bookshelf armchair-teal lamp',
    'post-room': 'pigeonholes sorting mailsack parcels ~ mailsack parcels pigeonholes',
    'sulking-pod': '_mat-blue !beanbag tissues lamp ~ tissues lamp',
    'whisper-booth': 'booth armchair-teal ~ booth armchair lamp',
    'blanket-store': 'blankets blanketpile rolls ~ blanketpile blankets rolls',
    'breakfast-nook': '!breakfast stool stool stool ~ stool toastrack lamp',
    'grandmas-parlour': '_carpet !teatable clock armchair-doily armchair-doily lamp ~ lamp palm',
    'lookout-lounge': '_starmap !telescope ~ palm',
    'hammock-hall': 'hammock-green lamp ~ palm hammock lamp',
    'sock-exchange': 'sockline sockbasket ~ sockbasket stool',
    'barber-shop': 'mirrors barberchair barberchair pole ~ barberchair stool pole',
    'portrait-gallery': '_runner portrait portrait-pink portrait bench ~ portrait-pink portrait bench',
    'captains-bridge': '_starmap !telescope console console mapdesk bigbed wardrobe spacesuit ~ console armchair lamp',
    'sun-lounge': 'sunlamp deckchair deckchair deckchair palm ~ deckchair palm',
  },
  garden: {
    'orchard': 'treepod applecrate treepod treepod ~ treepod applecrate',
    'fern-deck': 'ferntray fernpot ferntray nutrients ~ fernpot ferntray',
    'moss-lounge': 'mosssofa growtower mossmound ~ mossmound mosssofa fernpot',
    'cactus-bay': 'cactustray cactuspod cactusball ~ cactuspod cactusball',
    'beehive': '!hive flowers hivebox ~ flowers hivebox',
    'hedge-maze': '!maze hedge hedgecube ~ hedge hedgecube',
    'salad-dome': '',
    'herb-shelf': 'herbs herbpot herbpot ~ herbpot nutrients',
    'mushroom-cellar': 'mushrooms shroomlog mushrooms ~ mushrooms shroomlog',
    'rice-terrace': 'paddy paddy nutrients ~ paddy',
    'topiary-walk': 'topgiraffe topiary topiary topiary ~ topiary hedgecube topgiraffe',
    'watercress-bed': 'cress cress nutrients ~ cress',
    'vegetable-patch': 'cabbages carrots pumpkins barrow ~ carrots cabbages pumpkins',
    'grand-arboretum': '!fountain treepod roses treepod cactustray ferntray hedge ~ treepod roses fernpot topiary',
    'compost-heap': '!compost barrow nutrients ~ mushrooms barrow',
  },
  tank: {
    'bath': '_bathmat bathtub stool palm ~ bucket palm',
    'eel-tank': 'eeltank pump eeltank ~ bucket pump',
    'sponge-farm': '!spongepool sponges sponges pump ~ sponges bucket',
    'frog-pool': '!pond|pondsmall bigfrog fernpot ~ fernpot bucket',
    'great-reservoir': '!pond|pondsmall eeltank eeltank pump pump barrel bigfrog ~ barrel pump eeltank bucket',
    'rain-room': '_puddle rainrig umbrella umbrella-yellow ~ umbrella bucket rainrig',
    'mop-cupboard': 'cleaning mop bucket ~ mop bucket',
    'wave-pool': '!wavepool',
    'coolant-loop': 'coolant coolpump coolant console coolant coolpump ~ coolant coolpump',
    'laundry': 'washer washer laundry washer ~ laundry',
    'ice-locker': 'snowman iceblock iceblock iceblock ~ iceblock',
    'igloo': '!igloo iceblock snowman ~ iceblock',
    'drip-collector': '_puddle dripper buckets bucket ~ bucket buckets',
    'bilge': '!bilge pump barrel ~ barrel pump',
    'radiator-pool': 'hotpool radiator stool ~ radiator bucket',
    'kettle-room': 'kettle mugs ~ mugs stool',
  },
  engine: {
    'drum-engine': '!drum toolbox stool ~ pistonsmall toolbox',
    'main-engine': '!flywheel pistons console thruster gears workbench toolbox ~ pistonsmall gears toolbox',
    'tuba-drive': 'tuba tuba stool ~ stool toolbox',
    'karaoke-turbine': '!turbine speaker mic speaker ~ speaker',
    'echo-thruster': 'thruster console toolbox ~ thruster toolbox',
    'skittle-pump': 'skittles bowl pump ~ bowl skittles',
    'shouting-motor': '!shouter megaphone toolbox ~ megaphone',
    'flywheel-hall': '!flywheel',
    'hamster-drive': '!hamster seeds seeds cratebox ~ cratebox seeds',
    'exhaust-bend': 'exhaust fan exhaust ~ fan exhaust',
    'piston-row': '!pistons workbench toolbox ~ toolbox workbench',
    'steam-organ': '!organ stool chimney ~ stool chimney',
    'spare-parts': 'partshelf gears cratebox workbench gears toolbox ~ gears cratebox partshelf',
    'belt-drive': 'belt belt gears belt ~ belt toolbox',
    'pedal-room': 'bike bike ~ bike bucket',
    'smoke-shed': 'chimney chimney chimney pump ~ chimney toolbox',
  },
  reactor: {
    'toaster-core': '!toaster toastrack ~ toastrack cablecoil',
    'soup-reactor': '!cauldron leeks leeks ~ leeks',
    'station-core': 'dynamo batteries console boiler coil fusebox batteries ~ coil cablecoil console battery',
    'candle-pile': 'candles candlesmall candlesmall ~ candlesmall candles',
    'dragon-cell': '!nest bone extinguisher ~ bone extinguisher',
    'pepper-furnace': 'furnace peppers peppers ~ peppers',
    'glass-kiln': 'kiln vases ~ vases',
    'small-sun': '!smallsun',
    'battery-barn': 'batteries console batteries battery cablecoil batteries ~ battery batteries',
    'fuse-box': 'fusebox cablecoil fusebox ~ cablecoil',
    'boiler-bend': 'boiler vent boiler ~ vent boiler',
    'waffle-grid': '!waffle syrup syrup vent ~ syrup',
    'lightning-jar': '!jar coil coil ~ cablecoil',
    'heating-ducts': 'duct vent duct duct vent ~ duct vent',
    'dynamo': '!dynamo coil console ~ coil cablecoil',
    'pizza-oven': 'pizzaoven pizzas ~ pizzas stool',
  },
};

const around = (thing, d, turns = [0, 1, 2, 3]) => [[1, -1], [1, 1], [-1, 1], [-1, -1]].map(([x, y], i) => [thing, x * d, y * d, turns[i]]);
export const FIXED = {
  'garden.salad-dome': [...around('saladbed', 0.62).map((t) => [...t, 0.85]), ['growtower', 0, 0, 0, 0.8]],
  'quarters.lookout-lounge': around('sofa', 0.59, [0, 2, 2, 0]),
  'quarters.hammock-hall': [['hammock-green', -0.52, 0.22, 2], ['hammock', 0.52, 0.22, 2]],
};
/** Tubes and the hub have little in them: you are only passing through. */
export const PASSAGES = {
  cross: [],
  long: [['pipes', -1, -0.36, 0, 0.94], ['pipes', 1, 0.36, 0, 0.94], ['extinguisher', 0.72, -0.32, 0]],
  elbow: [['pipes', -0.5, -0.86, 0, 0.94], ['extinguisher', 0.75, -0.22, 0]],
  hub: [['compass', 0, 0, 0], ['shoerack', -0.38, -0.78, 0], ['spacesuit', 0.12, -0.73, 0]],
};
