import { EXAMPLES } from './examples.js';

const $ = (id) => document.getElementById(id);
const status = (text, kind = '') => {
  $('status').textContent = text;
  $('status').dataset.kind = kind;
};

let file; // { id, name, bytes }
let files = 0;
let worker;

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

function start() {
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.type === 'status') return status(data.status, 'busy');
    $('run').disabled = false;
    if (data.type === 'failed') return stop(data.message);
    const { output, result, error, parseMs } = data;
    $('output').textContent = [output, result && `→ ${result}`, error].filter(Boolean).join('\n') || '(no output)';
    if (error) status('The script stopped with an error.', 'error');
    else status(parseMs ? `Done. LiteParse read the file in ${(parseMs / 1000).toFixed(2)} s.` : 'Done.', 'ok');
  };
  worker.onerror = (e) => stop(e.message || 'the worker stopped');
}

/** A crash leaves the worker's memory in an unknown state, so the next run gets a new one. */
function stop(message) {
  worker.terminate();
  worker = undefined;
  $('run').disabled = false;
  status(`It didn't work: ${message}`, 'error');
}

async function run() {
  $('run').disabled = true;
  try {
    if (!file) await useSample();
    if (!worker) start();
    status('starting…', 'busy');
    worker.postMessage({ id: file.id, code: $('code').value, bytes: file.bytes });
  } catch (e) {
    $('run').disabled = false;
    status(`It didn't work: ${e.message}`, 'error');
  }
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
