// Plaza mode: the optional 3D look (DESIGN.md §12). <html data-mode="plaza"> turns
// on src/styles/plaza.css. The choice is kept in localStorage and applied before
// first paint by the inline script in Base.astro. three.js loads only in this mode.

const root = document.documentElement;
const dark = matchMedia('(prefers-color-scheme: dark)');
const buttons = [...document.querySelectorAll('[data-mode-toggle]')];
const metas = [...document.querySelectorAll('meta[name="theme-color"]')];
const paper = metas.map((m) => m.content);
let unmount = null;
let turn = 0; // the newest call wins if someone toggles while three.js loads

const isPlaza = () => root.dataset.mode === 'plaza';

async function sync() {
  const mine = ++turn;
  const plaza = isPlaza();
  for (const b of buttons) {
    b.textContent = plaza ? 'paper mode' : 'plaza mode';
    b.hidden = false;
  }
  const ground = getComputedStyle(root).getPropertyValue('--ground').trim();
  metas.forEach((m, i) => (m.content = plaza ? ground : paper[i]));

  unmount?.();
  unmount = null;
  if (!plaza) return;

  const small = [...document.querySelectorAll('canvas[data-landmark]')];
  if (small.length) {
    const { drawLandmarks } = await import('./still.js');
    if (mine !== turn) return;
    drawLandmarks(small);
  }
  const el = document.querySelector('.set-stage');
  if (el) {
    const { mountStage } = await import('./stage.js');
    if (mine !== turn) return;
    const items = [...document.querySelectorAll('[data-set-item]')].map((row) => {
      const a = row.querySelector('a');
      return { row, href: a.href, title: a.textContent.trim(), landmark: row.dataset.setItem };
    });
    try {
      unmount = mountStage(el, items.slice(0, 6));
    } catch (e) {
      console.warn('No WebGL, so the plaza stays empty.', e);
      el.dataset.failed = '';
    }
  }
}

for (const b of buttons) {
  b.addEventListener('click', () => {
    if (isPlaza()) delete root.dataset.mode;
    else root.dataset.mode = 'plaza';
    try {
      if (isPlaza()) localStorage.setItem('mn-mode', 'plaza');
      else localStorage.removeItem('mn-mode');
    } catch {} // storage is off: the mode lasts for this page
    sync();
  });
}
dark.addEventListener('change', () => isPlaza() && sync());
sync();
