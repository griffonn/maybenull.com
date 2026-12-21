// Runs the landmark fitter off the main thread; see fit-client.js.

import { fitLandmarks } from './fitter.js';

let model = null;

self.onmessage = ({ data }) => {
  if (data.type === 'model') {
    model = data.model;
    return;
  }
  if (data.type !== 'fit') return;
  const { id, photos, options } = data;
  try {
    if (!model) throw new Error('The fitter has no head model yet.');
    const result = fitLandmarks(model, photos, {
      ...options,
      onProgress: (done, total) => self.postMessage({ type: 'progress', id, done, total }),
    });
    self.postMessage({ type: 'result', id, result });
  } catch (e) {
    self.postMessage({ type: 'error', id, message: String(e?.message || e) });
  }
};
