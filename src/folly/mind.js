// The page's end of the computer player. The network is only downloaded once a computer
// sits down. Until it is ready, or if this browser can't run it, the rules of thumb play.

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

export async function wakeMind() {
  if (mind.state !== 'off') return;
  become('loading');
  try {
    worker = new Worker(new URL('./mind-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const w = waiting.get(data.id);
      if (!w) return;
      waiting.delete(data.id);
      clearTimeout(w.timer);
      if (data.error) w.reject(new Error(data.error));
      else w.resolve(data.result);
    };
    worker.onerror = () => { for (const w of waiting.values()) w.reject(new Error('The network stopped.')); };
    await ask({ op: 'load', wasmDir: new URL('/litert/', location.href).href, model: new URL('/folly/mind.tflite', location.href).href }, 120_000);
    become('ready');
  } catch (e) {
    console.warn('Folly Hill plays by rules of thumb:', e.message);
    become('failed');
  }
}

/** The computer's next action. `view` is what its seat can see. */
export async function computerMove(view, seat) {
  if (mind.state === 'ready') {
    try { return await ask({ op: 'move', view, seat }, 8000); } catch (e) {
      console.warn('Folly Hill plays by rules of thumb:', e.message);
      become('failed');
    }
  }
  return botMove(view, seat);
}
