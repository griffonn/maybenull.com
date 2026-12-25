// The rules in pictures. The engine scores them, so they can't go out of date.

import { PIECES, ROOM_IDS } from './data.js';
import { problem, readCastle } from './engine.js';
import { crop, island } from './art.js';

const at = (name, x, y, r = 0) => ({ id: ROOM_IDS.find((id) => PIECES[id].name === name) ?? name, x, y, r });
const gate = at('gate', 4, 5);
function scene(rooms, view, { sand = [], flood = false } = {}) {
  rooms.slice(1).forEach((p, i) => { const bad = problem(rooms.slice(0, i + 1), p); if (bad) throw new Error(`A picture in the rules breaks them: ${bad}`); });
  const info = readCastle(rooms, sand);
  return { svg: island({ rooms, sand }, info, { view: crop(...view), flood }), info };
}

const linked = [gate, at('Bread Court', 3, 3)];
const loved = [...linked, at('Table Repairs', 3, 1, 1)];
const finished = [gate, at('Soup Vault', 4, 3, 1), at('p-cupboard', 4, 2)];
const open = finished.slice(0, 2);
const sand = Array.from({ length: 11 }, (_, x) => [x, 11 + x, 22 + x, 33 + x]).flat();
const bread = scene(loved, [1, 0, 7, 7]);

export const GUIDE = [
  { title: 'Doors meet doors', scenes: [scene(linked, [2, 2, 6, 6]).svg], text: 'A new room needs one door on a door of your castle. A door that ends up against a wall is bricked up, for good.' },
  { title: 'Rooms have tastes', scenes: [bread.svg], text: `The Bread Court likes Knights. Touching one, it is worth ${bread.info[1].points} points and not ${PIECES[loved[1].id].value}. Walls count, doors are not needed.` },
  { title: 'Finish your rooms', scenes: [scene(finished, [2, 1, 6, 6]).svg], text: 'When every door of a room leads somewhere, up goes the flag, and whoever lives there gives you something, once.' },
  { title: 'Mind the sand', scenes: [scene(open, [2, 1, 6, 6], { sand, flood: true }).svg], text: 'At the end a spring tide covers the sand. A room with a toe on it and no flag floods: 0 points.' },
];
