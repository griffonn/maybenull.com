// Regions of interest and crops, matching the reference Python pipeline
// (gnm/prediction/predictors/core/{rectangle,region_of_interest}.py), including
// OpenCV's INTER_AREA prescale and its fixed-point bilinear warpAffine, so
// the models see the same pixels they would in the reference code.

/** @typedef {{x:number, y:number, w:number, h:number}} Rect */
/** @typedef {{src: Rect, dstW: number, dstH: number}} Roi */

const center = (r) => [r.x + r.w / 2, r.y + r.h / 2];

/** @returns {Rect} */
function setAspectRatio(r, aspect) {
  const h1 = r.w / aspect;
  const w2 = r.h * aspect;
  const useFirst = w2 * r.h < r.w * h1;
  const w = useFirst ? r.w : w2;
  const h = useFirst ? h1 : r.h;
  const [cx, cy] = center(r);
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** @returns {Rect} */
function expand(r, factor) {
  const w = r.w * (1 + factor);
  const h = r.h * (1 + factor);
  const [cx, cy] = center(r);
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** @returns {Roi} */
export function roiFromBox(box, dstW, dstH, expansion) {
  return { src: expand(setAspectRatio(box, dstW / dstH), expansion), dstW, dstH };
}

/** Source-image to ROI affine transform, row-major 2x3. */
export function sourceToRoi({ src, dstW, dstH }) {
  const sx = dstW / src.w;
  const sy = dstH / src.h;
  return [sx, 0, -src.x * sx, 0, sy, -src.y * sy];
}

/** Map ROI pixel coordinates [x0,y0,x1,y1,...] back to the source image. */
export function roiToSourcePoints({ src, dstW, dstH }, pts) {
  const out = new Float64Array(pts.length);
  for (let i = 0; i < pts.length; i += 2) {
    out[i] = src.x + (pts[i] * src.w) / dstW;
    out[i + 1] = src.y + (pts[i + 1] * src.h) / dstH;
  }
  return out;
}

export function iou(a, b) {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(x1 - x0, 0) * Math.max(y1 - y0, 0);
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

/** Tight box around finite points [x0,y0,x1,y1,...], or null. */
export function boxFromPoints(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, n = 0;
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i], y = pts[i + 1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    n++;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  if (n < 2) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// cvRound: round half to even.
function cvRound(v) {
  const r = Math.round(v);
  return r - v === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

/**
 * cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) for
 * downscaling, on RGBA ImageData-like input. Returns RGBA.
 */
function resizeArea(img, scale) {
  const sw = img.width, sh = img.height;
  const dw = cvRound(sw * scale), dh = cvRound(sh * scale);
  const inv = 1 / scale;
  const tab = (ssize, dsize) => {
    const out = [];
    for (let d = 0; d < dsize; d++) {
      const f1 = d * inv;
      const f2 = f1 + inv;
      const cell = Math.min(inv, ssize - f1);
      let s2 = Math.min(Math.floor(f2), ssize - 1);
      const s1 = Math.min(Math.ceil(f1), s2);
      if (s1 - f1 > 1e-3) out.push([d, s1 - 1, Math.fround((s1 - f1) / cell)]);
      for (let s = s1; s < s2; s++) out.push([d, s, Math.fround(1 / cell)]);
      if (f2 - s2 > 1e-3) out.push([d, s2, Math.fround(Math.min(f2 - s2, 1, cell) / cell)]);
    }
    return out;
  };
  const xt = tab(sw, dw);
  const xd = Int32Array.from(xt, (t) => t[0] * 4);
  const xs = Int32Array.from(xt, (t) => t[1] * 4);
  const xa = Float32Array.from(xt, (t) => t[2]);
  const ytab = tab(sh, dh);
  const src = img.data;
  const out = new Uint8ClampedArray(dw * dh * 4);
  const row = new Float32Array(dw * 4);
  const acc = new Float32Array(dw * 4);
  let yi = 0;
  for (let dy = 0; dy < dh; dy++) {
    acc.fill(0);
    for (; yi < ytab.length && ytab[yi][0] === dy; yi++) {
      const [, sy, beta] = ytab[yi];
      row.fill(0);
      const base = sy * sw * 4;
      for (let k = 0; k < xd.length; k++) {
        const s = base + xs[k], d = xd[k], alpha = xa[k];
        row[d] += alpha * src[s];
        row[d + 1] += alpha * src[s + 1];
        row[d + 2] += alpha * src[s + 2];
      }
      for (let i = 0; i < row.length; i++) acc[i] += beta * row[i];
    }
    const o = dy * dw * 4;
    for (let i = 0; i < dw * 4; i++) out[o + i] = cvRound(acc[i]);
  }
  return { data: out, width: dw, height: dh };
}

/**
 * cv2.warpAffine(img, M, (dstW, dstH), flags=INTER_LINEAR, borderMode) on RGBA
 * input; returns packed RGB. M maps source to destination.
 */
function warpAffineLinear(img, M, dstW, dstH, replicate) {
  // Invert M (cv2 does this unless WARP_INVERSE_MAP).
  const [a, b, c, d, e, f] = M;
  let D = a * e - b * d;
  D = D !== 0 ? 1 / D : 0;
  const A11 = e * D, A22 = a * D, A12 = -b * D, A21 = -d * D;
  const m = [A11, A12, -A11 * c - A12 * f, A21, A22, -A21 * c - A22 * f];
  const AB = 1024, ROUND = 16; // AB_BITS = 10, INTER_BITS = 5
  const sw = img.width, sh = img.height, src = img.data;
  const out = new Uint8Array(dstW * dstH * 3);
  const adelta = new Int32Array(dstW), bdelta = new Int32Array(dstW);
  for (let x = 0; x < dstW; x++) {
    adelta[x] = cvRound(m[0] * x * AB);
    bdelta[x] = cvRound(m[3] * x * AB);
  }
  const px = (sx, sy, ch) => {
    if (replicate) {
      sx = sx < 0 ? 0 : sx >= sw ? sw - 1 : sx;
      sy = sy < 0 ? 0 : sy >= sh ? sh - 1 : sy;
    } else if (sx < 0 || sy < 0 || sx >= sw || sy >= sh) {
      return 0;
    }
    return src[(sy * sw + sx) * 4 + ch];
  };
  for (let y = 0; y < dstH; y++) {
    const X0 = cvRound((m[1] * y + m[2]) * AB) + ROUND;
    const Y0 = cvRound((m[4] * y + m[5]) * AB) + ROUND;
    for (let x = 0; x < dstW; x++) {
      const X = (X0 + adelta[x]) >> 5;
      const Y = (Y0 + bdelta[x]) >> 5;
      const sx = X >> 5, sy = Y >> 5;
      const fx = (X & 31) / 32, fy = (Y & 31) / 32;
      // Exact in 1/32768 units, as in OpenCV's fixed-point table.
      const w00 = (1 - fy) * (1 - fx) * 32768, w01 = (1 - fy) * fx * 32768;
      const w10 = fy * (1 - fx) * 32768, w11 = fy * fx * 32768;
      const o = (y * dstW + x) * 3;
      for (let ch = 0; ch < 3; ch++) {
        const v =
          px(sx, sy, ch) * w00 + px(sx + 1, sy, ch) * w01 + px(sx, sy + 1, ch) * w10 + px(sx + 1, sy + 1, ch) * w11;
        const r = (v + 16384) >> 15;
        out[o + ch] = r < 0 ? 0 : r > 255 ? 255 : r;
      }
    }
  }
  return out;
}

/**
 * ROI.extract_image: crop `roi` out of `img` (RGBA ImageData-like).
 * @returns {Uint8Array} packed RGB, roi.dstW x roi.dstH
 */
export function extractCrop(img, roi, { replicate }) {
  const [sx, , tx, , sy, ty] = sourceToRoi(roi);
  const scale = ((roi.dstW / roi.src.w + roi.dstH / roi.src.h) / 2) * 2;
  if (scale < 1) {
    const small = resizeArea(img, scale);
    return warpAffineLinear(small, [sx / scale, 0, tx, 0, sy / scale, ty], roi.dstW, roi.dstH, replicate);
  }
  return warpAffineLinear(img, [sx, 0, tx, 0, sy, ty], roi.dstW, roi.dstH, replicate);
}

/**
 * Pinhole intrinsics the reference pipeline assumes for a photo with unknown
 * camera: 60 degree diagonal field of view, principal point at the center.
 */
export function defaultIntrinsics(width, height) {
  const f = Math.hypot(width, height) / (2 * Math.tan(Math.PI / 6));
  return [f, 0, width / 2, 0, f, height / 2, 0, 0, 1];
}

/** Intrinsics in crop pixels: [S; 0 0 1] @ K, S = source-to-ROI transform. */
export function cropIntrinsics(K, roi) {
  const S = sourceToRoi(roi);
  const out = new Float32Array(9);
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 3; j++) {
      out[i * 3 + j] = S[i * 3] * K[j] + S[i * 3 + 1] * K[3 + j] + S[i * 3 + 2] * K[6 + j];
    }
  }
  out[6] = K[6];
  out[7] = K[7];
  out[8] = K[8];
  return out;
}
