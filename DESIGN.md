# maybenull design system

The rules for how maybenull.com looks and behaves. Every page, post and in-browser
tool follows them. The live catalog is **[/design/](https://maybenull.com/design/)**
(`src/pages/design.astro`): every token and component, rendered with the real CSS.

| What | Where |
|---|---|
| Tokens (color, type, space, shape, motion) | `src/styles/tokens.css` |
| Element defaults (text, links, code, tables, controls, dialog) | `src/styles/base.css` |
| Shared component classes | `src/styles/components.css` |
| Astro components | `src/components/` (`Wordmark`, `Callout`) |
| Empire mode, the optional strategy-game look (§12) | `src/styles/empire.css`, `src/set/`, `scripts/set/` |
| Chart theme for Plotly | `public/js/chart-theme.js` (`window.mnChart`) |
| Fonts | `astro.config.mjs` → `fonts` |
| Code highlighting | `astro.config.mjs` → `markdown.shikiConfig` |

All the stylesheets load on every page through `src/layouts/Base.astro`.

## 1. Character

This describes **paper mode**, the default. Readers can switch to **empire mode**, the
look of a late-90s strategy game around the same type, text and components: see §12.

A personal lab notebook that happens to be a website. Warm paper, dark ink, one
ember-orange accent, and a monospace voice for anything that is a name, a number
or a path. It should feel like a well-kept README rather than a product.

Principles, in priority order:

1. **Content first.** One 640px column, generous line height, no sidebars, no hero
   images, no decoration that carries no information.
2. **One accent, used sparingly.** Orange marks *the one thing*: a wordmark's
   punctuation, a link underline, the focus ring, the primary button, the
   blinking cursor. If two things on screen compete in orange, one of them is wrong.
3. **Mono means "this is data".** Headings, titles, dates, file paths, keys in a
   readout and code are JetBrains Mono. Sentences are Inter.
4. **Quiet motion.** The blinking block cursor is the site's one animation. UI
   transitions are 120–200ms color and border fades. Everything respects
   `prefers-reduced-motion`.
5. **Both modes are designed.** Light and dark each have their own selected values,
   not an automatic inversion. The site follows the OS setting.
6. **Private by construction.** Fonts are self-hosted; no tracking, no third-party
   requests a reader didn't ask for. Tools say plainly that data stays in the tab.

## 2. Color

Always use the semantic tokens. Never write a hex value in a page or component;
if a color you need doesn't exist, add a token to `tokens.css` (light *and* dark
values) and a swatch to `/design/`.

Token values are plain hex on purpose: chart scripts read them with
`getComputedStyle` and hand them to Plotly, which can't parse `oklch()` or
`light-dark()`.

### Paper and ink (warm neutrals)

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#faf9f6` | `#141413` | page background |
| `--surface` | `#f3f1ec` | `#1c1c1a` | sunken panels: code blocks, inline code, table heads |
| `--surface-2` | `#ebe8e1` | `#252522` | hover on surface, image placeholders, neutral tags |
| `--raised` | `#ffffff` | `#1f1f1d` | dialogs, popovers, chart tooltips |
| `--line` | `#e4e2dc` | `#2a2a27` | hairlines, control borders, chart grid |
| `--line-strong` | `#cfccc4` | `#3d3c38` | hover borders, axis lines, drop-zone dashes |
| `--fg` | `#1c1c1a` | `#ecebe6` | text (16:1) |
| `--muted` | `#6b6a66` | `#9a9892` | secondary text, meta (5.1:1 / 6.4:1) |
| `--faint` | `#9a9892` | `#6b6a66` | disabled, placeholders. Never for text that must be read |

### Ember (the brand accent)

| Token | Light | Dark | Use |
|---|---|---|---|
| `--accent` | `#c2410c` | `#fb923c` | punctuation in wordmarks, link underlines, focus ring, primary buttons, cursor |
| `--accent-strong` | `#9a3412` | `#fdba74` | hover/pressed, accent text on `--accent-soft` |
| `--accent-soft` | `#fbe7da` | `#301d11` | selection, `<mark>`, drop-zone hover, "you are here" rows |
| `--on-accent` | `#ffffff` | `#141413` | text on a filled accent |

Links are `--fg` text with an `--accent` underline; on hover the text turns
`--accent` and the underline thickens. Don't color body links orange at rest.

### Ink blue (the second voice)

`--secondary` (`#2a64b0` / `#7cb0ec`) and `--secondary-soft`. The cool counterweight
to the ember: info callouts, info tags, and the "null" end of anything binary. Use
it at most once per screen outside charts.

### Status

`--success`, `--warning`, `--danger`, each with a `-soft` background. Reserved
meanings. Status color is **always paired with a word** ("Error:", "Caveat.",
"fails"), never color alone. Errors are `--danger`, not `--accent`: the accent is
the brand, not an alarm.

### Over photos and 3D views

| Token | Value | Use |
|---|---|---|
| `--on-photo` | `#fb923c` | the main face box, landmarks, wireframes drawn over a photo |
| `--on-photo-quiet` | `#ffffffcc` | secondary boxes over a photo |
| `--mesh` | `#dcd6cc` | clay color of a 3D head mesh |

Same value in both modes, because their background is the image, not the page.
JS reads them with `getComputedStyle(document.documentElement).getPropertyValue(…)`
(see `src/gmr/viewer.js`). Light colors in a three.js scene and fills used only for
image processing (padding a crop with black) are not design colors and stay in code.

### Modules (`/airtight/` only)

`--module-quarters`, `--module-garden`, `--module-tank`, `--module-engine`, `--module-reactor` and
`--module-tube` (tubes and the hub): the color of a type on cards, plans and labels, pale in light mode
and deep in dark mode, with text on it in `--fg`. Each type also has its own floor, light and icon, and its name
is written on every card, so the color is never needed to play. Rooms in Airtight Classic are
squares, rectangles, circles and corners only; a circle is always 3 × 3 cells with
its hatches in the middles of its sides, and the hull follows it, so space shows in the corners. `--sky`, `--sky-2` and
`--sky-ink` are space, its grid, and stars: dark in both modes. `--hull` is the edge of a station
against it, `--lamp` the same edge around airtight modules. The walls of tubes and the hub are tinted `--wall-top`, those of a module
`--wall-quarters`, `--wall-garden`, `--wall-tank`, `--wall-engine` or `--wall-reactor`. The walls are pictures, so
run `render.py walls` after changing one of these. `--lamplight` the light in an airtight module. The colors of the
sprites, and of the shade and lamp light on a floor that go with them, are the same in both modes and stay in code.

`--seat-1` … `--seat-4` are the players, in the order of the table, with `--on-seat` for text on them: on their badge, their
price tags, and what modules are worth to them. They are checked for colorblind safety against each other (protan/deutan ΔE ≥ 8, both
modes), and always come with the player's letter. `--coin` and `--on-coin` are money.

### The island (`/moat/` only)

`--guild-cooks`, `--guild-ghosts`, `--guild-knights`, `--guild-scholars`, `--guild-beasts` and `--guild-gardeners`
are the floors of the rooms, with text and icons on them in `--fg`. Each guild also has its own floor pattern and
icon, and its name is on every cart, so the color is never needed to play. `--isle-rock` is dry ground, `--isle-sand`
what the spring tide covers, `--isle-sea` and `--isle-foam` the sea, `--isle-passage` passages and the gatehouse.
`--castle-wall` is every wall, `--castle-door` an open door, `--castle-flag` the flag on a finished room. A
bricked-up door is `--danger`, with bricks on it.

### Charts

Eight categorical slots, validated together for colorblind safety (protan/deutan
ΔE ≥ 8 between neighbors), a normal-vision floor, and ≥ 3:1 contrast on the page
background, in both modes:

| Slot | Hue | Light | Dark |
|---|---|---|---|
| `--chart-1` | blue | `#2f6fc0` | `#4a8fe0` |
| `--chart-2` | orange | `#dd6a1f` | `#e9772c` |
| `--chart-3` | teal | `#0d9a86` | `#14a893` |
| `--chart-4` | ochre | `#b08600` | `#c0920c` |
| `--chart-5` | pink | `#d3609e` | `#e070ac` |
| `--chart-6` | green | `#3f8f2f` | `#4fa63c` |
| `--chart-7` | violet | `#7a5bd8` | `#9a83ee` |
| `--chart-8` | red | `#d8473f` | `#e8615a` |
| `--chart-ref` | gray | `#8f8d87` | `#7d7b75` |

Rules:

- Assign slots **in order** (1, 2, 3…), never cycled. Color follows the entity: if
  a filter hides a series, the others keep their colors, and an entity keeps its
  color across all the charts of a post (in the Muon post, Newton-Schulz is
  always `--chart-1`). The post's main subject gets `--chart-1`.
- **Scatter plots and small multiples: at most 3 series** (only slots 1–3 pass the
  all-pairs check). Past that, facet or fold into "other".
- More than 8 series is a different chart.
- `--chart-ref` is for baselines and reference lines ("AdamW", "chance"), drawn dashed.
- One y-axis per chart. Two measures → two charts.
- Ordered categories (step counts, sizes) may use one hue at several lightness
  levels instead of different hues, when the order matters more than telling
  them apart.
- To change a slot, re-run the validator from the dataviz skill
  (`validate_palette.js "<8 hexes>" --mode light --surface "#faf9f6"`, and the same
  for dark on `#141413`) and keep only passing orders.

Every post chart reads these through `mnChart.theme().series` (§7); none hard-codes
a color.

## 3. Type

| Face | Use |
|---|---|
| **Inter** (variable, 100–900, with italics) | all running text, UI, captions |
| **JetBrains Mono** (variable, 100–800) | h1–h4, wordmarks, dates, paths, meta lines, readouts, code |

Both are self-hosted by Astro's font API from Fontsource (`astro.config.mjs`),
with metric-matched fallbacks so the page doesn't jump while they load. In CSS use
`var(--sans)` and `var(--mono)`. In JS (charts), read
`getComputedStyle(document.documentElement).getPropertyValue('--sans')`:
the self-hosted family has a hashed name, so the literal `'Inter'` won't match it.

| Token | Size | Use |
|---|---|---|
| `--text-display` | clamp(2.2rem, 8vw, 3.4rem) | the wordmark (one per page) |
| `--text-2xl` | clamp(1.8rem, 6vw, 2.4rem) | post title (h1) |
| `--text-xl` | 1.5rem | post sections (h2) |
| `--text-lg` | 1.2rem | h3 |
| `--text-prose` | 1.05rem | paragraphs |
| `--text-base` | 1rem | lists, UI body |
| `--text-sm` | 0.9rem | controls, notes, captions, meta, code blocks |
| `--text-xs` | 0.8rem | hints, fine print |

- Headings: mono, weight 600, tracking `-0.02em`, line height 1.2, balanced wrapping.
- Body: line height 1.6. Weights 400 and 600 only (500 on filled buttons).
- Numbers in tables and meta use tabular figures (already set).
- Lowercase is the house style for UI headings and labels ("posts", "1. chats or
  photos", "notes", "credits"). Post titles use sentence case.

## 4. Space, layout and shape

- **Space**: a 4px grid. `--space-1` (4px) … `--space-18` (72px): 1, 2, 3, 4, 5, 6, 8,
  10, 12, 16, 18. Don't use values off the scale. Common ones: 8 between controls,
  16 after a paragraph, 40 between sections, 64 before the footer.
- **Layout**: one centered column, `--measure` (40rem / 640px) wide, padded 72px top
  and 16px sides. Nothing breaks out of it, charts included. The one exception is the board of `/airtight/`, which is as
  wide as the window (§6).
- **Radius**: `--radius-sm` 4px (thumbnails, inline code, tags), `--radius` 6px
  (controls), `--radius-md` 8px (panels, code blocks, drop zones), `--radius-lg`
  12px (dialogs), `--radius-full` (avatars, progress).
- **Borders**: 1px `--line` hairlines. No shadows except `--shadow-overlay` on
  dialogs.
- **Focus**: every focusable element shows `--focus-ring` (2px accent, 2px offset)
  on `:focus-visible`. Never remove it.

## 5. Components

Classes are global (in `components.css`) because the in-browser tools build their
DOM from JavaScript, where Astro's scoped styles can't reach. Use them before
writing new CSS.

| Component | Markup | Notes |
|---|---|---|
| Site header | automatic in `Base.astro` | small `maybe?null` home link on every page but home |
| Mode switch | automatic, `[data-mode-toggle]` | "empire mode" / "paper mode", top of every page. Needs JavaScript, so it is hidden without it |
| Site footer | automatic | "home" (not on the home page) and the tagline |
| Wordmark | `<Wordmark before="head" punct="/" after="gmr" />` | a page's h1 for the home page and tools. One accent character: `?` for the site, `/` for tools. Posts use a plain `<h1>` |
| Lede | `<p class="lede">` | the paragraph under a wordmark |
| Meta | `<span class="meta">` / `<time class="meta">` | mono, muted, small: dates, paths, the signature |
| Index heading | `<h2 class="index-heading">posts</h2>` | muted mono with an accent `//` |
| Index list | `<ul class="index-list"><li><time class="meta">…</time><a>…</a></li>` | home-page lists |
| Panel + readout | `<div class="panel readout"><b>key:</b> value</div>` | the terminal-style status block |
| Cursor | `<span class="cursor" aria-hidden="true">` | the blinking block. At most one per page |
| Button | `<button>` | outlined by default |
| Primary button | `<button class="primary">` | filled accent. **One per step** (alternatives that are equally primary are the exception) |
| Text button | `<button class="link">` | looks like a link: "Start over", "Delete…" |
| Small button | `<button class="small">` | inside dense rows |
| Link as button | `<a class="button">` | |
| Labeled control | `<label class="inline">sent by <select>…</select></label>` | label text first, lowercase |
| Rows | `<div class="row">`, `<div class="controls">` | wrapping flex rows for buttons / filters |
| Note | `<p class="note">`, `data-kind="ok|warn|error"` | small muted explanation under a control |
| Status line | `<p class="status" aria-live="polite">`, `data-kind="busy|error"` | progress of a long job; `busy` adds the blinking cursor |
| Progress | `<progress max="1" value="…" hidden>` | thin accent bar |
| Drop zone | `<div class="drop">`, add `.over` while dragging | |
| Disclosure | `<details><summary>how to …</summary>…</details>` | optional how-tos |
| Callout | `<Callout kind="info" label="Note.">…</Callout>` | `kind`: accent (default), info, success, warn, danger. In Markdown: `<div class="callout" data-kind="info"><p><span class="callout-label">Note.</span> …</p></div>` |
| Tag | `<span class="tag" data-kind="info">WebGPU</span>` | tiny mono label |
| Dialog | `<dialog>` | `--raised`, overlay shadow, dim backdrop |
| Notes list | `<ul class="notes">` | the "notes" section at the end of a tool page |
| Caption | `<p class="caption">`, or in a post an all-italic paragraph right after a chart, a table or a `<script>` | |

`hidden` always hides, whatever a component's `display` is.

## 6. Pages

**Home** (`index.astro`): wordmark, signature, two short paragraphs, the readout
panel, then index lists. New sections are another `index-heading` + `index-list`.

**Posts** (`src/content/posts/*.md`, rendered by `posts/[...slug].astro` inside
`<article class="prose">`): date (meta), title (h1), then Markdown. `.prose` hangs
an accent `#` before each h2. Tables, code, quotes and lists are styled by element,
so plain Markdown needs no classes.

**In-browser tools** (`gmr.astro`, `room.astro`, `dory.astro`, `airtight.astro`, `moat.astro`): wordmark with a `/`, a lede
that says the data stays in the tab, then numbered steps as lowercase h2s
("1. your photos"), each a `<section class="step">`. The flow is: primary
action → `note` with what will happen (download size, where things are stored) →
`progress` + `status` while it runs → results. End with "notes" (a `notes` list)
and "credits" (a `note` paragraph with licenses).

**The game** (`airtight.astro`) starts as a tool page (its two steps are the lobby) and turns into a
board: players, the station, modules in a strip that scrolls sideways, and one action bar stuck to the
bottom of the window with the one primary button. It is the exception to "quiet motion": the crew
walks about, confetti flies, and new things pop. Nothing there moves on any other page, and
`prefers-reduced-motion` keeps everyone in place.

Stations are pictures of one place seen through one camera: from above and a little from the front, so a floor cell
stays square and height goes up the screen, with the light from the upper left. Everything in them follows that:

- Furniture, plants, hatches and crew are 3D models in `scripts/airtight/props.py`, rendered in four directions by
  `render.py`, so shadows and fronts stay right however a room is turned. Never turn or mirror a sprite in the page.
- It is a space station first: metal decks, plants in trays and pods under pink grow lights, things strapped or
  bolted down. A garden has no lawn, and nothing grows out of the floor.
- Walls and door frames are models too (`scripts/airtight/walls.py`): a kit of sides, doorways, inner corners and
  halves of round walls, put together by `src/airtight/art.js`, which draws the hull and windows from the tokens. A
  room's walls stand inside its own cells, so neighbours never overlap. `rooms.js` says what belongs in each
  room, and `furnish.js` finds places for it that keep every hatch free and a way between them.
- A hatch is flush with its wall, inside its own room's doorway: striped under cyan lamps when open to space, plain
  under green when it goes through to a neighbour, a red door under red lamps when blocked. and the hull lights up when a module is airtight.
- A new thing gets a model, a place in `rooms.js`, and a run of `scripts/airtight/test-rooms.mjs`.

The board is as wide as the window and 72% of its height, outside the column; everything around it stays in the column.

Readers can zoom with the `+`, `−` and `fit` buttons in its corner, the same keys, or Ctrl + wheel (a trackpad pinch), and
drag the board to move around. A plain wheel still scrolls the page.

Space has no edge. The board is a camera (`camera.js`) that steps back when a station grows or a module could go somewhere
out of sight, and never comes closer than 10 cells.

Movement on the table says what happened, and nothing else moves. It is all in `motion.js`:

- **Things come from somewhere and go somewhere.** A price tag flies from the hand or the badge of its owner to the card, and when the
  card is bought, to the purse of whoever gets paid. A module flies from its card to the station. What nobody wants falls off.
- **Stations lie next to each other** in the order of the table. Changing between them is a flight sideways, and the plate in the corner says whose it is.
- **Numbers count** to their new value, when the thing that changes them arrives. A price that drops shows the old one struck through and a green −1.
- 0.3 to 0.7 seconds each; one after the other when they have to be read. Copies fly in a layer over the page (`.air`), so the page
  itself is always right and a movement can be cut short. With `prefers-reduced-motion` or in a hidden tab, everything is just there.

The strip on top of a card (`.fit`) is what the module adds to the score of the station on show, right now, on its best spot (`E.spots`): a
bar in the color of that player, full for the most points. The best one they can pay for is filled, starred and named above the cards. Too
expensive ones are gray and say so. The lobby has a choice to hide the star, or the whole strip. Pointing at a card shows that spot on the station.

The rules on the page are pictures from the same code
(`guide.js`): show a rule as a small station with one line under it, not as a paragraph.

**The castle game** (`moat.astro`) works the same way: a tool page that turns into a table, with one sticky action bar.
It is made for a phone held upright: the island, the carts and the bar fit one screen of 390 × 844, and
buttons in the bar are at least 44px high. The drawings are flat plans in SVG (`src/moat/art.js`), with no picture files. The
only motion is a gift floating up from a finished room and the tide at the end.

## 7. Charts in posts

Interactive Plotly charts, data in `public/lab/<post>/*.json`. The chart div,
then its caption (an all-italic paragraph directly after the div, a table or a
script tag is styled as one), then Plotly, the theme helper and the chart script:

```html
<div id="my-chart" style="width:100%;min-height:420px" role="img" aria-label="What the chart shows, in a sentence."></div>

*Caption: what to look at. Hover for values.*

<script src="https://cdn.plot.ly/plotly-2.35.2.min.js"></script>
<script src="/js/chart-theme.js"></script>
<script>
(function () {
  function draw(d) {
    var el = document.getElementById('my-chart'), t = mnChart.theme();
    var lay = mnChart.layout(t, {height: 420, title: 'Validation loss after 600 steps', narrow: el.clientWidth < 560});
    lay.xaxis = mnChart.axis(t, {title: mnChart.axisTitle(t, 'step')});
    lay.yaxis = mnChart.axis(t, {title: mnChart.axisTitle(t, 'loss, nats/char (lower is better)')});
    mnChart.refLine(t, lay, d.baseline, 'AdamW ' + d.baseline.toFixed(3));
    var traces = d.series.map(function (s, i) {
      return {x: s.x, y: s.y, mode: 'lines', name: s.name, line: {color: t.series[i], width: 2},
        hovertemplate: '%{y:.3f}<extra>' + s.name + '</extra>'};
    });
    Plotly.react(el, traces, lay, mnChart.config);
  }
  fetch('/lab/my-post/data.json').then(function (r) { return r.json(); }).then(function (d) {
    draw(d);
    mnChart.onThemeChange(function () { draw(d); });
  });
})();
</script>
```

- Every chart has `role="img"` and an `aria-label` that states the finding, plus a
  caption, plus (for results) a table of the numbers nearby.
- Legend under the plot, horizontal. Title top left, sentence case, says what's
  measured. Axis titles say units and which direction is better.
- Lines 2–2.5px; markers ≥ 6px; dashed for models/predictions, solid for measurements.
- Hover on by default; no mode bar.
- Redraw on theme change (`mnChart.onThemeChange`) and when crossing the 560px
  "narrow" breakpoint.

## 8. Code

Markdown code blocks are highlighted by Shiki with the `css-variables` theme, so
their colors come from the `--astro-code-*` tokens and follow light/dark mode. In
`.astro` files use `<Code code={…} lang="…" theme="css-variables" />`. Keyword
orange, constants blue, strings green, functions violet, comments muted: all
≥ 4.2:1 on `--surface`.

## 9. Voice

- Plain, specific, first person. Short sentences. Numbers with units.
- Say what happens to the reader's data and how big a download is *before* the
  button that does it.
- Lowercase UI headings and labels; buttons are sentence case verbs ("Choose files",
  "Choose photos", "Download this photo").
- Errors say what went wrong and what to do, in the status line, in `--danger`.
- Playful touches stay in the margins (the `?` in the wordmark, "loss: NaN, probably
  fine", "value may be null"), never in instructions.

## 10. Accessibility checklist

- Text contrast ≥ 4.5:1 (all text tokens on their intended backgrounds pass).
- Visible focus on everything; keyboard reachable; dialogs are `<dialog>` with
  `showModal()`.
- Live progress text in an `aria-live="polite"` status line.
- Decorative bits (`.cursor`, the `#` and `//` markers) are hidden from assistive
  tech.
- Color never carries meaning alone: status has a word, chart series have a legend.
- `prefers-reduced-motion` stops the cursor and transitions.

## 11. Changing the system

1. Change or add the token in `tokens.css` (both modes), or the class in
   `components.css`.
2. Show it on `/design/`.
3. Update this file.
4. Run `npm run build`, then check `/design/`, the home page, a post with charts and
   both tools in light and dark mode at desktop and phone widths, in paper and in
   empire mode (`localStorage.setItem('mn-mode', 'empire')`).

Decisions behind the system (why no component library, why these fonts) are in
`docs/design-decisions.md`.

## 12. Empire mode

An optional second look: the site as a late-90s real-time strategy game. The home page
is an isometric map where "maybe?null" stands in stone letters and every post is a
building. Around it is the game's interface: a timber bar at the top and bottom,
parchment sheets in gilt-edged frames, carved stone behind.

**What stays the same**: the type, the components, the 640px reading column, chart
colors and all the text. The mode swaps the neutrals (`--bg`, `--surface`, `--line`,
`--muted` become the `--parchment` tokens) and sets every radius to 0.

**How it switches**: `<html data-mode="empire">`, set by the button at the top of each
page and remembered in `localStorage` (`mn-mode`). An inline script in `Base.astro`
applies it before first paint. Light and dark still follow the OS: day, and a night
with torches.

**How it's made**: like the art of that time. The models are built in code and rendered
ahead from one fixed camera (`scripts/set/render.py`, Blender), then cut to 256 colors
with dithering and checkerboard shadows (`finish.py`). The site ships WebP files
(`public/empire/`) and no 3D engine. **All art is our own**: never copy pictures, icons,
fonts or names from a game.

Rules:

- **Paper mode must not change.** Every rule in `empire.css` is scoped to
  `[data-mode='empire']`. The pictures are `display: none` and lazy on paper, so they
  are never downloaded there.
- **Hard edges.** Bevels are 1 and 2px lines, lit from the top left (`--out`, `--in`).
  No blur, no rounded corners, no gradients. Pictures use `image-rendering: pixelated`.
- **One camera.** Orthographic, 30 degrees down, 60px to the unit, sun from the upper
  left. A building that ignores this looks pasted on.
- **Text sits on parchment or timber**, never straight on the stone: its joints would
  cross the letters. The parchment is light enough that text keeps 4.5:1 and chart
  colors 3:1; check both if you change it.
- **No purple**, function names in code included (`--code-function-empire`). Chart
  colors stay as they are.
- **Ember is still the one thing.** On the map only the "?" and its burning dot glow ember.
- **The dot of the "?" is loose.** It bounces across the buildings once when the page
  opens (about 4 seconds) and again when someone presses the "?". Nothing else moves by
  itself, and `prefers-reduced-motion` keeps the dot in place.
- **The picture is never the only way.** It is hidden from assistive tech; the real
  `<h1>` and the list of links are always in the page.

**Buildings** (names in `src/set/names.js`): `granary`, `ziggurat`, `elders`, `ring`,
`market`, `colossus`, `workshop`, `gate`, `tower`. A post picks the one that says
something about it with `building:` in its frontmatter; otherwise it gets `gate`, `tower`
or `workshop`. Tool pages pass `building="…"` to `<Base>`. A new post works right away, in
the list and at the top of its own page. The home page's map has six spots, all taken now.
To put another building there, swap one out, or add a spot to both layouts in `home()` in
`render.py`:

```sh
pip install bpy pillow numpy
ITEMS=ziggurat,elders,granary,ring,workshop,tower scripts/set/render_all.sh home
```

A new kind of building is a function in `render.py` that builds it on a footprint about
2 units wide, its name in `names.js` and `render_all.sh`, and
`scripts/set/render_all.sh building:<name>`.
