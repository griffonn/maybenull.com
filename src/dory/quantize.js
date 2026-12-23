// bfloat16 rows -> the 4-bit and 8-bit weights the graphs expect.
// scripts/dory/pack.py does the same in Python; keep the two in step.

const BLOCK = 32;
const CLIPS = [1, 0.92, 0.84, 0.76];

/** bfloat16 is the top half of a float32. */
export function widen(bytes) {
  const half = new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2);
  const wide = new Uint32Array(half.length);
  for (let i = 0; i < half.length; i++) wide[i] = half[i] << 16;
  return new Float32Array(wide.buffer);
}

/**
 * Blocks of 32 values share a float16 scale. Clipping the largest values a
 * little can make the rest more precise, so try a few clips and keep the one
 * with the least squared error. Two values per byte, the first in the low bits.
 */
export function quant4(x) {
  const blocks = x.length / BLOCK;
  const data = new Uint8Array(x.length / 2);
  const scales = new Float16Array(blocks);
  for (let b = 0; b < blocks; b++) {
    const at = b * BLOCK;
    let top = 0;
    for (let i = at; i < at + BLOCK; i++) {
      const v = x[i] < 0 ? -x[i] : x[i];
      if (v > top) top = v;
    }
    let least = Infinity;
    let scale = 0;
    for (let c = 0; c < CLIPS.length; c++) {
      const s = Math.max(Math.f16round((top * CLIPS[c]) / 7), 2 ** -24);
      const inv = 1 / s;
      let err = 0;
      for (let i = at; i < at + BLOCK; i++) {
        // + 8.5, cut to an integer: rounds, in the range 0 to 15
        let n = (x[i] * inv + 8.5) | 0;
        if (n > 15) n = 15;
        const e = (n - 8) * s - x[i];
        err += e * e;
      }
      if (err < least) {
        least = err;
        scale = s;
      }
    }
    scales[b] = scale;
    const inv = 1 / scale;
    for (let i = at; i < at + BLOCK; i += 2) {
      let lo = (x[i] * inv + 8.5) | 0;
      let hi = (x[i + 1] * inv + 8.5) | 0;
      if (lo > 15) lo = 15;
      if (hi > 15) hi = 15;
      // back from 0..15 to signed 4-bit
      data[i >> 1] = (lo ^ 8) | ((hi ^ 8) << 4);
    }
  }
  return { data, scales };
}

/** One float32 scale per row. */
export function quant8(x, cols) {
  const rows = x.length / cols;
  const data = new Int8Array(x.length);
  const scales = new Float32Array(rows);
  for (let r = 0; r < rows; r++) {
    let top = 0;
    for (let i = r * cols; i < (r + 1) * cols; i++) top = Math.max(top, Math.abs(x[i]));
    const s = (scales[r] = Math.max(top / 127, 1e-12));
    for (let i = r * cols; i < (r + 1) * cols; i++) data[i] = Math.max(-127, Math.min(127, Math.round(x[i] / s)));
  }
  return { data, scales };
}

/**
 * Cut the tensors into jobs of whole rows. Each says which bytes of NVIDIA's
 * file to read and where its results go in the packed file.
 */
export function jobs(manifest, maxBytes = 80 * 1024 * 1024) {
  const out = [];
  for (const t of manifest.tensors) {
    const [rows, cols] = t.shape;
    const step = Math.floor(maxBytes / (cols * 2));
    for (let r = 0; r < rows; r += step) {
      const n = Math.min(step, rows - r);
      const scaleRow = t.bits === 4 ? (cols / BLOCK) * 2 : 4;
      out.push({
        file: t.file,
        offset: t.offset + r * cols * 2,
        length: n * cols * 2,
        cols,
        bits: t.bits,
        at: t.at + (r * cols * t.bits) / 8,
        // 8-bit matrices inside a graph have their scales in the graph file.
        scaleAt: t.scaleAt === undefined ? null : t.scaleAt + r * scaleRow,
      });
    }
  }
  return out;
}
