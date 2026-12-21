// The /gmr/ page: photo in, GNM head mesh out, all on this device.

import { FitWorker } from './fit-client.js';
import { fitterModel } from './fitter.js';
import { FaceDetector } from './detector.js';
import { GmrModel } from './gmr-model.js';
import { Gnm } from './gnm.js';
import { cachedFile, cachedKeys, clearCache, gb } from './model-cache.js';
import { cropIntrinsics, defaultIntrinsics, extractCrop, roiFromBox } from './roi.js';
import { MeshViewer } from './viewer.js';

const MAX_SIDE = 4096; // bigger photos are scaled down first; the camera model is resolution-free
const MAX_PHOTOS = 8; // photos of one person, the main one included

const $ = (id) => document.getElementById(id);
const ui = {
  gpu: $('gpu-status'),
  accel: $('accel'),
  memory: $('memory'),
  crashNote: $('crash-note'),
  load: $('load'),
  loadNote: $('load-note'),
  bar: $('bar'),
  barText: $('bar-text'),
  pick: $('pick'),
  file: $('file'),
  drop: $('drop'),
  status: $('status'),
  result: $('result'),
  stage: $('stage'),
  drag: $('drag'),
  mode: $('mode'),
  opacity: $('opacity'),
  wire: $('wire'),
  landmarks: $('landmarks'),
  auto: $('auto'),
  times: $('times'),
  crop: $('crop'),
  dlObj: $('dl-obj'),
  dlJson: $('dl-json'),
  dlPng: $('dl-png'),
  refined: $('refined'),
  more: $('more'),
  addMore: $('add-more'),
  moreFiles: $('more-files'),
  moreStatus: $('more-status'),
  thumbs: $('thumbs'),
  dlFace: $('dl-face'),
  storage: $('storage'),
  clear: $('clear'),
};

const state = {
  manifest: null,
  landmarkVertices: null, // GNM vertex index of each GLR landmark
  models: null, // {detector, gmr, gnm}
  loading: false,
  photo: null, // {bitmap, data: ImageData, name}
  region: null,
  result: null,
  busy: false,
  viewer: null,
  fitter: null, // FitWorker
  // Photos of one person. photos[0] is the main photo.
  // {photos: [{name, bitmap, det, roi, K, gmrParams, gmrVerts, fitGmr, params, verts, fitRefined, thumb, tDetect, tGmr, tGnm}],
  //  identity: Float32Array|null, tFit: ms|null, current: index shown}
  set: null,
};

function sources(manifest) {
  return [
    {
      key: 'glr-v4-small-e7139c9',
      label: 'face landmarks (GLR v4 small)',
      url: 'https://huggingface.co/google/glr-v4/resolve/e7139c988ea7c1c6f0fc481fc0a5d7198f0f217a/v4_0/tflite/glr_head_small/model.tflite',
      bytes: 33359088,
    },
    {
      key: 'gnm-v4-head-e79c193',
      label: 'head model (GNM v4)',
      url: 'https://huggingface.co/google/gnm-v4/resolve/e79c193317f634d9d608118cd15035fe7ed69a03/v4_0/gnm_head.npz',
      bytes: 53838789,
    },
    {
      key: 'gmr-v4-d035e28',
      label: 'mesh regressor (GMR v4)',
      url: manifest.source.url,
      bytes: manifest.source.bytes,
    },
  ];
}

function progress(fraction, text) {
  ui.bar.hidden = fraction == null;
  if (fraction != null) ui.bar.value = fraction;
  ui.barText.textContent = text || '';
}

function setStatus(text, kind = '') {
  ui.status.textContent = text;
  ui.status.dataset.kind = kind;
}

// Mobile browsers kill a tab that uses too much memory, with no error the page
// can catch. Note each memory-heavy step in localStorage and clear it when the
// step ends or the page is closed normally. A note still there on the next
// visit means the tab died during that step.
const GUARD_KEY = 'gmr-unfinished-step';

function guard(stage) {
  try {
    localStorage.setItem(GUARD_KEY, JSON.stringify({ stage, memory: ui.memory.value, accel: ui.accel.value }));
  } catch {
    // storage unavailable
  }
}

function unguard() {
  try {
    localStorage.removeItem(GUARD_KEY);
  } catch {
    // storage unavailable
  }
}

function checkPreviousCrash() {
  let prev = null;
  try {
    prev = JSON.parse(localStorage.getItem(GUARD_KEY) || 'null');
  } catch {
    // ignore
  }
  unguard();
  if (!prev?.stage) return;
  let change;
  if (prev.memory === 'all') {
    ui.memory.value = 'one';
    change = 'Switched back to loading one piece at a time, which needs much less memory.';
  } else if (prev.accel === 'webgpu') {
    ui.accel.value = 'wasm';
    change = 'It was already loading one piece at a time, so it now runs on the CPU instead of the GPU.';
  } else {
    change = 'Close other tabs and apps to free memory, then try again.';
  }
  ui.crashNote.textContent = `Last time, the page stopped while ${prev.stage}, probably because the tab ran out of memory. ${change}`;
  ui.crashNote.hidden = false;
}

const fmtMs = (ms) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);

async function checkGpu() {
  if (!navigator.gpu) {
    ui.gpu.textContent = 'WebGPU is not available in this browser. It can still run on the CPU, which takes several seconds per photo.';
    ui.gpu.dataset.kind = 'warn';
    ui.accel.value = 'wasm';
    return;
  }
  try {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('no adapter');
    const info = adapter.info || {};
    const name = [info.vendor, info.architecture, info.description].filter(Boolean).join(' ') || 'GPU';
    const maxBuf = adapter.limits.maxBufferSize;
    ui.gpu.textContent = `WebGPU is available (${name}, max buffer ${gb(maxBuf)}).`;
    ui.gpu.dataset.kind = 'ok';
  } catch {
    ui.gpu.textContent = 'WebGPU is enabled but no GPU adapter was found. It can still run on the CPU, which takes several seconds per photo.';
    ui.gpu.dataset.kind = 'warn';
    ui.accel.value = 'wasm';
  }
}

async function refreshCacheInfo() {
  const list = sources(state.manifest);
  const cached = await cachedKeys(list);
  const total = list.reduce((n, s) => n + s.bytes, 0);
  const missing = list.filter((s) => !cached.has(s.key)).reduce((n, s) => n + s.bytes, 0);
  if (!state.models && !state.loading) {
    ui.load.textContent = missing === 0 ? 'Load the models (already downloaded)' : `Download and load the models (${gb(missing)})`;
  }
  ui.loadNote.textContent =
    missing === 0
      ? `All ${gb(total)} of model files are stored in this browser.`
      : missing < total
        ? `${gb(total - missing)} already stored; the rest downloads from Hugging Face and is kept for next time.`
        : `Downloads once from Hugging Face, then stays in this browser's storage for next time.`;
  const est = await navigator.storage?.estimate?.();
  ui.storage.textContent = est ? `This site is using ${gb(est.usage)} of browser storage.` : '';
}

async function loadModels() {
  if (state.loading || state.models) return;
  state.loading = true;
  ui.load.disabled = true;
  ui.accel.disabled = true;
  ui.memory.disabled = true;
  const accelerator = ui.accel.value;
  const keepLoaded = ui.memory.value === 'all';
  const wasmDir = new URL('/litert/', location.href).href;
  const list = sources(state.manifest);
  const blobs = {};
  let detector, gmr, gnm, fitter;
  try {
    // 1. Download (or open) the three files.
    const total = list.reduce((n, s) => n + s.bytes, 0);
    let before = 0;
    for (const s of list) {
      blobs[s.key] = await cachedFile({
        key: s.key,
        url: s.url,
        bytes: s.bytes,
        onProgress: (loaded) =>
          progress(((before + loaded) / total) * 0.5, `Downloading the ${s.label}: ${gb(before + loaded)} of ${gb(total)}`),
      });
      before += s.bytes;
    }
    // 2. Load them.
    progress(0.5, 'Loading the head model');
    gnm = await Gnm.load(blobs['gnm-v4-head-e79c193']);
    fitter = new FitWorker(fitterModel(gnm, state.landmarkVertices));
    progress(keepLoaded ? 0.52 : 0.9, 'Loading the face landmark model');
    guard('loading the face landmark model');
    detector = await FaceDetector.create({ blob: blobs['glr-v4-small-e7139c9'], wasmDir });
    gmr = await GmrModel.create({
      manifest: state.manifest,
      baseUrl: new URL('/gmr/', location.href).href,
      source: blobs['gmr-v4-d035e28'],
      wasmDir,
      accelerator,
      keepLoaded,
      onStage: guard,
      onProgress: (f, text) => progress(0.55 + 0.45 * f, `Loading the mesh regressor. ${text}`),
    });
    unguard();
    state.models = { detector, gnm, gmr };
    state.fitter = fitter;
    progress(null, '');
    ui.load.textContent = 'Models loaded';
    setStatus(state.photo ? '' : 'Ready. Pick a photo.', 'ok');
    ui.pick.disabled = false;
    if (state.photo) run();
  } catch (e) {
    detector?.dispose();
    gmr?.dispose();
    fitter?.terminate();
    console.error(e);
    progress(null, '');
    setStatus(explain(e), 'error');
    ui.load.disabled = false;
    ui.accel.disabled = false;
    ui.memory.disabled = false;
  } finally {
    unguard();
    state.loading = false;
    refreshCacheInfo();
  }
}

function explain(e) {
  const msg = String(e?.message || e);
  if (/out of memory|Aborted|allocation|RangeError/i.test(msg)) {
    return ui.memory.value === 'all'
      ? `Ran out of memory (${msg}). Reload the page, choose "one piece at a time" under step 1, and try again.`
      : `Ran out of memory (${msg}). Close other tabs and apps, reload the page, and try again.`;
  }
  if (/lost/i.test(msg)) return `The GPU stopped responding (${msg}). Reload the page and try again.`;
  return msg;
}

const nameOf = (file) => file.name.replace(/\.[^.]+$/, '') || 'photo';

/** Decode a photo like the main one: scaled to MAX_SIDE, upright, as ImageData. */
async function decodeImage(file) {
  let bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  if (scale < 1) {
    const w = Math.round(bitmap.width * scale), h = Math.round(bitmap.height * scale);
    bitmap.close();
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image', resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
  }
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  return { bitmap, data: ctx.getImageData(0, 0, bitmap.width, bitmap.height) };
}

async function openPhoto(file) {
  if (!file || !file.type.startsWith('image/')) {
    setStatus('That file is not an image.', 'error');
    return;
  }
  if (state.busy) {
    setStatus('Wait for the current step to finish, then choose the photo again.', 'error');
    return;
  }
  let decoded;
  try {
    decoded = await decodeImage(file);
  } catch {
    setStatus('This browser could not decode that image. Try a JPEG or PNG.', 'error');
    return;
  }
  const { bitmap, data } = decoded;
  state.photo?.bitmap.close();
  state.set?.photos.slice(1).forEach((p) => p.bitmap.close());
  state.set = null;
  state.photo = { bitmap, data, name: nameOf(file) };
  state.region = null;
  state.result = null;
  ui.result.hidden = false;
  ui.drop.classList.add('has-photo');
  state.viewer ||= new MeshViewer(ui.stage);
  state.viewer.setPhoto(bitmap);
  setDownloads(false);
  ui.times.textContent = '';
  ui.crop.getContext('2d').clearRect(0, 0, 252, 252);
  ui.more.hidden = true;
  ui.moreStatus.textContent = '';
  refreshThumbs();
  ui.refined.checked = true;
  ui.refined.disabled = true;
  if (state.models) run();
  else setStatus('Photo ready. Load the models to run it.', '');
}

/** Disable the controls that would change the photos while a step runs. */
function setBusy(on) {
  ui.pick.disabled = on;
  ui.addMore.disabled = on;
  ui.auto.disabled = on || !state.region;
  for (const b of ui.thumbs.querySelectorAll('button')) b.disabled = on;
}

/**
 * Find the face in one photo and run GMR on it. Returns null if there is no face.
 * `region` limits the search (main photo only). `onText` gets status messages.
 */
async function predict(img, region, { main, onText }) {
  const { detector, gmr } = state.models;
  let t = performance.now();
  const det = await detector.detect(img, region);
  const tDetect = performance.now() - t;
  if (!det) return null;

  onText?.('Fitting the mesh…');
  const roi = roiFromBox(det.box, 252, 252, 0.2);
  const crop = extractCrop(img, roi, { replicate: true });
  if (main) drawCrop(crop);
  const K = defaultIntrinsics(img.width, img.height);
  const cropK = cropIntrinsics(K, roi);
  t = performance.now();
  const out = await gmr.run(crop, cropK, (text) => onText?.(`Fitting the mesh: ${text}…`));
  const tGmr = performance.now() - t;
  const params = {
    identity: out['identity.coefficients'],
    expression: out['expression.coefficients'],
    rotmats: out['rotations.rotmats'],
    translation: out['translation.camera'],
  };
  return { det, roi, crop, K, params, tDetect, tGmr };
}

/** One photo's entry in the set, from predict(). */
function makeRecord(name, bitmap, p) {
  const { gnm } = state.models;
  const t = performance.now();
  const gmrVerts = gnm.vertices(p.params);
  const tGnm = performance.now() - t;
  return {
    name,
    bitmap,
    det: p.det,
    roi: p.roi,
    crop: p.crop, // what GMR saw, shown under 'what GMR saw'
    K: p.K,
    gmrParams: p.params,
    gmrVerts,
    fitGmr: landmarkAgreement(gmrVerts, p.K, p.det),
    params: p.params,
    verts: gmrVerts,
    fitRefined: null,
    thumb: thumbOf(bitmap),
    tDetect: p.tDetect,
    tGmr: p.tGmr,
    tGnm,
  };
}

function thumbOf(bitmap) {
  const h = 64, w = Math.max(1, Math.round((h * bitmap.width) / bitmap.height));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d').drawImage(bitmap, 0, 0, w, h);
  return c.toDataURL('image/jpeg', 0.8);
}

/**
 * Fit one shared face shape, with each photo's own expression and pose, to all
 * photos in the set at once. Throws if the fitter fails.
 */
async function fitSet(onProgress) {
  const { gnm } = state.models;
  const set = state.set;
  const photos = set.photos;
  const I = photos[0].gmrParams.identity.length;
  const anchor = new Float64Array(I);
  for (const p of photos) for (let i = 0; i < I; i++) anchor[i] += p.gmrParams.identity[i] / photos.length;
  const t = performance.now();
  const res = await state.fitter.fit(
    photos.map((p) => ({ landmarks: p.det.landmarks, weights: p.det.weights, K: p.K, params: p.gmrParams })),
    { anchor, anchorScale: 0.1 },
    onProgress,
  );
  const tFit = performance.now() - t;
  photos.forEach((p, i) => {
    p.params = res.photos[i].params;
    p.verts = gnm.vertices(p.params);
    p.fitRefined = landmarkAgreement(p.verts, p.K, p.det);
  });
  set.identity = res.identity;
  set.tFit = tFit;
}

/** Fall back to GMR's meshes for every photo, after a failed fit. */
function dropFit(set) {
  const n = set.photos.length;
  const I = set.photos[0].gmrParams.identity.length;
  const mean = new Float32Array(I);
  for (const p of set.photos) for (let i = 0; i < I; i++) mean[i] += p.gmrParams.identity[i] / n;
  set.identity = mean;
  set.tFit = null;
  for (const p of set.photos) {
    p.params = p.gmrParams;
    p.verts = p.gmrVerts;
    p.fitRefined = null;
  }
}

/** Show photo i: its picture, landmarks and mesh. */
function showPhoto(i) {
  state.set.current = i;
  const p = state.set.photos[i];
  state.viewer.setPhoto(p.bitmap);
  state.viewer.setDetection(p.det);
  drawCrop(p.crop);
  showCurrent();
}

/** Draw the current photo's mesh (fitted or GMR, per #refined) and refresh the page to match. */
function showCurrent() {
  const { set } = state;
  const p = set.photos[set.current];
  const useFit = ui.refined.checked && p.fitRefined != null;
  const params = useFit ? p.params : p.gmrParams;
  const verts = useFit ? p.verts : p.gmrVerts;
  state.result = { name: p.name, bitmap: p.bitmap, params, verts, K: p.K, det: p.det, roi: p.roi, refined: useFit };
  state.viewer.setMesh(verts, state.models.gnm.triangles, p.K);
  ui.times.textContent = timesText(p, params);
  setDownloads(true);
  markCurrent();
}

const pct = (x) => `${(x * 100).toFixed(1)}%`;

function timesText(p, params) {
  const head =
    `Face box ${fmtMs(p.tDetect)} (${p.det.steps} passes) · GMR ${fmtMs(p.tGmr)} · mesh ${fmtMs(p.tGnm)}. `;
  const mesh =
    p.fitRefined == null
      ? `Mesh vs. landmarks: GMR ${pct(p.fitGmr)} of face height (median). `
      : `Mesh vs. landmarks: GMR ${pct(p.fitGmr)} → lined up ${pct(p.fitRefined)} of face height (median). ` +
        `Lining up took ${fmtMs(state.set.tFit)}. `;
  return head + mesh + `Head is ${params.translation[2].toFixed(2)} m from the camera.`;
}

/** Thumbnails of the set, rebuilt when photos are added or removed. */
function refreshThumbs() {
  ui.thumbs.replaceChildren();
  const set = state.set;
  if (!set) return;
  set.photos.forEach((p, i) => {
    const el = document.createElement('div');
    el.className = 'thumb';
    const show = document.createElement('button');
    show.className = 'show';
    show.title = p.name;
    show.disabled = state.busy;
    const img = document.createElement('img');
    img.alt = p.name;
    img.src = p.thumb;
    show.append(img);
    show.addEventListener('click', () => showPhoto(i));
    el.append(show);
    if (i > 0) {
      const rm = document.createElement('button');
      rm.className = 'remove';
      rm.textContent = '×';
      rm.setAttribute('aria-label', `Remove ${p.name}`);
      rm.disabled = state.busy;
      rm.addEventListener('click', () => removePhoto(i));
      el.append(rm);
    }
    ui.thumbs.append(el);
  });
  markCurrent();
}

function markCurrent() {
  if (!state.set) return;
  [...ui.thumbs.children].forEach((el, i) => el.setAttribute('aria-current', String(i === state.set.current)));
}

/** Publish the numbers for the page's tests and for people reading the console. */
function publish() {
  const set = state.set;
  const m = set.photos[0];
  const arr = (a) => Array.from(a);
  window.__gmrResult = {
    box: m.det.box,
    confidence: m.det.confidence,
    fit: m.fitGmr,
    fitGmr: m.fitGmr,
    fitRefined: m.fitRefined,
    tFit: set.tFit,
    params: { identity: arr(m.params.identity), expression: arr(m.params.expression), rotmats: arr(m.params.rotmats), translation: arr(m.params.translation) },
    tDetect: m.tDetect,
    tGmr: m.tGmr,
    tGnm: m.tGnm,
  };
  window.__gmrSet = {
    count: set.photos.length,
    identity: set.identity ? arr(set.identity) : null,
    tFit: set.tFit,
    photos: set.photos.map((p) => ({ name: p.name, fitGmr: p.fitGmr, fitRefined: p.fitRefined })),
  };
}

async function run() {
  if (!state.models || !state.photo || state.busy) return;
  state.busy = true;
  setBusy(true);
  try {
    setStatus('Finding the face…', 'busy');
    guard('finding the face');
    const p = await predict(state.photo.data, state.region, { main: true, onText: (m) => setStatus(m, 'busy') });
    if (!p) {
      state.viewer.setDetection(null);
      state.viewer.clearMesh();
      setStatus('No face found. Drag a box around the face on the photo to point at it.', 'error');
      return;
    }
    state.set ||= { photos: [], identity: null, tFit: null, current: 0 };
    state.set.photos[0] = makeRecord(state.photo.name, state.photo.bitmap, p);
    state.set.current = 0;
    refreshThumbs();
    ui.more.hidden = false;
    ui.refined.disabled = true;
    showPhoto(0); // GMR's mesh at once

    const n = state.set.photos.length;
    setStatus(n > 1 ? `Fitting one face shape to ${n} photos…` : 'Lining the mesh up with the face landmarks…', 'busy');
    let fitError = null;
    try {
      await fitSet(null);
      ui.refined.disabled = false;
    } catch (e) {
      console.error(e);
      dropFit(state.set);
      ui.refined.checked = false;
      fitError = `Could not line the mesh up with the landmarks: ${String(e?.message || e)}`;
    }
    showPhoto(0);
    publish();

    const m = state.set.photos[0];
    if (m.fitGmr > 0.1) {
      setStatus(
        'The mesh does not line up with the face landmarks, so something went wrong. ' +
          (ui.accel.value === 'webgpu'
            ? 'Your GPU may be computing this model incorrectly. Try "CPU" under step 1 (reload the page first).'
            : 'Try dragging a box around the face.'),
        'error',
      );
    } else if (fitError) {
      setStatus(fitError, 'error');
    } else {
      setStatus('Done. Drag a box on the photo to point at a different face.', 'ok');
    }
  } catch (e) {
    console.error(e);
    setStatus(explain(e), 'error');
  } finally {
    unguard();
    state.busy = false;
    setBusy(false);
  }
}

/** Add photos of the same person to the set, one at a time, then fit them together. */
async function addPhotos(files) {
  if (!state.set || state.busy) return;
  const list = [...files];
  ui.moreFiles.value = '';
  const set = state.set;
  const room = MAX_PHOTOS - set.photos.length;
  if (room <= 0) {
    setMoreStatus(`This set already has ${MAX_PHOTOS} photos. Remove one to add another.`, 'error');
    return;
  }
  const todo = list.slice(0, room);
  const notes = [];
  if (list.length > room) notes.push(`Only ${room} more fit in a set of ${MAX_PHOTOS}, so ${list.length - room} were skipped.`);
  if (!todo.length) {
    setMoreStatus(notes.join(' '), 'error');
    return;
  }
  state.busy = true;
  setBusy(true);
  let added = 0;
  try {
    for (let k = 0; k < todo.length; k++) {
      const file = todo[k];
      const name = nameOf(file);
      const where = `Reading photo ${k + 1} of ${todo.length} (${name})`;
      setMoreStatus(`${where}…`, 'busy');
      if (!file.type.startsWith('image/')) {
        notes.push(`${name} is not an image.`);
        continue;
      }
      let decoded;
      try {
        decoded = await decodeImage(file);
      } catch {
        notes.push(`${name} could not be decoded.`);
        continue;
      }
      guard('finding the face');
      let p;
      try {
        p = await predict(decoded.data, null, { main: false, onText: (m) => setMoreStatus(`${where}: ${m}`, 'busy') });
      } finally {
        unguard();
      }
      if (!p) {
        decoded.bitmap.close();
        notes.push(`No face found in ${name}, so it was skipped.`);
        continue;
      }
      set.photos.push(makeRecord(name, decoded.bitmap, p));
      added++;
      refreshThumbs();
    }
    if (!added) {
      setMoreStatus(notes.join(' '), 'error');
      return;
    }
    const n = set.photos.length;
    setMoreStatus(`Fitting one face shape to ${n} photos…`, 'busy');
    try {
      await fitSet(null);
      ui.refined.disabled = false;
    } catch (e) {
      console.error(e);
      dropFit(set);
      ui.refined.checked = false;
      ui.refined.disabled = true;
      showPhoto(set.current);
      publish();
      setMoreStatus(`Could not fit the photos together: ${String(e?.message || e)}`, 'error');
      return;
    }
    showPhoto(set.current);
    publish();
    const ratios = set.photos.map((p) => pct(p.fitRefined)).join(', ');
    setMoreStatus(
      `Fitted one face shape to ${n} photos in ${fmtMs(set.tFit)}. Mesh vs. landmarks: ${ratios} of face height.` +
        (notes.length ? ' ' + notes.join(' ') : ''),
      'ok',
    );
  } catch (e) {
    console.error(e);
    setMoreStatus(explain(e), 'error');
  } finally {
    unguard();
    state.busy = false;
    setBusy(false);
  }
}

/** Drop photo i from the set and fit the rest again. */
async function removePhoto(i) {
  const set = state.set;
  if (!set || state.busy || i === 0 || i >= set.photos.length) return;
  const [gone] = set.photos.splice(i, 1);
  gone.bitmap.close();
  if (set.current === i) set.current = Math.min(i, set.photos.length - 1);
  else if (set.current > i) set.current--;
  refreshThumbs();
  state.busy = true;
  setBusy(true);
  const n = set.photos.length;
  setMoreStatus(n > 1 ? `Fitting one face shape to ${n} photos…` : 'Lining the mesh up with the face landmarks…', 'busy');
  try {
    await fitSet(null);
    ui.refined.disabled = false;
    setMoreStatus(
      n > 1
        ? `Fitted one face shape to ${n} photos in ${fmtMs(set.tFit)}. Mesh vs. landmarks: ${set.photos.map((p) => pct(p.fitRefined)).join(', ')} of face height.`
        : 'Lined the mesh up with the face landmarks.',
      'ok',
    );
  } catch (e) {
    console.error(e);
    dropFit(set);
    ui.refined.checked = false;
    ui.refined.disabled = true;
    setMoreStatus(`Could not fit the photos together: ${String(e?.message || e)}`, 'error');
  } finally {
    state.busy = false;
    setBusy(false);
    showPhoto(set.current);
    publish();
  }
}

function setMoreStatus(text, kind = '') {
  ui.moreStatus.textContent = text;
  ui.moreStatus.dataset.kind = kind;
}

/**
 * Median distance between the detector's landmarks and the mesh vertices they
 * correspond to, projected into the photo, as a fraction of the face box height.
 */
function landmarkAgreement(verts, K, det) {
  const idx = state.landmarkVertices;
  const d = [];
  for (let i = 0; i < idx.length; i++) {
    const [x, y, z] = [verts[idx[i] * 3], verts[idx[i] * 3 + 1], verts[idx[i] * 3 + 2]];
    const u = (K[0] * x) / z + K[2];
    const v = (K[4] * y) / z + K[5];
    d.push(Math.hypot(u - det.landmarks[2 * i], v - det.landmarks[2 * i + 1]));
  }
  d.sort((a, b) => a - b);
  return d[d.length >> 1] / det.box.h;
}

function drawCrop(rgb) {
  const ctx = ui.crop.getContext('2d');
  const id = ctx.createImageData(252, 252);
  for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
    id.data[j] = rgb[i];
    id.data[j + 1] = rgb[i + 1];
    id.data[j + 2] = rgb[i + 2];
    id.data[j + 3] = 255;
  }
  ctx.putImageData(id, 0, 0);
}

function setDownloads(on) {
  for (const b of [ui.dlObj, ui.dlJson, ui.dlPng, ui.dlFace]) b.disabled = !on;
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/** Wavefront .obj text of a mesh, in meters, camera frame (y and z flipped to y up, z toward the camera). */
function objBlob(verts, extra = []) {
  const tris = state.models.gnm.triangles;
  const lines = [
    '# GNM v4 head mesh fitted by GMR v4 (Google, Apache-2.0), made at maybenull.com/gmr/',
    '# Meters, in the photo camera frame: x right, y up, z toward the camera.',
    ...extra,
  ];
  for (let i = 0; i < verts.length; i += 3) {
    lines.push(`v ${verts[i].toFixed(6)} ${(-verts[i + 1]).toFixed(6)} ${(-verts[i + 2]).toFixed(6)}`);
  }
  for (let i = 0; i < tris.length; i += 3) lines.push(`f ${tris[i] + 1} ${tris[i + 1] + 1} ${tris[i + 2] + 1}`);
  return new Blob([lines.join('\n') + '\n'], { type: 'text/plain' });
}

/** The shown photo's mesh (fitted or GMR, as shown). */
function toObj() {
  return objBlob(state.result.verts);
}

/** The shared face shape: neutral expression, not posed. */
function faceObj() {
  const { gnm } = state.models;
  const rotmats = new Float32Array(gnm.J * 9);
  rotmats.set([1, 0, 0, 0, -1, 0, 0, 0, -1], 0);
  for (let j = 1; j < gnm.J; j++) {
    rotmats[j * 9] = rotmats[j * 9 + 4] = rotmats[j * 9 + 8] = 1;
  }
  const verts = gnm.vertices({
    identity: state.set.identity,
    expression: new Float32Array(gnm.E),
    rotmats,
    translation: new Float32Array(3),
  });
  return objBlob(verts, [`# One face shape shared by ${state.set.photos.length} photo(s); neutral expression, not posed.`]);
}

function toJson() {
  const { set } = state;
  const r = state.result;
  const { params, K, det, roi, bitmap } = r;
  const arr = (a) => Array.from(a, (v) => +v.toFixed(7));
  const rot = (m) => {
    const out = [];
    for (let j = 0; j < 4; j++) out.push([0, 1, 2].map((k) => arr(m.subarray(j * 9 + k * 3, j * 9 + k * 3 + 3))));
    return out;
  };
  const data = {
    model: 'google/gmr-v4 (inference_with_camera_to_image) + google/gnm-v4 head',
    image: { width: bitmap.width, height: bitmap.height },
    camera_intrinsics: [K.slice(0, 3), K.slice(3, 6), K.slice(6, 9)],
    camera_note: 'Assumed: 60 degree diagonal field of view, principal point at the image center. OpenCV axes.',
    face_box: { ...det.box, confidence: det.confidence },
    crop_source_rect: roi.src,
    identity_coefficients: arr(params.identity),
    expression_coefficients: arr(params.expression),
    joint_rotation_matrices: { joints: ['neck', 'head', 'left_eye', 'right_eye'], matrices: rot(params.rotmats) },
    translation_meters: arr(params.translation),
    shared_identity_coefficients: arr(set.identity),
  };
  if (set.photos.length > 1) {
    data.photos = set.photos.map((p) => ({
      name: p.name,
      expression_coefficients: arr(p.params.expression),
      joint_rotation_matrices: { joints: ['neck', 'head', 'left_eye', 'right_eye'], matrices: rot(p.params.rotmats) },
      translation_meters: arr(p.params.translation),
      mesh_vs_landmarks: { gmr: +p.fitGmr.toFixed(5), lined_up: p.fitRefined == null ? null : +p.fitRefined.toFixed(5) },
    }));
  }
  return new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
}

function setupRegionDrag() {
  let start = null;
  const toImage = (e) => {
    const r = ui.stage.getBoundingClientRect();
    const { width, height } = state.photo.data;
    return [((e.clientX - r.left) / r.width) * width, ((e.clientY - r.top) / r.height) * height, e.clientX - r.left, e.clientY - r.top];
  };
  ui.stage.addEventListener('pointerdown', (e) => {
    if (!state.photo || state.viewer?.mode !== 'overlay' || e.button !== 0) return;
    if (state.set && state.set.current !== 0) return; // the box is drawn on the main photo only
    start = toImage(e);
    ui.stage.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  ui.stage.addEventListener('pointermove', (e) => {
    if (!start) return;
    const p = toImage(e);
    Object.assign(ui.drag.style, {
      display: 'block',
      left: `${Math.min(start[2], p[2])}px`,
      top: `${Math.min(start[3], p[3])}px`,
      width: `${Math.abs(p[2] - start[2])}px`,
      height: `${Math.abs(p[3] - start[3])}px`,
    });
  });
  const end = (e) => {
    if (!start) return;
    const p = toImage(e);
    const s = start;
    start = null;
    ui.drag.style.display = 'none';
    if (Math.abs(p[2] - s[2]) < 12 || Math.abs(p[3] - s[3]) < 12) return;
    state.region = { x: Math.min(s[0], p[0]), y: Math.min(s[1], p[1]), w: Math.abs(p[0] - s[0]), h: Math.abs(p[1] - s[1]) };
    if (state.models) run();
  };
  ui.stage.addEventListener('pointerup', end);
  ui.stage.addEventListener('pointercancel', () => {
    start = null;
    ui.drag.style.display = 'none';
  });
}

async function main() {
  const [manifest, landmarks] = await Promise.all(
    ['/gmr/manifest.json', '/gmr/glr-landmarks.json'].map(async (u) => (await fetch(u, { cache: 'no-cache' })).json()),
  );
  state.manifest = manifest;
  state.landmarkVertices = landmarks.vertex_indices;
  await Promise.all([checkGpu(), refreshCacheInfo()]);
  checkPreviousCrash();
  // A normal close or navigation is not a crash.
  addEventListener('pagehide', unguard);
  ui.load.disabled = false;
  ui.load.addEventListener('click', loadModels);
  ui.pick.addEventListener('click', () => ui.file.click());
  ui.file.addEventListener('change', () => {
    openPhoto(ui.file.files[0]);
    ui.file.value = '';
  });
  ui.drop.addEventListener('dragover', (e) => {
    e.preventDefault();
    ui.drop.classList.add('over');
  });
  ui.drop.addEventListener('dragleave', () => ui.drop.classList.remove('over'));
  ui.drop.addEventListener('drop', (e) => {
    e.preventDefault();
    ui.drop.classList.remove('over');
    openPhoto(e.dataTransfer.files[0]);
  });
  document.addEventListener('paste', (e) => {
    const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
    if (item) openPhoto(item.getAsFile());
  });
  ui.mode.addEventListener('change', () => state.viewer?.setMode(ui.mode.value));
  ui.opacity.addEventListener('input', () => state.viewer?.setOpacity(+ui.opacity.value));
  ui.wire.addEventListener('change', () => state.viewer?.setWireframe(ui.wire.checked));
  ui.landmarks.addEventListener('change', () => state.viewer?.setShowLandmarks(ui.landmarks.checked));
  ui.auto.addEventListener('click', () => {
    state.region = null;
    run();
  });
  ui.dlObj.addEventListener('click', () => download(toObj(), `${state.result.name}-gnm.obj`));
  ui.dlJson.addEventListener('click', () => download(toJson(), `${state.result.name}-gmr.json`));
  ui.dlPng.addEventListener('click', async () => download(await state.viewer.snapshot(), `${state.result.name}-overlay.png`));
  ui.dlFace.addEventListener('click', () => download(faceObj(), `${state.set.photos[0].name}-face.obj`));
  ui.refined.addEventListener('change', () => state.set && showCurrent());
  ui.addMore.addEventListener('click', () => ui.moreFiles.click());
  ui.moreFiles.addEventListener('change', () => {
    addPhotos(ui.moreFiles.files);
  });
  ui.clear.addEventListener('click', async () => {
    if (state.loading) return;
    await clearCache();
    refreshCacheInfo();
  });
  setupRegionDrag();
  ui.pick.disabled = false;
}

main().catch((e) => {
  console.error(e);
  setStatus(String(e?.message || e), 'error');
});
