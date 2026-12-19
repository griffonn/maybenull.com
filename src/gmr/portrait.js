// The haunted portrait: the fitted head, painted with the photo itself, looks
// at the pointer (or a finger, or the way the phone is tilted), turns its head
// a little after its eyes, blinks, and pulls faces.
//
// Every frame poses the GNM head again from its parts: the template plus the
// photo's identity and expression, a change of expression, a blink, then the
// head and eye joints turned towards the target. The shader colours each point
// of the moving head with the photo pixel that point covered in the original
// fit, if the camera could see it there. Points it couldn't see (the side of
// the face away from the camera, the inside of a mouth that was shut) take the
// matching point on the other side of the face, and failing that a colour
// sampled from the photo or a plain one for teeth, tongue and eyeballs.
//
// Behind it, the photo with the head painted out (inpaint.js) is drawn on a
// grid that is pulled along with the head's outline, fading out with distance,
// so hair beyond GNM's bald scalp moves with the head instead of staying put.
// A slightly larger copy of the scalp and ears, drawn from behind (only its
// rim shows past the head), carries the photo's pixels just outside the head's
// outline along with it and covers any gap between head and background.

import * as THREE from 'three';
import { applyRecipe, eyesShut, FACES } from './expressions.js';
import { orthonormalize } from './gnm.js';
import { paintOutHead } from './inpaint.js';

const VERTEX = /* glsl */ `
attribute vec3 aOrig;
attribute vec3 aOrigN;
attribute vec3 aMirror;
attribute vec3 aMirrorN;
attribute vec3 aFallback;
attribute float aLoose;
varying vec3 vOrig;
varying vec3 vOrigN;
varying vec3 vMirror;
varying vec3 vMirrorN;
varying vec3 vFallback;
varying float vLoose;
varying vec3 vView;
void main() {
  vLoose = aLoose;
  vOrig = aOrig;
  vOrigN = aOrigN;
  vMirror = aMirror;
  vMirrorN = aMirrorN;
  vFallback = aFallback;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uPhoto;
uniform sampler2D uDepth;
uniform vec4 uK;      // fx, fy, cx, cy
uniform vec2 uSize;   // photo width, height
uniform vec2 uRange;  // near, far of the depth pass
varying vec3 vOrig;
varying vec3 vOrigN;
varying vec3 vMirror;
varying vec3 vMirrorN;
varying vec3 vFallback;
varying float vLoose;
varying vec3 vView;

float depthAt(vec2 uv) {
  float z = texture2D(uDepth, uv).r * 2.0 - 1.0;
  float n = uRange.x, f = uRange.y;
  return 2.0 * n * f / ((f + n) - z * (f - n));
}

// The photo's colour at a point of the fitted head (OpenCV camera axes), and
// how much to trust it: zero where the camera couldn't see that point.
vec4 photoAt(vec3 p, vec3 normal) {
  vec2 px = vec2(uK.x * p.x / p.z + uK.z, uK.y * p.y / p.z + uK.w);
  vec2 uv = vec2(px.x / uSize.x, 1.0 - px.y / uSize.y);
  float facing = dot(normalize(normal), normalize(-p));
  float tol = 0.0015 + 0.006 * (1.0 - clamp(facing, 0.0, 1.0));
  float hidden = smoothstep(tol, 2.0 * tol, p.z - depthAt(uv));
  float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  return vec4(texture2D(uPhoto, uv).rgb, inside * (1.0 - hidden) * smoothstep(-0.05, 0.02, facing));
}

void main() {
  vec4 own = photoAt(vOrig, vOrigN);
  vec4 mirrored = photoAt(vMirror, vMirrorN);
  vec3 n = normalize(cross(dFdx(vView), dFdy(vView)));
  float light = 0.7 + 0.3 * abs(dot(n, normalize(vec3(0.3, 0.6, 1.0))));
  // Scalp, ears and neck the camera didn't see: the photo where they'd be, which
  // is hair or skin near the head's edge. Teeth, tongue and eyes: a plain colour.
  vec3 unseen = mix(vFallback * light, own.rgb, vLoose);
  vec3 color = mix(mix(unseen, mirrored.rgb, mirrored.a), own.rgb, own.a);
  gl_FragColor = vec4(color, 1.0);
}`;

// The rim: the scalp pushed out from the head's centre, coloured with the photo
// where that pushed-out point was in the original fit.
const RIM_VERTEX = /* glsl */ `
attribute vec3 aOrig;
uniform vec3 uCenter;
uniform vec3 uCenter0;
uniform float uGrow;
varying vec3 vOrig;
void main() {
  vOrig = aOrig + normalize(aOrig - uCenter0) * uGrow;
  vec3 p = position + normalize(position - uCenter) * uGrow;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const RIM_FRAGMENT = /* glsl */ `
uniform sampler2D uPhoto;
uniform vec4 uK;
uniform vec2 uSize;
varying vec3 vOrig;
void main() {
  vec2 px = vec2(uK.x * vOrig.x / vOrig.z + uK.z, uK.y * vOrig.y / vOrig.z + uK.w);
  gl_FragColor = vec4(texture2D(uPhoto, vec2(px.x / uSize.x, 1.0 - px.y / uSize.y)).rgb, 1.0);
}`;
const RIM_GROW = 0.008; // m

// The background: positions already in clip space, no camera.
const FLAT_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;
const FLAT_FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(texture2D(uMap, vUv).rgb, 1.0);
}`;

// The warped patch of background around the head: this many cells across, and
// how far (in head heights) the pull reaches past the head's outline.
const PATCH_CELLS = 40;
const PULL_REACH = 0.35;
const MAX_TEXTURE = 2048;

// Gaze: the pointer's offset from the face, in normalized image units, becomes
// a point this far in front of the face (m), moved sideways this much per unit.
const VIEW_DISTANCE = 0.5;
const SIDEWAYS = 0.8;
const EYE_YAW = 0.6, EYE_UP = 0.35, EYE_DOWN = 0.45; // radians
const HEAD_GAIN = 0.45, HEAD_YAW = 0.35, HEAD_PITCH = 0.22;
const IDLE_AFTER = 2.5; // seconds without input before it looks back at you

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t));

/** Row-major 3x3 product. */
function mul3(a, b) {
  const m = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) m[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return m;
}

/** Turn by yaw (towards +x) then pitch (towards +y, up in the head's frame): Ry(yaw) Rx(-pitch). */
function turn(yaw, pitch) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  return [cy, sy * sp, sy * cp, 0, cp, -sp, -sy, cy * sp, cy * cp];
}

/** a^T (p - o) for a row-major rotation a: a world direction in that frame. */
function intoFrame(m, p, o) {
  const d = [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
  return [0, 1, 2].map((c) => m[c] * d[0] + m[3 + c] * d[1] + m[6 + c] * d[2]);
}

const yawOf = (d) => Math.atan2(d[0], d[2]);
const pitchOf = (d) => Math.atan2(d[1], Math.hypot(d[0], d[2]));
const rotationOf = (w) => [w[0], w[1], w[2], w[4], w[5], w[6], w[8], w[9], w[10]];
const positionOf = (w) => [w[3], w[7], w[11]];

export class Portrait {
  /**
   * @param {object} o
   * @param {import('./viewer.js').MeshViewer} o.viewer
   * @param {import('./gnm.js').Gnm} o.gnm
   * @param {{identity, expression, rotmats, translation}} o.params GMR's fit
   * @param {Float32Array} o.verts the fitted mesh, OpenCV camera axes
   * @param {number[]} o.K photo intrinsics
   * @param {ImageBitmap} o.bitmap the photo
   * @param {ImageData} o.imageData the photo's pixels
   */
  constructor({ viewer, gnm, params, verts, K, bitmap, imageData }) {
    this.viewer = viewer;
    this.gnm = gnm;
    this.K = K;
    this.width = bitmap.width;
    this.height = bitmap.height;
    const { V, J } = gnm;

    // The fit, taken apart.
    this.fitR = [];
    for (let j = 0; j < J; j++) this.fitR.push(orthonormalize(params.rotmats.subarray(j * 9, j * 9 + 9)));
    this.translation = Array.from(params.translation);
    this.identity = Float32Array.from(params.identity);
    this.photoExpression = Float32Array.from(params.expression);
    this.idOffset = gnm.addBasis(new Float32Array(V * 3), params.identity, gnm.idBasis);
    this.base = gnm.addBasis(Float32Array.from(gnm.template), params.expression, gnm.expBasis);
    const fitWorld = gnm.worldTransforms(gnm.bindJoints(this.identity), this.fitR, this.translation).world;
    this.face = this.eyeMidpoint(fitWorld); // the point it looks out from, fixed when the shape changes
    this.headPos = positionOf(fitWorld[1]);
    this.headRot = rotationOf(fitWorld[1]);

    // Expression: offsets from the photo's own, blended over a short transition.
    this.coeffs = this.photoExpression;
    this.from = new Float32Array(V * 3);
    this.to = new Float32Array(V * 3);
    this.now = new Float32Array(V * 3);
    this.blend = 1;
    this.blinkOffset = new Float32Array(V * 3);
    this.updateBlink();
    this.setCaricature(1);

    this.rest = new Float32Array(V * 3);
    this.work = new Float32Array(V * 3);
    this.headMoves = true;

    // Gaze state, all in camera coordinates.
    const ahead = this.lookPoint(0, 0);
    this.eyeTarget = ahead.slice();
    this.headTarget = ahead.slice();
    this.input = null; // {dx, dy, t}
    this.tilt = null; // {beta, gamma, beta0, gamma0}
    this.jitter = [0, 0];
    this.nextSaccade = 0;
    this.nextBlink = 1.5;
    this.blinkStart = -1;
    this.time = 0;

    this.background = paintOutHead(bitmap, verts, gnm.triangles, K);
    this.buildScene(verts, bitmap, imageData);
    this.buildBackground(verts);

    this.onMouse = (e) => {
      if (e.pointerType === 'mouse' || e.pointerType === 'pen') this.pointAt(e.clientX, e.clientY);
    };
    this.onTouch = (e) => {
      if (e.pointerType !== 'touch' || !this.viewer.mode.startsWith('portrait')) return;
      if (e.type === 'pointerdown') this.viewer.stage.setPointerCapture(e.pointerId);
      this.pointAt(e.clientX, e.clientY);
    };
    this.onLeave = () => {
      if (this.input) this.input.t = -Infinity;
    };
    this.onTilt = (e) => {
      if (e.beta == null || e.gamma == null) return;
      if (!this.tilt) this.tilt = { beta0: e.beta, gamma0: e.gamma };
      this.tilt.beta = e.beta;
      this.tilt.gamma = e.gamma;
    };
  }

  eyeMidpoint(world) {
    const a = positionOf(world[2]), b = positionOf(world[3]);
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  }

  buildScene(verts, bitmap, imageData) {
    const { gnm, K } = this;
    const { V } = gnm;
    const renderer = this.viewer.renderer;

    // Normals of the fitted mesh, for how squarely the camera saw each point.
    const fitted = new THREE.BufferGeometry();
    fitted.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    fitted.setIndex(new THREE.BufferAttribute(gnm.triangles, 1));
    fitted.computeVertexNormals();
    const normals = fitted.getAttribute('normal').array;
    const mirror = gnm.mirror;
    const mirrorPos = new Float32Array(V * 3), mirrorNormal = new Float32Array(V * 3);
    for (let v = 0; v < V; v++) {
      for (let k = 0; k < 3; k++) {
        mirrorPos[v * 3 + k] = verts[mirror[v] * 3 + k];
        mirrorNormal[v * 3 + k] = normals[mirror[v] * 3 + k];
      }
    }

    const geometry = new THREE.BufferGeometry();
    this.positions = new THREE.BufferAttribute(Float32Array.from(verts), 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.positions);
    geometry.setAttribute('aOrig', new THREE.BufferAttribute(verts, 3));
    geometry.setAttribute('aOrigN', new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute('aMirror', new THREE.BufferAttribute(mirrorPos, 3));
    geometry.setAttribute('aMirrorN', new THREE.BufferAttribute(mirrorNormal, 3));
    geometry.setAttribute('aFallback', new THREE.BufferAttribute(this.fallbackColors(verts, normals, imageData), 3));
    const face = gnm.groups.get('hockey_mask'), outside = gnm.groups.get('skin_exterior'), earGroup = gnm.groups.get('ears');
    const loose = new Float32Array(V);
    for (let v = 0; v < V; v++) loose[v] = (outside[v] > 0.5 || earGroup[v] > 0.5) && face[v] < 0.5 ? 1 : 0;
    geometry.setAttribute('aLoose', new THREE.BufferAttribute(loose, 1));
    geometry.setIndex(new THREE.BufferAttribute(gnm.triangles, 1));

    // Depth of the fitted head as the photo's camera saw it.
    let zMin = Infinity, zMax = 0;
    for (let i = 2; i < verts.length; i += 3) {
      zMin = Math.min(zMin, verts[i]);
      zMax = Math.max(zMax, verts[i]);
    }
    const near = Math.max(0.01, zMin - 0.1), far = zMax + 0.1;
    const maxSide = Math.min(MAX_TEXTURE, renderer.capabilities.maxTextureSize);
    const scale = Math.min(1, maxSide / Math.max(this.width, this.height));
    const dw = Math.max(1, Math.round(this.width * scale)), dh = Math.max(1, Math.round(this.height * scale));
    this.depthTarget = new THREE.WebGLRenderTarget(dw, dh, { depthBuffer: true, depthTexture: new THREE.DepthTexture(dw, dh) });
    const depthCamera = new THREE.PerspectiveCamera();
    depthCamera.projectionMatrix.copy(photoProjection(K, this.width, this.height, near, far));
    depthCamera.projectionMatrixInverse.copy(depthCamera.projectionMatrix).invert();
    const depthScene = new THREE.Scene();
    const depthMesh = new THREE.Mesh(fitted, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    depthMesh.scale.set(1, -1, -1); // OpenCV camera axes to three.js
    depthScene.add(depthMesh);
    const clear = renderer.getClearAlpha();
    renderer.setRenderTarget(this.depthTarget);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(depthScene, depthCamera);
    renderer.setRenderTarget(null);
    renderer.setClearColor(0x000000, clear);
    depthMesh.material.dispose();
    fitted.dispose();

    // The photo as a texture, no bigger than the GPU allows.
    const tscale = Math.min(1, Math.min(MAX_TEXTURE, renderer.capabilities.maxTextureSize) / Math.max(this.width, this.height));
    const photo = document.createElement('canvas');
    photo.width = Math.round(this.width * tscale);
    photo.height = Math.round(this.height * tscale);
    photo.getContext('2d').drawImage(bitmap, 0, 0, photo.width, photo.height);
    this.photoTexture = new THREE.CanvasTexture(photo);
    this.photoTexture.anisotropy = 4;

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        uPhoto: { value: this.photoTexture },
        uDepth: { value: this.depthTarget.depthTexture },
        uK: { value: new THREE.Vector4(K[0], K[4], K[2], K[5]) },
        uSize: { value: new THREE.Vector2(this.width, this.height) },
        uRange: { value: new THREE.Vector2(near, far) },
      },
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.scale.set(1, -1, -1);
    this.mesh.frustumCulled = false;

    // The rim: scalp and ear triangles only, sharing the head's vertices.
    const skin = gnm.groups.get('skin_exterior'), ears = gnm.groups.get('ears');
    const outer = (v) => skin[v] > 0.5 || ears[v] > 0.5;
    const tris = gnm.triangles, rimIndex = [];
    for (let t = 0; t < tris.length; t += 3) {
      if (outer(tris[t]) && outer(tris[t + 1]) && outer(tris[t + 2])) rimIndex.push(tris[t], tris[t + 1], tris[t + 2]);
    }
    const rimGeometry = new THREE.BufferGeometry();
    rimGeometry.setAttribute('position', this.positions);
    rimGeometry.setAttribute('aOrig', geometry.getAttribute('aOrig'));
    rimGeometry.setIndex(rimIndex);
    this.rimMaterial = new THREE.ShaderMaterial({
      vertexShader: RIM_VERTEX,
      fragmentShader: RIM_FRAGMENT,
      side: THREE.BackSide,
      uniforms: {
        uPhoto: { value: this.photoTexture },
        uK: this.material.uniforms.uK,
        uSize: this.material.uniforms.uSize,
        uCenter: { value: new THREE.Vector3(...this.headPos) },
        uCenter0: { value: new THREE.Vector3(...this.headPos) },
        uGrow: { value: RIM_GROW },
      },
    });
    this.rim = new THREE.Mesh(rimGeometry, this.rimMaterial);
    this.rim.scale.set(1, -1, -1);
    this.rim.frustumCulled = false;

    this.scene = new THREE.Scene();
    this.scene.add(this.mesh, this.rim);
  }

  /**
   * The painted-out photo as a full-screen quad, and over the head a grid whose
   * points follow the head's outline: each moves by a distance-weighted average
   * of how the outline points near it moved, fading out away from the head.
   */
  buildBackground(verts) {
    const { gnm, K, width: W, height: H } = this;
    const project = (x, y, z) => [(K[0] * x) / z + K[2], (K[4] * y) / z + K[5]];

    const scale = Math.min(1, Math.min(MAX_TEXTURE, this.viewer.renderer.capabilities.maxTextureSize) / Math.max(W, H));
    const bg = document.createElement('canvas');
    bg.width = Math.round(W * scale);
    bg.height = Math.round(H * scale);
    bg.getContext('2d').drawImage(this.background, 0, 0, bg.width, bg.height);
    this.backgroundTexture = new THREE.CanvasTexture(bg);
    this.flatMaterial = new THREE.ShaderMaterial({
      vertexShader: FLAT_VERTEX,
      fragmentShader: FLAT_FRAGMENT,
      uniforms: { uMap: { value: this.backgroundTexture } },
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.flatMaterial);
    quad.renderOrder = -2;
    quad.frustumCulled = false;

    // Outline points: skin and ears the camera saw nearly edge-on.
    const normals = this.mesh.geometry.getAttribute('aOrigN').array;
    const skin = gnm.groups.get('skin_exterior'), ears = gnm.groups.get('ears');
    let edge = [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let v = 0; v < gnm.V; v++) {
      if (skin[v] < 0.5 && ears[v] < 0.5) continue;
      const x = verts[v * 3], y = verts[v * 3 + 1], z = verts[v * 3 + 2];
      const facing = -(normals[v * 3] * x + normals[v * 3 + 1] * y + normals[v * 3 + 2] * z) / Math.hypot(x, y, z);
      if (Math.abs(facing) > 0.3) continue;
      edge.push(v);
      const [u, w] = project(x, y, z);
      minX = Math.min(minX, u);
      maxX = Math.max(maxX, u);
      minY = Math.min(minY, w);
      maxY = Math.max(maxY, w);
    }
    const step = Math.max(1, Math.floor(edge.length / 400));
    edge = edge.filter((_, i) => i % step === 0);
    this.edge = Int32Array.from(edge);
    this.edgeStart = new Float32Array(edge.length * 2);
    edge.forEach((v, i) => this.edgeStart.set(project(verts[v * 3], verts[v * 3 + 1], verts[v * 3 + 2]), i * 2));
    this.edgeMove = new Float32Array(edge.length * 2);

    // The grid, over the head and as far again as the pull reaches.
    const size = Math.max(maxX - minX, maxY - minY);
    const reach = PULL_REACH * size;
    const pad = 2.3 * reach;
    const x0 = minX - pad, x1 = maxX + pad, y0 = minY - pad, y1 = maxY + pad;
    const n = PATCH_CELLS, m = Math.max(2, Math.round((n * (y1 - y0)) / (x1 - x0)));
    const geometry = new THREE.PlaneGeometry(2, 2, n, m);
    const count = (n + 1) * (m + 1);
    this.gridStart = new Float32Array(count * 2);
    const uv = geometry.getAttribute('uv').array;
    for (let j = 0; j <= m; j++) {
      for (let i = 0; i <= n; i++) {
        const k = j * (n + 1) + i;
        const u = x0 + ((x1 - x0) * i) / n, v = y0 + ((y1 - y0) * j) / m;
        this.gridStart[k * 2] = u;
        this.gridStart[k * 2 + 1] = v;
        uv[k * 2] = u / W;
        uv[k * 2 + 1] = 1 - v / H;
      }
    }
    // Weights: inverse squared distance to each outline point, normalized, times a
    // fade with the distance to the nearest one.
    const E = edge.length;
    this.gridWeights = new Float32Array(count * E);
    const eps2 = (0.03 * size) ** 2;
    for (let k = 0; k < count; k++) {
      const qx = this.gridStart[k * 2], qy = this.gridStart[k * 2 + 1];
      let sum = 0, nearest = Infinity;
      for (let e = 0; e < E; e++) {
        const d2 = (qx - this.edgeStart[e * 2]) ** 2 + (qy - this.edgeStart[e * 2 + 1]) ** 2;
        nearest = Math.min(nearest, d2);
        const w = 1 / (d2 + eps2);
        this.gridWeights[k * E + e] = w;
        sum += w;
      }
      const fade = Math.exp(-nearest / (reach * reach));
      for (let e = 0; e < E; e++) this.gridWeights[k * E + e] *= fade / sum;
    }
    this.gridPositions = geometry.getAttribute('position');
    this.gridPositions.setUsage(THREE.DynamicDrawUsage);
    this.patch = new THREE.Mesh(geometry, this.flatMaterial);
    this.patch.renderOrder = -1;
    this.patch.frustumCulled = false;
    this.updateBackground(verts);

    this.backdrop = new THREE.Group();
    this.backdrop.add(quad, this.patch);
    this.scene.add(this.backdrop);
  }

  /** Moves the grid with the head's outline, for posed vertices. */
  updateBackground(posed) {
    const { K, width: W, height: H, edge, edgeStart, edgeMove, gridStart, gridWeights } = this;
    const E = edge.length;
    for (let e = 0; e < E; e++) {
      const v = edge[e];
      const z = posed[v * 3 + 2];
      edgeMove[e * 2] = (K[0] * posed[v * 3]) / z + K[2] - edgeStart[e * 2];
      edgeMove[e * 2 + 1] = (K[4] * posed[v * 3 + 1]) / z + K[5] - edgeStart[e * 2 + 1];
    }
    const pos = this.gridPositions.array;
    const count = gridStart.length / 2;
    for (let k = 0; k < count; k++) {
      let dx = 0, dy = 0;
      const off = k * E;
      for (let e = 0; e < E; e++) {
        const w = gridWeights[off + e];
        dx += w * edgeMove[e * 2];
        dy += w * edgeMove[e * 2 + 1];
      }
      pos[k * 3] = ((gridStart[k * 2] + dx) / W) * 2 - 1;
      pos[k * 3 + 1] = 1 - ((gridStart[k * 2 + 1] + dy) / H) * 2;
      pos[k * 3 + 2] = 0;
    }
    this.gridPositions.needsUpdate = true;
  }

  /** A plain colour per vertex for parts the photo doesn't show. */
  fallbackColors(verts, normals, imageData) {
    const { gnm, K } = this;
    const { V } = gnm;
    const group = (name) => gnm.groups.get(name);
    const T = gnm.template;
    const { width, height, data } = imageData;

    // Median photo colour over the vertices of a set the camera faced squarely.
    const sample = (pick, minFacing) => {
      const rs = [], gs = [], bs = [];
      for (let v = 0; v < V; v++) {
        if (!pick(v)) continue;
        const x = verts[v * 3], y = verts[v * 3 + 1], z = verts[v * 3 + 2];
        const len = Math.hypot(x, y, z);
        const facing = -(normals[v * 3] * x + normals[v * 3 + 1] * y + normals[v * 3 + 2] * z) / len;
        if (facing < minFacing) continue;
        const u = Math.round((K[0] * x) / z + K[2]), w = Math.round((K[4] * y) / z + K[5]);
        if (u < 0 || w < 0 || u >= width || w >= height) continue;
        const i = (w * width + u) * 4;
        rs.push(data[i]);
        gs.push(data[i + 1]);
        bs.push(data[i + 2]);
      }
      if (rs.length < 20) return null;
      const med = (a) => a.sort((p, q) => p - q)[a.length >> 1] / 255;
      return [med(rs), med(gs), med(bs)];
    };
    const face = group('hockey_mask'), skin = group('skin_exterior'), ears = group('ears');
    const isHair = (v) => skin[v] > 0.5 && face[v] < 0.5 && ears[v] < 0.5 && (T[v * 3 + 1] > 0.335 || (T[v * 3 + 2] < -0.02 && T[v * 3 + 1] > 0.2));
    const skinColor = sample((v) => face[v] > 0.5, 0.5) || [0.78, 0.62, 0.52];
    const hairColor = sample(isHair, 0.3) || skinColor;
    const iris = sample((v) => group('irises')[v] > 0.5, 0.5);
    const irisColor = iris ? iris.map((c) => c * 0.8) : [0.3, 0.22, 0.17];

    const parts = [
      ['pupils', [0.06, 0.05, 0.05]],
      ['irises', irisColor],
      ['teeth', [0.86, 0.83, 0.76]],
      ['gums', [0.66, 0.33, 0.35]],
      ['tongue', [0.7, 0.36, 0.38]],
      ['mouth_sock', [0.26, 0.08, 0.09]],
      ['eye_sockets', skinColor.map((c) => c * 0.55)],
      ['eyes', [0.9, 0.88, 0.85]],
    ].map(([name, color]) => [group(name), color]);
    const out = new Float32Array(V * 3);
    for (let v = 0; v < V; v++) {
      let color = isHair(v) ? hairColor : skinColor;
      for (const [g, c] of parts) {
        if (g[v] > 0.5) {
          color = c;
          break;
        }
      }
      out.set(color, v * 3);
    }
    return out;
  }

  // ---- what it does -------------------------------------------------------

  /** One of FACES by name, or 'photo' for the photo's own expression. */
  setFace(name) {
    const names = this.gnm.expressionNames;
    this.setExpression(name === 'photo' ? this.photoExpression : applyRecipe(this.photoExpression, FACES[name], names));
  }

  /** Blends to these expression coefficients (e.g. read off another photo). */
  setExpression(coeffs) {
    const { gnm } = this;
    this.coeffs = Float32Array.from(coeffs);
    this.from.set(this.now);
    this.to.fill(0);
    gnm.addBasis(
      this.to,
      this.coeffs.map((c, i) => c - this.photoExpression[i]),
      gnm.expBasis,
    );
    this.blend = 0;
    this.updateBlink();
  }

  updateBlink() {
    const shut = eyesShut(this.coeffs, this.gnm.expressionNames);
    this.blinkOffset.fill(0);
    this.gnm.addBasis(
      this.blinkOffset,
      shut.map((c, i) => c - this.coeffs[i]),
      this.gnm.expBasis,
    );
  }

  /** 0 is the average head, 1 the photo's, more exaggerates what makes it differ. */
  setCaricature(s) {
    const { gnm } = this;
    this.shape = s;
    this.joints = gnm.bindJoints(this.identity, s);
    // Keep the point between the eyes where it was, so the face stays on the photo.
    const world = gnm.worldTransforms(this.joints, this.fitR, this.translation).world;
    const mid = this.eyeMidpoint(world);
    this.shapeTranslation = this.translation.map((t, k) => t + this.face[k] - mid[k]);
  }

  /** The pointer, in page coordinates. */
  pointAt(clientX, clientY) {
    const r = this.viewer.stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const u = ((clientX - r.left) / r.width) * this.width;
    const v = ((clientY - r.top) / r.height) * this.height;
    const K = this.K, F = this.face;
    this.input = { dx: (u - K[2]) / K[0] - F[0] / F[2], dy: (v - K[5]) / K[4] - F[1] / F[2], t: this.time };
  }

  /** A point in front of the face, offset by (dx, dy) in normalized image units. */
  lookPoint(dx, dy) {
    const F = this.face;
    const len = Math.hypot(...F);
    return [F[0] - (F[0] / len) * VIEW_DISTANCE + dx * SIDEWAYS, F[1] - (F[1] / len) * VIEW_DISTANCE + dy * SIDEWAYS, F[2] - (F[2] / len) * VIEW_DISTANCE];
  }

  /** Where it wants to look now, camera coordinates. */
  target() {
    const t = this.time;
    // Small glances while it isn't following anything, now and then a bigger one.
    if (t >= this.nextSaccade) {
      const big = Math.random() < 0.15;
      const r = big ? 0.25 : 0.04;
      this.jitter = [(Math.random() * 2 - 1) * r, (Math.random() * 2 - 1) * r * 0.6];
      this.nextSaccade = t + (big ? 0.7 : 0.6 + Math.random() * 2.2);
    }
    if (this.viewer.mode === 'portrait-3d') {
      // Look at whoever is turning it around: the 3D view's camera.
      const c = this.viewer.orbitCamera.position;
      return [c.x + this.jitter[0] * 0.3, -c.y + this.jitter[1] * 0.3, -c.z];
    }
    const active = this.input && t - this.input.t < IDLE_AFTER;
    if (active) return this.lookPoint(this.input.dx, this.input.dy);
    if (this.tilt?.beta != null) {
      // Ease the neutral angle towards how the phone is being held.
      const k = 1 - Math.exp(-this.dt / 3);
      this.tilt.beta0 += (this.tilt.beta - this.tilt.beta0) * k;
      this.tilt.gamma0 += (this.tilt.gamma - this.tilt.gamma0) * k;
      const dx = clamp((this.tilt.gamma - this.tilt.gamma0) / 25, -1, 1) * 0.35;
      const dy = clamp((this.tilt.beta - this.tilt.beta0) / 25, -1, 1) * 0.25;
      if (Math.abs(dx) + Math.abs(dy) > 0.02) return this.lookPoint(dx + this.jitter[0] * 0.3, dy + this.jitter[1] * 0.3);
    }
    return this.lookPoint(this.jitter[0], this.jitter[1]);
  }

  blinkAmount() {
    const t = this.time;
    if (this.blinkStart < 0 && t >= this.nextBlink) {
      this.blinkStart = t;
      this.nextBlink = t + 1.8 + Math.random() * 4.5;
    }
    if (this.blinkStart < 0) return 0;
    const s = t - this.blinkStart;
    if (s < 0.07) return s / 0.07;
    if (s < 0.1) return 1;
    if (s < 0.22) return 1 - (s - 0.1) / 0.12;
    this.blinkStart = -1;
    return 0;
  }

  /** Advances by dt seconds and poses the mesh. */
  step(dt) {
    const { gnm } = this;
    this.dt = dt;
    this.time += dt;

    // Gaze: eyes quick, head slow.
    const T = this.target();
    const ke = 1 - Math.exp(-dt / 0.05), kh = 1 - Math.exp(-dt / 0.45);
    for (let k = 0; k < 3; k++) {
      this.eyeTarget[k] += (T[k] - this.eyeTarget[k]) * ke;
      this.headTarget[k] += (T[k] - this.headTarget[k]) * kh;
    }

    // Head: part of the way from facing the camera to facing the target, plus a slow sway.
    const R = this.fitR.slice();
    let yaw = 0, pitch = 0;
    if (this.headMoves) {
      const toCamera = intoFrame(this.headRot, [0, 0, 0], this.headPos);
      const toTarget = intoFrame(this.headRot, this.headTarget, this.headPos);
      yaw = clamp(HEAD_GAIN * (yawOf(toTarget) - yawOf(toCamera)), -HEAD_YAW, HEAD_YAW);
      pitch = clamp(HEAD_GAIN * (pitchOf(toTarget) - pitchOf(toCamera)), -HEAD_PITCH, HEAD_PITCH);
    }
    yaw += 0.012 * Math.sin(this.time * 0.37);
    pitch += 0.01 * Math.sin(this.time * 0.91 + 1);
    R[1] = mul3(this.fitR[1], turn(yaw, pitch));

    // Eyes: each turns towards the target, within what eyes can do.
    const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const world = gnm.worldTransforms(this.joints, [R[0], R[1], I, I], this.shapeTranslation).world;
    const head = rotationOf(world[1]);
    for (const j of [2, 3]) {
      const d = intoFrame(head, this.eyeTarget, positionOf(world[j]));
      R[j] = turn(clamp(yawOf(d), -EYE_YAW, EYE_YAW), clamp(pitchOf(d), -EYE_DOWN, EYE_UP));
    }

    // Shape: base + changed expression + blink + caricature.
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / 0.35);
      const e = ease(this.blend);
      for (let i = 0; i < this.now.length; i++) this.now[i] = this.from[i] + (this.to[i] - this.from[i]) * e;
    }
    const blink = this.blinkAmount();
    const { rest, base, now, blinkOffset, idOffset, shape } = this;
    for (let i = 0; i < rest.length; i++) rest[i] = base[i] + now[i] + blink * blinkOffset[i] + shape * idOffset[i];
    gnm.pose(rest, this.joints, R, this.shapeTranslation, this.positions.array, this.work);
    this.positions.needsUpdate = true;
    this.rimMaterial.uniforms.uCenter.value.set(...positionOf(world[1]));
    this.backdrop.visible = this.rim.visible = this.viewer.mode === 'portrait';
    if (this.backdrop.visible) this.updateBackground(this.positions.array);
  }

  // ---- running ------------------------------------------------------------

  start() {
    if (this.running) return;
    this.running = true;
    addEventListener('pointermove', this.onMouse);
    document.documentElement.addEventListener('pointerleave', this.onLeave);
    const stage = this.viewer.stage;
    stage.addEventListener('pointerdown', this.onTouch);
    stage.addEventListener('pointermove', this.onTouch);
    addEventListener('deviceorientation', this.onTilt);
    // Rest while the picture is scrolled out of sight.
    this.inView = true;
    this.observer = new IntersectionObserver(([entry]) => (this.inView = entry.isIntersecting));
    this.observer.observe(stage);
    let last = performance.now();
    const frame = (now) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (document.hidden || !this.inView) return;
      this.step(dt);
      this.viewer.render();
    };
    this.raf = requestAnimationFrame(frame);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    removeEventListener('pointermove', this.onMouse);
    document.documentElement.removeEventListener('pointerleave', this.onLeave);
    const stage = this.viewer.stage;
    stage.removeEventListener('pointerdown', this.onTouch);
    stage.removeEventListener('pointermove', this.onTouch);
    removeEventListener('deviceorientation', this.onTilt);
    this.observer?.disconnect();
  }

  dispose() {
    this.stop();
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.photoTexture.dispose();
    this.backgroundTexture.dispose();
    this.rim.geometry.dispose();
    this.rimMaterial.dispose();
    this.flatMaterial.dispose();
    for (const o of this.backdrop.children) o.geometry.dispose();
    this.depthTarget.depthTexture.dispose();
    this.depthTarget.dispose();
  }
}

/** three.js projection matrix of the photo's pinhole camera. */
export function photoProjection(K, W, H, near, far) {
  const [fx, , cx, , fy, cy] = K;
  return new THREE.Matrix4().set(
    (2 * fx) / W, 0, 1 - (2 * cx) / W, 0,
    0, (2 * fy) / H, (2 * cy) / H - 1, 0,
    0, 0, -(far + near) / (far - near), (-2 * far * near) / (far - near),
    0, 0, -1, 0,
  );
}
