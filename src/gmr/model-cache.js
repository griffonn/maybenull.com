// Download model files once and keep them in the browser's origin-private
// file system (OPFS). Large files are stored as 128 MB segments fetched with
// HTTP Range requests, so an interrupted download resumes where it stopped.

const SEGMENT_BYTES = 128 * 1024 * 1024;
const DIR = 'model-cache';

async function cacheDir(create = true) {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(DIR, { create });
}

async function existingSize(dir, name) {
  try {
    return (await (await dir.getFileHandle(name)).getFile()).size;
  } catch {
    return -1;
  }
}

/**
 * Returns the file as a Blob backed by OPFS, downloading what's missing.
 * @param {object} o
 * @param {string} o.key     cache directory name, unique per file version
 * @param {string} o.url
 * @param {number} o.bytes   expected size
 * @param {(loaded:number,total:number)=>void} [o.onProgress]
 * @param {AbortSignal} [o.signal]
 */
export async function cachedFile({ key, url, bytes, onProgress, signal, concurrency = 3 }) {
  if (!navigator.storage?.getDirectory || !self.FileSystemFileHandle?.prototype.createWritable) {
    // No writable OPFS: download into memory, nothing is kept.
    return downloadToBlob(url, bytes, onProgress, signal);
  }
  const dir = await (await cacheDir()).getDirectoryHandle(key, { create: true });
  const count = Math.ceil(bytes / SEGMENT_BYTES);
  const segSize = (i) => Math.min(SEGMENT_BYTES, bytes - i * SEGMENT_BYTES);
  const name = (i) => String(i).padStart(3, '0');

  const loaded = new Array(count).fill(0);
  const todo = [];
  for (let i = 0; i < count; i++) {
    if ((await existingSize(dir, name(i))) === segSize(i)) loaded[i] = segSize(i);
    else todo.push(i);
  }
  const report = () => onProgress?.(loaded.reduce((a, b) => a + b, 0), bytes);
  report();

  if (todo.length) {
    const est = await navigator.storage.estimate?.();
    const need = todo.reduce((n, i) => n + segSize(i), 0);
    if (est && est.quota - est.usage < need) {
      throw new Error(
        `Not enough browser storage: need ${gb(need)}, have ${gb(est.quota - est.usage)} free. ` +
          'Free some disk space, or leave private/incognito mode.',
      );
    }
    navigator.storage.persist?.();
    const fetchSegment = async (i) => {
      const start = i * SEGMENT_BYTES;
      const end = start + segSize(i) - 1;
      const resp = await fetch(url, { headers: { Range: `bytes=${start}-${end}` }, signal });
      if (resp.status !== 206) throw new Error(`Download failed: HTTP ${resp.status} for ${url}`);
      const handle = await dir.getFileHandle(name(i), { create: true });
      const writable = await handle.createWritable();
      loaded[i] = 0;
      const counter = new TransformStream({
        transform(chunk, ctl) {
          loaded[i] += chunk.byteLength;
          report();
          ctl.enqueue(chunk);
        },
      });
      try {
        await resp.body.pipeThrough(counter).pipeTo(writable, { signal });
      } catch (e) {
        loaded[i] = 0;
        report();
        throw e;
      }
      if ((await existingSize(dir, name(i))) !== segSize(i)) {
        loaded[i] = 0;
        throw new Error(`Download of ${url} was cut short. Try again to resume.`);
      }
    };
    let next = 0;
    const workers = Array.from({ length: Math.min(concurrency, todo.length) }, async () => {
      while (next < todo.length) await fetchSegment(todo[next++]);
    });
    await Promise.all(workers);
  }

  const files = [];
  for (let i = 0; i < count; i++) files.push(await (await dir.getFileHandle(name(i))).getFile());
  return new Blob(files);
}

async function downloadToBlob(url, bytes, onProgress, signal) {
  const resp = await fetch(url, { signal });
  if (!resp.ok) throw new Error(`Download failed: HTTP ${resp.status} for ${url}`);
  let loaded = 0;
  const counter = new TransformStream({
    transform(chunk, ctl) {
      loaded += chunk.byteLength;
      onProgress?.(loaded, bytes);
      ctl.enqueue(chunk);
    },
  });
  return new Response(resp.body.pipeThrough(counter)).blob();
}

/** Which of the given keys are fully cached. */
export async function cachedKeys(entries) {
  const out = new Set();
  if (!navigator.storage?.getDirectory) return out;
  let root;
  try {
    root = await cacheDir(false);
  } catch {
    return out;
  }
  for (const { key, bytes } of entries) {
    try {
      const dir = await root.getDirectoryHandle(key);
      let total = 0;
      for await (const handle of dir.values()) {
        if (handle.kind === 'file' && /^\d{3}$/.test(handle.name)) total += (await handle.getFile()).size;
      }
      if (total === bytes) out.add(key);
    } catch {
      // not cached
    }
  }
  return out;
}

export async function clearCache() {
  const root = await navigator.storage.getDirectory();
  await root.removeEntry(DIR, { recursive: true }).catch(() => {});
}

export const gb = (n) => `${(n / 1e9).toFixed(2)} GB`;

/** Delete just these cached files, leaving the rest of the cache. */
export async function clearKeys(keys) {
  let root;
  try {
    root = await cacheDir(false);
  } catch {
    return;
  }
  for (const key of keys) await root.removeEntry(key, { recursive: true }).catch(() => {});
}
