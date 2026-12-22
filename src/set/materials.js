// Colors and light for the 3D set. Everything reads the --set-* and --ground
// tokens (src/styles/tokens.css), so the set follows light and dark mode.

import * as THREE from 'three';

function token(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

const NAMES = ['white', 'pink', 'blue', 'mint', 'lilac', 'yellow', 'ember'];

/** One flat material per set color, plus a two-color checker for floors. */
export function makeMaterials() {
  const m = {};
  for (const n of NAMES) m[n] = new THREE.MeshLambertMaterial({ color: token(`--set-${n}`) });
  // At night the ember glows a little, or the blue light turns it brown.
  if (matchMedia('(prefers-color-scheme: dark)').matches) {
    m.ember.emissive.copy(m.ember.color);
    m.ember.emissiveIntensity = 0.45;
  }
  m.checker = (a, b, across, down) => {
    const c = document.createElement('canvas');
    c.width = c.height = 2;
    const g = c.getContext('2d');
    g.fillStyle = token(`--set-${a}`);
    g.fillRect(0, 0, 2, 2);
    g.fillStyle = token(`--set-${b}`);
    g.fillRect(0, 0, 1, 1);
    g.fillRect(1, 1, 1, 1);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.NearestFilter;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(across / 2, down / 2);
    t.anisotropy = 8;
    return new THREE.MeshLambertMaterial({ map: t });
  };
  return m;
}

/**
 * Sun from the front left, so fronts are bright, right sides are darker and
 * shadows fall to the right. The CSS slabs (.sheet, .panel) are shaded to match.
 */
export function addLight(scene, reach, ground = true) {
  const night = matchMedia('(prefers-color-scheme: dark)').matches;
  scene.add(new THREE.HemisphereLight(token('--set-sky'), token('--set-bounce'), night ? 2.5 : 2.05));
  const sun = new THREE.DirectionalLight(token('--set-sun'), night ? 2.6 : 2.35);
  sun.position.set(-0.62 * reach, 1.15 * reach, 0.85 * reach);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const s = sun.shadow.camera;
  s.left = s.bottom = -reach;
  s.right = s.top = reach;
  s.near = 0.01;
  s.far = 4 * reach;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 2;
  scene.add(sun, sun.target);

  if (!ground) return;
  // The page itself is the ground: an invisible plane that only shows shadows.
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200),
    new THREE.ShadowMaterial({ color: token('--ground-shadow'), opacity: 1 }),
  );
  plane.rotation.x = -Math.PI / 2;
  plane.receiveShadow = true;
  scene.add(plane);
}

export function makeRenderer(canvas) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  r.setClearColor(0x000000, 0);
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFShadowMap;
  return r;
}

/** An axonometric camera: no vanishing point, the way architects draw a model. */
export function aim(camera, target, yaw, pitch) {
  const d = 40;
  camera.position.set(
    target.x + d * Math.sin(yaw) * Math.cos(pitch),
    target.y + d * Math.sin(pitch),
    target.z + d * Math.cos(yaw) * Math.cos(pitch),
  );
  camera.lookAt(target);
  camera.updateMatrixWorld();
}

/** Screen-plane bounds of some boxes, seen from the camera. */
export function boundsFrom(camera, boxes) {
  const b = { l: Infinity, r: -Infinity, t: -Infinity, b: Infinity };
  const v = new THREE.Vector3();
  for (const box of boxes) {
    for (let i = 0; i < 8; i++) {
      v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
      v.applyMatrix4(camera.matrixWorldInverse);
      b.l = Math.min(b.l, v.x);
      b.r = Math.max(b.r, v.x);
      b.b = Math.min(b.b, v.y);
      b.t = Math.max(b.t, v.y);
    }
  }
  return b;
}

export function shadows(object) {
  object.traverse((o) => {
    if (o.isMesh) o.castShadow = o.receiveShadow = true;
  });
  return object;
}

export function disposeScene(scene) {
  scene.traverse((o) => {
    o.geometry?.dispose();
    for (const m of [o.material].flat()) {
      m?.map?.dispose();
      m?.dispose();
    }
    o.shadow?.map?.dispose();
  });
}
