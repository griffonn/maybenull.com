// The /gmr/ page: photo in, GNM head mesh out, all on this device.

import { FaceDetector } from './detector.js';
import { GmrModel } from './gmr-model.js';
import { Gnm } from './gnm.js';
import { cachedFile, cachedKeys, clearCache, gb } from './model-cache.js';
import { Portrait } from './portrait.js';
import { cropIntrinsics, defaultIntrinsics, extractCrop, roiFromBox } from './roi.js';
import { MeshViewer } from './viewer.js';

const MAX_SIDE = 4096; // bigger photos are scaled down first; the camera model is resolution-free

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
  haunt: $('haunt'),
  overlayControls: $('overlay-controls'),
  hauntControls: $('haunt-controls'),
  hauntNote: $('haunt-note'),
  faces: $('faces'),
  copyFace: $('copy-face'),
  faceFile: $('face-file'),
  shape: $('shape'),
  headMoves: $('head-moves'),
  clip: $('clip'),
  opacity: $('opacity'),
  wire: $('wire'),
  landmarks: $('landmarks'),
  auto: $('auto'),
  times: $('times'),
  crop: $('crop'),
  dlObj: $('dl-obj'),
  dlJson: $('dl-json'),
  dlPng: $('dl-png'),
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
  face: 'photo', // the portrait's expression: 'photo', a name from FACES, or {coeffs, name} from another photo
};
window.__gmr = state;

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
  let detector, gmr;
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
    const gnm = await Gnm.load(blobs['gnm-v4-head-e79c193']);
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
    progress(null, '');
    ui.load.textContent = 'Models loaded';
    setStatus(state.photo ? '' : 'Ready. Pick a photo.', 'ok');
    ui.pick.disabled = false;
    ui.copyFace.disabled = false;
    if (state.photo) run();
  } catch (e) {
    detector?.dispose();
    gmr?.dispose();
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

/** The image in a file as {bitmap, data}, scaled down to MAX_SIDE; null (with a message) if it can't be read. */
async function decodeImage(file) {
  if (!file || !file.type.startsWith('image/')) {
    setStatus('That file is not an image.', 'error');
    return null;
  }
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    if (scale < 1) {
      const w = Math.round(bitmap.width * scale), h = Math.round(bitmap.height * scale);
      bitmap.close();
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image', resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
    }
  } catch {
    setStatus('This browser could not decode that image. Try a JPEG or PNG.', 'error');
    return null;
  }
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  return { bitmap, data: ctx.getImageData(0, 0, bitmap.width, bitmap.height) };
}

async function openPhoto(file) {
  const image = await decodeImage(file);
  if (!image) return;
  const { bitmap, data } = image;
  state.photo?.bitmap.close();
  state.photo = { bitmap, data, name: file.name.replace(/\.[^.]+$/, '') || 'photo' };
  state.region = null;
  state.result = null;
  ui.result.hidden = false;
  ui.drop.classList.add('has-photo');
  state.viewer ||= new MeshViewer(ui.stage);
  state.viewer.setPhoto(bitmap);
  setDownloads(false);
  ui.haunt.disabled = true;
  ui.times.textContent = '';
  ui.crop.getContext('2d').clearRect(0, 0, 252, 252);
  if (state.models) run();
  else setStatus('Photo ready. Load the models to run it.', '');
}

/**
 * Finds the face in an image and fits GMR to it.
 * @returns {Promise<null | {det, roi, K, params, tDetect, tGmr}>} null if no face was found
 */
async function fitFace(img, region, { onDetected, onStatus } = {}) {
  const { detector, gmr } = state.models;
  let t = performance.now();
  const det = await detector.detect(img, region);
  const tDetect = performance.now() - t;
  if (!det) return null;
  const roi = roiFromBox(det.box, 252, 252, 0.2);
  const crop = extractCrop(img, roi, { replicate: true });
  onDetected?.(det, crop);
  const K = defaultIntrinsics(img.width, img.height);
  const cropK = cropIntrinsics(K, roi);
  t = performance.now();
  const out = await gmr.run(crop, cropK, (text) => onStatus?.(text));
  const tGmr = performance.now() - t;
  const params = {
    identity: out['identity.coefficients'],
    expression: out['expression.coefficients'],
    rotmats: out['rotations.rotmats'],
    translation: out['translation.camera'],
  };
  return { det, roi, K, params, tDetect, tGmr };
}

async function run() {
  if (!state.models || !state.photo || state.busy) return;
  state.busy = true;
  ui.pick.disabled = true;
  ui.auto.disabled = true;
  ui.copyFace.disabled = true;
  const { gnm } = state.models;
  const img = state.photo.data;
  try {
    setStatus('Finding the face…', 'busy');
    guard('finding the face');
    const fitted = await fitFace(img, state.region, {
      onDetected: (det, crop) => {
        state.viewer.setDetection(det);
        drawCrop(crop);
        setStatus('Fitting the mesh…', 'busy');
      },
      onStatus: (text) => setStatus(`Fitting the mesh: ${text}…`, 'busy'),
    });
    if (!fitted) {
      state.viewer.setDetection(null);
      state.viewer.clearMesh();
      setStatus('No face found. Drag a box around the face on the photo to point at it.', 'error');
      return;
    }
    const { det, roi, K, params, tDetect, tGmr } = fitted;
    const t = performance.now();
    const verts = gnm.vertices(params);
    const tGnm = performance.now() - t;
    state.viewer.setMesh(verts, gnm.triangles, K);
    state.result = { params, verts, K, det, roi };
    ui.haunt.disabled = false;
    if (state.viewer.mode.startsWith('portrait')) ensurePortrait();
    const fit = landmarkAgreement(verts, K, det);
    ui.times.textContent =
      `Face box ${fmtMs(tDetect)} (${det.steps} passes) · GMR ${fmtMs(tGmr)} · mesh ${fmtMs(tGnm)}. ` +
      `Mesh vs. landmarks: ${(fit * 100).toFixed(1)}% of face height (median). ` +
      `Head is ${params.translation[2].toFixed(2)} m from the camera.`;
    setDownloads(true);
    if (fit > 0.1) {
      setStatus(
        'The mesh does not line up with the face landmarks, so something went wrong. ' +
          (ui.accel.value === 'webgpu'
            ? 'Your GPU may be computing this model incorrectly. Try "CPU" under step 1 (reload the page first).'
            : 'Try dragging a box around the face.'),
        'error',
      );
    } else {
      setStatus(
        state.viewer.mode.startsWith('portrait')
          ? 'Done.'
          : 'Done. Press "bring it to life" under the picture, or drag a box on the photo to point at a different face.',
        'ok',
      );
    }
    window.__gmrResult = { box: det.box, confidence: det.confidence, fit, params: Object.fromEntries(Object.entries(params).map(([k, v]) => [k, Array.from(v)])), tDetect, tGmr, tGnm };
  } catch (e) {
    console.error(e);
    setStatus(explain(e), 'error');
  } finally {
    unguard();
    state.busy = false;
    ui.pick.disabled = false;
    ui.auto.disabled = !state.region;
    ui.copyFace.disabled = false;
  }
}

// ---- the haunted portrait ----------------------------------------------------

function setMode(mode) {
  ui.mode.value = mode;
  const haunted = mode.startsWith('portrait');
  ui.overlayControls.hidden = haunted;
  ui.hauntControls.hidden = !haunted;
  ui.haunt.hidden = haunted;
  state.viewer?.setMode(mode);
  if (haunted) ensurePortrait();
}

function ensurePortrait() {
  const viewer = state.viewer;
  if (!viewer || viewer.portrait || !state.result || !state.models) return;
  const { params, verts, K } = state.result;
  try {
    const portrait = new Portrait({
      viewer,
      gnm: state.models.gnm,
      params,
      verts,
      K,
      bitmap: state.photo.bitmap,
      imageData: state.photo.data,
    });
    portrait.headMoves = ui.headMoves.checked;
    portrait.setCaricature(+ui.shape.value);
    if (typeof state.face === 'string') {
      if (state.face !== 'photo') portrait.setFace(state.face);
    } else portrait.setExpression(state.face.coeffs);
    viewer.setPortrait(portrait);
  } catch (e) {
    console.error(e);
    setStatus(`The portrait could not start: ${e.message || e}`, 'error');
  }
}

function showFace() {
  for (const b of ui.faces.querySelectorAll('button[data-face]')) b.setAttribute('aria-pressed', String(b.dataset.face === state.face));
  const copied = typeof state.face !== 'string';
  ui.copyFace.setAttribute('aria-pressed', String(copied));
  ui.copyFace.textContent = copied ? `face from ${state.face.name}` : 'face from another photo…';
}

/** Reads the expression off the face in another photo and puts it on this one. */
async function copyFace(file) {
  if (!state.models || state.busy) return;
  const image = await decodeImage(file);
  if (!image) return;
  const name = file.name.replace(/\.[^.]+$/, '') || 'photo';
  state.busy = true;
  ui.pick.disabled = true;
  ui.copyFace.disabled = true;
  try {
    setStatus(`Reading the face in ${name}…`, 'busy');
    guard('reading the face in a second photo');
    const fit = await fitFace(image.data, null, {
      onStatus: (text) => setStatus(`Reading the face in ${name}: ${text}…`, 'busy'),
    });
    if (!fit) {
      setStatus(`No face found in ${name}.`, 'error');
      return;
    }
    state.face = { coeffs: Float32Array.from(fit.params.expression), name };
    showFace();
    state.viewer?.portrait?.setExpression(state.face.coeffs);
    setStatus(`Now pulling the face from ${name}.`, 'ok');
  } catch (e) {
    console.error(e);
    setStatus(explain(e), 'error');
  } finally {
    image.bitmap.close();
    unguard();
    state.busy = false;
    ui.pick.disabled = false;
    ui.copyFace.disabled = false;
  }
}

/** Records a few seconds of the portrait as a video file. */
async function recordClip() {
  const canvas = state.viewer?.gl;
  const type = ['video/webm;codecs=vp9', 'video/webm', 'video/mp4'].find((t) => window.MediaRecorder?.isTypeSupported(t));
  if (!canvas?.captureStream || !type) {
    setStatus('This browser cannot record the picture.', 'error');
    return;
  }
  const stream = canvas.captureStream(30);
  const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6e6 });
  const chunks = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const stopped = new Promise((resolve) => (recorder.onstop = resolve));
  ui.clip.disabled = true;
  recorder.start();
  for (let s = 5; s > 0; s--) {
    setStatus(`Recording, ${s} s left. Move the pointer and pull some faces.`, 'busy');
    await new Promise((r) => setTimeout(r, 1000));
  }
  recorder.stop();
  await stopped;
  for (const track of stream.getTracks()) track.stop();
  download(new Blob(chunks, { type }), `${state.photo.name}-haunted.${type.startsWith('video/mp4') ? 'mp4' : 'webm'}`);
  setStatus('Saved the clip.', 'ok');
  ui.clip.disabled = false;
}

function setupPortraitControls() {
  ui.haunt.addEventListener('click', () => setMode('portrait'));
  ui.faces.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-face]');
    if (!b) return;
    state.face = b.dataset.face;
    showFace();
    state.viewer?.portrait?.setFace(state.face);
    if (!state.busy) setStatus('', '');
  });
  ui.clip.addEventListener('click', recordClip);
  ui.copyFace.addEventListener('click', () => ui.faceFile.click());
  ui.faceFile.addEventListener('change', () => {
    copyFace(ui.faceFile.files[0]);
    ui.faceFile.value = '';
  });
  ui.shape.addEventListener('input', () => state.viewer?.portrait?.setCaricature(+ui.shape.value));
  ui.headMoves.addEventListener('change', () => {
    if (state.viewer?.portrait) state.viewer.portrait.headMoves = ui.headMoves.checked;
  });
  ui.hauntNote.textContent = matchMedia('(pointer: coarse)').matches
    ? 'It watches your finger: drag on the picture. Or tilt the phone.'
    : 'It watches your pointer, anywhere on the page.';
  showFace();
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
  for (const b of [ui.dlObj, ui.dlJson, ui.dlPng]) b.disabled = !on;
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

function toObj() {
  const { verts } = state.result;
  const tris = state.models.gnm.triangles;
  const lines = [
    '# GNM v4 head mesh fitted by GMR v4 (Google, Apache-2.0), made at maybenull.com/gmr/',
    '# Meters, in the photo camera frame: x right, y up, z toward the camera.',
  ];
  for (let i = 0; i < verts.length; i += 3) {
    lines.push(`v ${verts[i].toFixed(6)} ${(-verts[i + 1]).toFixed(6)} ${(-verts[i + 2]).toFixed(6)}`);
  }
  for (let i = 0; i < tris.length; i += 3) lines.push(`f ${tris[i] + 1} ${tris[i + 1] + 1} ${tris[i + 2] + 1}`);
  return new Blob([lines.join('\n') + '\n'], { type: 'text/plain' });
}

function toJson() {
  const { params, K, det, roi } = state.result;
  const arr = (a) => Array.from(a, (v) => +v.toFixed(7));
  const rot = [];
  for (let j = 0; j < 4; j++) rot.push([0, 1, 2].map((r) => arr(params.rotmats.subarray(j * 9 + r * 3, j * 9 + r * 3 + 3))));
  const data = {
    model: 'google/gmr-v4 (inference_with_camera_to_image) + google/gnm-v4 head',
    image: { width: state.photo.data.width, height: state.photo.data.height },
    camera_intrinsics: [K.slice(0, 3), K.slice(3, 6), K.slice(6, 9)],
    camera_note: 'Assumed: 60 degree diagonal field of view, principal point at the image center. OpenCV axes.',
    face_box: { ...det.box, confidence: det.confidence },
    crop_source_rect: roi.src,
    identity_coefficients: arr(params.identity),
    expression_coefficients: arr(params.expression),
    joint_rotation_matrices: { joints: ['neck', 'head', 'left_eye', 'right_eye'], matrices: rot },
    translation_meters: arr(params.translation),
  };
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
  ui.mode.addEventListener('change', () => setMode(ui.mode.value));
  ui.opacity.addEventListener('input', () => state.viewer?.setOpacity(+ui.opacity.value));
  ui.wire.addEventListener('change', () => state.viewer?.setWireframe(ui.wire.checked));
  ui.landmarks.addEventListener('change', () => state.viewer?.setShowLandmarks(ui.landmarks.checked));
  ui.auto.addEventListener('click', () => {
    state.region = null;
    run();
  });
  ui.dlObj.addEventListener('click', () => download(toObj(), `${state.photo.name}-gnm.obj`));
  ui.dlJson.addEventListener('click', () => download(toJson(), `${state.photo.name}-gmr.json`));
  ui.dlPng.addEventListener('click', async () => download(await state.viewer.snapshot(), `${state.photo.name}-overlay.png`));
  ui.clear.addEventListener('click', async () => {
    if (state.loading) return;
    await clearCache();
    refreshCacheInfo();
  });
  setupRegionDrag();
  setupPortraitControls();
  ui.pick.disabled = false;
}

main().catch((e) => {
  console.error(e);
  setStatus(String(e?.message || e), 'error');
});
