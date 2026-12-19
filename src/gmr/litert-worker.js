// One LiteRT.js runtime per worker. Each worker has its own Wasm heap (capped
// at 2 GB by the runtime) and its own WebGPU device, which is what lets the
// 1.87 GB GMR model run at all: it is split into pieces small enough for one
// heap each, and every piece lives in its own worker.
//
// Messages in:  {id, op: 'init', wasmDir, accelerator}
//               {id, op: 'load', key, model}  model = {url}, {blob} or
//                                         {graphUrl, totalBytes, ranges, source}
//               {id, op: 'run', key, inputs}  inputs = {name: {data, shape}}
//               {id, op: 'unload', key}
//               {id, op: 'dispose'}       free all models and the GPU device
// Messages out: {id, result} or {id, error}; {op: 'progress', id, loaded, total}

import * as lrt from '@litertjs/core';

// The LiteRT.js loader calls importScripts(), which throws in module workers.
// Fall back to a synchronous fetch and a global-scope eval, which is what
// importScripts would have done.
const nativeImportScripts =
  typeof self.importScripts === 'function' ? self.importScripts.bind(self) : null;
self.importScripts = (...urls) => {
  for (const url of urls) {
    if (nativeImportScripts) {
      try {
        nativeImportScripts(url);
        continue;
      } catch (e) {
        if (!(e instanceof TypeError)) throw e;
      }
    }
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url, false);
    xhr.send();
    if (xhr.status !== 200) throw new Error(`Could not load ${url} (HTTP ${xhr.status})`);
    (0, eval)(`${xhr.responseText}\n//# sourceURL=${url}`);
  }
};

const models = new Map();
let device = null;
let scratch = null; // reused buffer for assembling pieces
let accelerator = 'webgpu';

async function init({ wasmDir, accelerator: accel }) {
  accelerator = accel;
  // Inside a worker the emscripten loader looks for the .wasm next to the
  // worker script, so point it at the real directory.
  self.Module = { locateFile: (file) => new URL(file, wasmDir).href };
  const jspi = await lrt.supportsFeature('jspi');
  await lrt.loadLiteRt(wasmDir, { jspi });
  if (accelerator === 'webgpu') {
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('No WebGPU adapter available in this browser.');
    device = await adapter.requestDevice({
      requiredLimits: {
        maxBufferSize: adapter.limits.maxBufferSize,
        maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
      },
    });
    device.lost.then((info) => {
      if (info.reason === 'destroyed') return;
      self.postMessage({ op: 'lost', message: info.message || 'GPU device lost' });
    });
    lrt.setWebGpuDevice(device);
  }
  return { jspi };
}

// Build a piece of the GMR model: its small graph file followed by the weight
// byte ranges it needs, copied out of the original model file.
async function assemble({ graphUrl, totalBytes, ranges, source }, id) {
  const graph = new Uint8Array(await (await fetch(graphUrl)).arrayBuffer());
  if (!scratch || scratch.byteLength < totalBytes) {
    scratch = null;
    scratch = new Uint8Array(totalBytes);
  }
  const bytes = scratch.subarray(0, totalBytes);
  bytes.set(graph, 0);
  const weightBytes = ranges.reduce((n, r) => n + r[2], 0);
  let done = 0;
  for (const [src, dst, len] of ranges) {
    bytes.set(new Uint8Array(await source.slice(src, src + len).arrayBuffer()), dst);
    done += len;
    self.postMessage({ op: 'progress', id, loaded: done, total: weightBytes });
  }
  return bytes;
}

async function load(key, spec, id) {
  unload(key);
  let bytes;
  if (spec.blob) bytes = new Uint8Array(await spec.blob.arrayBuffer());
  else if (spec.url) bytes = new Uint8Array(await (await fetch(spec.url)).arrayBuffer());
  else bytes = await assemble(spec, id);
  const options = { accelerator };
  if (accelerator === 'webgpu') options.gpuOptions = { precision: 'fp32' };
  const model = await lrt.loadAndCompile(bytes, options);
  models.set(key, model);
  const signatures = {};
  for (const [name, sig] of Object.entries(model.signatures)) {
    const details = (list) =>
      list.map((d) => ({ name: d.name, dtype: d.dtype, shape: Array.from(d.shape) }));
    signatures[name] = { inputs: details(sig.getInputDetails()), outputs: details(sig.getOutputDetails()) };
  }
  return { signatures, fullyAccelerated: model.isFullyAccelerated };
}

function unload(key) {
  models.get(key)?.delete();
  models.delete(key);
  return {};
}

async function run({ key, inputs }) {
  const model = models.get(key);
  if (!model) throw new Error(`No model loaded as ${key}`);
  const tensors = {};
  const results = {};
  try {
    for (const [name, { data, shape }] of Object.entries(inputs)) {
      tensors[name] = new lrt.Tensor(data, shape);
    }
    const outputs = await model.run(tensors);
    for (const [name, tensor] of Object.entries(outputs)) {
      const cpu = tensor.accelerator === 'wasm' ? tensor : await tensor.moveTo('wasm');
      results[name] = { data: cpu.toTypedArray().slice(), shape: Array.from(cpu.shape), dtype: cpu.dtype };
      cpu.delete();
    }
  } finally {
    for (const t of Object.values(tensors)) if (!t.deleted) t.delete();
  }
  return results;
}

function dispose() {
  for (const key of [...models.keys()]) unload(key);
  scratch = null;
  device?.destroy();
  device = null;
  return {};
}

self.onmessage = async ({ data: msg }) => {
  try {
    let result;
    if (msg.op === 'init') result = await init(msg);
    else if (msg.op === 'load') result = await load(msg.key, msg.model, msg.id);
    else if (msg.op === 'unload') result = unload(msg.key);
    else if (msg.op === 'run') result = await run(msg);
    else if (msg.op === 'dispose') result = dispose();
    else throw new Error(`Unknown op ${msg.op}`);
    const transfer = msg.op === 'run' ? Object.values(result).map((r) => r.data.buffer) : [];
    self.postMessage({ id: msg.id, result }, transfer);
  } catch (e) {
    self.postMessage({ id: msg.id, error: String((e && e.message) || e) });
  }
};
