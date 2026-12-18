// Copy the LiteRT.js Wasm runtime into public/litert/ so it is served with the
// site. Runs before `astro dev` and `astro build` (see package.json).
// The threaded build is skipped: it needs cross-origin isolation, which
// GitHub Pages can't turn on.
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const from = join(root, 'node_modules/@litertjs/core/wasm');
const to = join(root, 'public/litert');
mkdirSync(to, { recursive: true });
for (const name of readdirSync(from)) {
  if (name.includes('threaded')) continue;
  copyFileSync(join(from, name), join(to, name));
}
