// The lab's own checks. Run: node scripts/airtight/lab/test.mjs
import assert from 'node:assert/strict';
import { drama, killerMove, leadChanges, seats, unfair } from './ludi.mjs';
import { run } from './play.mjs';

assert.equal(drama([[5, 1], [9, 4], [20, 10]], [0]), 0); // the winner never trailed
assert.equal(drama([[0, 4], [9, 4], [20, 10]], [0]), 1); // one round at nothing against something
assert.equal(leadChanges([[1, 0], [1, 2], [3, 2], [4, 4]]), 2 / 3); // a tie keeps the leader
assert.equal(leadChanges([[2, 2], [3, 2], [4, 2]]), 0); // nobody led during the first tie
assert.equal(killerMove([[5, 5], [15, 5]]), 10 / 15);
const game = (first, winner) => ({ players: ['a', 'b'], first, winners: [winner] });
assert.deepEqual(unfair(seats(Array.from({ length: 400 }, (_, i) => game(i % 2, (i >> 1) % 2)))), []);
assert.deepEqual(unfair(seats(Array.from({ length: 400 }, (_, i) => game(i % 2, i % 2)))), [2]);

// Other prices really are other prices, and the same base deals the same games.
const [today, again, free] = [await run({}, { games: 6 }), await run({}, { games: 6 }), await run({ tags: [0, 0] }, { games: 6 })];
assert.deepEqual(today.map((r) => r.final), again.map((r) => r.final));
assert.equal(free.flatMap((r) => r.tags).length, 0);
assert(today.flatMap((r) => r.tags).length > 0);
assert(today.every((r) => r.scores.length === r.rounds));
console.log('lab: all good');
