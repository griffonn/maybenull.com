// The photo with the head painted out. The area the fitted head covers is
// filled in from its surroundings (push-pull: average outward over a pyramid,
// then blend back down), so a head that turns or changes shape doesn't leave a
// second outline behind it. The fill only has to be smooth, so it's computed
// small and scaled up.

const WORK = 320;

const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

/**
 * @param {ImageBitmap} bitmap the photo
 * @param {Float32Array} verts V*3 fitted vertices, OpenCV camera axes
 * @param {Uint32Array} triangles
 * @param {number[]} K 3x3 row-major intrinsics
 * @returns {HTMLCanvasElement} the photo at full size with the head filled in
 */
export function paintOutHead(bitmap, verts, triangles, K) {
  const W = bitmap.width, H = bitmap.height;
  const out = canvas(W, H);
  const octx = out.getContext('2d');
  octx.drawImage(bitmap, 0, 0);

  const n = verts.length / 3;
  const px = new Float32Array(n * 2);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const z = verts[i * 3 + 2];
    const u = (K[0] * verts[i * 3]) / z + K[2];
    const v = (K[4] * verts[i * 3 + 1]) / z + K[5];
    px[i * 2] = u;
    px[i * 2 + 1] = v;
    minX = Math.min(minX, u);
    maxX = Math.max(maxX, u);
    minY = Math.min(minY, v);
    maxY = Math.max(maxY, v);
  }
  const pad = 0.3 * Math.max(maxX - minX, maxY - minY);
  const x0 = Math.max(0, Math.floor(minX - pad)), x1 = Math.min(W, Math.ceil(maxX + pad));
  const y0 = Math.max(0, Math.floor(minY - pad)), y1 = Math.min(H, Math.ceil(maxY + pad));
  if (x1 - x0 < 4 || y1 - y0 < 4) return out;
  const bw = x1 - x0, bh = y1 - y0;
  const s = Math.min(1, WORK / Math.max(bw, bh));
  const w = Math.max(4, Math.round(bw * s)), h = Math.max(4, Math.round(bh * s));

  // The photo around the head, small.
  const small = canvas(w, h).getContext('2d', { willReadFrequently: true });
  small.imageSmoothingQuality = 'high';
  small.drawImage(bitmap, x0, y0, bw, bh, 0, 0, w, h);
  const rgba = small.getImageData(0, 0, w, h).data;

  // Where the head is: every triangle, wound the same way so they all add up.
  const mctx = canvas(w, h).getContext('2d', { willReadFrequently: true });
  mctx.setTransform(w / bw, 0, 0, h / bh, (-x0 * w) / bw, (-y0 * h) / bh);
  mctx.beginPath();
  for (let t = 0; t < triangles.length; t += 3) {
    let a = triangles[t], b = triangles[t + 1], c = triangles[t + 2];
    const area = (px[b * 2] - px[a * 2]) * (px[c * 2 + 1] - px[a * 2 + 1]) - (px[c * 2] - px[a * 2]) * (px[b * 2 + 1] - px[a * 2 + 1]);
    if (area < 0) [b, c] = [c, b];
    mctx.moveTo(px[a * 2], px[a * 2 + 1]);
    mctx.lineTo(px[b * 2], px[b * 2 + 1]);
    mctx.lineTo(px[c * 2], px[c * 2 + 1]);
    mctx.closePath();
  }
  mctx.fillStyle = '#000';
  mctx.fill();
  const malpha = mctx.getImageData(0, 0, w, h).data;
  const mask = new Float32Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = malpha[i * 4 + 3] / 255;

  // Fill from pixels clear of the head's edge; paint over all but its outermost pixel,
  // so the photo's own edge stays where the head still covers it.
  const known = morph(mask, w, h, 2, Math.max).map((m) => 1 - m);
  const fill = pushPull(rgba, known, w, h);
  const alpha = blur(morph(mask, w, h, 1, Math.min), w, h);

  const fctx = canvas(w, h).getContext('2d');
  const img = fctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    img.data[i * 4] = fill[i * 3];
    img.data[i * 4 + 1] = fill[i * 3 + 1];
    img.data[i * 4 + 2] = fill[i * 3 + 2];
    img.data[i * 4 + 3] = Math.round(alpha[i] * 255);
  }
  fctx.putImageData(img, 0, 0);
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(fctx.canvas, 0, 0, w, h, x0, y0, bw, bh);
  return out;
}

/** Square max or min filter of radius r. */
function morph(src, w, h, r, op) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = src[y * w + x];
      for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) v = op(v, src[y * w + k]);
      tmp[y * w + x] = v;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = tmp[y * w + x];
      for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) v = op(v, tmp[k * w + x]);
      out[y * w + x] = v;
    }
  }
  return out;
}

/** 3x3 box blur. */
function blur(src, w, h) {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0, cnt = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          sum += src[yy * w + xx];
          cnt++;
        }
      }
      out[y * w + x] = sum / cnt;
    }
  }
  return out;
}

/**
 * Fills pixels with known weight below 1 from their surroundings.
 * @param {Uint8ClampedArray} rgba
 * @param {Float32Array} known weight of each pixel's own colour, 0..1
 * @returns {Float32Array} w*h*3 colours
 */
function pushPull(rgba, known, w, h) {
  // Push: premultiplied colour and weight, averaged 2x2 per level.
  const levels = [];
  let c = new Float32Array(w * h * 3), a = Float32Array.from(known);
  for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) c[i * 3 + k] = rgba[i * 4 + k] * a[i];
  levels.push({ c, a, w, h });
  while (w > 1 || h > 1) {
    const w2 = Math.ceil(w / 2), h2 = Math.ceil(h / 2);
    const c2 = new Float32Array(w2 * h2 * 3), a2 = new Float32Array(w2 * h2);
    for (let y = 0; y < h2; y++) {
      for (let x = 0; x < w2; x++) {
        let cnt = 0;
        const j = y * w2 + x;
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            const xx = 2 * x + dx, yy = 2 * y + dy;
            if (xx >= w || yy >= h) continue;
            const i = yy * w + xx;
            a2[j] += a[i];
            c2[j * 3] += c[i * 3];
            c2[j * 3 + 1] += c[i * 3 + 1];
            c2[j * 3 + 2] += c[i * 3 + 2];
            cnt++;
          }
        }
        a2[j] /= cnt;
        c2[j * 3] /= cnt;
        c2[j * 3 + 1] /= cnt;
        c2[j * 3 + 2] /= cnt;
      }
    }
    levels.push({ c: c2, a: a2, w: w2, h: h2 });
    c = c2;
    a = a2;
    w = w2;
    h = h2;
  }
  // Pull: from the top, each level is its own colour where known, else the level above.
  const top = levels[levels.length - 1];
  let f = new Float32Array(3);
  for (let k = 0; k < 3; k++) f[k] = top.a[0] > 0 ? top.c[k] / top.a[0] : 128;
  for (let l = levels.length - 2; l >= 0; l--) {
    const { c, a, w, h } = levels[l];
    const up = levels[l + 1];
    const nf = new Float32Array(w * h * 3);
    for (let y = 0; y < h; y++) {
      const sy = Math.min(Math.max((y + 0.5) / 2 - 0.5, 0), up.h - 1);
      const y0 = Math.floor(sy), y1 = Math.min(y0 + 1, up.h - 1), fy = sy - y0;
      for (let x = 0; x < w; x++) {
        const sx = Math.min(Math.max((x + 0.5) / 2 - 0.5, 0), up.w - 1);
        const x0 = Math.floor(sx), x1 = Math.min(x0 + 1, up.w - 1), fx = sx - x0;
        const i = y * w + x;
        for (let k = 0; k < 3; k++) {
          const u =
            (f[(y0 * up.w + x0) * 3 + k] * (1 - fx) + f[(y0 * up.w + x1) * 3 + k] * fx) * (1 - fy) +
            (f[(y1 * up.w + x0) * 3 + k] * (1 - fx) + f[(y1 * up.w + x1) * 3 + k] * fx) * fy;
          nf[i * 3 + k] = c[i * 3 + k] + (1 - a[i]) * u;
        }
      }
    }
    f = nf;
  }
  return f;
}
