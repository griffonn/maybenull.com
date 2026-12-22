// Empire mode: the optional strategy-game look (DESIGN.md §12). <html data-mode="empire"> turns
// on src/styles/empire.css. The choice is kept in localStorage and applied before
// first paint by the inline script in Base.astro.

const root = document.documentElement;
const dark = matchMedia('(prefers-color-scheme: dark)');
const buttons = [...document.querySelectorAll('[data-mode-toggle]')];
const metas = [...document.querySelectorAll('meta[name="theme-color"]')];
const paper = metas.map((m) => m.content);
const stage = document.querySelector('.set-stage');
let unmount = null;
let turn = 0; // the newest call wins if someone toggles while stage.js loads

const isEmpire = () => root.dataset.mode === 'empire';

function colorBrowser() {
  const bar = getComputedStyle(root).getPropertyValue('--timber').trim();
  metas.forEach((m, i) => (m.content = isEmpire() ? bar : paper[i]));
}

async function sync() {
  const mine = ++turn;
  for (const b of buttons) {
    b.textContent = isEmpire() ? 'paper mode' : 'empire mode';
    b.hidden = false;
  }
  colorBrowser();
  unmount?.();
  unmount = null;
  if (!isEmpire() || !stage) return;

  const { mountStage } = await import('./stage.js');
  if (mine !== turn) return;
  const items = [...document.querySelectorAll('[data-set-item]')].map((row) => {
    const a = row.querySelector('a');
    return { row, href: a.href, title: a.textContent.trim(), building: row.dataset.setItem };
  });
  unmount = mountStage(stage, items);
}

for (const b of buttons) {
  b.addEventListener('click', () => {
    if (isEmpire()) delete root.dataset.mode;
    else root.dataset.mode = 'empire';
    try {
      if (isEmpire()) localStorage.setItem('mn-mode', 'empire');
      else localStorage.removeItem('mn-mode');
    } catch {} // storage is off: the mode lasts for this page
    sync();
  });
}
dark.addEventListener('change', colorBrowser);
sync();
