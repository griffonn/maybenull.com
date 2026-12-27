// The shipped network, read back out of public/airtight/mind.tflite as the JSON that
// judge.mjs takes, so that measuring needs no training run and no Python.
//   node scripts/airtight/lab/weights.mjs <out.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function weights(file = fileURLToPath(new URL('../../../public/airtight/mind.tflite', import.meta.url))) {
  const b = readFileSync(file);
  // Just enough FlatBuffers: a table's fields, a vector's items.
  const u32 = (at) => b.readUInt32LE(at);
  const field = (table, i) => {
    const vtable = table - b.readInt32LE(table);
    const off = 4 + 2 * i < b.readUInt16LE(vtable) ? b.readUInt16LE(vtable + 4 + 2 * i) : 0;
    return off ? table + off : 0;
  };
  const follow = (at) => at + u32(at);
  const vector = (table, i) => {
    const at = field(table, i);
    if (!at) return [];
    const v = follow(at);
    return Array.from({ length: u32(v) }, (_, k) => v + 4 + 4 * k);
  };
  const model = follow(0);
  const buffers = vector(model, 4).map(follow);
  const graph = follow(vector(model, 2)[0]);
  const constants = vector(graph, 0).map(follow).flatMap((t) => {
    const buffer = buffers[field(t, 2) ? u32(field(t, 2)) : 0];
    const at = field(buffer, 0);
    if (!at) return [];
    const data = follow(at);
    const values = Array.from({ length: u32(data) / 4 }, (_, k) => b.readFloatLE(data + 4 + 4 * k));
    return [{ shape: vector(t, 0).map((s) => b.readInt32LE(s)), values }];
  });
  const layers = [];
  for (let i = 0; i < constants.length; i += 2) {
    const [w, bias] = [constants[i], constants[i + 1]];
    const [rows, cols] = w.shape;
    if (w.shape.length !== 2 || bias.values.length !== rows) throw new Error('mind.tflite is not laid out as train.py writes it.');
    layers.push({ w: Array.from({ length: rows }, (_, r) => w.values.slice(r * cols, (r + 1) * cols)), b: bias.values });
  }
  return { layers };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(process.argv[2], JSON.stringify(weights()));
