# maybenull.com

Nora Nilsson's personal site: Astro, deployed to GitHub Pages on push to `main`.
README.md describes the layout of the repo and how to write a post.

## Design system: read DESIGN.md before any visual change

Every page, post, tool and chart follows **DESIGN.md**. Before you write or change
markup, CSS or a chart:

1. Read `DESIGN.md` (rules) and skim `src/styles/components.css` (what exists).
2. Use the tokens in `src/styles/tokens.css`: `var(--accent)`, `var(--space-4)`,
   `var(--text-sm)`… Never put a raw hex color, an off-scale spacing value or a
   font name in a page, post or component.
3. Reuse the shared classes and components (`.note`, `.status`, `.drop`,
   `.row`, `button.primary`, `.callout`, `<Wordmark>`, `<Callout>`…) before
   writing new CSS. Page `<style>` blocks hold only page-specific layout.
4. Charts in posts use `/js/chart-theme.js` (`mnChart`) and the `--chart-1…8`
   colors in order. See DESIGN.md §7.
5. New tool pages follow the pattern in DESIGN.md §6: wordmark with `/`, a lede
   that says the data stays in the browser, numbered lowercase steps, notes, credits.
6. If you need a new token or component: add it to `tokens.css` (light and dark)
   or `components.css`, show it on `/design/` (`src/pages/design.astro`) and
   document it in DESIGN.md, in the same change.
7. Check your work: `npm run build`, `npx astro preview`, then look at the
   changed pages and `/design/` in light and dark mode (Playwright with
   `colorScheme: 'dark'`), at 1100px and 390px wide, in paper mode (the default) and
   empire mode (`localStorage` key `mn-mode` = `empire`; DESIGN.md §12).

## Commands

```sh
npm install
npm run dev      # http://localhost:4321
npm run build    # into dist/ (downloads the fonts from Fontsource on first build)
node scripts/faces/test-chat.mjs   # chat parser tests
node scripts/airtight/test-rooms.mjs   # Airtight: furniture fits, hatches free
node scripts/moat/test-engine.mjs   # Moat Point rules tests (add a number of games for balance figures)
node scripts/folly/test-engine.mjs  # Folly Hill rules tests (add a number of games for balance figures)
```
