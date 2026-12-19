// @ts-check
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://maybenull.com',
  vite: {
    // The GMR and faces pages run their models in module workers.
    worker: { format: 'es' },
    // ONNX Runtime finds its .wasm next to its own module; pre-bundling would move it.
    optimizeDeps: { exclude: ['onnxruntime-web'] },
  },
});
