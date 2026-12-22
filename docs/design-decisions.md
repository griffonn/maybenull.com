# Design decisions

Why the design system (DESIGN.md) is built the way it is. Written December 2026.

## Starting point

Before the system, maybenull had a good look but no system behind it: six color
variables in `Base.astro` (`--bg`, `--fg`, `--muted`, `--accent`, `--line`,
`--mono`), Inter and JetBrains Mono from Google Fonts, and every page restyling
buttons, selects, notes, drop zones and status lines on its own. `/faces/` and
`/gmr/` carried near-identical copies of about 60 lines of control CSS. Errors were
shown in the brand orange. Code blocks used Shiki's `github-dark` in light mode
too, and native controls didn't follow dark mode (no `color-scheme`).

The look is kept: warm paper, dark ink, burnt-orange accent, mono headings. The
system names it, fills the gaps and removes the copies.

## Component library: none from outside; a small one of our own

The options:

| Option | What it is | Why not, here |
|---|---|---|
| **Tailwind CSS v4** | utility classes, tokens in a CSS `@theme` block | The tools build most of their DOM in plain JS (`h('div', {class: …})`). Utilities in JS strings are hard to keep consistent. Posts are raw Markdown, which needs element styles anyway. Adds a build plugin for a site with about 400 lines of CSS. |
| **Open Props** | a library of ~300 CSS custom properties, no build step | The closest fit. But we need about 60 tokens, chosen for this palette, and importing 300 generic ones invites drift ("which of the 15 shadows?"). We borrowed the idea, not the package. |
| **Web Awesome / Shoelace** | web components with their own design tokens | Shadow DOM components bring their own look and need theming from outside. Tens of KB of JS for buttons and selects the browser already has. |
| **Pico CSS / classless** | styles bare HTML elements | Good idea for Markdown, but its look is not ours and overriding it costs more than writing it. |
| **shadcn/ui, Radix, Ark, Headless UI** | React/Vue/Solid components | The site has no UI framework, and adding one for a blog and two vanilla-JS tools isn't worth it. |
| **Starlight** | Astro's docs theme | Built for documentation sites, with sidebars and search we don't want. |

What we use instead:

- **Design tokens as CSS custom properties** (`src/styles/tokens.css`): the Open
  Props idea, about 60 tokens, every one with a job.
- **Element defaults** (`base.css`): Markdown posts and tool pages get correct
  headings, links, code, tables, controls, progress bars and dialogs with no classes.
- **A handful of global component classes** (`components.css`), global so
  JS-built DOM can use them.
- **Two Astro components** (`Wordmark`, `Callout`) where a pattern repeats in
  `.astro` files.
- **The browser's own controls** (`<button>`, `<select>`, `<dialog>`, `<details>`,
  `<progress>`), styled. They're accessible and need no JS.

This costs nothing at runtime, needs no new dependencies, and keeps working when
a future session writes plain HTML in a Markdown post.

## Fonts: keep Inter and JetBrains Mono, self-host them

They already define the site's voice (sans for reading, mono for data), and both
are open-source variable fonts with Greek coverage (posts use ε, Σ, ℓ…).

They moved from Google Fonts to **Astro's font API** (stable since Astro 6) with
the **Fontsource** provider:

- The reader's browser no longer contacts Google. That fits a site whose tools
  promise "your photos never leave your device".
- Astro generates metric-matched fallback faces, so text doesn't jump when the
  web font arrives, and preloads the Latin files.
- Variable files: one file per subset covers every weight.

Side effect: the self-hosted family gets a hashed name (`Inter-96e8…`). Chart
code must read the family from `--sans` instead of writing `'Inter'`; the chart
helper does that.

Considered and not taken: a serif for long-form posts (e.g. Source Serif,
Newsreader). It would add warmth, but the posts are technical and dense with
inline code, and two families already do the job. It's the first thing to try if
posts ever feel too much like documentation.

## Color: what was added

- **Surfaces** (`--surface`, `--surface-2`, `--raised`, `--line-strong`) so panels,
  code, tables and dialogs layer instead of all sitting on `--bg`.
- **An accent ramp** (`--accent-strong` for hover/pressed, `--accent-soft` for
  tints, `--on-accent`) so the primary button can be filled and selection and
  highlights have a brand color.
- **A second voice, ink blue** (`--secondary`). Blue is orange's complement and
  the safest pairing for color-blind readers, so it is the only other hue the UI
  uses outside status and charts.
- **Status colors** separate from the brand, so errors no longer look like links.
- **A chart palette** of 8 slots, harmonized with the brand (slot 2 is an orange
  near the accent, slot 1 the ink blue) and checked with the dataviz validator for
  CVD separation, a normal-vision floor, lightness band, chroma and contrast in
  both modes.
- **Code colors** wired to tokens through Shiki's `css-variables` theme, so code
  matches light and dark mode.

All values are hex because Plotly reads them through `getComputedStyle`.

## Dark mode: OS only

The site follows `prefers-color-scheme`, as before. A manual toggle would need
a stored preference, a flash-free inline script and chart redraws on toggle, for
little gain on a blog. If one is ever added, duplicate the dark block in
`tokens.css` under `:root[data-theme='dark']` and have `mnChart.onThemeChange`
listen for the attribute too.

## Small visible changes that came with it

- A small `maybe?null` link at the top of every page except home.
- Footer: "home" only off the home page, plus the tagline "value may be null".
- Home section headings get an accent `//`; post sections get a hanging accent `#`.
- Primary buttons are filled instead of orange-outlined.
- Tables: tinted header, hairline rows, tabular numbers, numbers don't wrap, wide
  tables scroll.
- Captions under post charts are small and muted.
- Errors use `--danger` and warnings `--warning` instead of the accent.
- The three data posts (CAFS, pairwise, Muon) had three different hand-picked
  palettes. Their charts now use the chart tokens and `mnChart`, with one color per
  entity within each post.
- Face boxes, landmarks, wireframes and the head mesh in /faces/ and /gmr/ use the
  `--on-photo` and `--mesh` tokens.
- Native controls and scrollbars follow dark mode (`color-scheme: light dark`).

## Empire mode: a second look, off by default

The site as a late-90s strategy game, added as a mode instead of a replacement.

- **A mode, not a redesign.** The paper look suits long technical posts, and nobody
  should download a map to read one.
- **An attribute on `<html>`**, not separate pages: same markup, same URLs, and one
  scoped stylesheet that can't leak into paper mode.
- **It replaced plaza mode.** The first version was a postmodern plaza drawn live with
  three.js. It looked like a toy. A game map gives the buildings a reason to be there, and
  a dated look on purpose ages better than a modern one that falls short.
- **Rendered ahead, not live.** Games of that time shipped pictures rendered from 3D
  models, so doing the same is what makes it look right, and the files are smaller than
  three.js was. The price: a new post appears on the home page's map only after a
  render. Its own building works at once, because all of them are rendered.
- **Everything in code, all of it original.** The scene is a Python script, so it can be
  changed in a diff, and no art comes from any game.
- **The dot is separate**: a small sprite moves over the picture, and a patch without the
  dot covers its place while it's away. No video needed.
