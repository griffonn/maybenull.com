// Plays Airtight in a real browser: against the computer, passing one device around, and host and guest online.
// Needs Playwright and a running `npm run dev`.
//
//   node scripts/airtight/test-ui.mjs [url] [trace.txt] [screenshot folder]
//
// Chance is seeded and the computer plays by its rules of thumb, so two runs write the same trace: what the page
// showed at every turn. To check a change that should not change the page, compare the traces from before and after.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const [url = 'http://localhost:4321/airtight/', traceFile, shots] = process.argv.slice(2);
if (shots) mkdirSync(shots, { recursive: true });
const trace = [];
const errors = [];
const browser = await chromium.launch();

/** Runs in the page. The computer's dice (bot.js) get a stream of their own: the crew's steps depend on the clock. */
function seedChance(seed) {
  const stream = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const [rules, rest] = [stream(seed), stream(seed + 1)];
  Math.random = () => (new Error().stack.includes('/bot.js') ? rules() : rest());
  const real = crypto.getRandomValues.bind(crypto);
  crypto.getRandomValues = (a) => { if (a instanceof Int32Array && a.length === 1) { a[0] = seed; return a; } return real(a); };
}

/** Sockets to the relays end here: a note goes to everyone who asked for its topic. */
const listeners = new Set();
async function relay(context) {
  await context.routeWebSocket(/^wss:/, (ws) => {
    const me = { ws, topics: [] };
    listeners.add(me);
    ws.onMessage((text) => {
      const [type, a, filter] = JSON.parse(text);
      if (type === 'REQ') me.topics = filter['#t'];
      if (type !== 'EVENT') return;
      const topic = a.tags.find((t) => t[0] === 't')[1];
      for (const l of listeners) if (l.topics.includes(topic)) l.ws.send(JSON.stringify(['EVENT', 'table', a]));
    });
    ws.onClose(() => listeners.delete(me));
  });
}

async function open({ seed = 11, width = 1100, scheme = 'light', mode, network = false, motion = false, address = url } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, reducedMotion: motion ? 'no-preference' : 'reduce' });
  await context.addInitScript(seedChance, seed);
  if (mode) await context.addInitScript((m) => localStorage.setItem('mn-mode', m), mode);
  if (!network) await context.route('**/*.tflite', (route) => route.abort());
  await relay(context);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(address);
  await page.locator('#seats li, #join-button:visible').first().waitFor();
  return page;
}

const PARTS = ['setup', 'round', 'players', 'plate', 'station', 'ghost', 'info', 'worth', 'market', 'bar', 'contracts', 'demand', 'log', 'ending', 'mind', 'join-status'];
/** What is on the page, without what moves by itself (the crew, banners, banter). */
const read = (page) => page.evaluate((parts) => parts.map((id) => {
  const el = document.getElementById(id);
  if (!el || el.closest('[hidden]')) return `${id}: -`;
  return `${id}: ${id === 'setup' || id === 'ending' || id === 'join-status' ? el.innerText.replace(/\d{1,2} \w{3}/g, 'DATE') : el.innerHTML.replace(/ class="roll[^"]*"/g, '')}`;
}).join('\n'), PARTS);
/** Waits until the page has stopped changing. */
async function settled(page) {
  let before = await read(page);
  for (let i = 0; i < 100; i++) {
    await page.waitForTimeout(450);
    const now = await read(page);
    if (now === before) return now;
    before = now;
  }
  throw new Error('The page never settled.');
}
async function note(page, label, into = trace) {
  const text = await settled(page);
  into.push(`=== ${label}\n${text}`);
  if (shots) await page.screenshot({ path: `${shots}/${label.replace(/\W+/g, '-')}.png`, fullPage: true, animations: 'disabled', style: 'astro-dev-toolbar { display: none } #people, #banter, .banners { visibility: hidden }' });
}

const clickIf = async (page, selector) => {
  const el = page.locator(selector).first();
  if (!(await el.count()) || !(await el.isVisible()) || !(await el.isEnabled())) return false;
  await el.click({ timeout: 3000 }).catch(() => {});
  return true;
};
const shown = (page, selector) => page.locator(selector).first().isVisible();

/** A tag on every module still without one, starting somewhere else each turn. */
async function pinAll(page, turn) {
  const cards = page.locator('#market .plan');
  const n = await cards.count();
  for (let i = 0; i < n; i++) {
    const card = cards.nth((turn + i) % n);
    if ((await card.getAttribute('aria-pressed')) !== 'true') await card.click();
  }
}

/** Takes one decision, if there is one to take. `tour`: also try everything else there is to press. */
async function decide(page, turn, tour) {
  if (await clickIf(page, '[data-do="uncover"]')) return true;
  if (await shown(page, '[data-do="tag"]')) {
    await pinAll(page, turn);
    if (tour) { await page.locator('[data-do="untag"]').click(); await note(page, `${tour} untag`); await pinAll(page, turn); }
    await page.locator('[data-do="tag"]').click();
    return true;
  }
  if (!(await shown(page, '[data-do="rest"], [data-do="end"], [data-do^="p-"]'))) return false;
  if (turn % 4 === 2 && await clickIf(page, '[data-do^="p-"]')) {
    if (await clickIf(page, '[data-do="place"]')) return true;
    await clickIf(page, '[data-do="cancel"]');
  }
  if (turn % 5 !== 3 && await shown(page, '[data-do="rest"]') && await clickIf(page, '#market .plan.live')) {
    if (await shown(page, '[data-do="place"]')) {
      if (tour) {
        for (const action of ['turn', 'flip', 'next']) { await page.locator(`[data-do="${action}"]`).click(); await note(page, `${tour} ${action}`); }
        await page.locator('#stage').focus();
        for (const key of ['ArrowLeft', 'ArrowUp', 'r', 'f', 'n', '+', '0']) await page.keyboard.press(key);
        await note(page, `${tour} keys`);
        const box = await page.locator('#space').boundingBox();
        await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.55, { steps: 8 });
        await page.mouse.up();
        await note(page, `${tour} drag`);
        await page.locator('[data-do="cancel"]').click();
        await page.locator('#market .plan.live').first().click();
      }
      // A spot that was turned by hand may not fit: take the next one.
      if (await clickIf(page, '[data-do="place"]')) return true;
      await clickIf(page, '[data-do="next"]');
      return clickIf(page, '[data-do="place"]');
    }
  }
  return (await clickIf(page, '[data-do="rest"]')) || clickIf(page, '[data-do="end"]');
}

/** Things to press that are no move: peeking, visiting, zooming, choosing a room. */
async function lookAround(page, label) {
  await page.locator('#market .plan').nth(2).hover();
  await note(page, `${label} hover`);
  await page.mouse.move(0, 0);
  await page.locator('#players .player').last().click();
  await note(page, `${label} visit`);
  await page.locator('#market .plan').first().click();
  await note(page, `${label} peek`);
  await page.locator('#players .player').first().click();
  for (const id of ['zoom-in', 'zoom-in', 'zoom-out']) await page.locator(`#${id}`).click();
  await note(page, `${label} zoom`);
  await page.locator('#zoom-fit').click();
  const box = await page.locator('#station .floors > g').first().boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await note(page, `${label} room`);
  if (await page.locator('#worth [data-best]').count()) await page.locator('#worth [data-best]').click();
}

/** Plays until the end. pages: everyone with a screen. Each counts its own turns, so that who is quicker makes no difference. */
async function play(pages, label, { tour = false, until } = {}) {
  const turns = pages.map(() => 0);
  const views = pages.map(() => []);
  const over = async () => (await Promise.all(pages.map((p) => shown(p, '#ending')))).every(Boolean);
  for (let idle = 0; idle < 40 && !until?.(turns[0]) && !(await over());) {
    let moved = false;
    for (const [i, page] of pages.entries()) {
      for (const p of pages) await settled(p);
      if (!(await shown(page, '[data-do="uncover"], [data-do="tag"], [data-do="rest"], [data-do="end"], [data-do^="p-"]'))) continue;
      const turn = turns[i];
      const name = `${label} ${turn}${pages.length > 1 ? ` p${i}` : ''}`;
      await note(page, name, views[i]);
      if (tour && turn === 4) await lookAround(page, label);
      if (await decide(page, turn, tour && (turn === 0 || turn === 1) ? name : '')) { moved = true; turns[i]++; }
    }
    idle = moved ? 0 : idle + 1;
    if (!moved) await pages[0].waitForTimeout(500);
  }
  trace.push(...views.flat());
  assert.ok(until?.(turns[0]) || (await over()), `${label}: the game got stuck at turn ${turns}.`);
}

/** Against one computer, with a reload halfway, to the end and into a new game. */
async function solo() {
  const page = await open();
  await note(page, 'solo lobby');
  await page.locator('#start').click();
  await play([page], 'solo', { tour: true, until: (turn) => turn >= 8 });
  await page.reload();
  await page.waitForSelector('#seats li');
  await note(page, 'solo back');
  await page.locator('#resume-button').click();
  await play([page], 'solo again');
  await note(page, 'solo end');
  await page.locator('#again').click();
  await note(page, 'solo lobby after');
  const code = await page.evaluate(() => localStorage.getItem('airtight-rating'));
  assert.equal(JSON.parse(code).count, 1, 'the game was rated');
}

/** Two people on one device, Airtight Classic. */
async function hotSeat() {
  const page = await open({ seed: 23, width: 390, scheme: 'dark', mode: 'empire' });
  await page.locator('[name="mode"][value="classic"]').check();
  await page.locator('#seats [data-remove]').click();
  await page.locator('#add-here').click();
  await page.locator('#seats input[data-name]').fill('Bea');
  await page.locator('#add-bot').click();
  await note(page, 'hotseat lobby');
  await page.locator('#start').click();
  await play([page], 'hotseat');
  await note(page, 'hotseat end');
}

/** A host, a guest and a computer. */
async function online() {
  const host = await open({ seed: 37 });
  await host.locator('#name').fill('Ada');
  await host.locator('#seats [data-remove]').click();
  await host.locator('#invite').click();
  const link = await host.locator('#invite-link').inputValue();
  const guest = await open({ seed: 41, address: link });
  await guest.locator('#name').fill('Bo');
  await guest.locator('#join-button').click();
  await host.locator('#seats li >> text=Bo').waitFor({ timeout: 20_000 });
  await host.locator('#add-bot').click();
  await guest.locator('#seats li').nth(2).waitFor({ timeout: 20_000 });
  await note(guest, 'online guest lobby');
  await host.locator('#start').click();
  await guest.locator('#table').waitFor({ timeout: 20_000 });
  await guest.locator('#shouts button').first().click();
  await host.locator('#banter', { hasText: 'Bo' }).waitFor({ timeout: 10_000 });
  await play([host, guest], 'online');
  await note(host, 'online host end');
  await note(guest, 'online guest end');
}

/** A host with a table that only guests and whoever is added can join. sit() brings a guest to it. */
async function hosting(seed) {
  const host = await open({ seed });
  await host.locator('#seats [data-remove]').click();
  await host.locator('#invite').click();
  const link = await host.locator('#invite-link').inputValue();
  const sit = async (seed, name) => {
    const guest = await open({ seed, address: link });
    await guest.locator('#name').fill(name);
    await guest.locator('#join-button').click();
    await guest.locator('#join-status', { hasText: "You're in" }).waitFor({ timeout: 20_000 });
    await host.locator(`#seats li >> text=${name}`).waitFor({ timeout: 20_000 });
    return guest;
  };
  return { host, sit };
}

/** A guest who leaves: from the lobby the seat goes, from a game a computer can play on. And a rating carried over. */
async function leaving() {
  const { host, sit } = await hosting(61);
  const early = await sit(67, 'Cy');
  // What a closing tab does, without the closing.
  await early.evaluate(() => dispatchEvent(new Event('beforeunload')));
  await host.locator('#seats li >> text=Cy').waitFor({ state: 'detached', timeout: 20_000 });
  await early.context().close();
  await note(host, 'leaving lobby');
  const guest = await sit(71, 'Di');
  // Guests hear of new names: the host's, and that of a second player on the host's device.
  await host.locator('#name').fill('Hal');
  await host.locator('#name').press('Tab');
  await guest.locator('#seats li >> text=Hal').waitFor({ timeout: 10_000 });
  await host.locator('#add-here').click();
  await host.locator('#seats input[data-name]').fill('Eve');
  await host.locator('#seats input[data-name]').press('Tab');
  await guest.locator('#seats li >> text=Eve').waitFor({ timeout: 10_000 });
  await host.locator('#seats [data-remove="2"]').click();
  await guest.locator('#seats li >> text=Eve').waitFor({ state: 'detached', timeout: 10_000 });
  await host.locator('#start').click();
  await guest.locator('#table').waitFor({ timeout: 20_000 });
  // Both pin their tags first: the host is only offered a computer for someone who is building.
  for (const page of [guest, host]) {
    await settled(page);
    await decide(page, 0);
  }
  await host.locator('#players .doing', { hasText: 'building' }).waitFor({ timeout: 20_000 });
  await guest.context().close();
  // Away after half a minute of silence; then the host may let a computer play for them.
  const replace = host.locator('[data-do="replace"]');
  for (let turn = 0; turn < 12 && !(await replace.isVisible()); turn++) {
    await settled(host);
    if (!(await decide(host, turn))) await host.locator('#players .doing >> text=away').waitFor({ timeout: 60_000 });
  }
  await replace.click({ timeout: 60_000 });
  await play([host], 'leaving', { until: (turn) => turn >= 3 });

  const other = await open({ seed: 73 });
  await other.locator('summary', { hasText: 'another device' }).click();
  await other.locator('#rating-code').fill('nonsense');
  await other.locator('#rating-load').click();
  await note(other, 'rating bad code');
  await other.locator('#rating-code').fill(Buffer.from(JSON.stringify({ rating: 1234, spread: 90, count: 3, games: [1, 2, 3].map((n) => ({ at: 0, rating: 1200 + 10 * n, change: 10, rivals: [{ name: 'Mr. Pemble', result: 1 }] })) })).toString('base64'));
  await other.locator('#rating-load').click();
  await other.locator('#rating-chart').hover();
  await note(other, 'rating good code');
}

/** A guest who is gone before pinning their tags doesn't stop the game. */
async function vanishing() {
  const { host, sit } = await hosting(89);
  const guest = await sit(97, 'Flo');
  await host.locator('#start').click();
  await guest.locator('#table').waitFor({ timeout: 20_000 });
  await guest.context().close();
  await settled(host);
  await decide(host, 0); // the host's own tags
  await host.locator('[data-do="replace"]').click({ timeout: 60_000 });
  await host.locator('#players .doing', { hasText: 'building' }).waitFor({ timeout: 20_000 });
  await play([host], 'vanishing', { until: (turn) => turn >= 3 });
}

/** With everything moving: tags and modules fly, numbers roll, confetti. Only errors count, so it is not in the trace. */
async function moving() {
  const page = await open({ seed: 83, motion: true });
  await page.locator('#add-bot').click();
  const before = trace.length;
  await page.locator('#start').click();
  await play([page], 'moving');
  trace.length = before;
}

/** The computer with its network, which runs in a worker. */
async function network() {
  const page = await open({ seed: 53, network: true });
  await page.locator('#start').click();
  await page.locator('#mind', { hasText: 'plays with its neural network' }).waitFor({ timeout: 90_000 });
  await play([page], 'network', { until: (turn) => turn >= 4 });
  trace.length -= trace.filter((t) => t.startsWith('=== network')).length; // the network's own games aren't seeded
}

const only = process.env.ONLY?.split(',');
for (const [name, run] of Object.entries({ solo, hotSeat, online, leaving, vanishing, moving, network })) {
  if (only && !only.includes(name)) continue;
  const start = Date.now();
  await run();
  console.log(`${name} ok (${Math.round((Date.now() - start) / 1000)} s)`);
}
await browser.close();
if (traceFile) writeFileSync(traceFile, `${trace.join('\n')}\n`);
assert.deepEqual(errors, []);
console.log(`ui ok: ${trace.length} views of the page`);
