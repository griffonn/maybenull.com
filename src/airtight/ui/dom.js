// Small things for reading and writing the page, and localStorage.

export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } },
};
export const pick = (list) => list[Math.floor(Math.random() * list.length)];
export const cap = (s) => s[0].toUpperCase() + s.slice(1);
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export async function copy(text, button) {
  const label = button.textContent;
  try { await navigator.clipboard.writeText(text); button.textContent = 'Copied'; } catch { button.textContent = "Couldn't copy"; }
  setTimeout(() => { button.textContent = label; }, 1600);
}
/** Sets HTML only if it changed, and keeps the keyboard focus where it was. */
export function fill(el, html) {
  if (el.innerHTML === html || el.lastHtml === html) return;
  const focus = el.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  el.lastHtml = html;
  el.innerHTML = html;
  if (focus) el.querySelector(`[data-key="${focus}"]`)?.focus();
}
export const signed = (n) => (n < 0 ? `−${-n}` : `+${n}`);
