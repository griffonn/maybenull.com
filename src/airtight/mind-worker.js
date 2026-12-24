// The computer player's network, on LiteRT.js (plain Wasm, no GPU needed), away from the
// page so the crew keeps walking while it thinks.
//
// Messages in:  {id, op: 'load', mode, wasmDir, model}   {id, op: 'move', view, seat, sees}
// Messages out: {id, result} or {id, error}

import * as lrt from '@litertjs/core';
import '../gmr/import-scripts.js';
import { thinkMove } from './bot.js';
import { FEATURES, INPUTS } from './features.js';

const BATCH = 128; // fixed when the network was exported (scripts/airtight/train.py)
let runtime;
const models = {};

async function load({ mode, wasmDir, model: url }) {
  self.Module = { locateFile: (file) => new URL(file, wasmDir).href };
  await (runtime ??= lrt.loadLiteRt(wasmDir, { jspi: false }));
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Could not load the network (HTTP ${r.status}).`);
  models[mode] = await lrt.loadAndCompile(new Uint8Array(await r.arrayBuffer()), { accelerator: 'wasm' });
  return true;
}

/** The points each position should still bring. The network counts in twenties. */
const judgeOf = (mode) => async (batch, count) => {
  const inputs = INPUTS[mode];
  const out = new Float32Array(count);
  for (let at = 0; at < count; at += BATCH) {
    const some = new Float32Array(BATCH * inputs);
    for (let i = 0; i < Math.min(BATCH, count - at); i++) some.set(batch.subarray((at + i) * FEATURES, (at + i) * FEATURES + inputs), i * inputs);
    const input = new lrt.Tensor(some, [BATCH, inputs]);
    const { points } = await models[mode].run({ positions: input });
    const values = await points.data();
    for (let i = 0; i < Math.min(BATCH, count - at); i++) out[at + i] = values[i] * 20;
    points.delete();
    input.delete();
  }
  return out;
};

self.onmessage = async ({ data }) => {
  try {
    const result = data.op === 'load' ? await load(data) : data.op === 'judge' ? await judgeOf(data.mode)(data.batch, data.count) : await thinkMove(data.view, data.seat, judgeOf(data.view.mode ?? 'random'), { sees: data.sees });
    self.postMessage({ id: data.id, result });
  } catch (e) {
    self.postMessage({ id: data.id, error: String(e?.message ?? e) });
  }
};
