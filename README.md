# maybenull.com

Source for [maybenull.com](https://maybenull.com), built with [Astro](https://astro.build) and deployed to GitHub Pages by GitHub Actions on every push to `main`.

## Writing a post

1. Copy `src/content/posts/hello-world.md` to a new file. The file name becomes the URL: `my-post.md` → `/posts/my-post/`.
2. Edit the title, date and text. `building:` picks the post's building in empire mode (names in `src/set/names.js`); leave it out to get a spare one.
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
- `src/styles/empire.css` and `src/set/`: empire mode, the optional strategy-game look. Its pictures in `public/empire/` are rendered with Blender by `scripts/set/render_all.sh`; `make_textures.py` and `make_glyphs.py` make the interface textures and the letter shapes. DESIGN.md §12 says how to add a building.
- `src/components/`: `Wordmark` and `Callout`.
- `src/pages/design.astro`: `/design/`, the living style guide (not indexed by search engines).
- `public/js/chart-theme.js`: Plotly theme for post charts, read from the design tokens.
- `src/content/posts/`: posts in Markdown.
- `src/pages/gmr.astro` and `src/gmr/`: the `/gmr/` page, which runs Google's GMR v4 head-mesh model on your own photos in the browser (WebGPU, via LiteRT.js).
- `src/gmr/camera.js`: the "Take a photo" dialog on `/gmr/`. It passes one camera frame to the same code as a chosen photo.
- `src/gmr/mesh-file.js`: the viewer at the bottom of `/gmr/` for mesh files you already have (.obj, .ply, .stl). It reuses `MeshViewer` from `src/gmr/viewer.js` and needs none of the models.
- `public/gmr/`: the GMR v4 graph split into 13 pieces, plus `manifest.json`. Made by `scripts/gmr/make_pieces.py`; the page reads each piece's weights out of the original model file from Hugging Face.
- `src/pages/dory.astro` and `src/dory/`: the `/dory/` page, a chat with NVIDIA's Dory2.0 4B on WebGPU via LiteRT.js. `store.js` and `quantize.js` download NVIDIA's 16-bit weights from Hugging Face (pinned revision) and shrink them to 4 bits in the browser's storage; `engine.js` streams those into the GPU and runs the graphs; `dory-worker.js` ties it together. It needs JSPI, so Chrome or Edge.
- `public/dory/`: Dory's graphs without their weights, `loops.bin` (the loop conditioning) and `manifest.json` (where each tensor is in NVIDIA's files and where it goes). Made by `scripts/dory/pack.py`, which can also write the packed weights to a file. `graphs.py` is the network, `tfl.py` a small .tflite writer.
- Airtight, the space station game, is in its own repo, `griffonn/airtight`, and deploys itself to `airtight.maybenull.com`. `/airtight/` here redirects to it (`astro.config.mjs`).
- `src/pages/moat.astro` and `src/moat/`: Moat Point, a solo castle-building game. `data.js` has the 42 rooms, the wishes and the constants; `engine.js` the rules, as a pure function from one JSON state to the next; `art.js` draws everything as SVG; `app.js` is the table; `guide.js` the rules in pictures, scored by the engine at build time. The game is kept in localStorage. `node scripts/moat/test-engine.mjs [games]` tests the rules and plays whole games; with a number it prints balance figures, which the ranks in `data.js` come from.
- `src/pages/liteparse.astro` and `src/liteparse/`: the `/liteparse/` page. A script typed on the page runs in the Monty sandbox (its WebAssembly build, `@pydantic/monty/wasm`); when it calls `liteparse()`, `sandbox.js` pauses it, LiteParse’s WebAssembly build reads the PDF in `parse-worker.js`, and the script gets plain dicts back. `examples.js` is the menu of scripts. `node scripts/liteparse/test.mjs` runs the same chain in Node.
- `public/liteparse/`: a sample PDF (made by `scripts/liteparse/make-sample.mjs`) and Monty’s license.
- `src/pages/room.astro` and `src/room/app.js`: the `/room/` page. A voice goes through a voice changer 30 times; the page plays all the passes in step and fades between them. It only plays files in `public/room/` and calls no API.
- `scripts/el.py`: the ElevenLabs client that `scripts/room` uses.
- `scripts/room/`: makes those files. `run.py` calls ElevenLabs (it needs the key in the `EL_API_KEY` environment variable; never put the key in a file or in the page), then `build.py` writes the MP3s, the pictures and `room.json`.
- `scripts/copy-litert-wasm.mjs`: copies the LiteRT.js Wasm runtime into `public/litert/` before `dev` and `build` (not committed).
- `public/`: copied as-is. `CNAME` keeps the custom domain.
- `.github/workflows/deploy.yml`: builds and deploys the site.

DNS is at Namecheap: four A and four AAAA records on `@` point to GitHub Pages, and `www` and `airtight` are CNAMEs to `griffonn.github.io`.
