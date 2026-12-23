// The packed weights: one file in this browser's private storage (OPFS), made
// from NVIDIA's original by quantize-worker.js. A second small file has a byte
// per finished job, so an interrupted download goes on where it stopped.
// Sync access handles only exist in workers, so this runs in dory-worker.js.

import { jobs } from './quantize.js';

const DIR = 'dory';
const WORKERS = 4;

export class Store {
  /** What is already there: bytes of the original that are done, out of all. */
  static async status(manifest) {
    const list = jobs(manifest);
    const total = list.reduce((n, j) => n + j.length, 0);
    try {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(DIR);
      const file = await (await dir.getFileHandle(`${manifest.key}.done`)).getFile();
      const done = new Uint8Array(await file.arrayBuffer());
      return { total, done: list.reduce((n, j, i) => n + (done[i] ? j.length : 0), 0) };
    } catch {
      return { total, done: 0 };
    }
  }

  static async clear() {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry(DIR, { recursive: true }).catch((e) => {
      if (e.name !== 'NotFoundError') throw e;
    });
  }

  static async open(manifest) {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(DIR, { create: true });
    // Files of an older version of this page can't be used any more.
    for await (const name of dir.keys()) if (!name.startsWith(manifest.key)) await dir.removeEntry(name);
    const store = new Store();
    store.manifest = manifest;
    const open = async (ext) => (await dir.getFileHandle(`${manifest.key}.${ext}`, { create: true })).createSyncAccessHandle();
    try {
      store.pack = await open('pack');
      store.marks = await open('done');
    } catch (e) {
      store.close();
      if (e.name === 'NoModificationAllowedError') throw new Error('The model is open in another tab. Close that one first.');
      throw e;
    }
    return store;
  }

  read(at, length) {
    const bytes = new Uint8Array(length);
    if (this.pack.read(bytes, { at }) !== length) throw new Error('The stored model is damaged. Delete it below and download it again.');
    return bytes;
  }

  close() {
    this.pack?.close();
    this.marks?.close();
  }

  /** Download and quantize whatever is missing. */
  async fill(baseUrl, onProgress) {
    const { manifest, pack, marks } = this;
    const list = jobs(manifest);
    const done = new Uint8Array(list.length);
    marks.read(done, { at: 0 });
    const todo = list.map((job, i) => ({ job, i })).filter(({ i }) => !done[i]);
    const total = list.reduce((n, j) => n + j.length, 0);
    let loaded = total - todo.reduce((n, { job }) => n + job.length, 0);
    onProgress(loaded, total);
    if (!todo.length) return;

    if (pack.getSize() < manifest.packedBytes) {
      const { quota, usage } = await navigator.storage.estimate();
      const need = manifest.packedBytes - pack.getSize();
      if (quota - usage < need) {
        throw new Error(`Not enough browser storage: this needs ${(need / 1e9).toFixed(1)} GB and has ${((quota - usage) / 1e9).toFixed(1)} GB. Free some disk space, or leave private mode.`);
      }
      pack.truncate(manifest.packedBytes);
    }

    const workers = [];
    const runOne = (worker, { job, i }) =>
      new Promise((resolve, reject) => {
        worker.onerror = (e) => reject(new Error(`Quantizing failed: ${e.message || 'out of memory?'}`));
        worker.onmessage = ({ data: msg }) => {
          if (msg.progress !== undefined) return onProgress((loaded += msg.progress), total);
          if (msg.error) return reject(new Error(msg.error));
          try {
            pack.write(msg.data, { at: job.at });
            if (job.scaleAt !== null) pack.write(msg.scales, { at: job.scaleAt });
            pack.flush();
            marks.write(new Uint8Array([1]), { at: i });
            marks.flush();
            resolve();
          } catch (e) {
            reject(e);
          }
        };
        worker.postMessage({ url: `${baseUrl}/${manifest.files[job.file].name}`, job });
      });
    let next = 0;
    try {
      await Promise.all(
        Array.from({ length: Math.min(WORKERS, todo.length) }, async () => {
          const worker = new Worker(new URL('./quantize-worker.js', import.meta.url), { type: 'module' });
          workers.push(worker);
          while (next < todo.length) await runOne(worker, todo[next++]);
        }),
      );
    } finally {
      for (const w of workers) w.terminate();
    }
  }
}
