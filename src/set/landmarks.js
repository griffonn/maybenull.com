// The small buildings of the set. Each post and tool has one; a post picks its
// own with `landmark:` in its frontmatter. Every builder returns a group that
// stands on y = 0, about 2 units wide, with userData.top = the height where a
// ball lands. Names are listed in names.js (the content schema reads them).

import * as THREE from 'three';
import { shadows } from './materials.js';

const TAU = Math.PI * 2;

function at(mesh, x, y, z) {
  mesh.position.set(x, y, z);
  return mesh;
}
const box = (w, h, d, mat, x = 0, y = 0, z = 0) =>
  at(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat), x, y + h / 2, z);
const drum = (r, h, mat, x = 0, y = 0, z = 0, r2 = r, seg = 40) =>
  at(new THREE.Mesh(new THREE.CylinderGeometry(r2, r, h, seg), mat), x, y + h / 2, z);
const ball = (r, mat, x = 0, y = 0, z = 0) =>
  at(new THREE.Mesh(new THREE.SphereGeometry(r, 40, 28), mat), x, y, z);

/** A flat shape pulled to depth d, centered on z. */
function slab(shape, d, mat, side = mat) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false, curveSegments: 40 });
  g.translate(0, 0, -d / 2);
  return new THREE.Mesh(g, [mat, side]);
}

const builders = {
  // Counted, then sorted: four piles of drums, lowest to highest.
  columns(m) {
    const g = new THREE.Group();
    const h = 0.2;
    [2, 3, 5, 8].forEach((n, k) => {
      const x = -0.84 + k * 0.56;
      g.add(box(0.5, 0.12, 0.5, m.white, x));
      for (let i = 0; i < n; i++) g.add(drum(0.2, h, i % 2 ? m.white : k % 2 ? m.pink : m.blue, x, 0.12 + i * h));
      g.add(box(0.48, 0.1, 0.48, k % 2 ? m.blue : m.pink, x, 0.12 + n * h));
    });
    g.userData.top = [0.84, 1.82, 0];
    return g;
  },

  // Five steps up, with an arch cut through underneath.
  steps(m) {
    const g = new THREE.Group();
    const s = new THREE.Shape();
    const w = 0.4;
    const h = 0.32;
    s.moveTo(-1, 0);
    for (let i = 0; i < 5; i++) {
      s.lineTo(-1 + i * w, (i + 1) * h);
      s.lineTo(-1 + (i + 1) * w, (i + 1) * h);
    }
    s.lineTo(1, 0);
    s.lineTo(0.78, 0);
    s.lineTo(0.78, 0.5);
    s.absarc(0.42, 0.5, 0.36, 0, Math.PI, false);
    s.lineTo(0.06, 0);
    s.closePath();
    g.add(slab(s, 1, m.lilac, m.lilac));
    for (let i = 0; i < 5; i++) g.add(box(w, 0.07, 1.06, i % 2 ? m.white : m.blue, -0.8 + i * w, (i + 1) * h));
    g.userData.top = [0.8, 1.67, 0];
    return g;
  },

  // Two heads, one older: which?
  pair(m) {
    const g = new THREE.Group();
    const head = (r, plinth, x, skin, hat, dir) => {
      const y = plinth + 0.26 + r * 0.85;
      g.add(box(r * 1.9, plinth, r * 1.9, m.white, x));
      g.add(box(r * 1.9 + 0.08, 0.08, r * 1.9 + 0.08, hat, x, plinth - 0.08));
      g.add(drum(r * 0.45, 0.4, skin, x, plinth));
      g.add(ball(r, skin, x, y));
      const nose = new THREE.Mesh(new THREE.ConeGeometry(r * 0.28, r * 0.8, 28), hat);
      nose.rotation.z = (-dir * Math.PI) / 2;
      g.add(at(nose, x + dir * r * 1.2, y, 0));
      const eye = m.white;
      for (const z of [-1, 1]) g.add(ball(r * 0.17, eye, x + dir * r * 0.72, y + r * 0.42, z * r * 0.5));
      return y + r;
    };
    head(0.36, 0.36, -0.58, m.mint, m.pink, 1);
    const top = head(0.46, 0.78, 0.5, m.pink, m.blue, -1);
    g.userData.top = [0.5, top, 0];
    return g;
  },

  // The empty set: a ring with a stair for a slash. Nothing inside.
  void(m) {
    const g = new THREE.Group();
    g.add(box(1.5, 0.2, 0.9, m.white));
    g.add(box(1.1, 0.16, 0.7, m.pink, 0, 0.2));
    const s = new THREE.Shape();
    s.absarc(0, 0, 0.74, 0, TAU, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, 0.5, 0, TAU, true);
    s.holes.push(hole);
    g.add(at(slab(s, 0.42, m.blue, m.mint), 0, 1.02, 0));
    const n = 9;
    for (let i = 0; i < n; i++) {
      const t = (i / (n - 1)) * 2 - 1;
      g.add(box(0.19, 0.19, 0.24, m.white, t * 0.62, 1.02 + t * 0.8 - 0.095));
    }
    g.userData.top = [0, 1.76, 0];
    return g;
  },

  // A house of portraits: nine windows, a face in each, sorted by color.
  faces(m) {
    const g = new THREE.Group();
    g.add(box(1.76, 0.14, 0.86, m.blue));
    g.add(box(1.6, 1.56, 0.5, m.white, 0, 0.14, -0.1));
    const rows = [m.mint, m.pink, m.lilac];
    for (let r = 0; r < 3; r++)
      for (let c = 0; c < 3; c++) {
        const x = (c - 1) * 0.49;
        const y = 0.42 + r * 0.49;
        g.add(box(0.4, 0.4, 0.04, m.blue, x, y - 0.2, 0.15));
        g.add(ball(0.13, rows[r], x, y + 0.03, 0.2));
        g.add(box(0.26, 0.09, 0.12, rows[r], x, y - 0.19, 0.2));
      }
    const roof = new THREE.Shape();
    roof.moveTo(-0.9, 0);
    roof.lineTo(0.9, 0);
    roof.absarc(0, 0, 0.9, 0, Math.PI, false);
    const top = at(slab(roof, 0.6, m.pink, m.pink), 0, 1.7, -0.1);
    top.scale.y = 0.42;
    g.add(top);
    g.userData.top = [0, 2.08, -0.1];
    return g;
  },

  // One head, half of it still a mesh.
  head(m) {
    const g = new THREE.Group();
    g.add(box(1.3, 0.24, 1.1, m.blue), box(1, 0.24, 0.84, m.white, 0, 0.24), drum(0.27, 0.5, m.pink, 0, 0.48));
    const geo = new THREE.IcosahedronGeometry(0.62, 3);
    const skull = at(new THREE.Mesh(geo, m.pink), 0, 1.44, 0);
    skull.scale.set(0.88, 1.08, 1);
    const wire = at(new THREE.LineSegments(new THREE.WireframeGeometry(geo), new THREE.LineBasicMaterial({ color: m.blue.color })), 0, 1.44, 0);
    wire.scale.copy(skull.scale).multiplyScalar(1.012);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.42, 4), m.blue);
    nose.rotation.x = Math.PI / 2;
    g.add(skull, wire, at(nose, 0, 1.42, 0.72), ball(0.09, m.white, -0.2, 1.62, 0.54), ball(0.09, m.white, 0.2, 1.62, 0.54));
    g.userData.top = [0, 2.1, 0];
    return g;
  },

  // Building blocks.
  blocks(m) {
    const g = new THREE.Group();
    g.add(box(0.6, 0.6, 0.6, m.blue, -0.5), box(0.6, 0.6, 0.6, m.mint, 0.5));
    g.add(box(1.7, 0.2, 0.66, m.white, 0, 0.6));
    const half = new THREE.Shape();
    half.absarc(0, 0, 0.5, 0, Math.PI, false);
    g.add(at(slab(half, 0.6, m.pink), -0.26, 0.8, 0));
    g.add(drum(0.26, 0.5, m.lilac, 0.54, 0.8), drum(0.32, 0.5, m.blue, 0.54, 1.3, 0, 0));
    g.userData.top = [-0.26, 1.3, 0];
    return g;
  },

  // A striped gate.
  arch(m) {
    const g = new THREE.Group();
    for (let i = 0; i < 4; i++)
      for (const x of [-0.62, 0.62]) g.add(box(0.44, 0.2, 0.6, i % 2 ? m.white : m.blue, x, i * 0.2));
    const s = new THREE.Shape();
    s.moveTo(0.84, 0);
    s.absarc(0, 0, 0.84, 0, Math.PI, false);
    s.lineTo(-0.4, 0);
    s.absarc(0, 0, 0.4, Math.PI, 0, true);
    s.closePath();
    g.add(at(slab(s, 0.6, m.pink, m.mint), 0, 0.8, 0));
    g.userData.top = [0, 1.64, 0];
    return g;
  },

  // A lighthouse with a cone hat.
  tower(m) {
    const g = new THREE.Group();
    g.add(box(1.2, 0.2, 1.2, m.white));
    for (let i = 0; i < 6; i++) g.add(drum(0.42, 0.2, i % 2 ? m.white : m.lilac, 0, 0.2 + i * 0.2));
    g.add(drum(0.54, 0.1, m.blue, 0, 1.4), drum(0.46, 0.55, m.pink, 0, 1.5, 0, 0));
    g.userData.top = [0, 2.05, 0];
    return g;
  },
};

export function buildLandmark(name, materials) {
  return shadows((builders[name] ?? builders.blocks)(materials));
}
