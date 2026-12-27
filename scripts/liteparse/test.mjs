// The page's chain in Node: the Monty sandbox (the same WebAssembly the browser gets),
// src/liteparse/sandbox.js and LiteParse.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import init, { LiteParse } from '@llamaindex/liteparse-wasm';
import { Monty } from '@pydantic/monty/wasm';
import { toDocument } from '../../src/liteparse/document.js';
import { EXAMPLES } from '../../src/liteparse/examples.js';
import { runScript } from '../../src/liteparse/sandbox.js';

await init({ module_or_path: readFileSync('node_modules/@llamaindex/liteparse-wasm/pkg/liteparse_wasm_bg.wasm') });
const parsePdf = async (bytes) => toDocument(await new LiteParse({ ocrEnabled: false, quiet: true }).parse(bytes));
const parse = () => parsePdf(new Uint8Array(readFileSync('public/liteparse/sample.pdf')));

const pool = await Monty.create({ maxProcesses: 1 });
const run = (code, p = parse) => runScript(pool, code, p);

let r = await run('doc = liteparse()\nprint(doc["pages"][0]["text"])\nprint(len(doc["pages"]))');
console.log(r);
assert.equal(r.error, undefined);
assert.match(r.output, /Lantern oil/);
assert.match(r.output, /Lantern oil/);

for (const [code, error] of [
  ['open("/etc/passwd").read()', /Error/],
  ['import os\nos.getenv("HOME")', /Error/],
  ['import js', /ModuleNotFoundError/],
  ['nothing_here', /NameError/],
  ['await liteparse()', /TypeError/],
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
  console.log(`--- ${name}\n${r.output}`);
  assert.equal(r.error, undefined, name);
}
r = await run('liteparse()', () => parsePdf(new TextEncoder().encode('not a pdf')));
assert.match(r.error, /liteparse failed/);

// The time limit is for the script, not for LiteParse.
r = await run('print(liteparse()["total_pages"])', () => new Promise((done) => setTimeout(done, 7000)).then(parse));
assert.equal(r.error, undefined);
assert.equal(r.output, '2\n');

// A run after a killed one still works.
await run('while True:\n    pass');
assert.equal((await run('print(1)')).output, '1\n');

await pool.close();
console.log('ok');
