// @ts-check
import { defineConfig, fontProviders } from 'astro/config';

export default defineConfig({
  site: 'https://maybenull.com',
  // The game had another name and theme for a while.
  redirects: { '/folly/': '/airtight/' },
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
    // The GMR and faces pages run their models in module workers.
    worker: { format: 'es' },
    // ONNX Runtime finds its .wasm next to its own module; pre-bundling would move it.
    optimizeDeps: { exclude: ['onnxruntime-web'] },
  },
});
