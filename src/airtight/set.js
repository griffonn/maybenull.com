// The 75 modules of Airtight Classic: fifteen of each type. Their sizes and hatches follow the statistics of a well-loved
// castle-building game's rooms, drawn anew: nine modules each of 2, 3, 4, 5 and 6 cells, six each of the larger sizes; 11 with
// one hatch, 31 with two, 17 with three and 16 with four. What a type's modules have in common:
//   quarters  every size, four hatches
//   garden    large, mostly two hatches
//   tank      small, mostly one hatch: dead ends
//   engine    small to middling, two hatches
//   reactor   middling to large, three hatches
// Each type has one Flagship (shapes F1 to F5): 12 cells, a shape of its own, two hatches side by side and a third, and
// extra points for becoming airtight. Every type likes and dislikes its friends and foes as often as the others do.
// The points were set by measuring (scripts/airtight/calibrate-classic.mjs).
//
// [name, shape, hatches, price, points, effect, what it says about itself]
//   shape     see SHAPES in modules.js
//   hatches   column, row and side of the cell each is on: 10N is on top of the second cell
//   effect    see effectOf in modules.js

export const SET = {
  quarters: [
    ['Whisper Booth', 'R2', '00S00W10N10E', 2, 4, '+2 garden', 'Speak up. No, down. Further down.'],
    ['Sock Exchange', 'R2', '00N00W10E10S', 2, 4, '-2 tank', 'You bring a left, you get a left.'],
    ['Blanket Store', 'R2', '00W10N10E10S', 2, 4, '+3 reactor', 'Bring one, take one, never leave.'],
    ['Post Room', 'L3', '00W10N10E01S', 2, 4, '+1 garden anywhere', 'Dear Sir or Madam or Satellite,'],
    ['Bunks', 'R3', '00W10S20N20E', 2, 4, '-3 engine', 'Forty winks, sixteen sunrises a day.'],
    ['Sulking Pod', 'S4', '00W10N10E01S', 3, 4, '+2 reactor', 'Fine. FINE. It is over there if anyone cares.'],
    ['Barber Shop', 'I4', '00N00W10S30E', 3, 4, null, 'Weightless haircuts. Bring a net.'],
    ['Breakfast Nook', 'P5', '00W20N20E20S', 3, 4, '+3 garden', 'Toast lands butter side everywhere.'],
    ["Grandma's Parlour", 'L6', '10N30S01E01W', 3, 4, '-2 engine', 'Everything has a doily. So do the doilies.'],
    ['Sun Lounge', 'R7', '00W20N01S21E', 4, 4, '+2 kinds', 'The sun visits every ninety minutes.'],
    ['Portrait Gallery', 'S9', '00W20N20E22S', 4, 4, '+2 garden', 'They are all of the landlord.'],
    ['Library', 'T10', '30N40E01W41S', 5, 4, '+1 reactor anywhere', 'The fines are now older than the station.'],
    ['Hammock Hall', 'T10', '00W30N40E11S', 5, 4, '-3 tank', 'Swing low. Lower. Too low.'],
    ['Lookout Lounge', 'C9', '10N01W21E12S', 5, 4, '+2 reactor', 'Best view of the neighbours.'],
    ["Captain's Bridge", 'F1', '01W02W23E', 6, 4, '+2 kinds', 'Nobody has found the brake.'],
  ],
  garden: [
    ['Cactus Bay', 'P5', '00N11E', 3, 4, '+1 tank anywhere', 'No hugs.'],
    ['Beehive', 'L6', '00W20N', 3, 4, '-3 reactor', 'The tenants are busy.'],
    ['Herb Shelf', 'R7', '00W01S', 4, 4, '+2 quarters', 'Thyme flies.'],
    ['Compost Heap', 'R7', '10N01S', 4, 4, null, 'Warm. Do not ask why.'],
    ['Fern Deck', 'S9', '10N02S', 4, 4, '+3 tank', 'Quietly plotting since the Jurassic.'],
    ['Watercress Bed', 'S9', '20N22E', 4, 4, '-2 reactor', 'Mostly water. Some cress.'],
    ['Mushroom Cellar', 'S9', '00N20E01W12S', 4, 4, '+2 quarters', 'Grows best when ignored.'],
    ['Rice Terrace', 'T10', '40N01W', 5, 4, '+2 tank', 'Bring wellies.'],
    ['Vegetable Patch', 'T10', '40N40E', 5, 4, '+1 quarters anywhere', 'Carrots: surprisingly aerodynamic.'],
    ['Topiary Walk', 'T10', '20N01S', 5, 4, '-3 engine', 'That one was a giraffe before the accident.'],
    ['Salad Dome', 'C9', '01W21E', 5, 4, '+2 kinds', 'Lettuce, in the round.'],
    ['Moss Lounge', 'C9', '21E12S', 5, 4, '+2 tank', 'The sofa is growing on us.'],
    ['Hedge Maze', 'C9', '10N01W21E12S', 5, 4, '-2 engine', 'The installers are still in there.'],
    ['Orchard', 'X12', '20N13W', 6, 4, '+3 quarters', 'The apples fall up. Wear a hat anyway.'],
    ['Grand Arboretum', 'F5', '30N02W03W', 6, 4, '+2 kinds', 'One of everything, and a second of the one that bites.'],
  ],
  tank: [
    ['Mop Cupboard', 'R2', '00S', 2, 4, null, 'It has seen things.'],
    ['Rain Room', 'R2', '00N', 2, 4, '+3 engine', 'Umbrellas are by the airlock.'],
    ['Sponge Farm', 'R2', '10E', 2, 4, '-2 quarters', 'Soaks up the atmosphere.'],
    ['Kettle Room', 'L3', '01W', 2, 4, '+2 kinds', 'The kettle is the size of a van.'],
    ['Eel Tank', 'R3', '00W', 2, 4, '+2 engine', 'Please do not feed the lighting.'],
    ['Drip Collector', 'L3', '00N01E', 2, 4, '+1 garden anywhere', 'Plink.'],
    ['Bath', 'S4', '01W', 3, 4, '-3 reactor', 'The water stays in if nobody sneezes.'],
    ['Radiator Pool', 'I4', '10N', 3, 4, '+2 garden', 'Warm at one end. Do not ask which.'],
    ['Ice Locker', 'S4', '10N01S', 3, 4, '+2 engine', "Last year's snowman lives here. He has opinions."],
    ['Laundry', 'P5', '20S', 3, 4, '-2 reactor', 'Whites, colours, and a mystery load.'],
    ['Igloo', 'P5', '11E', 3, 4, '+3 garden', "Cosy, until it isn't."],
    ['Coolant Loop', 'P5', '00N01S', 3, 4, '+1 engine anywhere', 'Round and round, and never any thinner.'],
    ['Bilge', 'L6', '02E', 3, 4, '-3 quarters', 'Everything ends up here eventually.'],
    ['Wave Pool', 'L6', '01W', 3, 4, '+2 garden', "Surf's up. And down. And sideways."],
    ['Great Reservoir', 'F3', '10N50E51E', 6, 4, '+2 kinds', 'Holds a sea. Do not rock the station.'],
  ],
  engine: [
    ['Echo Thruster', 'R2', '00N00W', 2, 4, '+2 kinds', 'Hello? Hello? Hello? No.'],
    ['Pedal Room', 'R2', '00N10E', 2, 4, '+2 reactor', 'Leg day is every day.'],
    ['Skittle Pump', 'R2', '10E10S', 2, 4, '+1 tank anywhere', 'Mind your ankles.'],
    ['Tuba Drive', 'R3', '00S20N', 2, 4, '-3 quarters', 'Thrust, in B flat.'],
    ['Spare Parts', 'L3', '10N10S', 2, 4, '+2 tank', 'They are all spare. That is the worry.'],
    ['Smoke Shed', 'I4', '00W10N', 3, 4, '+2 reactor', 'It is only steam. It is not steam.'],
    ['Shouting Motor', 'S4', '10N01W', 3, 4, '-2 quarters', 'It is not angry. It is just loud.'],
    ['Hamster Drive', 'S4', '01S01W', 3, 4, '+3 tank', 'The union rep is very small.'],
    ['Karaoke Turbine', 'P5', '00N11S', 3, 4, '+1 reactor anywhere', 'Runs on ballads.'],
    ['Exhaust Bend', 'P5', '20N01S', 3, 4, '-3 garden', 'What goes round goes out.'],
    ['Belt Drive', 'L6', '00N01E', 3, 4, '+2 tank', 'Held up by braces.'],
    ['Piston Row', 'L6', '20N30E', 3, 4, null, 'Up, down, up, down. Tea at four.'],
    ['Steam Organ', 'L6', '20S02E', 3, 4, '+3 reactor', 'Plays itself. Nobody else will.'],
    ['Flywheel Hall', 'R7', '01W21E', 4, 4, '-2 garden', 'Once it starts, so do we.'],
    ['Main Engine', 'F2', '10N01W02W', 6, 4, '+2 kinds', 'The other engines call it sir.'],
  ],
  reactor: [
    ['Fuse Box', 'L3', '00W01E', 2, 4, '-3 garden', "Labelled, in someone else's handwriting."],
    ['Candle Pile', 'R3', '00S00W20N', 2, 4, '+2 engine', 'Smells of vanilla and lawsuits.'],
    ['Toaster Core', 'S4', '00N00W01S', 3, 4, '+2 quarters', 'Results are consistent, and golden.'],
    ['Glass Kiln', 'P5', '20N20E20S', 3, 4, '-2 garden', 'Take a deep breath. Not that way.'],
    ['Pepper Furnace', 'P5', '00W20N01S', 3, 4, '+3 engine', 'Bless you.'],
    ['Heating Ducts', 'L6', '30N02W', 3, 4, '+1 quarters anywhere', 'Warm air for everyone, eventually.'],
    ['Boiler Bend', 'L6', '00W20N02S', 3, 4, '-3 tank', 'It clanks in its sleep.'],
    ['Lightning Jar', 'R7', '10N30S01W', 4, 4, '+2 engine', 'Keep the lid on.'],
    ['Pizza Oven', 'R7', '00W20N21S', 4, 4, null, 'Nine hundred degrees. Ready in four seconds.'],
    ['Dynamo', 'S9', '20E01W02S', 4, 4, '+3 quarters', 'It hums. We pretend to know the tune.'],
    ['Battery Barn', 'S9', '00N21E02W', 4, 4, '-2 tank', 'Half of them are the wrong way round.'],
    ['Waffle Grid', 'T10', '00N01W21S', 5, 4, '+2 kinds', 'Syrup is a conductor. We checked.'],
    ['Dragon Cell', 'C9', '10N21E12S', 5, 4, '+2 quarters', 'He moved out. He left the heating on.'],
    ['Small Sun', 'C9', '10N01W12S', 5, 4, '+1 engine anywhere', 'Do not look at it. It gets shy.'],
    ['Station Core', 'F4', '00W20N01W', 6, 4, '+2 kinds', 'If it stops, we all have a very quiet afternoon.'],
  ],
};
