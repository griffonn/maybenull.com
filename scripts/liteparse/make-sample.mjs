// Writes public/liteparse/sample.pdf, a made-up invoice for trying the page. Needs Playwright's Chromium.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const rows = [
  ['Lantern oil', 12, 4.5],
  ['Rope, 30 m', 2, 18.0],
  ['Null pointers, assorted', 100, 0.0],
  ['Compass', 1, 27.25],
  ['Ship’s biscuits', 40, 0.35],
];
const total = rows.reduce((s, [, n, p]) => s + n * p, 0);
const html = `<style>body{font:13px/1.5 Helvetica,Arial,sans-serif;margin:0}table{width:100%;border-collapse:collapse;margin-top:24px}
th,td{text-align:left;padding:6px 0;border-bottom:1px solid #999}th+th,td+td{text-align:right}</style>
<h1>Invoice 0042</h1><p>Harbour Supply Co. (not a real company)<br>Due 14 January 2027</p>
<table><tr><th>Item</th><th>Quantity</th><th>Unit price</th><th>Amount</th></tr>
${rows.map(([i, n, p]) => `<tr><td>${i}</td><td>${n}</td><td>${p.toFixed(2)}</td><td>${(n * p).toFixed(2)}</td></tr>`).join('')}
</table><p style="text-align:right"><b>Total: ${total.toFixed(2)}</b></p>
<div style="break-before:page"><h2>Terms</h2><p>Payment within 30 days. Biscuits are not returnable.</p></div>`;

const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent(html);
await page.pdf({ path: 'public/liteparse/sample.pdf', format: 'A4', margin: { top: '20mm', left: '20mm', right: '20mm', bottom: '20mm' } });
await browser.close();
