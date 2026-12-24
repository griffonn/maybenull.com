// Tests for the player's rating. Run: node scripts/airtight/test-rating.mjs
import assert from 'node:assert/strict';
import { RIVALS } from '../../src/airtight/data.js';
import { START, closest, expected, fromCode, newRating, rate, readRating, results, toCode } from '../../src/airtight/rating.js';

const beat = (me, rating, result, n = 1) => rate(me, Array.from({ length: n }, () => ({ name: 'x', rating, result })));
assert.equal(beat(newRating(), 1000, 1).rating, 1175);
assert.equal(beat(newRating(), 1000, 0).rating, 825);
assert.equal(beat({ rating: 1000, spread: 65, count: 50, games: [] }, 1000, 1).rating, 1012);
assert.equal(beat(newRating(), 1000, 0.5).rating, START);
assert.equal(beat(newRating(), 1000, 1, 3).rating, 1175); // a bigger table doesn't weigh more
assert.equal(beat(newRating(), 500, 0).rating, 750); // no single game moves it further
assert(beat(newRating(), 1400, 1).rating > beat(newRating(), 500, 1).rating);
assert.equal(beat({ rating: 100, spread: 65, count: 50, games: [] }, 100, 0).rating, 100); // the floor
const game = (totals, winners) => ({ players: totals, final: totals.map((total) => ({ total })), winners });
assert.deepEqual(results(game([50, 60, 40], [1]), 0).map((r) => r.result), [0, 1]);
assert.deepEqual(results(game([50, 50], [0]), 0).map((r) => r.result), [1]); // ahead on coins
assert.deepEqual(results(game([50, 50], [0, 1]), 0).map((r) => r.result), [0.5]);

const me = rate(newRating(), [{ name: 'Zoë ✿ "<b>', rating: 800, result: 0 }], { quit: true });
assert.deepEqual(fromCode(` ${toCode(me)}\n`), me);
for (const bad of ['', 'hello', btoa('{}'), btoa('{"rating":9999,"spread":65,"count":1,"games":[]}'), btoa('{"rating":"<b>","spread":65,"count":1,"games":[]}')]) assert.equal(fromCode(bad), null);
assert.equal(readRating(null), null);
let many = newRating();
for (let i = 0; i < 300; i++) many = beat(many, 1000, i % 2);
assert.equal(many.games.length, 200);
assert.equal(many.count, 300);

// Does it find people? Always playing the closest computer, from 1000.
for (const truth of [400, 700, 1000, 1300, 1600]) {
  const off = [10, 40].map((games) => {
    let sum = 0;
    for (let i = 0; i < 2000; i++) {
      let p = newRating();
      for (let g = 0; g < games; g++) { const r = closest(p.rating, RIVALS); p = rate(p, [{ name: r.name, rating: r.rating, result: Math.random() < expected(truth, r.rating) ? 1 : 0 }]); }
      sum += p.rating - truth;
    }
    return Math.round(sum / 2000);
  });
  console.log(`truly ${truth}: off by ${off[0]} on average after 10 games, ${off[1]} after 40`);
  assert(Math.abs(off[1]) < 80);
}
console.log('rating ok');
