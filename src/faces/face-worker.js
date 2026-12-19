// One worker: decodes a photo, finds faces with YuNet, embeds each face with
// SFace, and makes small JPEG thumbnails. Several of these run side by side,
// each with its own single-threaded ONNX Runtime (no cross-origin isolation on
// GitHub Pages, so no shared-memory threads).

import * as ort from 'onnxruntime-web/wasm';
import { CROP, drawAligned, toSfaceInput } from './align.js';
import { takenAt } from './exif.js';
import { DET_SIZE, decode, toInput, unletterbox } from './yunet.js';

const MAX_SIDE = 2560; // bigger photos (phone cameras) are shrunk to this first
const MIN_FACE = 28; // faces smaller than this, in the pixels they are cut from, are counted but not embedded
const MAX_EMBED = 8; // the biggest faces in a photo that get embedded
const THUMB = 240; // short side of a photo thumbnail
const FACE_THUMB = 96;

let det = null;
let rec = null;
const detCanvas = new OffscreenCanvas(DET_SIZE, DET_SIZE);
const detCtx = detCanvas.getContext('2d', { willReadFrequently: true });
const cropCanvas = new OffscreenCanvas(CROP, CROP);
const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true });

self.onmessage = async ({ data }) => {
  const { id, op } = data;
  try {
    if (op === 'init') {
      ort.env.wasm.numThreads = 1;
      ort.env.logLevel = 'error';
      const opts = { executionProviders: ['wasm'], graphOptimizationLevel: 'all', logSeverityLevel: 3 };
      det = await ort.InferenceSession.create(new Uint8Array(data.det), opts);
      rec = await ort.InferenceSession.create(new Uint8Array(data.rec), opts);
      self.postMessage({ id, result: true });
    } else if (op === 'photo') {
      const result = await processPhoto(data.blob);
      const transfer = result.faces.filter((f) => f.emb).map((f) => f.emb.buffer);
      self.postMessage({ id, result }, transfer);
    }
  } catch (e) {
    self.postMessage({ id, error: String(e?.message || e) });
  }
};

async function processPhoto(blob) {
  const t0 = performance.now();
  let bitmap;
  try {
    bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    throw new Error("couldn't open this image");
  }
  const W = bitmap.width;
  const H = bitmap.height;
  // A 12–48 megapixel camera photo gains nothing past this size, and costs memory.
  const k = Math.min(1, MAX_SIDE / Math.max(W, H));
  if (k < 1) {
    const c = new OffscreenCanvas(Math.round(W * k), Math.round(H * k));
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, c.width, c.height);
    bitmap.close();
    bitmap = c.transferToImageBitmap();
  }
  const taken = await takenAt(blob);
  const t1 = performance.now();

  // Letterbox into 640×640, photo at the top left, black elsewhere.
  const s = DET_SIZE / Math.max(bitmap.width, bitmap.height);
  detCtx.fillStyle = '#000';
  detCtx.fillRect(0, 0, DET_SIZE, DET_SIZE);
  detCtx.imageSmoothingEnabled = true;
  detCtx.imageSmoothingQuality = 'high';
  detCtx.drawImage(bitmap, 0, 0, bitmap.width * s, bitmap.height * s);
  const pixels = detCtx.getImageData(0, 0, DET_SIZE, DET_SIZE).data;
  const out = await det.run({ input: new ort.Tensor('float32', toInput(pixels), [1, 3, DET_SIZE, DET_SIZE]) });
  const raw = {};
  for (const k of Object.keys(out)) raw[k] = out[k].data;
  const faces = decode(raw).map((f) => unletterbox(f, s));
  faces.sort((a, b) => b.w * b.h - a.w * a.h);
  const t2 = performance.now();

  let embedded = 0;
  for (const f of faces) {
    f.emb = null;
    f.thumb = null;
    if (embedded >= MAX_EMBED || Math.min(f.w, f.h) < MIN_FACE) continue;
    drawAligned(cropCtx, bitmap, f.lms);
    const crop = cropCtx.getImageData(0, 0, CROP, CROP).data;
    const r = await rec.run({ data: new ort.Tensor('float32', toSfaceInput(crop), [1, 3, CROP, CROP]) });
    const e = Float32Array.from(r.fc1.data);
    let n = 0;
    for (let i = 0; i < e.length; i++) n += e[i] * e[i];
    n = Math.sqrt(n) || 1;
    for (let i = 0; i < e.length; i++) e[i] /= n;
    f.emb = e;
    f.thumb = await faceThumb(bitmap, f);
    embedded++;
  }
  const t3 = performance.now();

  const thumb = await photoThumb(bitmap);
  bitmap.close();
  return {
    w: W,
    h: H,
    // boxes and landmarks in the original photo's pixels
    faces: k < 1 ? faces.map((f) => ({ ...unletterbox(f, k), emb: f.emb, thumb: f.thumb })) : faces,
    taken,
    thumb,
    ms: { decode: t1 - t0, detect: t2 - t1, embed: t3 - t2, total: performance.now() - t0 },
  };
}

function faceThumb(bitmap, f) {
  const side = 1.5 * Math.max(f.w, f.h);
  const cx = f.x + f.w / 2;
  const cy = f.y + f.h / 2;
  const c = new OffscreenCanvas(FACE_THUMB, FACE_THUMB);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#888';
  ctx.fillRect(0, 0, FACE_THUMB, FACE_THUMB);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, cx - side / 2, cy - side / 2, side, side, 0, 0, FACE_THUMB, FACE_THUMB);
  return c.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
}

function photoThumb(bitmap) {
  const k = Math.min(1, THUMB / Math.min(bitmap.width, bitmap.height), (THUMB * 3) / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * k));
  const h = Math.max(1, Math.round(bitmap.height * k));
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  return c.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
}
