// YuNet (OpenCV Zoo, face_detection_yunet_2023mar): input prep and output decoding.
// The decoding follows OpenCV's FaceDetectorYN (modules/objdetect/src/face_detect.cpp).

export const DET_SIZE = 640; // the ONNX file has a fixed 640×640 input
const STRIDES = [8, 16, 32];

/**
 * RGBA pixels of the 640×640 letterboxed photo → the network's input:
 * planar B, G, R, as 0–255 floats.
 * @param {Uint8ClampedArray} rgba
 */
export function toInput(rgba) {
  const n = DET_SIZE * DET_SIZE;
  const out = new Float32Array(3 * n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    out[i] = rgba[j + 2];
    out[n + i] = rgba[j + 1];
    out[2 * n + i] = rgba[j];
  }
  return out;
}

/**
 * Network outputs → faces in letterbox pixel coordinates.
 * @param {Record<string, Float32Array>} out  cls_8 … kps_32
 * @returns {{x:number,y:number,w:number,h:number,lms:number[],score:number}[]}
 */
export function decode(out, { scoreThreshold = 0.6, nmsThreshold = 0.3, topK = 50 } = {}) {
  const faces = [];
  for (const s of STRIDES) {
    const cls = out[`cls_${s}`];
    const obj = out[`obj_${s}`];
    const bbox = out[`bbox_${s}`];
    const kps = out[`kps_${s}`];
    const cols = DET_SIZE / s;
    for (let idx = 0; idx < cls.length; idx++) {
      const c = Math.min(Math.max(cls[idx], 0), 1);
      const o = Math.min(Math.max(obj[idx], 0), 1);
      const score = Math.sqrt(c * o);
      if (score < scoreThreshold) continue;
      const r = Math.floor(idx / cols);
      const col = idx - r * cols;
      const cx = (col + bbox[idx * 4]) * s;
      const cy = (r + bbox[idx * 4 + 1]) * s;
      const w = Math.exp(bbox[idx * 4 + 2]) * s;
      const h = Math.exp(bbox[idx * 4 + 3]) * s;
      const lms = new Array(10);
      for (let k = 0; k < 5; k++) {
        lms[2 * k] = (kps[idx * 10 + 2 * k] + col) * s;
        lms[2 * k + 1] = (kps[idx * 10 + 2 * k + 1] + r) * s;
      }
      faces.push({ x: cx - w / 2, y: cy - h / 2, w, h, lms, score });
    }
  }
  return nms(faces, nmsThreshold).slice(0, topK);
}

/** Greedy non-maximum suppression, highest score first. */
export function nms(faces, threshold) {
  faces.sort((a, b) => b.score - a.score);
  const keep = [];
  for (const f of faces) {
    if (keep.every((g) => iou(f, g) <= threshold)) keep.push(f);
  }
  return keep;
}

function iou(a, b) {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  return inter / (a.w * a.h + b.w * b.h - inter);
}

/**
 * Letterbox coordinates → photo coordinates. `scale` is letterbox px per photo px.
 * Both use OpenCV's convention (pixel centers on integers), so the half-pixel
 * offset of a resize is undone too.
 */
export function unletterbox(face, scale) {
  const back = (v) => (v + 0.5) / scale - 0.5;
  return {
    x: back(face.x),
    y: back(face.y),
    w: face.w / scale,
    h: face.h / scale,
    lms: face.lms.map(back),
    score: face.score,
  };
}
