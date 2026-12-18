// Main-thread handle for one litert-worker.js.

export class LiteRtWorker {
  constructor(label = 'model') {
    this.label = label;
    this.worker = new Worker(new URL('./litert-worker.js', import.meta.url), { type: 'module' });
    this.pending = new Map();
    this.nextId = 1;
    this.lost = null;
    this.worker.onmessage = ({ data }) => {
      if (data.op === 'progress') {
        this.pending.get(data.id)?.onProgress?.(data.loaded, data.total);
        return;
      }
      if (data.op === 'lost') {
        this.lost = data.message;
        this.failAll(new Error(`${this.label}: ${data.message}`));
        return;
      }
      const p = this.pending.get(data.id);
      if (!p) return;
      this.pending.delete(data.id);
      if (data.error) p.reject(new Error(`${this.label}: ${data.error}`));
      else p.resolve(data.result);
    };
    this.worker.onerror = (e) => {
      e.preventDefault?.();
      this.failAll(new Error(`${this.label}: worker failed (${e.message || 'out of memory?'})`));
    };
  }

  failAll(err) {
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
  }

  call(msg, transfer = [], onProgress) {
    if (this.lost) return Promise.reject(new Error(`${this.label}: ${this.lost}`));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress });
      this.worker.postMessage({ ...msg, id }, transfer);
    });
  }

  init(wasmDir, accelerator) {
    return this.call({ op: 'init', wasmDir, accelerator });
  }

  load(model, onProgress, key = 'model') {
    return this.call({ op: 'load', key, model }, [], onProgress);
  }

  /** inputs: {name: {data: TypedArray, shape: number[]}} */
  run(inputs, key = 'model') {
    return this.call({ op: 'run', key, inputs });
  }

  unload(key = 'model') {
    return this.call({ op: 'unload', key });
  }

  /** Free the model and GPU memory, then stop the worker. */
  async close() {
    try {
      await this.call({ op: 'dispose' });
    } catch {
      // stopping anyway
    }
    this.terminate();
  }

  terminate() {
    this.failAll(new Error(`${this.label}: stopped`));
    this.worker.terminate();
  }
}
