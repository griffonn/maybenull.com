// GMR v4 as a chain of pieces, one worker per piece (see scripts/gmr/make_pieces.py).

import { LiteRtWorker } from './litert-client.js';

export class GmrModel {
  /**
   * @param {object} o
   * @param {object} o.manifest   public/gmr/manifest.json
   * @param {string} o.baseUrl    where the piece graphs are served
   * @param {Blob}   o.source     the original model.tflite (a File from OPFS)
   * @param {string} o.wasmDir    LiteRT.js wasm directory URL
   * @param {string} o.accelerator 'webgpu' or 'wasm'
   * @param {(fraction:number, text:string)=>void} [o.onProgress]
   */
  static async create({ manifest, baseUrl, source, wasmDir, accelerator, onProgress }) {
    const model = new GmrModel(manifest);
    const total = manifest.chunks.reduce((n, c) => n + c.weightBytes, 0);
    let before = 0;
    try {
      // One piece at a time: each piece briefly needs two copies of its weights
      // in memory while it compiles.
      for (const [i, chunk] of manifest.chunks.entries()) {
        const label = `GMR piece ${i + 1}/${manifest.chunks.length}`;
        const worker = new LiteRtWorker(label);
        model.workers.push(worker);
        onProgress?.(before / total, `${label}: starting`);
        await worker.init(wasmDir, accelerator);
        await worker.load(
          {
            graphUrl: new URL(chunk.graph, baseUrl).href,
            totalBytes: chunk.totalBytes,
            ranges: chunk.ranges,
            source,
          },
          (loaded) => onProgress?.((before + loaded) / total, `${label}: reading weights`),
        );
        before += chunk.weightBytes;
        onProgress?.(before / total, `${label}: ready`);
      }
    } catch (e) {
      model.dispose();
      throw e;
    }
    return model;
  }

  constructor(manifest) {
    this.manifest = manifest;
    this.workers = [];
  }

  /**
   * @param {Uint8Array} image 252*252*3 RGB crop
   * @param {Float32Array} K 3x3 row-major intrinsics in crop pixels
   * @returns {Promise<Record<string, Float32Array>>} model outputs by name
   */
  async run(image, K) {
    const m = this.manifest;
    const values = new Map([
      [m.inputs.color_image.tensor, image],
      [m.inputs.camera_to_image.tensor, K],
    ]);
    for (const [i, chunk] of m.chunks.entries()) {
      const inputs = {};
      for (const t of chunk.inputs) {
        const data = values.get(t.tensor);
        if (!data) throw new Error(`GMR piece ${i + 1}: missing input tensor ${t.tensor}`);
        inputs[t.name] = { data, shape: t.shape };
      }
      const out = await this.workers[i].run(inputs);
      for (const t of chunk.outputs) values.set(t.tensor, out[t.name].data);
    }
    const result = {};
    for (const [name, t] of Object.entries(m.outputs)) result[name] = values.get(t.tensor);
    return result;
  }

  dispose() {
    for (const w of this.workers) w.terminate();
    this.workers = [];
  }
}
