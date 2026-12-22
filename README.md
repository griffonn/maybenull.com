# maybenull.com

Source for [maybenull.com](https://maybenull.com), built with [Astro](https://astro.build) and deployed to GitHub Pages by GitHub Actions on every push to `main`.

## Writing a post

1. Copy `src/content/posts/hello-world.md` to a new file. The file name becomes the URL: `my-post.md` → `/posts/my-post/`.
2. Edit the title, date and text. `landmark:` picks the post's little building in plaza mode (names in `src/set/names.js`); leave it out to get a spare one.
3. Set `draft: false` and push. The site redeploys in a minute or two.

## Running it locally

```sh
npm install
npm run dev      # live preview at http://localhost:4321
npm run build    # production build into dist/
```

## Layout

- `src/pages/index.astro`: the home page.
- `src/pages/posts/[...slug].astro`: the page template for each post.
- `src/layouts/Base.astro`: shared HTML head, header and footer; loads the design system's CSS.
- `DESIGN.md`: the design system (colors, type, spacing, components, charts, voice). Read it before changing how anything looks. `docs/design-decisions.md` says why it's built that way.
- `src/styles/`: `tokens.css` (design tokens), `base.css` (element defaults), `components.css` (shared classes).
- `src/styles/plaza.css` and `src/set/`: plaza mode, the optional 3D look (three.js, loaded only when it's on). `src/set/glyphs.json` holds the wordmark's letter shapes, made by `scripts/set/make_glyphs.py`.
- `src/components/`: `Wordmark` and `Callout`.
- `src/pages/design.astro`: `/design/`, the living style guide (not indexed by search engines).
- `public/js/chart-theme.js`: Plotly theme for post charts, read from the design tokens.
- `src/content/posts/`: posts in Markdown.
- `src/pages/gmr.astro` and `src/gmr/`: the `/gmr/` page, which runs Google's GMR v4 head-mesh model on your own photos in the browser (WebGPU, via LiteRT.js).
- `src/gmr/mesh-file.js`: the viewer at the bottom of `/gmr/` for mesh files you already have (.obj, .ply, .stl). It reuses `MeshViewer` from `src/gmr/viewer.js` and needs none of the models.
- `public/gmr/`: the GMR v4 graph split into 13 pieces, plus `manifest.json`. Made by `scripts/gmr/make_pieces.py`; the page reads each piece's weights out of the original model file from Hugging Face.
- `src/pages/faces.astro` and `src/faces/`: the `/faces/` page. It reads WhatsApp "Export chat" zips (or their unzipped folders, or photos picked from a phone's gallery), parses the messages, pulls out the photos and groups them by the main face in each, all in the browser. Faces are found with OpenCV's YuNet and embedded with SFace, both fetched from Hugging Face at pinned revisions and run on ONNX Runtime Web in a few workers; grouping is average-linkage clustering (`cluster.js`) with a live threshold slider. Vite bundles ONNX Runtime's Wasm file on its own. `node scripts/faces/test-chat.mjs` checks the chat parser.
- `scripts/copy-litert-wasm.mjs`: copies the LiteRT.js Wasm runtime into `public/litert/` before `dev` and `build` (not committed).
- `public/`: copied as-is. `CNAME` keeps the custom domain.
- `.github/workflows/deploy.yml`: builds and deploys the site.

DNS is at Namecheap: four A and four AAAA records on `@` point to GitHub Pages, and `www` is a CNAME to `griffonn.github.io`.
