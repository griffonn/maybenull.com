// LiteParse, off the main thread so a long document doesn't freeze the page.
import init, { LiteParse } from '@llamaindex/liteparse-wasm';
import wasm from '@llamaindex/liteparse-wasm/liteparse_wasm_bg.wasm?url';
import { toDocument } from './document.js';

let ready;

onmessage = async ({ data: bytes }) => {
  try {
    ready ??= init({ module_or_path: wasm });
    await ready;
    const start = performance.now();
    const parser = new LiteParse({ ocrEnabled: false, quiet: true });
    const document = toDocument(await parser.parse(bytes));
    parser.free();
    postMessage({ document, ms: performance.now() - start });
  } catch (e) {
    postMessage({ error: String(e?.message ?? e) });
  }
};
