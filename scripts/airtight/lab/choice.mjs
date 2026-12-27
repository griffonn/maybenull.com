// How the network sees a turn: what each thing it could do is worth, and whether the
// price tags change which one is best.
import * as E from '../../../src/airtight/engine.js';
import { moves } from '../../../src/airtight/bot.js';
import { FEATURES, features, shown } from '../../../src/airtight/features.js';

const PAID = 0.15; // as in bot.js

export function rate(judge, s, seat, list = moves(s, seat)) {
  const out = list.map((m) => E.preview(s, seat, m));
  const x = new Float32Array(list.length * FEATURES);
  out.forEach((to, i) => features(s, seat, to, x.subarray(i * FEATURES, (i + 1) * FEATURES)));
  const y = judge(x, list.length);
  return list.map((move, i) => ({ move, value: shown(s, seat, out[i]) + y[i] - PAID * out[i].paid }));
}

/** The best value of each thing to do (each module at its best spot, or scavenging), best first. */
export function options(rated) {
  const best = new Map();
  for (const { move, value } of rated) {
    const k = move.type === 'build' ? `build ${move.slot}` : move.type;
    if (!(best.get(k)?.value >= value)) best.set(k, { key: k, move, value });
  }
  return [...best.values()].sort((a, b) => b.value - a.value);
}

/** For the first action of a turn. `gap`: points between the best choice and the next. */
export function tension(judge, s, seat) {
  const list = options(rate(judge, s, seat));
  const free = { ...s, market: s.market.map((m) => ({ ...m, tags: m.tags.map(() => 0) })) };
  const untagged = options(rate(judge, free, seat));
  return {
    gap: list.length > 1 ? list[0].value - list[1].value : null,
    close: list.filter((o) => o.value > list[0].value - 2).length,
    flipped: list[0].key !== untagged[0].key,
  };
}
