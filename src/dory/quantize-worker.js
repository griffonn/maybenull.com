// Downloads one piece of NVIDIA's model file and quantizes it.
// In: {url, job}. Out: {progress: bytes}, then {data, scales} or {error}.

import { quant4, quant8, widen } from './quantize.js';

const TRIES = 6;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function download(url, { offset, length }) {
  for (let attempt = 1; ; attempt++) {
    let got = 0;
    try {
      const r = await fetch(url, { headers: { Range: `bytes=${offset}-${offset + length - 1}` } });
      if (r.status !== 206) {
        const err = new Error(`HTTP ${r.status}`);
        err.fatal = r.status < 500 && r.status !== 429 && r.status !== 408;
        err.wait = Number(r.headers.get('retry-after')) * 1000;
        throw err;
      }
      const bytes = new Uint8Array(length);
      const reader = r.body.getReader();
      for (let chunk; !(chunk = await reader.read()).done; ) {
        bytes.set(chunk.value, got);
        got += chunk.value.length;
        self.postMessage({ progress: chunk.value.length });
      }
      if (got !== length) throw new Error('the connection was cut');
      return bytes;
    } catch (e) {
      self.postMessage({ progress: -got });
      if (e.fatal || attempt === TRIES) throw new Error(`Could not download the model: ${e.message}. Try again to resume.`);
      await sleep(e.wait || 1000 * 2 ** attempt);
    }
  }
}

self.onmessage = async ({ data: { url, job } }) => {
  try {
    const x = widen(await download(url, job));
    const { data, scales } = job.bits === 4 ? quant4(x) : quant8(x, job.cols);
    self.postMessage({ data, scales }, [data.buffer, scales.buffer]);
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
