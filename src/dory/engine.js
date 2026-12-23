// Runs Dory2.0 4B on LiteRT.js + WebGPU. Lives in a worker (dory-worker.js).
//
// Three graphs share one GPU device: the input block, the looped block and the
// output block. The looped block is one graph run K times per token, with that
// loop's conditioning passed in, so its weights are on the GPU once.
//
// The weights never enter the Wasm heap (which is capped at 2 GB): the graph
// files declare them as external buffers and LiteRT.js streams them into GPU
// buffers. Only the block scales go through the heap, with the graph.
//
// All state stays on the GPU: conv windows and DeltaProduct matrices come out
// of a run and go into the next one; attention keys and values are copied into
// fixed cache buffers. The looped layers keep separate state for each loop.

import * as lrt from '@litertjs/core';

const D = 3072;
const COND = 3 * D + 256;
const SEAM = 5 * D;
const HEADS = 8;
const HEAD_DIM = 128;
const CONV = [1, 1, 3, 11264];
const STATE = [1, 8, 384, 64];
const READ_BYTES = 32 * 1024 * 1024;

const count = (shape) => shape.reduce((a, b) => a * b, 1);

export class Dory {
  /**
   * @param {object} o
   * @param {object} o.manifest  public/dory/manifest.json
   * @param {string} o.baseUrl   where the graphs and loops.bin are served
   * @param {(at:number, length:number)=>Promise<Uint8Array>} o.read  reads the packed weights
   * @param {GPUDevice} o.device
   * @param {string} [o.precision] 'fp32' or 'fp16'
   * @param {(done:number, total:number, text:string)=>void} [o.onProgress]
   */
  static async create({ manifest, baseUrl, read, device, precision = 'fp32', onProgress }) {
    const m = new Dory();
    Object.assign(m, { manifest, read, device, ctx: manifest.ctx, chunk: manifest.chunk });
    const total = manifest.blocks.reduce((n, b) => n + b.weights[1] + b.scales[1], 0);
    let done = 0;
    m.blocks = {};
    for (const block of manifest.blocks) {
      const text = block.name.replace('_', ' ');
      const tick = (n) => onProgress?.((done += n), total, text);
      const graph = new Uint8Array(await fetchBytes(new URL(block.graph, baseUrl)));
      const bytes = new Uint8Array(block.scalesAt + block.scales[1]);
      bytes.set(graph);
      bytes.set(await read(...block.scales), block.scalesAt);
      tick(block.scales[1]);
      const model = await lrt.loadModelAndWeights(bytes, weightStream(read, block.weights, tick), {
        accelerator: 'webgpu',
        gpuOptions: { precision },
      });
      if (!model.isFullyAccelerated) throw new Error(`The ${text} did not fit this browser's WebGPU.`);
      m.blocks[block.name] = { ...block, model };
    }
    m.loopTable = new Float32Array(new Float16Array(await fetchBytes(new URL('loops.bin', baseUrl))));
    const emb = manifest.tensors.find((t) => t.name === 'model.embed_tokens.weight');
    m.emb = emb;
    m.embScale = new Float32Array((await read(emb.scaleAt, emb.shape[0] * 4)).slice().buffer);
    m.setLoops(2);
    return m;
  }

  /** Pick how often the shared block runs per token (1 to 4). Clears the context. */
  setLoops(loops) {
    this.reset();
    for (const t of this.condTensors ?? []) t.delete();
    this.condTensors = [];
    const [, loop, out] = this.manifest.blocks;
    const nLoop = loop.layers[1] - loop.layers[0];
    const nOut = out.layers[1] - out.layers[0];
    const perLoop = SEAM + nLoop * COND;
    let at = 0;
    for (let k = 1; k < loops; k++) at += k * perLoop + nOut * COND;
    const take = (shape) => {
      const t = this.tensor(this.loopTable.subarray(at, at + count(shape)), shape);
      at += count(shape);
      this.condTensors.push(t);
      return t;
    };
    this.passes = [];
    for (let k = 0; k < loops; k++) this.passes.push({ seam: take([1, 1, 1, SEAM]), cond: take([1, 1, nLoop, COND]) });
    this.outCond = take([1, 1, nOut, COND]);
    this.loops = loops;
  }

  /** Forget the conversation. Cache buffers are kept: the mask hides old entries. */
  reset() {
    for (const s of this.state?.values() ?? []) if (!s.cache) s.tensor.delete();
    const caches = new Map([...(this.state ?? [])].filter(([, s]) => s.cache));
    this.state = caches;
    this.pos = 0;
  }

  dispose() {
    this.reset();
    for (const s of this.state.values()) {
      s.tensor.delete();
      s.buffer.destroy();
    }
    for (const t of this.condTensors) t.delete();
    for (const b of Object.values(this.blocks)) b.model.delete();
  }

  tensor(data, shape) {
    const buffer = this.device.createBuffer({
      size: data.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
    this.device.queue.writeBuffer(buffer, 0, data);
    return new lrt.Tensor(buffer, shape, 'float32', undefined, () => buffer.destroy());
  }

  /** State of one layer in one loop, zeros at the start of a conversation. */
  slot(kind, layer, loop) {
    const key = `${kind}${layer}.${loop}`;
    let s = this.state.get(key);
    if (!s) {
      const cache = kind === 'k' || kind === 'v';
      const shape = cache ? [1, HEADS, this.ctx, HEAD_DIM] : kind === 'c' ? CONV : STATE;
      const buffer = this.device.createBuffer({
        size: count(shape) * 4,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
      });
      const release = cache ? undefined : () => buffer.destroy();
      s = { cache, buffer, tensor: new lrt.Tensor(buffer, shape, 'float32', undefined, release) };
      this.state.set(key, s);
    }
    return s;
  }

  /** Run one graph, then put its new state where the next run will find it. */
  async runBlock(name, steps, inputs, loop = 0) {
    const { model, layers } = this.blocks[name];
    const slots = [];
    for (let i = layers[0]; i < layers[1]; i++) {
      const kinds = { linear_attention: 'cs', full_attention: 'kv', mlp: '' }[this.manifest.types[i]];
      for (const kind of kinds) slots.push([`${kind}${i}`, this.slot(kind, i, loop)]);
    }
    const all = { ...inputs };
    for (const [key, s] of slots) all[key] = s.tensor;
    const out = await model.signatures[`steps${steps}`].run(all);
    const enc = this.device.createCommandEncoder();
    const used = [];
    for (const [key, s] of slots) {
      if (s.cache) {
        const from = out[key].toGpuBuffer();
        const row = HEAD_DIM * 4;
        for (let h = 0; h < HEADS; h++) {
          enc.copyBufferToBuffer(from, h * steps * row, s.buffer, (h * this.ctx + this.pos) * row, steps * row);
        }
        used.push(out[key]);
      } else {
        used.push(s.tensor);
        s.tensor = out[key];
      }
    }
    this.device.queue.submit([enc.finish()]);
    for (const t of used) t.delete();
    return out;
  }

  async embed(ids) {
    const x = new Float32Array(ids.length * D);
    const rows = await Promise.all(ids.map((id) => this.read(this.emb.at + id * D, D)));
    rows.forEach((row, n) => {
      const q = new Int8Array(row.buffer, row.byteOffset, D);
      const scale = this.embScale[ids[n]];
      for (let i = 0; i < D; i++) x[n * D + i] = q[i] * scale;
    });
    return x;
  }

  /** What each new token may look at: everything before it, and itself. */
  mask(steps) {
    const width = this.ctx + steps;
    const m = new Float32Array(3 * steps * width).fill(-1e9);
    for (let r = 0; r < 3 * steps; r++) {
      const at = r * width;
      m.fill(0, at, at + this.pos);
      m.fill(0, at + this.ctx, at + this.ctx + (r % steps) + 1);
    }
    return this.tensor(m, [1, 1, 3 * steps, width]);
  }

  /** Feed exactly 1 or `chunk` tokens. Returns the logits after the last one. */
  async step(ids, wantLogits) {
    const steps = ids.length;
    if (this.pos + steps > this.ctx) throw new Error('The context is full.');
    const mask = this.mask(steps);
    const x = this.tensor(await this.embed(ids), [1, 1, steps, D]);
    const h = (await this.runBlock('input_block', steps, { x, mask })).x;
    let state = h;
    for (const [k, pass] of this.passes.entries()) {
      const out = await this.runBlock('loop_block', steps, { state, h, mask, ...pass }, k);
      if (state !== h) state.delete();
      state = out.state;
    }
    const { logits } = await this.runBlock('output_block', steps, { state, mask, cond: this.outCond });
    this.pos += steps;
    // Always wait for the GPU, so progress is real, Stop works between steps and
    // a long prompt doesn't pile up in the queue.
    const result = wantLogits ? await this.readBack(logits) : await this.device.queue.onSubmittedWorkDone();
    for (const t of [mask, x, h, state, logits]) t.delete();
    return result;
  }

  async readBack(tensor) {
    const cpu = await tensor.copyTo('wasm');
    const data = cpu.toTypedArray().slice();
    cpu.delete();
    return data;
  }

  /** Feed a prompt of any length: whole chunks first, then the rest one by one. */
  async prefill(ids, onProgress, stopped) {
    let logits = null;
    for (let at = 0; at < ids.length; ) {
      if (stopped?.()) return null;
      const n = ids.length - at >= this.chunk ? this.chunk : 1;
      logits = await this.step(ids.slice(at, at + n), at + n === ids.length);
      at += n;
      onProgress?.(at, ids.length);
    }
    return logits;
  }
}

async function fetchBytes(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Could not load ${url} (HTTP ${r.status})`);
  return r.arrayBuffer();
}

// LiteRT.js glues stream chunks together until a whole tensor is there, so big
// chunks keep that from becoming quadratic.
function weightStream(read, [start, length], tick) {
  let at = 0;
  return new ReadableStream(
    {
      async pull(ctl) {
        const n = Math.min(READ_BYTES, length - at);
        if (n <= 0) return ctl.close();
        ctl.enqueue(await read(start + at, n));
        at += n;
        tick(n);
      },
    },
    { highWaterMark: 1 },
  );
}
