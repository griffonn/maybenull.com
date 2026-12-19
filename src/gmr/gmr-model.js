// GMR v4 as a chain of ~150 MB pieces (see scripts/gmr/make_pieces.py).
//
// LiteRT.js keeps each compiled piece's bytes in its worker's Wasm heap, which
// is capped at 2 GB, and compiling a piece for WebGPU briefly takes about
// three times its size there. Wasm memory never shrinks, so a heap stays as
// big as its peak. Two ways to run:
//  - keepLoaded: pieces are packed a few per worker and all stay compiled, so
//    each photo is quick. Needs several GB.
//  - one at a time: a single worker loads a piece, runs it, frees it and moves
//    on; the worker is closed after each photo. Slower, but the peak is about
//    one piece's worth, which fits on a phone.

import { LiteRtWorker } from './litert-client.js';

// Pieces kept compiled in one worker when everything stays loaded. Each
// compiled ~150 MB piece holds about 300 MB of heap, and compiling the next
// one needs room on top, so four leaves a wide margin under the 2 GB cap.
const MAX_PIECES_PER_WORKER = 4;

export class GmrModel {
  /**
   * @param {object} o
   * @param {object} o.manifest   public/gmr/manifest.json
   * @param {string} o.baseUrl    where the piece graphs are served
   * @param {Blob}   o.source     the original model.tflite (a File from OPFS)
   * @param {string} o.wasmDir    LiteRT.js wasm directory URL
   * @param {string} o.accelerator 'webgpu' or 'wasm'
   * @param {boolean} o.keepLoaded keep all pieces compiled between photos
   * @param {(fraction:number, text:string)=>void} [o.onProgress]
   * @param {(stage:string)=>void} [o.onStage] called before each memory-heavy step
   */
  static async create({ manifest, baseUrl, source, wasmDir, accelerator, keepLoaded, onProgress, onStage }) {
    const model = new GmrModel({ manifest, baseUrl, source, wasmDir, accelerator, keepLoaded, onStage });
    if (!keepLoaded) return model;
    const chunks = manifest.chunks;
    const workerCount = Math.ceil(chunks.length / MAX_PIECES_PER_WORKER);
    const totalWeights = chunks.reduce((n, c) => n + c.weightBytes, 0);
    let before = 0;
    try {
      for (let i = 0; i < chunks.length; i++) {
        const g = Math.floor((i * workerCount) / chunks.length); // spread pieces evenly
        if (!model.groups[g]) {
          model.groups[g] = new LiteRtWorker(`GMR worker ${g + 1}`);
          await model.groups[g].init(wasmDir, accelerator);
        }
        model.owner[i] = model.groups[g];
        await model.loadPiece(model.owner[i], i, (loaded, text) => onProgress?.((before + loaded) / totalWeights, text));
        before += chunks[i].weightBytes;
      }
    } catch (e) {
      model.dispose();
      throw e;
    }
    return model;
  }

  constructor(config) {
    Object.assign(this, config);
    this.groups = []; // workers
    this.owner = []; // piece index -> worker holding it (keepLoaded only)
  }

  async loadPiece(worker, i, onProgress) {
    const chunk = this.manifest.chunks[i];
    const label = `GMR piece ${i + 1} of ${this.manifest.chunks.length}`;
    this.onStage?.(`loading ${label}`);
    onProgress?.(0, `${label}: reading weights`);
    await worker.load(
      {
        graphUrl: new URL(chunk.graph, this.baseUrl).href,
        totalBytes: chunk.totalBytes,
        ranges: chunk.ranges,
        source: this.source,
      },
      (loaded) => onProgress?.(loaded, `${label}: reading weights`),
      `piece${i}`,
    );
    onProgress?.(chunk.weightBytes, `${label}: ready`);
  }

  /**
   * @param {Uint8Array} image 252*252*3 RGB crop
   * @param {Float32Array} K 3x3 row-major intrinsics in crop pixels
   * @param {(text:string)=>void} [onProgress]
   * @returns {Promise<Record<string, Float32Array>>} model outputs by name
   */
  async run(image, K, onProgress) {
    const m = this.manifest;
    const n = m.chunks.length;
    const values = new Map([
      [m.inputs.color_image.tensor, image],
      [m.inputs.camera_to_image.tensor, K],
    ]);
    let temp = null;
    try {
      if (!this.keepLoaded) {
        temp = new LiteRtWorker('GMR');
        await temp.init(this.wasmDir, this.accelerator);
      }
      for (const [i, chunk] of m.chunks.entries()) {
        const inputs = {};
        for (const t of chunk.inputs) {
          const data = values.get(t.tensor);
          if (!data) throw new Error(`GMR piece ${i + 1}: missing input tensor ${t.tensor}`);
          inputs[t.name] = { data, shape: t.shape };
        }
        const worker = temp || this.owner[i];
        if (temp) {
          onProgress?.(`loading piece ${i + 1} of ${n}`);
          await this.loadPiece(temp, i);
        }
        onProgress?.(`running piece ${i + 1} of ${n}`);
        this.onStage?.(`running GMR piece ${i + 1} of ${n}`);
        const out = await worker.run(inputs, `piece${i}`);
        for (const t of chunk.outputs) values.set(t.tensor, out[t.name].data);
        if (temp) await temp.unload(`piece${i}`);
      }
    } finally {
      await temp?.close();
    }
    const result = {};
    for (const [name, t] of Object.entries(m.outputs)) result[name] = values.get(t.tensor);
    return result;
  }

  dispose() {
    for (const w of this.groups) w?.terminate();
    this.groups = [];
    this.owner = [];
  }
}
