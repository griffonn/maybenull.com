// Main-thread handle for a few face-worker.js instances, fed from one queue.

export class FacePool {
  constructor(size) {
    this.workers = [];
    this.idle = [];
    this.queue = [];
    this.nextId = 1;
    for (let i = 0; i < size; i++) {
      const worker = new Worker(new URL('./face-worker.js', import.meta.url), { type: 'module' });
      const w = { worker, pending: new Map() };
      worker.onmessage = ({ data }) => {
        const p = w.pending.get(data.id);
        if (!p) return;
        w.pending.delete(data.id);
        if (data.error) p.reject(new Error(data.error));
        else p.resolve(data.result);
      };
      worker.onerror = (e) => {
        e.preventDefault?.();
        w.dead = true;
        const err = new Error(`face worker failed (${e.message || 'out of memory?'})`);
        for (const p of w.pending.values()) p.reject(err);
        w.pending.clear();
      };
      this.workers.push(w);
    }
  }

  call(w, msg, transfer = []) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      w.pending.set(id, { resolve, reject });
      w.worker.postMessage({ ...msg, id }, transfer);
    });
  }

  /** Each worker gets its own copy of the model bytes. */
  async init(detBlob, recBlob) {
    await Promise.all(
      this.workers.map(async (w) => {
        const det = await detBlob.arrayBuffer();
        const rec = await recBlob.arrayBuffer();
        await this.call(w, { op: 'init', det, rec }, [det, rec]);
        this.idle.push(w);
      }),
    );
  }

  /** @param {() => Promise<Blob>} getBlob  read lazily, when a worker is free */
  process(getBlob) {
    return new Promise((resolve, reject) => {
      this.queue.push({ getBlob, resolve, reject });
      this.pump();
    });
  }

  pump() {
    while (this.idle.length && this.queue.length) {
      const w = this.idle.pop();
      const job = this.queue.shift();
      (async () => {
        try {
          const blob = await job.getBlob();
          job.resolve(await this.call(w, { op: 'photo', blob }));
        } catch (e) {
          job.reject(e);
        } finally {
          if (!w.dead) this.idle.push(w);
          if (this.workers.every((x) => x.dead)) {
            for (const j of this.queue) j.reject(new Error('all face workers failed (out of memory?)'));
            this.queue = [];
          }
          this.pump();
        }
      })();
    }
  }

  /** Drop queued jobs (their promises reject) and stop the workers. */
  terminate() {
    for (const job of this.queue) job.reject(new Error('stopped'));
    this.queue = [];
    for (const w of this.workers) {
      for (const p of w.pending.values()) p.reject(new Error('stopped'));
      w.worker.terminate();
    }
    this.workers = [];
    this.idle = [];
  }
}
