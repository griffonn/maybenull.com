// The whole chain in Node: Pyodide → Monty (the wheel in public/) → host.py → LiteParse.
// Needs Pyodide, which the site itself loads from a CDN: npm i --no-save pyodide@0.29.3
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { loadPyodide } from 'pyodide';
import init, { LiteParse } from '@llamaindex/liteparse-wasm';
import { toDocument } from '../../src/liteparse/document.js';
import { EXAMPLES } from '../../src/liteparse/examples.js';

await init({ module_or_path: readFileSync('node_modules/@llamaindex/liteparse-wasm/pkg/liteparse_wasm_bg.wasm') });
const pdf = new Uint8Array(readFileSync('public/liteparse/sample.pdf'));
const parse = async () => toDocument(await new LiteParse({ ocrEnabled: false }).parse(pdf));

const pyodide = await loadPyodide();
const wheel = readdirSync('public/liteparse').find((f) => f.endsWith('.whl'));
await pyodide.loadPackage('typing-extensions');
pyodide.unpackArchive(new Uint8Array(readFileSync(`public/liteparse/${wheel}`)), 'wheel');
pyodide.FS.writeFile('host.py', readFileSync('src/liteparse/host.py', 'utf8'));
const host = pyodide.pyimport('host');
const run = async (code) => (await host.run(code, parse)).toJs({ dict_converter: Object.fromEntries });

let r = await run('doc = liteparse()\nprint(doc["pages"][0]["text"])\nlen(doc["pages"])');
console.log(r);
assert.equal(r.error, undefined);
assert.equal(r.result, '2');
assert.match(r.output, /Lantern oil/);

for (const [code, error] of [
  ['open("/etc/passwd").read()', /Error/],
  ['import os\nos.getenv("HOME")', /Error/],
  ['import js', /ModuleNotFoundError/],
  ['fetch("https://example.com")', /NameError/],
  ['liteparse(1)', /TypeError/],
  ['while True:\n    pass', /TimeoutError/],
  ['x = "a" * 10**9', /MemoryError/],
  ['def f(n):\n    return f(n + 1)\nf(0)', /RecursionError/],
  ['def (', /SyntaxError/],
]) {
  r = await run(code);
  console.log(JSON.stringify(code), '→', r.error?.trim().split('\n').at(-1));
  assert.match(r.error ?? '', error, code);
}
for (const { name, code } of EXAMPLES) {
  r = await run(code);
  console.log(`--- ${name}\n${r.output}${r.result ?? ''}`);
  assert.equal(r.error, undefined, name);
}
console.log('ok');
