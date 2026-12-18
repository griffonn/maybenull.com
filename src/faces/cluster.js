// Average-linkage agglomerative clustering of face embeddings.
//
// The whole merge tree is built once (nearest-neighbor chain, O(n²) time,
// n²/2 floats of memory). Cutting it at any similarity is then a union-find
// pass over the sorted merges, so the "how alike" slider regroups instantly.
//
// Distance is 1 − cosine similarity. With average linkage, two groups join
// when the mean similarity over all pairs of faces between them is above the
// threshold.

const MAX_UNITS = 6000;

/**
 * @param {Float32Array} emb  n rows of `dim`, each unit length
 * @returns {{n:number, unitOf:Int32Array, a:Int32Array, b:Int32Array, d:Float32Array}}
 *   merges sorted by distance; a and b are unit indices; unitOf maps each face to its unit.
 */
export function buildTree(emb, n, dim) {
  // Past MAX_UNITS faces the distance matrix gets too big, so near-identical
  // faces are first pooled into units. A unit's distance to another is still the
  // exact average over their faces: the mean of all pairwise dot products is the
  // dot product of the two (unnormalized) mean vectors.
  let unitOf, means, sizes, m;
  if (n > MAX_UNITS) ({ unitOf, means, sizes, m } = pool(emb, n, dim));
  else {
    unitOf = Int32Array.from({ length: n }, (_, i) => i);
    means = emb;
    sizes = new Float64Array(n).fill(1);
    m = n;
  }
  const { a, b, d } = nnChain(means, sizes, m, dim);
  return { n, unitOf, a, b, d };
}

function nnChain(emb, sizes, n, dim) {
  const size = Float64Array.from(sizes);
  const at = (i, j) => (i < j ? n * i - (i * (i + 1)) / 2 + (j - i - 1) : n * j - (j * (j + 1)) / 2 + (i - j - 1));
  const D = new Float32Array((n * (n - 1)) / 2);
  for (let i = 0, k = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++, k++) {
      let s = 0;
      for (let t = 0, p = i * dim, q = j * dim; t < dim; t++) s += emb[p + t] * emb[q + t];
      D[k] = 1 - s;
    }
  }
  const active = new Uint8Array(n).fill(1);
  const ma = [], mb = [], md = [];
  const chain = [];
  let remaining = n;
  let start = 0;
  while (remaining > 1) {
    if (!chain.length) {
      while (!active[start]) start++;
      chain.push(start);
    }
    let x, y, best;
    for (;;) {
      x = chain[chain.length - 1];
      const prev = chain.length > 1 ? chain[chain.length - 2] : -1;
      y = prev;
      best = prev >= 0 ? D[at(x, prev)] : Infinity;
      for (let k = 0; k < n; k++) {
        if (!active[k] || k === x) continue;
        const dk = D[at(x, k)];
        if (dk < best) {
          best = dk;
          y = k;
        }
      }
      if (y === prev) break;
      chain.push(y);
    }
    chain.pop();
    chain.pop();
    // Keep the merged group in slot x; slot y goes away.
    const sx = size[x], sy = size[y];
    for (let k = 0; k < n; k++) {
      if (!active[k] || k === x || k === y) continue;
      const kx = at(k, x);
      D[kx] = (sx * D[kx] + sy * D[at(k, y)]) / (sx + sy);
    }
    size[x] = sx + sy;
    active[y] = 0;
    remaining--;
    ma.push(x);
    mb.push(y);
    md.push(best);
  }
  const order = md.map((_, i) => i).sort((i, j) => md[i] - md[j]);
  return {
    a: Int32Array.from(order, (i) => ma[i]),
    b: Int32Array.from(order, (i) => mb[i]),
    d: Float32Array.from(order, (i) => md[i]),
  };
}

// Greedy pooling: each face joins the first unit whose mean it matches closely
// enough, else starts a new one. If that leaves too many units, the units are
// pooled again with a lower bar, and so on.
function pool(emb, n, dim) {
  let unitOf = Int32Array.from({ length: n }, (_, i) => i);
  let sums = emb; // rows of summed embeddings
  let counts = new Float64Array(n).fill(1);
  let m = n;
  for (let bar = 0.7; m > MAX_UNITS; bar -= 0.1) {
    const next = new Int32Array(m);
    const outSums = [];
    const outNorms = [];
    const outCounts = [];
    for (let i = 0; i < m; i++) {
      let inorm = 0;
      for (let t = 0; t < dim; t++) inorm += sums[i * dim + t] ** 2;
      inorm = Math.sqrt(inorm) || 1;
      let hit = -1;
      for (let u = 0; u < outSums.length; u++) {
        const s = outSums[u];
        let dot = 0;
        for (let t = 0; t < dim; t++) dot += s[t] * sums[i * dim + t];
        if (dot / (outNorms[u] * inorm) >= bar) {
          hit = u;
          break;
        }
      }
      if (hit < 0) {
        hit = outSums.length;
        outSums.push(new Float64Array(dim));
        outNorms.push(0);
        outCounts.push(0);
      }
      const s = outSums[hit];
      let nn = 0;
      for (let t = 0; t < dim; t++) nn += (s[t] += sums[i * dim + t]) ** 2;
      outNorms[hit] = Math.sqrt(nn) || 1;
      outCounts[hit] += counts[i];
      next[i] = hit;
    }
    unitOf = unitOf.map((u) => next[u]);
    m = outSums.length;
    sums = new Float32Array(m * dim);
    outSums.forEach((s, u) => sums.set(s, u * dim));
    counts = Float64Array.from(outCounts);
  }
  const means = new Float32Array(m * dim);
  for (let u = 0; u < m; u++) for (let t = 0; t < dim; t++) means[u * dim + t] = sums[u * dim + t] / counts[u];
  return { unitOf, means, sizes: counts, m };
}

/**
 * Flat groups at a cosine-similarity threshold.
 * @returns {Int32Array} a group id per face (the id of one of its units)
 */
export function cut(tree, similarity) {
  const m = tree.a.length + 1;
  const parent = Int32Array.from({ length: m }, (_, i) => i);
  const find = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const maxD = 1 - similarity;
  for (let k = 0; k < tree.d.length && tree.d[k] <= maxD; k++) {
    const ra = find(tree.a[k]), rb = find(tree.b[k]);
    if (ra !== rb) parent[rb] = ra;
  }
  return Int32Array.from(tree.unitOf, (u) => find(u));
}
