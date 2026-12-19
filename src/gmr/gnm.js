// GNM v4 head model (google/gnm-v4, gnm_head.npz): turns GMR's coefficients
// into a 17,821-vertex mesh. Port of gnm/shape/gnm_common.py (NumPy version).

const NEEDED = [
  'template_vertex_positions', // V,3
  'template_joint_positions', // J,3
  'vertex_identity_basis', // I,V,3
  'joint_identity_basis', // I,J,3
  'expression_basis', // E,V,3
  'joint_parent_indices', // J
  'skinning_weights', // J,V
  'triangles', // T,3
  'pose_correctives_regressor', // J*9, V*3
  'mirror_indices', // V: the vertex on the other side of the face
  'vertex_groups', // G,V membership weights (skin, teeth, irises, ...)
  'vertex_group_names', // G
  'expression_names', // E
];

/** Read the arrays we need from an .npz (a zip of .npy files). */
async function readNpz(blob, names) {
  const tailLen = Math.min(blob.size, 65557);
  const tail = new DataView(await blob.slice(blob.size - tailLen).arrayBuffer());
  let eocd = -1;
  for (let i = tailLen - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('GNM file is not a valid .npz');
  const count = tail.getUint16(eocd + 10, true);
  const cdSize = tail.getUint32(eocd + 12, true);
  const cdOffset = tail.getUint32(eocd + 16, true);
  const cd = new DataView(await blob.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  const entries = {};
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (cd.getUint32(p, true) !== 0x02014b50) throw new Error('Bad .npz central directory');
    const method = cd.getUint16(p + 10, true);
    const compSize = cd.getUint32(p + 20, true);
    const nameLen = cd.getUint16(p + 28, true);
    const extraLen = cd.getUint16(p + 30, true);
    const commentLen = cd.getUint16(p + 32, true);
    const local = cd.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(cd.buffer, p + 46, nameLen));
    entries[name.replace(/\.npy$/, '')] = { method, compSize, local };
    p += 46 + nameLen + extraLen + commentLen;
  }
  const out = {};
  await Promise.all(
    names.map(async (name) => {
      const e = entries[name];
      if (!e) throw new Error(`GNM file has no ${name}`);
      const lh = new DataView(await blob.slice(e.local, e.local + 30).arrayBuffer());
      const start = e.local + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
      const raw = blob.slice(start, start + e.compSize);
      let buf;
      if (e.method === 0) buf = await raw.arrayBuffer();
      else if (e.method === 8) {
        buf = await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
      } else throw new Error(`Unsupported compression in ${name}`);
      out[name] = parseNpy(buf, name);
    }),
  );
  return out;
}

function parseNpy(buf, name) {
  const bytes = new Uint8Array(buf);
  const dv = new DataView(buf);
  if (bytes[0] !== 0x93 || String.fromCharCode(...bytes.subarray(1, 6)) !== 'NUMPY') {
    throw new Error(`${name} is not an .npy array`);
  }
  const major = bytes[6];
  const headerLen = major === 1 ? dv.getUint16(8, true) : dv.getUint32(8, true);
  const headerStart = major === 1 ? 10 : 12;
  const header = new TextDecoder().decode(bytes.subarray(headerStart, headerStart + headerLen));
  const descr = /'descr':\s*'([^']+)'/.exec(header)[1];
  if (/'fortran_order':\s*True/.test(header)) throw new Error(`${name}: Fortran order not supported`);
  const shape = /'shape':\s*\(([^)]*)\)/
    .exec(header)[1]
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map(Number);
  const offset = headerStart + headerLen;
  const n = shape.reduce((a, b) => a * b, 1);
  let data;
  if (descr === '<f4') data = new Float32Array(buf, offset, n);
  else if (descr === '<i4') data = new Int32Array(buf, offset, n);
  else if (descr === '<i8') data = Int32Array.from(new BigInt64Array(buf, offset, n), Number);
  else if (descr === '<f8') data = Float32Array.from(new Float64Array(buf, offset, n));
  else if (/^<U\d+$/.test(descr)) {
    // Fixed-width UTF-32 strings, padded with NULs.
    const width = Number(descr.slice(2));
    const codes = new Uint32Array(buf.slice(offset, offset + n * width * 4));
    data = [];
    for (let i = 0; i < n; i++) {
      let str = '';
      for (let k = 0; k < width && codes[i * width + k]; k++) str += String.fromCodePoint(codes[i * width + k]);
      data.push(str);
    }
  } else throw new Error(`${name}: unsupported dtype ${descr}`);
  return { data, shape };
}

/** Nearest rotation (polar decomposition by Newton iteration), row-major 3x3. */
export function orthonormalize(m) {
  let r = Array.from(m);
  for (let it = 0; it < 8; it++) {
    const [a, b, c, d, e, f, g, h, i] = r;
    const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
    // inverse-transpose = cofactor matrix / det
    const cof = [e * i - f * h, f * g - d * i, d * h - e * g, c * h - b * i, a * i - c * g, b * g - a * h, b * f - c * e, c * d - a * f, a * e - b * d];
    r = r.map((v, k) => 0.5 * (v + cof[k] / det));
  }
  return r;
}

export class Gnm {
  static async load(blob) {
    return new Gnm(await readNpz(blob, NEEDED));
  }

  constructor(a) {
    this.V = a.template_vertex_positions.shape[0];
    this.J = a.template_joint_positions.shape[0];
    this.I = a.vertex_identity_basis.shape[0];
    this.E = a.expression_basis.shape[0];
    this.template = a.template_vertex_positions.data;
    this.jointTemplate = a.template_joint_positions.data;
    this.idBasis = a.vertex_identity_basis.data;
    this.jointIdBasis = a.joint_identity_basis.data;
    this.expBasis = a.expression_basis.data;
    this.parents = Array.from(a.joint_parent_indices.data);
    this.weights = a.skinning_weights.data;
    this.triangles = Uint32Array.from(a.triangles.data);
    this.regressor = a.pose_correctives_regressor.data;
    this.mirror = a.mirror_indices.data;
    this.expressionNames = a.expression_names.data;
    const V = this.V, groups = a.vertex_groups.data;
    this.groups = new Map(a.vertex_group_names.data.map((name, g) => [name, groups.subarray(g * V, (g + 1) * V)]));
  }

  /** out += scale * sum_i coeffs[i] * basis[i], over V*3 values; zero coefficients are skipped. */
  addBasis(out, coeffs, basis, scale = 1) {
    const n = this.V * 3;
    for (let i = 0; i < coeffs.length; i++) {
      const c = coeffs[i] * scale;
      if (c === 0) continue;
      const off = i * n;
      for (let k = 0; k < n; k++) out[k] += c * basis[off + k];
    }
    return out;
  }

  /** Joint positions before posing: the template moved by scale * identity. */
  bindJoints(identity, scale = 1) {
    const J3 = this.J * 3;
    const joints = Float64Array.from(this.jointTemplate);
    for (let i = 0; i < identity.length; i++) {
      const c = identity[i] * scale;
      for (let k = 0; k < J3; k++) joints[k] += c * this.jointIdBasis[i * J3 + k];
    }
    return joints;
  }

  /**
   * World transforms (3x4, row-major) of the joints, and the translation that
   * takes a bind-pose point to the world for each.
   * @param {Float64Array} joints bind-pose joint positions, J*3
   * @param {number[][]} R local rotation of each joint, row-major 3x3, orthonormal
   */
  worldTransforms(joints, R, translation) {
    const world = [];
    for (let j = 0; j < this.J; j++) {
      const p = this.parents[j];
      const t =
        p < 0
          ? [0, 1, 2].map((a) => joints[j * 3 + a] + translation[a])
          : [0, 1, 2].map((a) => joints[j * 3 + a] - joints[p * 3 + a]);
      const local = [...R[j].slice(0, 3), t[0], ...R[j].slice(3, 6), t[1], ...R[j].slice(6, 9), t[2]];
      if (p < 0) world.push(local);
      else {
        const P = world[p];
        const m = new Array(12);
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 4; c++) {
            m[r * 4 + c] = P[r * 4] * local[c] + P[r * 4 + 1] * local[4 + c] + P[r * 4 + 2] * local[8 + c] + (c === 3 ? P[r * 4 + 3] : 0);
          }
        }
        world.push(m);
      }
    }
    // Translation taking bind-pose points to world: t_world - R_world @ joint.
    const bind = world.map((m, j) =>
      [0, 1, 2].map((r) => m[r * 4 + 3] - (m[r * 4] * joints[j * 3] + m[r * 4 + 1] * joints[j * 3 + 1] + m[r * 4 + 2] * joints[j * 3 + 2])),
    );
    return { world, bind };
  }

  /**
   * Poses unposed vertices: adds the pose correctives, then skins them.
   * @param {Float32Array} rest V*3 template + identity + expression
   * @param {Float32Array} [out] V*3 result, camera coordinates
   * @param {Float32Array} [work] V*3 scratch space
   */
  pose(rest, joints, R, translation, out = new Float32Array(this.V * 3), work = new Float32Array(this.V * 3)) {
    const { V, J } = this;
    work.set(rest);
    // Pose correctives from (R - I), joint-major, row-major.
    const feat = new Float32Array(J * 9);
    for (let j = 0; j < J; j++) for (let k = 0; k < 9; k++) feat[j * 9 + k] = R[j][k] - (k % 4 === 0 ? 1 : 0);
    this.addBasis(work, feat, this.regressor);

    const { world, bind } = this.worldTransforms(joints, R, translation);
    const W = this.weights;
    for (let vi = 0; vi < V; vi++) {
      const x = work[vi * 3], y = work[vi * 3 + 1], z = work[vi * 3 + 2];
      let ox = 0, oy = 0, oz = 0;
      for (let j = 0; j < J; j++) {
        const w = W[j * V + vi];
        if (w === 0) continue;
        const m = world[j], t = bind[j];
        ox += w * (m[0] * x + m[1] * y + m[2] * z + t[0]);
        oy += w * (m[4] * x + m[5] * y + m[6] * z + t[1]);
        oz += w * (m[8] * x + m[9] * y + m[10] * z + t[2]);
      }
      out[vi * 3] = ox;
      out[vi * 3 + 1] = oy;
      out[vi * 3 + 2] = oz;
    }
    return out;
  }

  /**
   * @param {{identity: Float32Array, expression: Float32Array,
   *          rotmats: Float32Array, translation: Float32Array}} p
   *   GMR outputs: rotmats is J*9 row-major, translation in meters.
   * @returns {Float32Array} V*3 vertices in camera coordinates (OpenCV axes:
   *   x right, y down, z forward), meters.
   */
  vertices({ identity, expression, rotmats, translation }) {
    const rest = new Float32Array(this.template);
    this.addBasis(rest, identity, this.idBasis);
    this.addBasis(rest, expression, this.expBasis);
    const R = [];
    for (let j = 0; j < this.J; j++) R.push(orthonormalize(rotmats.subarray(j * 9, j * 9 + 9)));
    return this.pose(rest, this.bindJoints(identity), R, translation);
  }
}
