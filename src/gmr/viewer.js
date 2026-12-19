// Draws the photo, the detector's box and landmarks, and the GNM mesh, either
// overlaid through the photo's camera (pinhole K) or as a free 3D view. The
// haunted portrait (portrait.js) draws through the same two cameras: modes
// 'portrait' (in the photo) and 'portrait-3d'.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export class MeshViewer {
  constructor(stage) {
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
      color: 0xdcd6cc,
      roughness: 0.65,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    this.wireMaterial = new THREE.MeshBasicMaterial({ color: 0xfb923c, wireframe: true, transparent: true, opacity: 0.35 });
    this.mesh = null;
    this.wire = null;

    this.overlayCamera = new THREE.PerspectiveCamera();
    this.orbitCamera = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
    this.controls = new OrbitControls(this.orbitCamera, this.gl);
    this.controls.enableDamping = false;
    this.controls.enabled = false;
    this.controls.addEventListener('change', () => this.render());

    this.mode = 'overlay';
    this.portrait = null;
    this.opacity = 0.85;
    this.wireframe = false;
    this.showLandmarks = true;
    this.bitmap = null;
    this.detection = null;

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(stage);
  }

  setPhoto(bitmap) {
    this.setPortrait(null);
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
    if (this.mode === 'portrait' && this.portrait) {
      ctx.drawImage(this.portrait.background, 0, 0);
      return;
    }
    ctx.drawImage(this.bitmap, 0, 0);
    const d = this.detection;
    if (!d || !this.showLandmarks || this.mode !== 'overlay') return;
    const unit = Math.max(w, h) / 600;
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 1.5 * unit;
    ctx.setLineDash([6 * unit, 4 * unit]);
    ctx.strokeRect(d.box.x, d.box.y, d.box.w, d.box.h);
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(251, 146, 60, 0.9)';
    const r = 1.1 * unit;
    for (let i = 0; i < d.landmarks.length; i += 2) {
      ctx.beginPath();
      ctx.arc(d.landmarks[i], d.landmarks[i + 1], r, 0, 2 * Math.PI);
      ctx.fill();
    }
  }

  clearMesh() {
    this.setPortrait(null);
    if (this.mesh) {
      this.scene.remove(this.mesh, this.wire);
      this.mesh.geometry.dispose();
      this.mesh = this.wire = null;
    }
    this.render();
  }

  /**
   * @param {Float32Array} verts V*3 camera coordinates, OpenCV axes (y down, z forward)
   * @param {Uint32Array} triangles
   * @param {number[]} K 3x3 row-major intrinsics of the photo
   */
  setMesh(verts, triangles, K) {
    this.setPortrait(null);
    if (this.mesh) {
      this.scene.remove(this.mesh, this.wire);
      this.mesh.geometry.dispose();
    }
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
    geometry.computeBoundingSphere();
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.wire = new THREE.Mesh(geometry, this.wireMaterial);
    this.scene.add(this.mesh, this.wire);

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

    // Orbit camera: start from the photo's viewpoint, looking at the head.
    const radius = geometry.boundingSphere.radius;
    this.controls.target.copy(center);
    const dist = radius / Math.sin(THREE.MathUtils.degToRad(15)) * 1.1;
    this.orbitCamera.position.copy(center).add(new THREE.Vector3(0, 0, dist));
    this.orbitCamera.near = dist / 100;
    this.orbitCamera.far = dist * 10;
    this.orbitCamera.updateProjectionMatrix();
    this.controls.update();
    this.apply();
  }

  get is3d() {
    return this.mode === 'orbit' || this.mode === 'portrait-3d';
  }

  get haunted() {
    return this.mode.startsWith('portrait') && !!this.portrait;
  }

  setMode(mode) {
    this.mode = mode;
    this.controls.enabled = this.is3d;
    this.stage.classList.toggle('orbit', this.is3d);
    this.stage.classList.toggle('portrait', mode === 'portrait');
    if (this.haunted) this.portrait.start();
    else this.portrait?.stop();
    this.drawPhoto();
    this.apply();
  }

  /** Hands over the haunted portrait for this mesh (or null), disposing the old one. */
  setPortrait(portrait) {
    if (this.portrait === portrait) return;
    this.portrait?.dispose();
    this.portrait = portrait;
    this.setMode(this.mode);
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
    this.stage.classList.toggle('haunted', this.haunted);
    // Wireframe: draw the surface into the depth buffer only, so hidden edges stay hidden.
    this.material.colorWrite = !this.wireframe;
    if (this.wire) this.wire.visible = this.wireframe;
    this.render();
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
    const camera = this.is3d ? this.orbitCamera : this.overlayCamera;
    if (this.haunted) {
      this.renderer.render(this.portrait.scene, camera);
      return;
    }
    // Key light from just above the viewer.
    this.light.position.copy(camera.position).add(new THREE.Vector3(0, 0.3, 0).applyQuaternion(camera.quaternion));
    if (this.mesh) this.light.target.position.copy(this.mesh.geometry.boundingSphere.center);
    this.renderer.render(this.scene, camera);
  }

  /** PNG of what's on screen: photo plus overlay, at the photo's resolution. */
  async snapshot() {
    const c = document.createElement('canvas');
    if (!this.is3d) {
      c.width = this.photo.width;
      c.height = this.photo.height;
      const ctx = c.getContext('2d');
      ctx.drawImage(this.photo, 0, 0);
      ctx.globalAlpha = this.mode === 'overlay' ? this.opacity : 1;
      ctx.drawImage(this.gl, 0, 0, c.width, c.height);
    } else {
      c.width = this.gl.width;
      c.height = this.gl.height;
      c.getContext('2d').drawImage(this.gl, 0, 0);
    }
    return new Promise((resolve) => c.toBlob(resolve, 'image/png'));
  }
}
