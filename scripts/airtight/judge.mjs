import { readFileSync } from 'node:fs';
import { FEATURES } from '../../src/airtight/features.js';

/** The network in plain JavaScript: the same sums LiteRT does in the browser. */
export function load(file) {
  const { layers } = JSON.parse(readFileSync(file, 'utf8'));
  const net = layers.map(({ w, b }) => ({ w: Float32Array.from(w.flat()), b: Float32Array.from(b), n: b.length, m: w[0].length }));
  return (batch, count) => {
    const out = new Float32Array(count);
    for (let k = 0; k < count; k++) {
      let x = batch.subarray(k * FEATURES, (k + 1) * FEATURES);
      net.forEach(({ w, b, n, m }, l) => {
        const y = new Float32Array(n);
        const on = [];
        for (let j = 0; j < m; j++) if (x[j] !== 0) on.push(j);
        for (let i = 0; i < n; i++) {
          let s = b[i];
          for (const j of on) s += w[i * m + j] * x[j];
          y[i] = l < net.length - 1 && s < 0 ? 0 : s;
        }
        x = y;
      });
      out[k] = x[0] * 20;
    }
    return out;
  };
}
