// Everything heavy for /dory/, off the main thread.
//
// In:  {op: 'status'} | {op: 'load', wasmDir, baseUrl} | {op: 'ask', text, think}
//      {op: 'new', loops} | {op: 'stop'} | {op: 'clear'}
// Out: {op: 'status', done, total} | {op: 'progress', stage, done, total, text}
//      {op: 'ready'} | {op: 'token', thought, answer, count, seconds, used}
//      {op: 'answered', reason} | {op: 'cleared'} | {op: 'error', message, lost}

import * as lrt from '@litertjs/core';
import { Tokenizer } from '@huggingface/tokenizers';
import '../gmr/import-scripts.js';
import { END, plain, sample, turn } from './chat.js';
import { Dory } from './engine.js';
import { Store } from './store.js';

const THINK_END = 13;
const post = (msg) => self.postMessage(msg);

let manifest, store, model, tokenizer;
let stopped = false;
let busy = false;
let openThought = false;

// The tokenizer throws on an empty list.
const decode = (ids) => (ids.length ? tokenizer.decode(ids, { skip_special_tokens: true }) : '');
const getManifest = async () => (manifest ??= await (await fetch('/dory/manifest.json')).json());
const source = () => `https://huggingface.co/${manifest.repo}/resolve/${manifest.revision}`;

async function getDevice() {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('No WebGPU adapter available in this browser.');
  const requiredLimits = {};
  for (const name of [
    'maxBufferSize',
    'maxStorageBufferBindingSize',
    'maxStorageBuffersPerShaderStage',
    'maxComputeInvocationsPerWorkgroup',
    'maxComputeWorkgroupStorageSize',
    'maxComputeWorkgroupSizeX',
    'maxComputeWorkgroupSizeY',
    'maxComputeWorkgroupSizeZ',
  ]) {
    requiredLimits[name] = adapter.limits[name];
  }
  const requiredFeatures = ['shader-f16', 'subgroups'].filter((f) => adapter.features.has(f));
  const device = await adapter.requestDevice({ requiredLimits, requiredFeatures });
  device.lost.then((info) => {
    if (info.reason !== 'destroyed') {
      post({ op: 'error', lost: true, message: 'The GPU gave up, probably because it ran out of memory. Close other tabs and apps, then reload this page.' });
    }
  });
  return device;
}

async function load({ wasmDir, baseUrl }) {
  await getManifest();
  // Ask for the GPU first: no point in downloading 8 GB for one that can't run it.
  const device = await getDevice();
  store ??= await Store.open(manifest);
  await store.fill(source(), (done, total) => post({ op: 'progress', stage: 'download', done, total }));
  if (!tokenizer) {
    const [json, config] = await Promise.all(
      ['tokenizer.json', 'tokenizer_config.json'].map(async (name) => {
        const r = await fetch(`${source()}/${name}`);
        if (!r.ok) throw new Error(`Could not download the tokenizer (HTTP ${r.status}). Try again.`);
        return r.json();
      }),
    );
    tokenizer = new Tokenizer(json, config);
  }
  self.Module = { locateFile: (file) => new URL(file, wasmDir).href };
  await lrt.loadLiteRt(wasmDir, { jspi: true });
  lrt.setWebGpuDevice(device);
  model = await Dory.create({
    manifest,
    baseUrl,
    device,
    read: async (at, length) => store.read(at, length),
    onProgress: (done, total, text) => post({ op: 'progress', stage: 'load', done, total, text }),
  });
  post({ op: 'ready' });
}

async function ask({ text, think }) {
  stopped = false;
  const first = model.pos === 0;
  const ids = tokenizer.encode(turn(plain(text), { first, think, openThought }), { add_special_tokens: false }).ids;
  if (model.pos + ids.length >= model.ctx) return post({ op: 'answered', reason: 'full' });
  let logits = await model.prefill(ids, (done, total) => post({ op: 'progress', stage: 'read', done, total }), () => stopped);
  openThought = think;
  const thought = [];
  const answer = [];
  let reason = 'stopped';
  const start = performance.now();
  while (logits && !stopped) {
    const id = sample(logits);
    if (END.includes(id)) {
      reason = 'done';
      break;
    }
    if (openThought && id === THINK_END) openThought = false;
    else (openThought ? thought : answer).push(id);
    const count = thought.length + answer.length;
    post({
      op: 'token',
      thought: decode(thought),
      answer: decode(answer),
      count,
      seconds: (performance.now() - start) / 1000,
      used: model.pos + 1,
    });
    if (model.pos >= model.ctx) {
      reason = 'full';
      break;
    }
    logits = await model.step([id], true);
  }
  post({ op: 'answered', reason });
}

const ops = {
  async status() {
    post({ op: 'status', ...(await Store.status(await getManifest())) });
  },
  load,
  ask,
  async new({ loops }) {
    openThought = false;
    model.setLoops(loops);
  },
  async clear() {
    if (model) throw new Error('The model is in use. Reload the page, then delete it.');
    store?.close();
    store = null;
    await Store.clear();
    post({ op: 'cleared' });
  },
};

self.onmessage = async ({ data: msg }) => {
  if (msg.op === 'stop') {
    stopped = true;
    return;
  }
  if (busy) return;
  busy = true;
  try {
    await ops[msg.op](msg);
  } catch (e) {
    post({ op: 'error', message: String(e?.message || e) });
  } finally {
    busy = false;
  }
};
