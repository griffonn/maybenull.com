// The page's end of the computer player. The network is only downloaded once a computer
// sits down. If this browser can't run it, the rules of thumb play.

import { botMove } from './bot.js';

let worker = null;
let next = 0;
const waiting = new Map();
/** 'off', 'loading', 'ready' or 'failed' */
export const mind = { state: 'off', onChange: () => {} };
const become = (state) => { mind.state = state; mind.onChange(); };

function ask(message, limit) {
  return new Promise((resolve, reject) => {
    const id = ++next;
    const timer = setTimeout(() => { waiting.delete(id); reject(new Error('The network took too long.')); }, limit);
    waiting.set(id, { resolve, reject, timer });
    worker.postMessage({ ...message, id });
  });
}

const FILES = { random: 'mind', classic: 'mind-classic' };
const loading = {};
/** Each mode has its own network. */
export function wakeMind(mode = 'random') { return (loading[mode] ??= load(mode)); }
async function load(mode) {
  if (mind.state === 'failed') return;
  become('loading');
  try {
    worker ??= startWorker();
    await ask({ op: 'load', mode, wasmDir: new URL('/litert/', location.href).href, model: new URL(`/airtight/${FILES[mode]}.tflite`, location.href).href }, 120_000);
    become('ready');
  } catch (e) {
    console.warn('Airtight plays by rules of thumb:', e.message);
    become('failed');
  }
}
function startWorker() {
  const worker = new Worker(new URL('./mind-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    const w = waiting.get(data.id);
    if (!w) return;
    waiting.delete(data.id);
    clearTimeout(w.timer);
    if (data.error) w.reject(new Error(data.error));
    else w.resolve(data.result);
  };
  worker.onerror = () => { for (const w of waiting.values()) w.reject(new Error('The network stopped.')); };
  return worker;
}

/** The computer's next action, and whether the network chose it. `view` is what its seat can see. */
export async function computerMove(view, seat, sees = 1) {
  await wakeMind(view.mode);
  if (mind.state === 'ready') {
    try { return { action: await ask({ op: 'move', view, seat, sees }, 8000), network: true }; } catch (e) {
      console.warn('Airtight plays by rules of thumb:', e.message);
      become('failed');
    }
  }
  return { action: botMove(view, seat), network: false };
}
