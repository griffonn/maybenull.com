// The /gmr/ page's mesh viewer: open a mesh file (.obj from this page, or any
// .obj, .ply or .stl) and turn it around. Needs none of the models.

import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshViewer } from './viewer.js';

const KINDS = ['obj', 'ply', 'stl'];

const $ = (id) => document.getElementById(id);
const ui = {
  pick: $('mesh-pick'),
  file: $('mesh-file'),
  drop: $('mesh-drop'),
  status: $('mesh-status'),
  result: $('mesh-result'),
  stage: $('mesh-stage'),
  info: $('mesh-info'),
  wire: $('mesh-wire'),
  reset: $('mesh-reset'),
  png: $('mesh-png'),
};

let viewer = null;
let name = '';

function setStatus(text, kind = '') {
  ui.status.textContent = text;
  ui.status.dataset.kind = kind;
}

/** Positions only, as one non-indexed geometry, from whatever the loader returned. */
function positionsOnly(g) {
  const flat = g.index ? g.toNonIndexed() : g;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', flat.getAttribute('position'));
  return out;
}

function parse(kind, buffer) {
  if (kind === 'obj') {
    const group = new OBJLoader().parse(new TextDecoder().decode(buffer));
    const parts = [];
    group.traverse((o) => {
      if (!o.isMesh) return;
      o.updateMatrixWorld();
      parts.push(positionsOnly(o.geometry).applyMatrix4(o.matrixWorld));
    });
    if (!parts.length) throw new Error('The file has no faces, so there is no surface to show.');
    return parts.length === 1 ? parts[0] : mergeGeometries(parts);
  }
  const g = kind === 'ply' ? new PLYLoader().parse(buffer) : new STLLoader().parse(buffer);
  if (kind === 'ply' && !g.index) throw new Error('The file has no faces, only points, so there is no surface to show.');
  return positionsOnly(g);
}

/**
 * Share corner vertices between triangles again (the loaders split them), so the
 * shading is smooth and the wireframe shows the mesh's own edges.
 */
function weld(geometry) {
  geometry.computeBoundingBox();
  const size = geometry.boundingBox.getSize(new THREE.Vector3()).length();
  const welded = mergeVertices(geometry, Math.max(size * 1e-7, 1e-12));
  geometry.dispose();
  welded.computeVertexNormals();
  welded.computeBoundingBox();
  return welded;
}

function describe(geometry) {
  const vertices = geometry.getAttribute('position').count;
  const triangles = (geometry.index ? geometry.index.count : vertices) / 3;
  const s = geometry.boundingBox.getSize(new THREE.Vector3());
  const n = (v) => v.toLocaleString('en-US');
  const d = (v) => +v.toPrecision(3);
  return `${n(vertices)} vertices · ${n(triangles)} triangles · ${d(s.x)} × ${d(s.y)} × ${d(s.z)} across`;
}

async function open(file) {
  if (!file) return;
  const kind = file.name.split('.').pop().toLowerCase();
  if (!KINDS.includes(kind)) {
    setStatus(`Error: ${file.name} isn't a mesh file this viewer reads. Open an .obj, .ply or .stl file.`, 'error');
    return;
  }
  setStatus(`Reading ${file.name}…`, 'busy');
  try {
    const geometry = weld(parse(kind, await file.arrayBuffer()));
    if (!geometry.getAttribute('position').count) throw new Error('The file has no vertices.');
    name = file.name.replace(/\.[^.]+$/, '');
    ui.result.hidden = false;
    viewer ||= new MeshViewer(ui.stage);
    viewer.setWireframe(ui.wire.checked);
    viewer.showGeometry(geometry);
    ui.info.textContent = `${file.name}: ${describe(geometry)}`;
    ui.reset.disabled = ui.png.disabled = false;
    setStatus('');
  } catch (e) {
    console.error(e);
    setStatus(`Error: couldn't read ${file.name}. ${e?.message || e}`, 'error');
  }
}

function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

ui.pick.addEventListener('click', () => ui.file.click());
ui.file.addEventListener('change', () => {
  open(ui.file.files[0]);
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
  open(e.dataTransfer.files[0]);
});
ui.wire.addEventListener('change', () => viewer?.setWireframe(ui.wire.checked));
ui.reset.addEventListener('click', () => viewer?.resetView());
ui.png.addEventListener('click', async () => download(await viewer.snapshot(), `${name}-view.png`));
