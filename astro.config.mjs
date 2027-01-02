// @ts-check
import { defineConfig, fontProviders } from 'astro/config';

export default defineConfig({
  site: 'https://maybenull.com',
  // The game moved to its own site, built from the griffonn/airtight repo. Old links still work.
  redirects: { '/airtight': 'https://airtight.maybenull.com/' },
  // The design system's two typefaces (see DESIGN.md). Astro downloads them from
  // Fontsource at build time and serves them from this site: no request to a
  // font CDN from the reader's browser, plus metric-matched fallbacks.
  fonts: [
    {
      provider: fontProviders.fontsource(),
      name: 'Inter',
      cssVariable: '--font-sans',
      weights: ['100 900'],
      styles: ['normal', 'italic'],
      subsets: ['latin', 'latin-ext', 'greek'],
      fallbacks: ['system-ui', 'sans-serif'],
    },
    {
      provider: fontProviders.fontsource(),
      name: 'JetBrains Mono',
      cssVariable: '--font-mono',
      weights: ['100 800'],
      styles: ['normal'],
      subsets: ['latin', 'latin-ext', 'greek'],
      fallbacks: ['ui-monospace', 'monospace'],
    },
  ],
  markdown: {
    // Code colors come from the --astro-code-* tokens in src/styles/tokens.css,
    // so code blocks follow light and dark mode with the rest of the page.
    shikiConfig: { theme: 'css-variables' },
  },
  vite: {
    // The pages that run models do it in module workers.
    worker: { format: 'es' },
    // Both find their .wasm and worker files relative to their own modules, which the
    // dev server's pre-bundling would move.
    optimizeDeps: { exclude: ['@pydantic/monty', '@llamaindex/liteparse-wasm'] },
  },
});
