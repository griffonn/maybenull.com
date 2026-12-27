import { EXAMPLES } from './examples.js';

const $ = (id) => document.getElementById(id);
const status = (text, kind = '') => {
  $('status').textContent = text;
  $('status').dataset.kind = kind;
};

let file; // { id, name, bytes }
let files = 0;
async function choose(name, blob) {
  file = { id: ++files, name, bytes: new Uint8Array(await blob.arrayBuffer()) };
  $('chosen').textContent = `${name}, ${Math.max(1, Math.round(file.bytes.length / 1024)).toLocaleString('en')} KB`;
}

async function useSample() {
  const response = await fetch('/liteparse/sample.pdf');
  if (!response.ok) throw new Error(`the sample didn't load (${response.status})`);
  await choose('sample.pdf', await response.blob());
  $('file').value = ''; // or the picker would go on showing the last file
}

let sandbox; // the Monty worker pool and the code that drives it
async function loadSandbox() {
  status('loading the sandbox (Monty)…', 'busy');
  const [{ Monty }, { runScript }] = await Promise.all([import('@pydantic/monty/wasm'), import('./sandbox.js')]);
  const pool = await Monty.create({ maxProcesses: 1 });
  return (code, parse) => runScript(pool, code, parse);
}

let parsed; // { id, document } of the last file read, so a second run doesn't parse it again
let parseMs = 0;

/** Reads the file in a worker of its own. A new one each time: a crash can't poison the next read. */
function parse({ id, bytes }) {
  if (parsed?.id === id) return parsed.document;
  status('LiteParse is reading the file…', 'busy');
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./parse-worker.js', import.meta.url), { type: 'module' });
    const fail = (message) => {
      worker.terminate();
      reject(new Error(message));
    };
    worker.onerror = (e) => fail(e.message || 'the parser stopped');
    worker.onmessage = ({ data }) => {
      if (data.error) return fail(data.error);
      worker.terminate();
      parsed = { id, document: data.document };
      parseMs = data.ms;
      status('running the script…', 'busy');
      resolve(data.document);
    };
    worker.postMessage(bytes);
  });
}

async function run() {
  $('run').disabled = true;
  try {
    if (!file) await useSample();
    const reading = file;
    sandbox ??= loadSandbox().catch((e) => {
      sandbox = undefined;
      throw e;
    });
    const runInSandbox = await sandbox;
    status('running the script…', 'busy');
    parseMs = 0;
    const { output, error } = await runInSandbox($('code').value, () => parse(reading));
    $('output').textContent = [output, error].filter(Boolean).join('\n') || '(nothing printed: use print() to see a value)';
    if (error) status('The script stopped with an error.', 'error');
    else status(parseMs ? `Done. LiteParse read the file in ${(parseMs / 1000).toFixed(2)} s.` : 'Done.', 'ok');
  } catch (e) {
    status(`It didn't work: ${e.message}`, 'error');
  }
  $('run').disabled = false;
}

$('run').addEventListener('click', run);
$('code').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !$('run').disabled) run();
});
$('example').addEventListener('change', () => {
  $('code').value = EXAMPLES[$('example').value].code;
});
$('code').value = EXAMPLES[$('example').value].code;

$('sample').addEventListener('click', () => useSample().catch((e) => status(e.message, 'error')));
$('file').addEventListener('change', () => $('file').files[0] && choose($('file').files[0].name, $('file').files[0]));
const drop = $('drop');
drop.addEventListener('dragover', (e) => {
  e.preventDefault();
  drop.classList.add('over');
});
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  const dropped = e.dataTransfer.files[0];
  if (dropped) choose(dropped.name, dropped);
});
$('run').disabled = false;
