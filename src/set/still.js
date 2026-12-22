// Plaza mode's small pictures: landmarks drawn once into plain 2D canvases: <canvas data-landmark="steps">.
// All of them share one WebGL context, which is released right after, so a page
// that needs the GPU or the memory for something else (/gmr/) gets it back.

import * as THREE from 'three';
import { addLight, aim, disposeScene, makeMaterials, makeRenderer } from './materials.js';
import { buildLandmark } from './landmarks.js';

const YAW = 0.5;
const PITCH = 0.5;

export function drawLandmarks(canvases) {
  const glCanvas = document.createElement('canvas');
  let renderer;
  try {
    renderer = makeRenderer(glCanvas);
  } catch {
    return; // no WebGL: the pages work without the pictures
  }
  const dpr = Math.min(devicePixelRatio || 1, 2);
  for (const c of canvases) {
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (!w || !h) continue;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    const scene = new THREE.Scene();
    // A thumbnail in a list has no room for a shadow.
    addLight(scene, 3, h > 100);
    scene.add(buildLandmark(c.dataset.landmark, makeMaterials()));
    const camera = new THREE.OrthographicCamera();
    aim(camera, new THREE.Vector3(0, 0.95, 0), YAW, PITCH);
    // Same scale for every landmark, so they stay one family.
    const half = 1.55;
    const s = half / Math.min(w, h);
    Object.assign(camera, { left: -w * s, right: w * s, top: h * s, bottom: -h * s, near: 0.1, far: 100 });
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    c.width = glCanvas.width;
    c.height = glCanvas.height;
    c.getContext('2d').drawImage(glCanvas, 0, 0);
    c.dataset.live = '';
    disposeScene(scene);
  }
  renderer.dispose();
  renderer.forceContextLoss();
}

