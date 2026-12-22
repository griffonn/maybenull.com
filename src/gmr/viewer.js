// Draws the photo, the detector's box and landmarks, and the GNM mesh, either
// overlaid through the photo's camera (pinhole K) or as a free 3D view.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// Design tokens (src/styles/tokens.css) for marks drawn over the photo and the mesh.
function token(name, fallback) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

export class MeshViewer {
  constructor(stage) {
    this.onPhoto = token('--on-photo', '#fb923c');
    this.stage = stage;
    this.photo = document.createElement('canvas');
    this.photo.className = 'photo';
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setClearColor(0x000000, 0);
    this.gl = this.renderer.domElement;
    this.gl.className = 'mesh';
    stage.append(this.photo, this.gl);

    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x50504a, 1.4));
    this.light = new THREE.DirectionalLight(0xffffff, 1.8);
    this.scene.add(this.light, this.light.target);

    this.material = new THREE.MeshStandardMaterial({
      color: token('--mesh', '#dcd6cc'),
      roughness: 0.65,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    this.wireMaterial = new THREE.MeshBasicMaterial({ color: this.onPhoto, wireframe: true, transparent: true, opacity: 0.35 });
    // The photo projected onto the mesh, over the clay: unlit, because the photo
    // already carries its own shading. Vertex alpha fades it out where the photo
    // doesn't see the surface, so the clay shows through there.
    this.photoMaterial = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      depthFunc: THREE.LessEqualDepth,
    });
    this.mesh = null;
    this.wire = null;
    this.skin = null; // mesh drawn with photoMaterial
    this.projection = null; // {verts (OpenCV camera frame), triangles, K}, kept to texture the mesh on demand

    this.overlayCamera = new THREE.PerspectiveCamera();
    this.orbitCamera = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
    this.controls = new OrbitControls(this.orbitCamera, this.gl);
    this.controls.enableDamping = false;
    this.controls.enabled = false;
    this.controls.addEventListener('change', () => this.render());

    this.mode = 'overlay';
    this.opacity = 0.85;
    this.wireframe = false;
    this.showLandmarks = true;
    this.bitmap = null;
    this.detection = null;

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(stage);
  }

  setPhoto(bitmap) {
    this.bitmap = bitmap;
    this.detection = null;
    const { width: w, height: h } = bitmap;
    this.stage.style.aspectRatio = `${w} / ${h}`;
    this.stage.style.width = `min(100%, calc(75vh * ${w / h}))`;
    this.photo.width = w;
    this.photo.height = h;
    this.clearMesh();
    this.drawPhoto();
  }

  setDetection(detection) {
    this.detection = detection;
    this.drawPhoto();
  }

  drawPhoto() {
    if (!this.bitmap) return;
    const ctx = this.photo.getContext('2d');
    const { width: w, height: h } = this.photo;
    ctx.drawImage(this.bitmap, 0, 0);
    const d = this.detection;
    if (!d || !this.showLandmarks || this.mode !== 'overlay') return;
    const unit = Math.max(w, h) / 600;
    ctx.strokeStyle = this.onPhoto;
    ctx.lineWidth = 1.5 * unit;
    ctx.setLineDash([6 * unit, 4 * unit]);
    ctx.strokeRect(d.box.x, d.box.y, d.box.w, d.box.h);
    ctx.setLineDash([]);
    ctx.fillStyle = this.onPhoto;
    ctx.globalAlpha = 0.9;
    const r = 1.1 * unit;
    for (let i = 0; i < d.landmarks.length; i += 2) {
      ctx.beginPath();
      ctx.arc(d.landmarks[i], d.landmarks[i + 1], r, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  clearMesh() {
    this.dropMesh();
    this.render();
  }

  dropMesh() {
    if (this.mesh) {
      this.scene.remove(this.mesh, this.wire);
      this.mesh.geometry.dispose();
      this.mesh = this.wire = null;
    }
    if (this.skin) {
      this.scene.remove(this.skin);
      this.skin = null;
    }
    this.photoMaterial.map?.dispose();
    this.photoMaterial.map = null;
    this.projection = null;
  }

  /**
   * @param {Float32Array} verts V*3 camera coordinates, OpenCV axes (y down, z forward)
   * @param {Uint32Array} triangles
   * @param {number[]} K 3x3 row-major intrinsics of the photo
   */
  setMesh(verts, triangles, K) {
    // OpenCV camera axes to three.js camera axes: flip y and z.
    const pos = new Float32Array(verts.length);
    for (let i = 0; i < verts.length; i += 3) {
      pos[i] = verts[i];
      pos[i + 1] = -verts[i + 1];
      pos[i + 2] = -verts[i + 2];
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geometry.setIndex(new THREE.BufferAttribute(triangles, 1));
    geometry.computeVertexNormals();
    this.useGeometry(geometry);
    this.projection = { verts, triangles, K };

    // Overlay camera: the photo's own pinhole camera at the origin.
    const [fx, , cx, , fy, cy] = K;
    const W = this.photo.width, H = this.photo.height;
    const center = geometry.boundingSphere.center;
    const near = Math.max(0.01, -center.z - 1), far = -center.z + 1;
    const P = new THREE.Matrix4().set(
      (2 * fx) / W, 0, 1 - (2 * cx) / W, 0,
      0, (2 * fy) / H, (2 * cy) / H - 1, 0,
      0, 0, -(far + near) / (far - near), (-2 * far * near) / (far - near),
      0, 0, -1, 0,
    );
    this.overlayCamera.projectionMatrix.copy(P);
    this.overlayCamera.projectionMatrixInverse.copy(P).invert();
    this.apply();
  }

  /**
   * A mesh on its own, with no photo: a file opened in the viewer.
   * @param {THREE.BufferGeometry} geometry with positions and normals
   */
  showGeometry(geometry) {
    this.bitmap = null;
    this.detection = null;
    this.stage.style.aspectRatio = '4 / 3';
    this.stage.style.width = 'min(100%, calc(75vh * 4 / 3))';
    this.useGeometry(geometry);
    this.setMode('orbit');
  }

  /** Replace the mesh and aim the orbit camera at it, from +z (the photo's viewpoint). */
  useGeometry(geometry) {
    this.dropMesh();
    geometry.computeBoundingSphere();
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.wire = new THREE.Mesh(geometry, this.wireMaterial);
    this.scene.add(this.mesh, this.wire);

    const { center, radius } = geometry.boundingSphere;
    this.controls.target.copy(center);
    const dist = radius / Math.sin(THREE.MathUtils.degToRad(15)) * 1.1;
    this.orbitCamera.position.copy(center).add(new THREE.Vector3(0, 0, dist));
    this.orbitCamera.up.set(0, 1, 0);
    this.orbitCamera.near = dist / 100;
    this.orbitCamera.far = dist * 10;
    this.orbitCamera.updateProjectionMatrix();
    this.controls.update();
    this.controls.saveState();
  }

  /** Back to the view the mesh was first shown from. */
  resetView() {
    this.controls.reset();
    this.render();
  }

  setMode(mode) {
    this.mode = mode;
    // 'overlay': on the photo. 'orbit': clay, drag to turn. 'photo3d': the same, with the photo's colors.
    this.controls.enabled = mode !== 'overlay';
    this.stage.classList.toggle('orbit', mode !== 'overlay');
    this.drawPhoto();
    this.apply();
  }

  setOpacity(v) {
    this.opacity = v;
    this.apply();
  }

  setWireframe(on) {
    this.wireframe = on;
    this.apply();
  }

  setShowLandmarks(on) {
    this.showLandmarks = on;
    this.drawPhoto();
  }

  apply() {
    this.gl.style.opacity = this.mode === 'overlay' ? String(this.opacity) : '1';
    // Wireframe: draw the surface into the depth buffer only, so hidden edges stay hidden.
    this.material.colorWrite = !this.wireframe;
    if (this.wire) this.wire.visible = this.wireframe;
    if (this.mode === 'photo3d' && this.mesh && !this.skin && this.projection) this.makeSkin();
    if (this.skin) this.skin.visible = this.mode === 'photo3d' && !this.wireframe;
    this.render();
  }

  /**
   * Texture the mesh with the photo: each vertex takes the color of the pixel it
   * projects to through the photo's camera. Only the part of the surface the
   * camera sees gets the photo; the rest stays clay.
   */
  makeSkin() {
    const { verts, triangles, K } = this.projection;
    const V = verts.length / 3;
    const [fx, , cx, , fy, cy] = K;
    const W = this.bitmap.width, H = this.bitmap.height;

    // Where each vertex lands on the photo, and the box around the face there.
    const px = new Float64Array(V), py = new Float64Array(V);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < V; i++) {
      const z = verts[3 * i + 2];
      if (!(z > 1e-6)) {
        px[i] = py[i] = NaN;
        continue;
      }
      px[i] = (fx * verts[3 * i]) / z + cx;
      py[i] = (fy * verts[3 * i + 1]) / z + cy;
      x0 = Math.min(x0, px[i]);
      y0 = Math.min(y0, py[i]);
      x1 = Math.max(x1, px[i]);
      y1 = Math.max(y1, py[i]);
    }
    x0 = Math.max(0, Math.floor(x0));
    y0 = Math.max(0, Math.floor(y0));
    x1 = Math.min(W, Math.ceil(x1));
    y1 = Math.min(H, Math.ceil(y1));
    if (!(x1 - x0 >= 2 && y1 - y0 >= 2)) return;

    const visible = visibility(verts, triangles, px, py, { x0, y0, x1, y1 });
    const normals = this.mesh.geometry.getAttribute('normal').array; // three.js axes: y and z flipped
    const uv = new Float32Array(V * 2);
    const color = new Float32Array(V * 4).fill(1);
    for (let i = 0; i < V; i++) {
      uv[2 * i] = (px[i] - x0) / (x1 - x0);
      uv[2 * i + 1] = 1 - (py[i] - y0) / (y1 - y0);
      // How squarely the surface faces the camera: near grazing, one photo pixel
      // smears over a long strip of mesh, so fade those out.
      const X = verts[3 * i], Y = verts[3 * i + 1], Z = verts[3 * i + 2];
      const facing = -(normals[3 * i] * X - normals[3 * i + 1] * Y - normals[3 * i + 2] * Z) / Math.hypot(X, Y, Z);
      const inside = px[i] >= x0 && px[i] <= x1 && py[i] >= y0 && py[i] <= y1;
      color[4 * i + 3] = visible[i] && inside ? THREE.MathUtils.smoothstep(facing, 0.1, 0.35) : 0;
    }
    const geometry = this.mesh.geometry;
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 4));

    // Texture: the face's part of the photo, at most 2048 px on a side.
    const maxSide = Math.min(2048, this.renderer.capabilities.maxTextureSize);
    const scale = Math.min(1, maxSide / Math.max(x1 - x0, y1 - y0));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round((x1 - x0) * scale));
    canvas.height = Math.max(1, Math.round((y1 - y0) * scale));
    canvas.getContext('2d').drawImage(this.bitmap, x0, y0, x1 - x0, y1 - y0, 0, 0, canvas.width, canvas.height);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.photoMaterial.map?.dispose();
    this.photoMaterial.map = texture;
    this.photoMaterial.needsUpdate = true;

    this.skin = new THREE.Mesh(geometry, this.photoMaterial);
    this.skin.renderOrder = 1; // over the clay
    this.scene.add(this.skin);
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.stage;
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.orbitCamera.aspect = w / h;
    this.orbitCamera.updateProjectionMatrix();
    this.render();
  }

  render() {
    const camera = this.mode === 'overlay' ? this.overlayCamera : this.orbitCamera;
    // Key light from just above the viewer.
    this.light.position.copy(camera.position).add(new THREE.Vector3(0, 0.3, 0).applyQuaternion(camera.quaternion));
    if (this.mesh) this.light.target.position.copy(this.mesh.geometry.boundingSphere.center);
    this.renderer.render(this.scene, camera);
  }

  /** PNG of what's on screen: photo plus overlay, at the photo's resolution. */
  async snapshot() {
    const c = document.createElement('canvas');
    if (this.mode === 'overlay') {
      c.width = this.photo.width;
      c.height = this.photo.height;
      const ctx = c.getContext('2d');
      ctx.drawImage(this.photo, 0, 0);
      ctx.globalAlpha = this.opacity;
      ctx.drawImage(this.gl, 0, 0, c.width, c.height);
    } else {
      c.width = this.gl.width;
      c.height = this.gl.height;
      c.getContext('2d').drawImage(this.gl, 0, 0);
    }
    return new Promise((resolve) => c.toBlob(resolve, 'image/png'));
  }
}

/**
 * Which vertices the photo's camera sees: rasterize the mesh into a small depth
 * buffer over the face's box on the photo, then keep the vertices that are no
 * farther than the nearest surface at their pixel.
 * @returns {Uint8Array} 1 for a visible vertex
 */
function visibility(verts, triangles, px, py, box) {
  const V = verts.length / 3;
  const side = 512;
  const s = side / Math.max(box.x1 - box.x0, box.y1 - box.y0);
  const bw = Math.ceil((box.x1 - box.x0) * s) + 1, bh = Math.ceil((box.y1 - box.y0) * s) + 1;
  const inv = new Float32Array(bw * bh); // nearest 1/z per pixel, 0 = empty
  const bx = new Float64Array(V), by = new Float64Array(V);
  for (let i = 0; i < V; i++) {
    bx[i] = (px[i] - box.x0) * s;
    by[i] = (py[i] - box.y0) * s;
  }
  for (let t = 0; t < triangles.length; t += 3) {
    const a = triangles[t], b = triangles[t + 1], c = triangles[t + 2];
    const ax = bx[a], ay = by[a], bxx = bx[b], byy = by[b], cxx = bx[c], cyy = by[c];
    const area = (bxx - ax) * (cyy - ay) - (cxx - ax) * (byy - ay);
    if (!(Math.abs(area) > 1e-12)) continue; // degenerate, or behind the camera (NaN)
    const za = 1 / verts[3 * a + 2], zb = 1 / verts[3 * b + 2], zc = 1 / verts[3 * c + 2];
    const minX = Math.max(0, Math.floor(Math.min(ax, bxx, cxx))), maxX = Math.min(bw - 1, Math.ceil(Math.max(ax, bxx, cxx)));
    const minY = Math.max(0, Math.floor(Math.min(ay, byy, cyy))), maxY = Math.min(bh - 1, Math.ceil(Math.max(ay, byy, cyy)));
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        // Barycentric weights; 1/z is linear in screen space.
        const wa = ((bxx - x) * (cyy - y) - (cxx - x) * (byy - y)) / area;
        const wb = ((cxx - x) * (ay - y) - (ax - x) * (cyy - y)) / area;
        const wc = 1 - wa - wb;
        if (wa < -1e-6 || wb < -1e-6 || wc < -1e-6) continue;
        const z = wa * za + wb * zb + wc * zc;
        const k = y * bw + x;
        if (z > inv[k]) inv[k] = z;
      }
    }
  }
  const out = new Uint8Array(V);
  for (let i = 0; i < V; i++) {
    const x = Math.round(bx[i]), y = Math.round(by[i]);
    if (!(x >= 0 && x < bw && y >= 0 && y < bh)) continue;
    // Nearest surface around the vertex's pixel, so a vertex on a silhouette edge isn't judged by empty background.
    let near = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && xx < bw && yy >= 0 && yy < bh) near = Math.max(near, inv[yy * bw + xx]);
      }
    }
    // Visible if within 5 mm of the nearest surface along the ray.
    out[i] = near > 0 && verts[3 * i + 2] <= 1 / near + 0.005 ? 1 : 0;
  }
  return out;
}
