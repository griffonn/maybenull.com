// From per-face cluster labels, plus the user's edits, to the groups the page shows.

/**
 * The main face of a photo: big, near the middle, and confidently detected.
 * Only faces that got an embedding count. Returns its index, or -1.
 */
export function pickMain(faces, W, H) {
  const halfDiag = Math.hypot(W, H) / 2;
  let best = -1;
  let bestScore = 0;
  faces.forEach((f, i) => {
    if (!f.emb) return;
    const off = Math.hypot(f.x + f.w / 2 - W / 2, f.y + f.h / 2 - H / 2) / halfDiag;
    const s = Math.sqrt(f.w * f.h) * (1 - 0.35 * off) * Math.min(1, f.score / 0.9);
    if (s > bestScore) {
      bestScore = s;
      best = i;
    }
  });
  return best;
}

export const faceKey = (photoId, i) => `${photoId}:${i}`;

/**
 * Edits survive regrouping because they are tied to faces, not to group numbers:
 * a name sits on one face, a merge joins the groups of two faces, and a move
 * sends a photo to the group of a given face (or to nobody, for null).
 * @typedef {{names: Map<string,string>, merges: [string,string][], moves: Map<number,string|null>}} Edits
 *
 * @param {object[]} photos  records with id, status, faces, main
 * @param {{photo: object, i: number, key: string, emb: Float32Array}[]} faces  in clustering order
 * @param {Int32Array} labels  a group id per face
 * @param {Edits} edits
 */
export function makeGroups(photos, faces, labels, edits) {
  const keyIndex = new Map(faces.map((f, i) => [f.key, i]));
  const parent = new Map();
  const find = (x) => {
    while (parent.has(x) && parent.get(x) !== x) x = parent.get(x);
    return x;
  };
  for (const [ka, kb] of edits.merges) {
    if (!keyIndex.has(ka) || !keyIndex.has(kb)) continue;
    const ra = find(labels[keyIndex.get(ka)]);
    const rb = find(labels[keyIndex.get(kb)]);
    if (ra !== rb) parent.set(rb, ra);
  }
  const labelOf = (key) => (keyIndex.has(key) ? find(labels[keyIndex.get(key)]) : null);

  const groups = new Map();
  const group = (label) => {
    if (!groups.has(label)) groups.set(label, { label, photos: [], also: [], mains: [], name: null, rep: null });
    return groups.get(label);
  };

  const unsorted = [];
  const noFace = [];
  const failed = [];
  for (const p of photos) {
    if (p.status === 'failed') {
      failed.push(p);
      continue;
    }
    if (p.status !== 'done') continue;
    let label = null;
    if (edits.moves.has(p.id)) {
      const target = edits.moves.get(p.id);
      if (target === null) {
        unsorted.push(p);
        p.group = null;
        continue;
      }
      label = labelOf(target);
    }
    if (label === null && p.main >= 0) label = labelOf(faceKey(p.id, p.main));
    if (label === null) {
      noFace.push(p);
      p.group = null;
      continue;
    }
    const g = group(label);
    g.photos.push(p);
    if (p.main >= 0 && labelOf(faceKey(p.id, p.main)) === label) g.mains.push(faceKey(p.id, p.main));
    p.group = g;
  }
  // Photos where someone appears but isn't the main face.
  for (const p of photos) {
    if (p.status !== 'done') continue;
    const seen = new Set();
    p.faces.forEach((f, i) => {
      if (!f.emb) return;
      const label = labelOf(faceKey(p.id, i));
      if (label === null || p.group?.label === label || seen.has(label) || !groups.has(label)) return;
      seen.add(label);
      groups.get(label).also.push(p);
    });
  }

  for (const [key, name] of edits.names) {
    const label = labelOf(key);
    if (label === null || !groups.has(label)) continue;
    const g = groups.get(label);
    if (!g.name) {
      g.name = name;
      g.rep = key;
    }
  }

  const embOf = (key) => faces[keyIndex.get(key)].emb;
  const people = [];
  for (const g of groups.values()) {
    if (!g.rep) g.rep = medoid(g.mains, embOf);
    if (g.rep && (g.photos.length >= 2 || g.name)) people.push(g);
    else {
      unsorted.push(...g.photos);
      for (const p of g.photos) p.group = null;
    }
  }
  people.sort((a, b) => b.photos.length - a.photos.length || !!b.name - !!a.name);
  for (const g of people) {
    g.photos.sort(byDate);
    g.also.sort(byDate);
  }
  unsorted.sort(byDate);
  noFace.sort(byDate);
  return { people, unsorted, noFace, failed };
}

function byDate(a, b) {
  return (a.date?.getTime() ?? Infinity) - (b.date?.getTime() ?? Infinity) || a.id - b.id;
}

// The face most like the rest of its group (on a sample, for big groups).
function medoid(keys, embOf) {
  if (!keys.length) return null;
  if (keys.length <= 2) return keys[0];
  const sample = keys.length > 40 ? keys.filter((_, i) => i % Math.ceil(keys.length / 40) === 0) : keys;
  let best = null;
  let bestScore = -Infinity;
  for (const k of sample) {
    const e = embOf(k);
    let s = 0;
    for (const o of sample) {
      if (o === k) continue;
      const f = embOf(o);
      for (let t = 0; t < e.length; t++) s += e[t] * f[t];
    }
    if (s > bestScore) {
      bestScore = s;
      best = k;
    }
  }
  return best;
}
