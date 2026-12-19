// The /faces/ page: WhatsApp chat exports in, photos grouped by main face out.
// Everything stays in this tab.

import { BlobReader, BlobWriter, ZipWriter } from '@zip.js/zip.js/lib/zip-native.js';
import { cachedFile, cachedKeys, clearKeys } from '../gmr/model-cache.js';
import { cut } from './cluster.js';
import { FacePool } from './face-pool.js';
import { faceKey, makeGroups, pickMain } from './groups.js';
import { collectFiles, openSources, readSource } from './importer.js';

const MODELS = [
  {
    key: 'yunet-2023mar-3cc26e7',
    url: 'https://huggingface.co/opencv/face_detection_yunet/resolve/3cc26e7f1014a5ee5d74a42acee58bafc9d0a310/face_detection_yunet_2023mar.onnx',
    bytes: 232589,
  },
  {
    key: 'sface-2021dec-3d70824',
    url: 'https://huggingface.co/opencv/face_recognition_sface/resolve/3d7082438a6e4551e840c9b2bb60b71e8da4b524/face_recognition_sface_2021dec.onnx',
    bytes: 38696353,
  },
];
const SHOWN = 24; // thumbnails per group before "show all"
const PAGE = 200; // messages per page in the reader

const $ = (id) => document.getElementById(id);
const ui = {
  drop: $('drop'),
  pickFiles: $('pick-files'),
  pickFolder: $('pick-folder'),
  pickPhotos: $('pick-photos'),
  photos: $('photos'),
  files: $('files'),
  folder: $('folder'),
  chats: $('chats'),
  loadStatus: $('load-status'),
  run: $('run'),
  stop: $('stop'),
  reset: $('reset'),
  modelNote: $('model-note'),
  bar: $('bar'),
  runStatus: $('run-status'),
  results: $('results'),
  summary: $('summary'),
  threshold: $('threshold'),
  sender: $('sender'),
  chatFilterWrap: $('chat-filter-wrap'),
  chatFilter: $('chat-filter'),
  also: $('also'),
  merge: $('merge'),
  undo: $('undo'),
  dlAll: $('dl-all'),
  dlCsv: $('dl-csv'),
  dlStatus: $('dl-status'),
  groups: $('groups'),
  reader: $('reader'),
  rChat: $('r-chat'),
  rSearch: $('r-search'),
  rPerson: $('r-person'),
  rCount: $('r-count'),
  messages: $('messages'),
  rMore: $('r-more'),
  viewer: $('viewer'),
  vPos: $('v-pos'),
  vPrev: $('v-prev'),
  vNext: $('v-next'),
  vClose: $('v-close'),
  vFrame: $('v-frame'),
  vImg: $('v-img'),
  vWho: $('v-who'),
  vCaption: $('v-caption'),
  vFaces: $('v-faces'),
  vMove: $('v-move'),
  vDownload: $('v-download'),
  vContext: $('v-context'),
  vContextHead: $('v-context-head'),
  storage: $('storage'),
  clear: $('clear'),
};

const state = {
  sourceKeys: new Set(),
  chats: [], // {id, name, label, messages, authors, photoByFile: Map}
  photos: [],
  byFile: new Map(), // "name|size" → photo
  skipped: { videos: 0, stickers: 0 },
  models: null,
  pool: null,
  running: false,
  faces: [], // embedded faces in clustering order: {photo, i, key, emb}
  tree: null,
  labels: null,
  edits: { names: new Map(), merges: [], moves: new Map() },
  history: [],
  view: null,
  expanded: new Set(),
  selected: new Set(),
  viewer: null, // {list, index, url}
  readerShown: PAGE,
};

// ---------- small helpers ----------

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

const num = (n) => n.toLocaleString();
const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
const fmtDate = (d) => (d ? d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'unknown date');
const fmtDay = (d) => (d ? d.toLocaleDateString(undefined, { dateStyle: 'medium' }) : '?');

function setStatus(el, text, kind = '') {
  el.textContent = text;
  el.dataset.kind = kind;
}

function safeName(s, max = 60) {
  return (
    String(s || '')
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max) || 'unnamed'
  );
}

function stamp(d) {
  if (!d) return 'undated';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}`;
}

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// ---------- 1. reading exports ----------

async function addFiles(files) {
  if (!files.length) return;
  setStatus(ui.loadStatus, 'Reading…', 'busy');
  try {
    const sources = await openSources(files);
    let added = 0;
    let repeats = 0;
    for (const source of sources) {
      if (state.sourceKeys.has(source.key)) {
        repeats++;
        continue;
      }
      state.sourceKeys.add(source.key);
      const { chat, photos, skipped } = await readSource(source);
      state.skipped.videos += skipped.videos;
      state.skipped.stickers += skipped.stickers;
      let chatRec = null;
      if (chat) {
        chatRec = { id: state.chats.length, ...chat, photoByFile: new Map() };
        state.chats.push(chatRec);
      }
      let fresh = 0;
      for (const p of photos) {
        // The same file from two exports (or an export and its unzipped folder,
        // or two picks from a gallery) counts once.
        const dupe = state.byFile.get(`${p.entry.name}|${p.entry.size}`);
        if (dupe) {
          chatRec?.photoByFile.set(dupe.name, dupe);
          continue;
        }
        fresh++;
        const rec = {
          id: state.photos.length,
          chat: chatRec,
          msgIndex: p.msgIndex,
          entry: p.entry,
          name: p.entry.name,
          sender: p.sender,
          date: p.date,
          fallbackDate: p.fallbackDate || null,
          caption: p.caption,
          source: source.label,
          status: 'new',
          faces: [],
          main: -1,
          thumbUrl: null,
          group: null,
        };
        state.photos.push(rec);
        state.byFile.set(`${rec.name}|${rec.entry.size}`, rec);
        chatRec?.photoByFile.set(rec.name, rec);
      }
      if (!chat && !fresh) {
        if (photos.length) repeats++;
        continue;
      }
      added++;
      renderChat(source, chatRec, photos.length, fresh);
    }
    const waiting = state.photos.filter((p) => p.status === 'new').length;
    if (!added && repeats) setStatus(ui.loadStatus, 'Those are already here.');
    else if (!added && sources.length) setStatus(ui.loadStatus, 'Nothing to use in that: no chat text and no photos.', 'error');
    else setStatus(ui.loadStatus, waiting ? `${plural(waiting, 'photo')} ready for step 2.` : '');
    if (state.skipped.videos || state.skipped.stickers) {
      ui.loadStatus.textContent += ` Skipping ${plural(state.skipped.videos, 'video')} and ${plural(state.skipped.stickers, 'sticker')}.`;
    }
  } catch (e) {
    console.error(e);
    setStatus(ui.loadStatus, e.message || String(e), 'error');
  }
  updateButtons();
  renderReaderControls();
}

function renderChat(source, chat, nPhotos, fresh) {
  let main;
  let sub;
  if (chat) {
    const dated = chat.messages.filter((m) => m.date);
    const range = dated.length ? `${fmtDay(dated[0].date)} to ${fmtDay(dated[dated.length - 1].date)}` : '';
    main = chat.name;
    sub = `${plural(chat.messages.length, 'message')} from ${plural(chat.authors.length, 'person', 'people')}, ${plural(nPhotos, 'photo')}${range ? `, ${range}` : ''}`;
    if (!nPhotos && chat.messages.some((m) => /omitted|<Media/i.test(m.text))) {
      sub += '. This export has no media: export again and choose Attach Media / Include media.';
    }
  } else {
    main = source.label;
    sub = `${plural(fresh, 'photo')}${nPhotos > fresh ? ` (${num(nPhotos - fresh)} already added)` : ''}`;
  }
  ui.chats.append(h('li', {}, h('span', { text: main }), ' ', h('span', { class: 'sub', text: `· ${sub}` })));
}

for (const [btn, input] of [
  [ui.pickFiles, ui.files],
  [ui.pickPhotos, ui.photos],
  [ui.pickFolder, ui.folder],
]) {
  btn.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const files = await collectFiles(null, input.files);
    input.value = '';
    addFiles(files);
  });
}
ui.drop.addEventListener('dragover', (e) => {
  e.preventDefault();
  ui.drop.classList.add('over');
});
ui.drop.addEventListener('dragleave', () => ui.drop.classList.remove('over'));
ui.drop.addEventListener('drop', async (e) => {
  e.preventDefault();
  ui.drop.classList.remove('over');
  addFiles(await collectFiles(e.dataTransfer));
});

// ---------- 2. finding faces ----------

function updateButtons() {
  const waiting = state.photos.some((p) => p.status === 'new');
  ui.run.disabled = state.running || !waiting;
  ui.run.textContent = waiting && state.photos.some((p) => p.status !== 'new') ? 'Find faces in the new photos' : 'Find faces';
  ui.stop.hidden = !state.running;
  ui.reset.hidden = state.running || !state.photos.length;
  ui.merge.disabled = state.selected.size < 2;
  ui.undo.disabled = !state.history.length;
}

async function loadModels() {
  if (state.models) return state.models;
  const loaded = new Array(MODELS.length).fill(0);
  const total = MODELS.reduce((n, m) => n + m.bytes, 0);
  ui.bar.hidden = false;
  const blobs = await Promise.all(
    MODELS.map((m, i) =>
      cachedFile({
        ...m,
        onProgress: (l) => {
          loaded[i] = l;
          const sum = loaded.reduce((a, b) => a + b, 0);
          ui.bar.value = sum / total;
          setStatus(ui.runStatus, `Downloading the face models: ${(sum / 1e6).toFixed(1)} of ${(total / 1e6).toFixed(1)} MB`, 'busy');
        },
      }),
    ),
  );
  state.models = { det: blobs[0], rec: blobs[1] };
  showStorage();
  return state.models;
}

function poolSize() {
  const cores = navigator.hardwareConcurrency || 4;
  // Each worker holds its own copy of the models; phones get fewer.
  const phone = matchMedia('(pointer: coarse)').matches;
  const cap = phone || (navigator.deviceMemory && navigator.deviceMemory <= 4) ? 2 : 4;
  return Math.max(1, Math.min(cap, cores - 1));
}

async function run() {
  const todo = state.photos.filter((p) => p.status === 'new');
  if (!todo.length || state.running) return;
  state.running = true;
  updateButtons();
  try {
    const models = await loadModels();
    if (!state.pool) {
      setStatus(ui.runStatus, 'Starting the face models…', 'busy');
      const pool = new FacePool(poolSize());
      await pool.init(models.det, models.rec);
      state.pool = pool;
    }
    ui.bar.hidden = false;
    ui.bar.value = 0;
    const t0 = performance.now();
    let done = 0;
    let faces = 0;
    const tick = () => {
      ui.bar.value = done / todo.length;
      const secs = (performance.now() - t0) / 1000;
      const rate = done / secs;
      const left = rate > 0 ? (todo.length - done) / rate : 0;
      const eta = done > 3 ? `, about ${left < 90 ? `${Math.ceil(left)} s` : `${Math.ceil(left / 60)} min`} left` : '';
      setStatus(ui.runStatus, `${num(done)} of ${plural(todo.length, 'photo')}, ${plural(faces, 'face')} so far${eta}`, 'busy');
    };
    tick();
    await Promise.all(
      todo.map((p) =>
        state.pool
          .process(() => p.entry.blob())
          .then((r) => {
            p.w = r.w;
            p.h = r.h;
            p.thumbUrl = URL.createObjectURL(r.thumb);
            p.faces = r.faces.map((f) => ({ ...f, thumb: undefined, thumbUrl: f.thumb ? URL.createObjectURL(f.thumb) : null }));
            if (!p.date) p.date = r.taken ? new Date(r.taken) : p.fallbackDate;
            p.main = pickMain(p.faces, p.w, p.h);
            p.status = 'done';
            faces += p.faces.length;
          })
          .catch((e) => {
            if (e.message === 'stopped') return;
            p.status = 'failed';
            p.error = e.message;
          })
          .finally(() => {
            done++;
            tick();
          }),
      ),
    );
    const secs = (performance.now() - t0) / 1000;
    const stopped = todo.some((p) => p.status === 'new');
    setStatus(
      ui.runStatus,
      `${stopped ? 'Stopped after' : 'Done:'} ${plural(todo.filter((p) => p.status !== 'new').length, 'photo')} in ${secs.toFixed(0)} s, ${plural(faces, 'face')} found. Grouping…`,
      'busy',
    );
    await regroup();
    setStatus(ui.runStatus, ui.runStatus.textContent.replace(' Grouping…', ''));
  } catch (e) {
    console.error(e);
    setStatus(ui.runStatus, e.message || String(e), 'error');
  } finally {
    ui.bar.hidden = true;
    state.running = false;
    updateButtons();
  }
}

ui.run.addEventListener('click', run);
ui.stop.addEventListener('click', () => {
  // Stop the workers; the photos not reached stay "new" and can be run later.
  state.pool?.terminate();
  state.pool = null;
});
ui.reset.addEventListener('click', () => {
  if (!confirm('Forget all chats, photos and groups on this page?')) return;
  location.reload();
});

// ---------- 3. grouping ----------

async function regroup() {
  const faces = [];
  for (const p of state.photos) {
    if (p.status !== 'done') continue;
    p.faces.forEach((f, i) => {
      if (f.emb) faces.push({ photo: p, i, key: faceKey(p.id, i), emb: f.emb });
    });
  }
  const dim = 128;
  const emb = new Float32Array(faces.length * dim);
  faces.forEach((f, i) => emb.set(f.emb, i * dim));
  const worker = new Worker(new URL('./cluster-worker.js', import.meta.url), { type: 'module' });
  state.tree = await new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => resolve(data);
    worker.onerror = (e) => reject(new Error(`grouping failed (${e.message || 'out of memory?'})`));
    worker.postMessage({ emb, n: faces.length, dim }, [emb.buffer]);
  }).finally(() => worker.terminate());
  state.faces = faces;
  recut();
}

function recut() {
  if (!state.tree) return;
  state.labels = cut(state.tree, +ui.threshold.value);
  render();
}

let raf = 0;
ui.threshold.addEventListener('input', () => {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(recut);
});
for (const el of [ui.sender, ui.chatFilter]) el.addEventListener('change', render);
ui.also.addEventListener('change', render);

function edit(fn) {
  const e = state.edits;
  state.history.push({ names: new Map(e.names), merges: [...e.merges], moves: new Map(e.moves) });
  fn(e);
  render();
}

ui.undo.addEventListener('click', () => {
  const prev = state.history.pop();
  if (prev) state.edits = prev;
  render();
});

ui.merge.addEventListener('click', () => {
  const keys = [...state.selected];
  if (keys.length < 2) return;
  edit((e) => {
    for (const k of keys.slice(1)) e.merges.push([keys[0], k]);
  });
  state.selected.clear();
  updateButtons();
});

function visible(p) {
  const s = ui.sender.value;
  const c = ui.chatFilter.value;
  return (!s || p.sender === s) && (c === '' || String(p.chat?.id) === c);
}

function groupName(g, i) {
  return g.name || `person ${i + 1}`;
}

function render() {
  if (!state.labels) return;
  const view = makeGroups(state.photos, state.faces, state.labels, state.edits);
  state.view = view;
  view.people.forEach((g, i) => (g.title = groupName(g, i)));
  ui.results.hidden = false;
  for (const k of state.selected) if (!view.people.some((g) => g.rep === k)) state.selected.delete(k);

  const done = state.photos.filter((p) => p.status !== 'new');
  const withFace = done.filter((p) => p.main >= 0).length;
  const inPeople = view.people.reduce((n, g) => n + g.photos.length, 0);
  const fromChats = done.filter((p) => p.chat).length;
  const where = !state.chats.length
    ? ''
    : fromChats === done.length
      ? ` from ${plural(state.chats.length, 'chat')}`
      : ` (${num(fromChats)} from ${plural(state.chats.length, 'chat')}, ${num(done.length - fromChats)} other)`;
  ui.summary.textContent =
    `${plural(done.length, 'photo')}${where}. ` +
    `${num(withFace)} have a face: ${num(inPeople)} in ${plural(view.people.length, 'group')}, ` +
    `${num(view.unsorted.length)} of someone seen only once. ${num(view.noFace.length)} without a face` +
    (view.failed.length ? `, ${num(view.failed.length)} that wouldn't open.` : '.');

  fillSelect(ui.sender, [...new Set(state.photos.map((p) => p.sender).filter(Boolean))].sort(), 'anyone');
  ui.chatFilterWrap.hidden = state.chats.length < 2;
  fillSelect(ui.chatFilter, state.chats.map((c) => [String(c.id), c.name]), 'any chat');

  const frag = document.createDocumentFragment();
  view.people.forEach((g) => {
    const list = g.photos.filter(visible);
    const also = ui.also.checked ? g.also.filter(visible) : [];
    if (!list.length && !also.length) return;
    frag.append(groupSection(g, list, also));
  });
  const special = [
    ['seen once', 'unsorted', view.unsorted, 'A face that matches no one else here.'],
    ['no face', 'noface', view.noFace, 'No face, or only faces too small to recognize.'],
    ["wouldn't open", 'failed', view.failed, 'This browser could not decode these files.'],
  ];
  for (const [title, key, photos, info] of special) {
    const list = photos.filter(visible);
    if (list.length) frag.append(specialSection(title, key, list, info));
  }
  ui.groups.replaceChildren(frag);
  updateButtons();
  renderReaderControls();
  renderReader();
  if (state.viewer && ui.viewer.open) showViewerPhoto();
}

function fillSelect(sel, items, anyLabel) {
  const value = sel.value;
  sel.replaceChildren(
    h('option', { value: '', text: anyLabel }),
    ...items.map((it) => (Array.isArray(it) ? h('option', { value: it[0], text: it[1] }) : h('option', { value: it, text: it }))),
  );
  sel.value = [...sel.options].some((o) => o.value === value) ? value : '';
}

function thumbGrid(list, key, also = []) {
  const all = [...list.map((p) => [p, false]), ...also.map((p) => [p, true])];
  const photos = all.map(([p]) => p);
  const open = state.expanded.has(key);
  const shown = open ? all : all.slice(0, SHOWN);
  const grid = h(
    'div',
    { class: 'grid' },
    shown.map(([p, isAlso]) => thumbButton(p, photos, isAlso)),
  );
  const more =
    all.length > SHOWN
      ? h('button', {
          class: 'more',
          text: open ? 'Show fewer' : `Show all ${num(all.length)}`,
          onclick: () => {
            if (open) state.expanded.delete(key);
            else state.expanded.add(key);
            render();
          },
        })
      : null;
  return [grid, more];
}

function thumbButton(p, list, isAlso = false) {
  const label = `${p.sender || 'unknown sender'}, ${fmtDate(p.date)}${isAlso ? ' (not the main face)' : ''}`;
  return h(
    'button',
    { class: `thumb${isAlso ? ' also' : ''}`, title: label, 'aria-label': label, onclick: () => openViewer(list, list.indexOf(p)) },
    p.thumbUrl ? h('img', { src: p.thumbUrl, alt: '', loading: 'lazy', decoding: 'async' }) : h('span', { class: 'm-file', text: p.name }),
  );
}

function groupSection(g, list, also) {
  const rep = repFace(g.rep);
  const top = countBy(g.photos, (p) => p.sender)[0]?.[0];
  const name = h('input', {
    class: 'name',
    value: g.title,
    'aria-label': 'name for this person',
    onchange: (e) => {
      const v = e.target.value.trim();
      edit((ed) => {
        if (v) ed.names.set(g.rep, v);
        else ed.names.delete(g.rep);
      });
    },
    onkeydown: (e) => e.key === 'Enter' && e.target.blur(),
  });
  const pick = h('input', {
    type: 'checkbox',
    checked: state.selected.has(g.rep),
    onchange: (e) => {
      if (e.target.checked) state.selected.add(g.rep);
      else state.selected.delete(g.rep);
      updateButtons();
    },
  });
  return h(
    'section',
    { class: 'group' },
    h(
      'div',
      { class: 'g-head' },
      rep?.thumbUrl ? h('img', { class: 'avatar', src: rep.thumbUrl, alt: '' }) : null,
      name,
      h('span', {
        class: 'g-info',
        text: `${plural(g.photos.length, 'photo')}${g.also.length ? `, also in ${num(g.also.length)}` : ''}${top ? ` · most from ${top}` : ''}`,
      }),
      h(
        'span',
        { class: 'g-actions' },
        h('label', { class: 'inline' }, pick, 'select'),
        h('button', { text: 'Download', onclick: () => downloadGroup(g) }),
      ),
    ),
    thumbGrid(list, g.rep, also),
  );
}

function specialSection(title, key, list, info) {
  return h(
    'section',
    { class: 'group special' },
    h('div', { class: 'g-head' }, h('h3', { text: title }), h('span', { class: 'g-info', text: `${plural(list.length, 'photo')} · ${info}` })),
    thumbGrid(list, key),
  );
}

function repFace(key) {
  if (!key) return null;
  const [pid, i] = key.split(':').map(Number);
  return state.photos[pid]?.faces[i] || null;
}

function countBy(list, fn) {
  const m = new Map();
  for (const x of list) {
    const k = fn(x);
    if (k) m.set(k, (m.get(k) || 0) + 1);
  }
  return [...m].sort((a, b) => b[1] - a[1]);
}

// ---------- the photo viewer ----------

function openViewer(list, index) {
  state.viewer = { list, index, url: null };
  if (!ui.viewer.open) ui.viewer.showModal();
  showViewerPhoto();
}

async function showViewerPhoto() {
  const v = state.viewer;
  const p = v.list[v.index];
  ui.vPos.textContent = `${num(v.index + 1)} / ${num(v.list.length)} · ${p.name}`;
  ui.vPrev.disabled = v.index === 0;
  ui.vNext.disabled = v.index === v.list.length - 1;
  const who = p.chat
    ? [p.sender ? `Sent by ${p.sender}` : 'Sender unknown', `in ${p.chat.name}`, fmtDate(p.date)]
    : [`From ${p.source}`, fmtDate(p.date)];
  ui.vWho.textContent = who.join(', ');
  ui.vCaption.textContent = p.caption || '';

  const nFaces = p.faces.length;
  const small = p.faces.filter((f) => !f.emb).length;
  ui.vFaces.textContent =
    p.status === 'failed'
      ? `Couldn't open: ${p.error}`
      : p.status !== 'done'
        ? 'Not looked at yet.'
        : nFaces
          ? `${plural(nFaces, 'face')}${small ? `, ${num(small)} too small to recognize` : ''}. The main one is outlined in color.`
          : 'No faces found.';

  // move-to menu
  const people = state.view?.people || [];
  const current = state.edits.moves.has(p.id) ? state.edits.moves.get(p.id) : 'auto';
  ui.vMove.replaceChildren(
    h('option', { value: 'auto', text: 'automatic' }),
    ...people.map((g) => h('option', { value: g.rep, text: g.title })),
    h('option', { value: 'none', text: 'nobody: "seen once"' }),
  );
  ui.vMove.value = current === null ? 'none' : current;
  ui.vMove.disabled = p.main < 0;

  // photo and face boxes
  if (v.url) URL.revokeObjectURL(v.url);
  v.url = null;
  ui.vFrame.querySelectorAll('.box').forEach((b) => b.remove());
  ui.vImg.src = p.thumbUrl || '';
  const token = (v.token = {});
  try {
    const blob = await p.entry.blob();
    if (state.viewer?.token !== token) return;
    v.url = URL.createObjectURL(blob);
    ui.vImg.src = v.url;
  } catch {
    // keep the thumbnail
  }
  if (p.w) {
    p.faces.forEach((f, i) => {
      ui.vFrame.append(
        h('div', {
          class: `box${i === p.main ? ' main' : ''}`,
          style: `left:${(100 * f.x) / p.w}%;top:${(100 * f.y) / p.h}%;width:${(100 * f.w) / p.w}%;height:${(100 * f.h) / p.h}%`,
        }),
      );
    });
  }

  // the messages around it
  ui.vContext.replaceChildren();
  ui.vContext.hidden = ui.vContextHead.hidden = !p.chat;
  if (p.chat && p.msgIndex >= 0) {
    const ms = p.chat.messages;
    for (let i = Math.max(0, p.msgIndex - 4); i <= Math.min(ms.length - 1, p.msgIndex + 4); i++) {
      ui.vContext.append(messageItem(p.chat, ms[i], i === p.msgIndex));
    }
  } else if (p.chat) {
    ui.vContext.append(h('li', { class: 'm-sys', text: 'This photo is not mentioned in the chat text.' }));
  }
}

ui.vPrev.addEventListener('click', () => step(-1));
ui.vNext.addEventListener('click', () => step(1));
ui.vClose.addEventListener('click', () => ui.viewer.close());
ui.viewer.addEventListener('close', () => {
  if (state.viewer?.url) URL.revokeObjectURL(state.viewer.url);
  state.viewer = null;
  ui.vImg.removeAttribute('src');
});
ui.viewer.addEventListener('click', (e) => {
  if (e.target === ui.viewer) ui.viewer.close(); // backdrop
});
document.addEventListener('keydown', (e) => {
  if (!ui.viewer.open || e.target.tagName === 'SELECT') return;
  if (e.key === 'ArrowLeft') step(-1);
  if (e.key === 'ArrowRight') step(1);
});
function step(d) {
  const v = state.viewer;
  if (!v) return;
  const i = v.index + d;
  if (i < 0 || i >= v.list.length) return;
  v.index = i;
  showViewerPhoto();
}
ui.vMove.addEventListener('change', () => {
  const p = state.viewer?.list[state.viewer.index];
  if (!p) return;
  const val = ui.vMove.value;
  edit((e) => {
    if (val === 'auto') e.moves.delete(p.id);
    else e.moves.set(p.id, val === 'none' ? null : val);
  });
});
ui.vDownload.addEventListener('click', async () => {
  const p = state.viewer?.list[state.viewer.index];
  if (p) saveBlob(await p.entry.blob(), p.name);
});

// ---------- reading the chat ----------

function messageItem(chat, m, here = false) {
  const photos = m.files.map((f) => chat.photoByFile.get(f)).filter(Boolean);
  const others = m.files.filter((f) => !chat.photoByFile.has(f));
  const list = photos;
  return h(
    'li',
    { class: here ? 'here' : '' },
    h('div', { class: 'm-head' }, m.author ? h('b', { text: m.author }) : null, m.author ? ' · ' : '', fmtDate(m.date)),
    m.text ? h('div', { class: m.author ? 'm-text' : 'm-text m-sys', text: m.text }) : null,
    photos.length ? h('div', { class: 'm-photos' }, photos.map((p) => thumbButton(p, list))) : null,
    others.length ? h('div', { class: 'm-file', text: others.join(', ') }) : null,
  );
}

function renderReaderControls() {
  ui.reader.hidden = !state.chats.length;
  if (!state.chats.length) return;
  const value = ui.rChat.value;
  ui.rChat.replaceChildren(...state.chats.map((c) => h('option', { value: String(c.id), text: c.name })));
  if ([...ui.rChat.options].some((o) => o.value === value)) ui.rChat.value = value;
  const people = state.view?.people || [];
  fillSelect(ui.rPerson, people.map((g) => [g.rep, g.title]), 'anyone or no one');
}

function renderReader() {
  const chat = state.chats[+ui.rChat.value || 0];
  if (!chat) return;
  const q = ui.rSearch.value.trim().toLowerCase();
  const person = ui.rPerson.value;
  const g = person ? state.view?.people.find((x) => x.rep === person) : null;
  const inGroup = g ? new Set([...g.photos, ...g.also]) : null;
  const hits = [];
  chat.messages.forEach((m) => {
    if (q && !`${m.author || ''} ${m.text}`.toLowerCase().includes(q)) return;
    if (inGroup && !m.files.some((f) => inGroup.has(chat.photoByFile.get(f)))) return;
    hits.push(m);
  });
  const shown = hits.slice(0, state.readerShown);
  ui.rCount.textContent = `${plural(hits.length, 'message')}${hits.length > shown.length ? `, showing the first ${num(shown.length)}` : ''}`;
  ui.messages.replaceChildren(...shown.map((m) => messageItem(chat, m)));
  ui.rMore.hidden = hits.length <= shown.length;
}

for (const el of [ui.rChat, ui.rPerson]) {
  el.addEventListener('change', () => {
    state.readerShown = PAGE;
    renderReader();
  });
}
let searchTimer = 0;
ui.rSearch.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.readerShown = PAGE;
    renderReader();
  }, 200);
});
ui.rMore.addEventListener('click', () => {
  state.readerShown += PAGE;
  renderReader();
});

// ---------- downloads ----------

async function zipPhotos(items, zipName) {
  if (!items.length) return;
  ui.dlStatus.textContent = `Packing ${plural(items.length, 'photo')}…`;
  try {
    const writer = new ZipWriter(new BlobWriter('application/zip'), { level: 0, bufferedWrite: true });
    const used = new Set();
    let n = 0;
    for (const { p, folder } of items) {
      let name = `${folder ? `${safeName(folder)}/` : ''}${stamp(p.date)} ${safeName(p.sender || 'unknown', 30)} ${safeName(p.name, 80)}`;
      while (used.has(name)) name = name.replace(/(\.\w+)?$/, '_$1');
      used.add(name);
      await writer.add(name, new BlobReader(await p.entry.blob()), { lastModDate: p.date || new Date() });
      if (++n % 25 === 0) ui.dlStatus.textContent = `Packing ${num(n)} of ${plural(items.length, 'photo')}…`;
    }
    saveBlob(await writer.close(), zipName);
    ui.dlStatus.textContent = '';
  } catch (e) {
    console.error(e);
    ui.dlStatus.textContent = `Couldn't make the zip: ${e.message}`;
  }
}

function downloadGroup(g) {
  zipPhotos(
    g.photos.filter(visible).map((p) => ({ p, folder: '' })),
    `${safeName(g.title)}.zip`,
  );
}

ui.dlAll.addEventListener('click', () => {
  const v = state.view;
  if (!v) return;
  const items = [];
  for (const g of v.people) for (const p of g.photos) if (visible(p)) items.push({ p, folder: g.title });
  for (const p of v.unsorted) if (visible(p)) items.push({ p, folder: 'seen once' });
  for (const p of v.noFace) if (visible(p)) items.push({ p, folder: 'no face' });
  zipPhotos(items, 'whatsapp-photos-by-face.zip');
});

ui.dlCsv.addEventListener('click', () => {
  const v = state.view;
  if (!v) return;
  const groupOf = new Map();
  for (const g of v.people) for (const p of g.photos) groupOf.set(p, g.title);
  for (const p of v.unsorted) groupOf.set(p, 'seen once');
  for (const p of v.noFace) groupOf.set(p, 'no face');
  for (const p of v.failed) groupOf.set(p, "wouldn't open");
  const esc = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const rows = [['file', 'chat', 'sender', 'date', 'caption', 'group', 'faces', 'main_face_x', 'main_face_y', 'main_face_w', 'main_face_h']];
  for (const p of state.photos) {
    if (p.status === 'new') continue;
    const f = p.faces[p.main];
    rows.push([
      p.name,
      p.chat?.name || p.source,
      p.sender || '',
      p.date ? p.date.toISOString() : '',
      p.caption || '',
      groupOf.get(p) || '',
      p.faces.length,
      ...(f ? [f.x, f.y, f.w, f.h].map((x) => Math.round(x)) : ['', '', '', '']),
    ]);
  }
  const csv = rows.map((r) => r.map(esc).join(',')).join('\r\n');
  saveBlob(new Blob(['\ufeff' + csv], { type: 'text/csv' }), 'whatsapp-photos-by-face.csv');
});

// ---------- model storage ----------

async function showStorage() {
  const have = await cachedKeys(MODELS);
  const mb = MODELS.filter((m) => have.has(m.key)).reduce((n, m) => n + m.bytes, 0) / 1e6;
  ui.storage.textContent = have.size ? `The face models (${mb.toFixed(0)} MB) are stored in this browser.` : 'No model files are stored in this browser.';
  ui.clear.hidden = !have.size;
  if (have.size === MODELS.length) ui.modelNote.textContent = 'The face models are already in this browser.';
}

ui.clear.addEventListener('click', async () => {
  await clearKeys(MODELS.map((m) => m.key));
  state.models = null;
  showStorage();
});

showStorage();
updateButtons();
