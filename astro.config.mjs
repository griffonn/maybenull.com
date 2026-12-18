// @ts-check
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://maybenull.com',
  vite: {
    // The GMR page runs LiteRT.js in module workers.
    worker: { format: 'es' },
  },
});
