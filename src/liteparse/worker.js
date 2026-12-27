// Loads Pyodide, the Monty wheel and LiteParse, and runs one script at a time.
// All of it is off the main thread, so a long parse doesn't freeze the page.
import init, { LiteParse } from '@llamaindex/liteparse-wasm';
import liteparseWasm from '@llamaindex/liteparse-wasm/liteparse_wasm_bg.wasm?url';
import hostSource from './host.py?raw';
import { toDocument } from './document.js';

const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.29.3/full/';
const WHEEL = '/liteparse/pydantic_monty-0.0.18-cp313-cp313-pyemscripten_2025_0_wasm32.whl';

const say = (status) => postMessage({ type: 'status', status });

let host;
async function load() {
  say('loading Python (Pyodide)…');
  const { loadPyodide } = await import(/* @vite-ignore */ `${PYODIDE}pyodide.mjs`);
  const pyodide = await loadPyodide({ indexURL: PYODIDE });
  say('loading the sandbox (Monty)…');
  await pyodide.loadPackage(['typing-extensions', new URL(WHEEL, self.location.origin).href], {
    messageCallback: () => {},
  });
  pyodide.FS.writeFile('host.py', hostSource);
  say('loading the parser (LiteParse)…');
  await init({ module_or_path: liteparseWasm });
  host = pyodide.pyimport('host');
}

let loading;
let parsed; // { id, document } of the last file read, so a second run doesn't parse it again

onmessage = async ({ data: { id, code, bytes } }) => {
  try {
    loading ??= load().catch((e) => {
      loading = undefined;
      throw e;
    });
    await loading;
    let parseMs = 0;
    const parse = async () => {
      if (parsed?.id !== id) {
        say('LiteParse is reading the file…');
        const start = performance.now();
        const parser = new LiteParse({ ocrEnabled: false, quiet: true });
        try {
          parsed = { id, document: toDocument(await parser.parse(bytes)) };
        } finally {
          parser.free();
        }
        parseMs = performance.now() - start;
        say('running the script…');
      }
      return parsed.document;
    };
    say('running the script…');
    const answer = await host.run(code, parse);
    const { output, result, error } = answer.toJs({ dict_converter: Object.fromEntries });
    answer.destroy();
    postMessage({ type: 'done', output, result, error, parseMs });
  } catch (e) {
    postMessage({ type: 'failed', message: String(e?.message ?? e) });
  }
};
