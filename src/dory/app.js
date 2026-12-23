// The /dory/ page. The model lives in dory-worker.js; this only draws.

const $ = (id) => document.getElementById(id);
const ui = {
  gpu: $('gpu-status'),
  load: $('load'),
  loadNote: $('load-note'),
  bar: $('bar'),
  loadStatus: $('load-status'),
  loops: $('loops'),
  think: $('think'),
  fresh: $('new'),
  log: $('log'),
  form: $('form'),
  text: $('text'),
  send: $('send'),
  stop: $('stop'),
  speed: $('speed'),
  status: $('status'),
  storage: $('storage'),
  clear: $('clear'),
};

const gb = (n) => `${(n / 1e9).toFixed(1)} GB`;
// The output layer is one 201 MB buffer, so the GPU has to allow that.
const BIGGEST_BUFFER = 131072 * 1536;

const worker = new Worker(new URL('./dory-worker.js', import.meta.url), { type: 'module' });
let state = 'idle'; // idle, loading, ready, answering, broken
let reply = null; // the answer being written

function setStatus(el, text, kind = '') {
  el.textContent = text;
  el.dataset.kind = kind;
}

function setState(next) {
  state = next;
  const ready = state === 'ready';
  for (const el of [ui.loops, ui.think, ui.fresh, ui.text, ui.send]) el.disabled = !ready;
  ui.stop.hidden = state !== 'answering';
}

async function checkBrowser() {
  const missing = [
    !navigator.gpu && 'WebGPU',
    !('Suspending' in WebAssembly) && 'JSPI',
    !('Float16Array' in globalThis) && 'Float16Array',
    !navigator.storage?.getDirectory && 'private file storage',
  ].filter(Boolean);
  if (missing.length) return `This browser has no ${missing.join(', no ')}, which this page needs. Try current Chrome or Edge on a computer.`;
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) return 'This browser has WebGPU but found no GPU it can use.';
  if (Math.min(adapter.limits.maxStorageBufferBindingSize, adapter.limits.maxBufferSize) < BIGGEST_BUFFER) {
    return "This GPU doesn't allow buffers of 201 MB, which the model's output layer needs.";
  }
  const name = [adapter.info?.vendor, adapter.info?.architecture].filter(Boolean).join(' ');
  ui.gpu.textContent = `WebGPU is available${name ? ` (${name})` : ''}.`;
  return null;
}

function showStored({ done, total }) {
  const all = done === total;
  ui.load.textContent = all ? 'Load the model' : done ? 'Resume the download' : 'Download and load the model';
  ui.loadNote.textContent = all
    ? "The model is stored in this browser. Loading it takes about 3 GB of GPU memory."
    : `Downloads ${gb(total - done)} from Hugging Face, then keeps 2.5 GB in this browser's storage. Takes about 3 GB of GPU memory.`;
  ui.storage.textContent = done ? 'The model is stored in this browser.' : 'Nothing is stored in this browser yet.';
  ui.clear.hidden = !done;
}

function say(who, text) {
  const label = document.createElement('p');
  label.className = 'meta';
  label.textContent = who;
  const said = document.createElement('div');
  said.className = 'said';
  said.textContent = text;
  ui.log.append(label, said);
  return said;
}

function startReply(thinks) {
  const said = say('dory', '');
  let thought = null;
  if (thinks) {
    const box = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = 'thinking';
    thought = document.createElement('div');
    thought.className = 'said note';
    box.append(summary, thought);
    said.before(box);
  }
  return { said, thought };
}

const reasons = {
  done: '',
  stopped: 'Stopped. You can go on with the chat.',
  full: 'This chat is full (4,096 tokens). Start a new one to go on.',
};

const on = {
  status: showStored,
  progress({ stage, done, total, text }) {
    if (stage === 'read') {
      setStatus(ui.status, `Reading your message: ${done} of ${total} tokens`, 'busy');
      return;
    }
    ui.bar.hidden = false;
    ui.bar.value = done / total;
    const what = stage === 'download' ? 'Downloading and shrinking' : `Loading the ${text}`;
    setStatus(ui.loadStatus, `${what}: ${gb(done)} of ${gb(total)}`, 'busy');
  },
  ready() {
    ui.bar.hidden = true;
    ui.load.hidden = true;
    ui.loadNote.textContent = '';
    ui.storage.textContent = 'The model is stored in this browser. To delete it, reload the page first.';
    ui.clear.hidden = true;
    setStatus(ui.loadStatus, 'The model is ready.');
    setState('ready');
    ui.text.focus();
  },
  token({ thought, answer, count, seconds, used }) {
    if (reply.thought) reply.thought.textContent = thought.trim();
    reply.said.textContent = answer.trim();
    // The first token comes from reading the prompt, so it isn't timed.
    const speed = count > 1 ? `${((count - 1) / seconds).toFixed(1)} tokens/s, ` : '';
    ui.speed.textContent = `${speed}${used} of 4096 used`;
    setStatus(ui.status, answer ? 'Writing' : 'Thinking', 'busy');
  },
  answered({ reason }) {
    setStatus(ui.status, reasons[reason]);
    setState('ready');
    ui.text.focus();
  },
  cleared() {
    setStatus(ui.loadStatus, 'Deleted the stored model.');
    worker.postMessage({ op: 'status' });
  },
  error({ message, lost }) {
    const loading = state === 'loading' || state === 'idle';
    ui.bar.hidden = true;
    setStatus(loading ? ui.loadStatus : ui.status, message, 'error');
    // After a GPU error the model's state can't be trusted any more.
    setState(lost || !loading ? 'broken' : 'idle');
    if (state === 'idle') {
      ui.load.disabled = false;
      worker.postMessage({ op: 'status' });
    } else if (!lost) {
      ui.fresh.disabled = false;
    }
  },
};

worker.onmessage = ({ data }) => on[data.op](data);
worker.onerror = (e) => on.error({ message: `Something broke: ${e.message || 'out of memory?'} Reload the page to try again.`, lost: true });

ui.load.addEventListener('click', () => {
  ui.load.disabled = true;
  setState('loading');
  setStatus(ui.loadStatus, 'Starting', 'busy');
  navigator.storage.persist?.();
  worker.postMessage({
    op: 'load',
    wasmDir: new URL('/litert/', location.href).href,
    baseUrl: new URL('/dory/', location.href).href,
  });
});

ui.form.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = ui.text.value.trim();
  if (state !== 'ready' || !text) return;
  say('you', text);
  reply = startReply(ui.think.checked);
  ui.text.value = '';
  setState('answering');
  setStatus(ui.status, 'Reading your message', 'busy');
  worker.postMessage({ op: 'ask', text, think: ui.think.checked });
});

ui.text.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    ui.form.requestSubmit();
  }
});

ui.stop.addEventListener('click', () => worker.postMessage({ op: 'stop' }));

function newChat() {
  ui.log.replaceChildren();
  ui.speed.textContent = '';
  setStatus(ui.status, '');
  worker.postMessage({ op: 'new', loops: Number(ui.loops.value) });
  setState('ready');
}
ui.fresh.addEventListener('click', newChat);
ui.loops.addEventListener('change', newChat);

ui.clear.addEventListener('click', () => {
  if (state === 'idle') worker.postMessage({ op: 'clear' });
});

const problem = await checkBrowser();
if (problem) {
  setStatus(ui.gpu, problem, 'warn');
} else {
  ui.load.disabled = false;
  worker.postMessage({ op: 'status' });
}
