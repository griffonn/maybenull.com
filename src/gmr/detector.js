// Face box from GLR v4 small (google/glr-v4), the way the reference
// IterativeDetector does it: run the landmark model on the whole image, box
// the landmarks, crop that box, run again, until the box stops moving.

import { LiteRtWorker } from './litert-client.js';
import { boxFromPoints, extractCrop, iou, roiFromBox, roiToSourcePoints } from './roi.js';

const SIZE = 448;
const EXPANSION = 0.2;
const MAX_STEPS = 3;
const CONVERGENCE_IOU = 0.95;

/** Per-landmark fitting weights; see FaceDetector.detect. */
function landmarkWeights(pts, vars, roi, img) {
  const toImage = roi.src.w / roi.dstW; // image pixels per crop pixel
  const w = new Float64Array(vars.length);
  for (let i = 0; i < vars.length; i++) {
    const x = pts[2 * i], y = pts[2 * i + 1];
    if (!(x >= 0 && x < img.width && y >= 0 && y < img.height)) continue;
    const sigma = Math.max(Math.sqrt(Math.max(vars[i], 0)) * toImage, 1e-3);
    w[i] = 0.5 / (sigma * sigma);
  }
  return w;
}

export class FaceDetector {
  static async create({ blob, wasmDir }) {
    const worker = new LiteRtWorker('Face landmarks');
    try {
      // Always on the CPU: this model gives wrong landmarks on LiteRT.js's
      // WebGPU backend (2.6.0), and it's small enough to be quick without it.
      await worker.init(wasmDir, 'wasm');
      const { signatures } = await worker.load({ blob });
      const sig = Object.values(signatures)[0];
      return new FaceDetector(worker, sig);
    } catch (e) {
      worker.terminate();
      throw e;
    }
  }

  constructor(worker, sig) {
    this.worker = worker;
    this.inputName = sig.inputs[0].name;
  }

  /**
   * @param {{data: Uint8ClampedArray, width: number, height: number}} img RGBA
   * @param {{x,y,w,h}} [region] where to start looking (default: whole image)
   * @returns {Promise<null | {box, confidence, landmarks: Float64Array, weights: Float64Array, steps: number}>}
   *   weights: how much to trust each landmark when fitting, 0.5 / sigma^2 with
   *   sigma GLR's predicted uncertainty in image pixels (as Google's fitter
   *   does), and 0 for landmarks outside the photo.
   */
  async detect(img, region) {
    let roi = roiFromBox(region || { x: 0, y: 0, w: img.width, h: img.height }, SIZE, SIZE, 0);
    let prev = null;
    let result = null;
    for (let step = 0; step < MAX_STEPS; step++) {
      const crop = extractCrop(img, roi, { replicate: false });
      const out = await this.worker.run({ [this.inputName]: { data: crop, shape: [1, SIZE, SIZE, 3] } });
      const pts = roiToSourcePoints(roi, out.landmarks_pixel.data);
      const vars = out.landmarks_variances.data;
      let sum = 0, n = 0;
      for (let i = 0; i < vars.length; i++) {
        if (!Number.isFinite(pts[2 * i]) || !Number.isFinite(pts[2 * i + 1])) continue;
        const s = Math.sqrt(Math.max(vars[i], 0)) / SIZE;
        if (Number.isNaN(s)) return null;
        sum += s;
        n++;
      }
      const box = boxFromPoints(pts);
      const onImage = box && box.x < img.width && box.y < img.height && box.x + box.w > 0 && box.y + box.h > 0;
      if (!box || box.w < 1 || box.h < 1 || !onImage) return null;
      result = { box, confidence: 1 / (1 + sum / n), landmarks: pts, weights: landmarkWeights(pts, vars, roi, img), steps: step + 1 };
      if (prev && iou(prev, box) >= CONVERGENCE_IOU) break;
      prev = box;
      roi = roiFromBox(box, SIZE, SIZE, EXPANSION);
    }
    return result;
  }

  dispose() {
    this.worker.terminate();
  }
}
