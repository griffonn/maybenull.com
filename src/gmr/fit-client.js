// Main-thread handle for fit-worker.js.
//
//   const fitter = new FitWorker(fitterModel(gnm, landmarkVertices));
//   const result = await fitter.fit(photos, { anchor }, (done, total) => ...);
//
// photos, options and the result are as fitLandmarks in fitter.js takes and
// returns them (options without onProgress, which is the third argument here).

export class FitWorker {
  /** @param {import('./fitter.js').FitterModel} model */
  constructor(model) {
    this.worker = new Worker(new URL('./fit-worker.js', import.meta.url), { type: 'module' });
    this.pending = new Map();
    this.nextId = 1;
    this.worker.onmessage = ({ data }) => {
      const job = this.pending.get(data.id);
      if (!job) return;
      if (data.type === 'progress') job.onProgress?.(data.done, data.total);
      else {
        this.pending.delete(data.id);
        if (data.type === 'result') job.resolve(data.result);
        else job.reject(new Error(data.message));
      }
    };
    this.worker.onerror = (e) => {
      const err = new Error(e.message || 'The fitter stopped.');
      for (const job of this.pending.values()) job.reject(err);
      this.pending.clear();
    };
    this.worker.postMessage({ type: 'model', model });
  }

  /**
   * @param {import('./fitter.js').FitPhoto[]} photos
   * @param {object} [options]  as fitLandmarks, without onProgress
   * @param {(done: number, total: number) => void} [onProgress]
   * @returns {Promise<ReturnType<typeof import('./fitter.js').fitLandmarks>>}
   */
  fit(photos, options = {}, onProgress) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress });
      this.worker.postMessage({ type: 'fit', id, photos, options });
    });
  }

  terminate() {
    this.worker.terminate();
    for (const job of this.pending.values()) job.reject(new Error('The fitter was stopped.'));
    this.pending.clear();
  }
}
