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
- `src/pages/airtight.astro` and `src/airtight/`: Airtight, a board game for 1 to 4 players. `data.js` is the words and constants; `modules.js` makes the modules, for two modes: Airtight designs each at random when it comes up for sale and prices it (a module's id is its whole description), and Airtight Classic has a fixed set of 75 (`set.js`); `engine.js` the rules, as a pure function from one JSON state to the next; `app.js` puts the page together from `ui/`; `motion.js` how things fly, count and slide there, and `camera.js` what the board shows of space, which has no edge; `guide.js` the rules in pictures, scored by the engine at build time; `rooms.js` says what stands in each kind of room, `furnish.js` finds places for it, `art.js` draws the station, `crew.js` walks the people around the furniture, and `sound.js` makes the noises. `grid.js` and `random.js` are the squares and the repeatable chance they share. The page's styles are in `src/styles/airtight.css`. The sprites are in `public/airtight/sprites/`, with their sizes in `sprites.js`. `net.js` is online play without a server: the host's browser runs the game, players meet through public Nostr relays with encrypted notes, then connect directly with WebRTC if they can.
- `src/airtight/ui/`: the lobby and the table. `session.js` holds the game (bots, the host and its guests) and never touches the page; it reports through hooks that `app.js` fills in. `state.js` is what the modules share, `lobby.js` the screen before the game, `table.js` takes each new view and does what the buttons say, `board.js` draws the station, `placing.js` moves a module about on it, `market.js` is the shelf, `panels.js` the words around the board, `effects.js` acts out what happened; `record.js` and `rating-view.js` keep and draw the rating, and `advice.js`, `widgets.js` and `dom.js` are small shared things.
- The computer players: `features.js` turns a position into 71 numbers, `mind-worker.js` runs the network `public/airtight/mind.tflite` on LiteRT.js to judge every possible move, and `bot.js` picks one (and has the rules of thumb that play when the network can't). After a change to the rules, the modules or the features, train it again with `scripts/airtight/train.sh`.
- `rating.js` is the player's rating against the computers, kept in localStorage. The rivals in `data.js` share the network and overlook a share of their moves; if you retrain it, measure them again with `ladder.mjs`.
- `scripts/airtight/`: `test-engine.mjs` (rules tests, that nobody sees hidden things, and whole games between computers), `test-rating.mjs` (the player's rating), `golden.mjs` (hashes of seeded games, to show that a change meant only to speed things up changes no play: run it before and after and compare), `test-ui.mjs` (whole games in a real browser, against the computer, on one device and online; it needs Playwright and `npm run dev`), `ladder.mjs` (how strong the five computer players are), `calibrate.mjs` (what each property of a module is worth, for the prices in `modules.js`), `table.mjs` (the game in a terminal, for playtests), `selfplay.mjs` (games for training, and matches: `duel` for two players, `crowd` for more, `mirror` for the network against itself, with balance figures), `judge.mjs` (the network in plain JavaScript), `train.py` and `train.sh` (the training).
- The sprites of Airtight: `scripts/airtight/props.py` has the furniture and the crew as 3D models in code, `studio.py` the shapes, materials, camera and light they share, and `render.py` renders them with Blender (`pip install bpy`): `render.py bathtub maze` for some, no names for all of them. `walls.py` models the walls and door frames (`render.py walls`, which also writes `src/airtight/walls.js`). `paint.py` asks Nano Banana for the floor and wall textures in `textures/` and stops at a spending cap (`paint-ledger.jsonl`). `test-rooms.mjs` furnishes every Classic room and some hundreds of random ones and checks that hatches are free and connected.
- `src/pages/moat.astro` and `src/moat/`: Moat Point, a solo castle-building game. `data.js` has the 42 rooms, the wishes and the constants; `engine.js` the rules, as a pure function from one JSON state to the next; `art.js` draws everything as SVG; `app.js` is the table; `guide.js` the rules in pictures, scored by the engine at build time. The game is kept in localStorage. `node scripts/moat/test-engine.mjs [games]` tests the rules and plays whole games; with a number it prints balance figures, which the ranks in `data.js` come from.
- `src/pages/liteparse.astro` and `src/liteparse/`: the `/liteparse/` page. A script typed on the page runs in the Monty sandbox (its WebAssembly build, `@pydantic/monty/wasm`); when it calls `liteparse()`, `sandbox.js` pauses it, LiteParse’s WebAssembly build reads the PDF in `parse-worker.js`, and the script gets plain dicts back. `examples.js` is the menu of scripts. `node scripts/liteparse/test.mjs` runs the same chain in Node.
- `public/liteparse/`: a sample PDF (made by `scripts/liteparse/make-sample.mjs`) and Monty’s license.
- `src/pages/room.astro` and `src/room/app.js`: the `/room/` page. A voice goes through a voice changer 30 times; the page plays all the passes in step and fades between them. It only plays files in `public/room/` and calls no API.
- `scripts/el.py`: the ElevenLabs client that `scripts/room` uses.
- `scripts/room/`: makes those files. `run.py` calls ElevenLabs (it needs the key in the `EL_API_KEY` environment variable; never put the key in a file or in the page), then `build.py` writes the MP3s, the pictures and `room.json`.
- `scripts/copy-litert-wasm.mjs`: copies the LiteRT.js Wasm runtime into `public/litert/` before `dev` and `build` (not committed).
- `public/`: copied as-is. `CNAME` keeps the custom domain.
- `.github/workflows/deploy.yml`: builds and deploys the site.

DNS is at Namecheap: four A and four AAAA records on `@` point to GitHub Pages, and `www` is a CNAME to `griffonn.github.io`.
