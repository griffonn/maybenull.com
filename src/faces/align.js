// Face alignment for SFace: the similarity transform that puts YuNet's five
// landmarks (eyes, nose tip, mouth corners) on the standard 112×112 ArcFace
// template, as OpenCV's FaceRecognizerSF.alignCrop does.

export const CROP = 112;
const TEMPLATE = [38.2946, 51.6963, 73.5318, 51.5014, 56.0252, 71.7366, 41.5493, 92.3655, 70.7299, 92.2041];

/**
 * Least-squares similarity (rotation, uniform scale, translation) taking the
 * points `src` to `dst`, both flat [x0, y0, x1, y1, …].
 * Returns {a, b, tx, ty}: x' = a·x − b·y + tx, y' = b·x + a·y + ty.
 */
export function similarity(src, dst) {
  const n = src.length / 2;
  let sx = 0, sy = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    sx += src[2 * i]; sy += src[2 * i + 1];
    dx += dst[2 * i]; dy += dst[2 * i + 1];
  }
  sx /= n; sy /= n; dx /= n; dy /= n;
  let pp = 0, dot = 0, cross = 0;
  for (let i = 0; i < n; i++) {
    const px = src[2 * i] - sx, py = src[2 * i + 1] - sy;
    const qx = dst[2 * i] - dx, qy = dst[2 * i + 1] - dy;
    pp += px * px + py * py;
    dot += px * qx + py * qy;
    cross += px * qy - py * qx;
  }
  const a = dot / pp;
  const b = cross / pp;
  return { a, b, tx: dx - (a * sx - b * sy), ty: dy - (b * sx + a * sy) };
}

/**
 * Transform from photo canvas coordinates to crop canvas coordinates.
 * Landmarks use OpenCV's convention (pixel centers on integers), canvas puts
 * them at +0.5; fitting on shifted points gives the shifted transform.
 */
export function alignTransform(lms) {
  return similarity(
    lms.map((v) => v + 0.5),
    TEMPLATE.map((v) => v + 0.5),
  );
}

/** The photo region that lands in the crop, as whole pixels inside the photo. */
export function sourceRegion(T, width, height, margin = 2) {
  const det = T.a * T.a + T.b * T.b;
  const inv = (u, v) => {
    const x = u - T.tx, y = v - T.ty;
    return [(T.a * x + T.b * y) / det, (-T.b * x + T.a * y) / det];
  };
  const pts = [inv(0, 0), inv(CROP, 0), inv(0, CROP), inv(CROP, CROP)];
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)) - margin);
  const y0 = Math.max(0, Math.floor(Math.min(...ys)) - margin);
  const x1 = Math.min(width, Math.ceil(Math.max(...xs)) + margin);
  const y1 = Math.min(height, Math.ceil(Math.max(...ys)) + margin);
  return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
}

/**
 * Draws the aligned 112×112 face into `ctx` from `source`.
 * When the face is much bigger than the crop, the region around it is first
 * shrunk with the browser's high-quality scaler, so the final bilinear warp
 * does not alias.
 * @param {OffscreenCanvasRenderingContext2D} ctx  a 112×112 context
 * @param {ImageBitmap} source
 * @param {number[]} lms  landmarks in photo pixels
 */
export function drawAligned(ctx, source, lms) {
  const T = alignTransform(lms);
  const scale = Math.hypot(T.a, T.b); // crop px per photo px
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, CROP, CROP);
  ctx.imageSmoothingEnabled = true;
  if (scale >= 0.75) {
    ctx.imageSmoothingQuality = 'low'; // plain bilinear, like cv2.warpAffine
    ctx.setTransform(T.a, T.b, -T.b, T.a, T.tx, T.ty);
    ctx.drawImage(source, 0, 0);
  } else {
    const r = sourceRegion(T, source.width, source.height);
    const cw = Math.max(1, Math.round(r.w * scale));
    const ch = Math.max(1, Math.round(r.h * scale));
    const pre = new OffscreenCanvas(cw, ch);
    const pctx = pre.getContext('2d');
    pctx.imageSmoothingEnabled = true;
    pctx.imageSmoothingQuality = 'high';
    pctx.drawImage(source, r.x, r.y, r.w, r.h, 0, 0, cw, ch);
    const kx = cw / r.w, ky = ch / r.h;
    ctx.imageSmoothingQuality = 'low';
    ctx.setTransform(
      T.a / kx, T.b / kx, -T.b / ky, T.a / ky,
      T.a * r.x - T.b * r.y + T.tx,
      T.b * r.x + T.a * r.y + T.ty,
    );
    ctx.drawImage(pre, 0, 0);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/** RGBA crop pixels → SFace input: planar R, G, B as 0–255 floats. */
export function toSfaceInput(rgba) {
  const n = CROP * CROP;
  const out = new Float32Array(3 * n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    out[i] = rgba[j];
    out[n + i] = rgba[j + 1];
    out[2 * n + i] = rgba[j + 2];
  }
  return out;
}
