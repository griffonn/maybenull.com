import { readFileSync } from 'node:fs';
import { FEATURES } from '../../src/airtight/features.js';

/** The network in plain JavaScript: the same sums LiteRT does in the browser. */
export function load(file) {
  const { layers } = JSON.parse(readFileSync(file, 'utf8'));
  const net = layers.map(({ w, b }) => ({ w: Float32Array.from(w.flat()), b: Float32Array.from(b), n: b.length, m: w[0].length }));
  // One set of buffers for every position: the computer judges hundreds for each move.
  const sums = net.map(({ n }) => new Float32Array(n));
  const on = new Int32Array(Math.max(...net.map(({ m }) => m)));
  return (batch, count) => {
    const out = new Float32Array(count);
    for (let k = 0; k < count; k++) {
      let x = batch;
      let from = k * FEATURES;
      for (let l = 0; l < net.length; l++) {
        const { w, b, n, m } = net[l];
        const y = sums[l];
        let some = 0;
        for (let j = 0; j < m; j++) if (x[from + j] !== 0) on[some++] = j;
        for (let i = 0; i < n; i++) {
          let s = b[i];
          for (let q = 0; q < some; q++) s += w[i * m + on[q]] * x[from + on[q]];
          y[i] = l < net.length - 1 && s < 0 ? 0 : s;
        }
        x = y;
        from = 0;
      }
      out[k] = x[0] * 20;
    }
    return out;
  };
}
