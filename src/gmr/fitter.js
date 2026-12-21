// Landmark fitting for GNM: refines GMR's guess so the mesh lines up with the
// 729 GLR landmarks, and fits one shared face shape to several photos of the
// same person (each photo keeps its own expression and head pose).
//
// Objective (Google's FirstOrderFitter in google/GNM, without its collision
// terms), summed over photos f and landmarks l:
//   sum_f sum_l w_fl |project(x_fl) - u_fl|^2
//   + lambdaId * sum_i c_i (a_i - anchor_i)^2      shared identity a
//   + lambdaEx * sum_f |b_f|^2                     per-photo expression b_f
//   + lambdaPose * sum_f |head joint rotation vector|^2
// with lambdaId = 1e-3 F L / 253 (+ anchorScale F L / 253 when anchored),
// c_i = 100 for teeth components, lambdaEx = 5e-2 L / 383, lambdaPose = 0.1 L / 3.
//

/**
 * @typedef {object} FitterModel  GNM cut down to the landmark vertices. Plain
 *   typed arrays, so it can be posted to a worker. All Float64Array unless noted.
 * @property {number} L  landmarks (729)
 * @property {number} I  identity components (253)
 * @property {number} E  expression components (383)
 * @property {number} J  joints (4: neck, head, left_eye, right_eye)
 * @property {Float64Array} template      [l*3 + a]
 * @property {Float64Array} idBasis       [(i*L + l)*3 + a]
 * @property {Float64Array} expBasis      [(e*L + l)*3 + a]
 * @property {Float64Array} jointTemplate [j*3 + a]
 * @property {Float64Array} jointIdBasis  [(i*J + j)*3 + a]
 * @property {Int32Array}   parents       [j], -1 for the root
 * @property {Float64Array} skinWeights   [j*L + l]
 * @property {Float64Array} regressor     [(k*L + l)*3 + a], k = j*9 + r*3 + c,
 *   multiplied by (R_j - I)[r][c] of the joint's local rotation (as gnm.js)
 * @property {Float64Array} idPriorScale  [i], 100 for teeth components, else 1
 */

/**
 * @param {import('./gnm.js').Gnm} gnm
 * @param {ArrayLike<number>} landmarkVertices  GNM vertex of each GLR landmark
 * @returns {FitterModel}
 */
export function fitterModel(gnm, landmarkVertices) {
  const { V, I, E, J } = gnm;
  const L = landmarkVertices.length;
  const idx = Int32Array.from(landmarkVertices);
  const rows = (src, count) => {
    const out = new Float64Array(count * L * 3);
    for (let k = 0; k < count; k++) {
      for (let l = 0; l < L; l++) {
        for (let a = 0; a < 3; a++) out[(k * L + l) * 3 + a] = src[k * V * 3 + idx[l] * 3 + a];
      }
    }
    return out;
  };
  const skinWeights = new Float64Array(J * L);
  for (let j = 0; j < J; j++) for (let l = 0; l < L; l++) skinWeights[j * L + l] = gnm.weights[j * V + idx[l]];
  const idPriorScale = new Float64Array(I).fill(1);
  gnm.identityNames.forEach((name, i) => {
    if (/teeth/i.test(name)) idPriorScale[i] = 100;
  });
  return {
    L,
    I,
    E,
    J,
    template: rows(gnm.template, 1),
    idBasis: rows(gnm.idBasis, I),
    expBasis: rows(gnm.expBasis, E),
    jointTemplate: Float64Array.from(gnm.jointTemplate),
    jointIdBasis: Float64Array.from(gnm.jointIdBasis),
    parents: Int32Array.from(gnm.parents),
    skinWeights,
    regressor: rows(gnm.regressor, J * 9),
    idPriorScale,
  };
}

/**
 * @typedef {object} GnmParams  as GMR outputs them and gnm.js takes them
 * @property {Float32Array} identity     [I]
 * @property {Float32Array} expression   [E]
 * @property {Float32Array} rotmats      [J*9], local joint rotations, row-major
 * @property {Float32Array} translation  [3], meters, camera frame (OpenCV axes)
 */

/**
 * @typedef {object} FitPhoto
 * @property {ArrayLike<number>} landmarks  [L*2], GLR landmarks in image pixels
 * @property {ArrayLike<number>} weights    [L], FaceDetector.detect weights (0 = ignore)
 * @property {ArrayLike<number>} K          [9], intrinsics, row-major
 * @property {GnmParams} params             starting point (GMR's prediction)
 */

/**
 * Fit one shared identity, plus each photo's expression and pose, to the
 * photos' landmarks.
 *
 * @param {FitterModel} model
 * @param {FitPhoto[]} photos  one or more photos of the same person
 * @param {object} [options]
 * @param {number} [options.iterations=8]      outer rounds (pose, then shape)
 * @param {number} [options.poseIterations=2]  pose updates per round
 * @param {boolean} [options.fitIdentity=true] false keeps the identity fixed
 * @param {ArrayLike<number>|null} [options.identity]  starting identity
 *   (default: mean of the photos' identities)
 * @param {ArrayLike<number>|null} [options.anchor]  identity the prior pulls
 *   toward (default: none, i.e. Google's prior toward zero only)
 * @param {number} [options.anchorScale=0.1]  anchor strength, relative to
 *   F*L/253 per component
 * @param {(done: number, total: number) => void} [options.onProgress]
 * @returns {{identity: Float32Array,
 *            photos: {params: GnmParams, before: number, after: number}[]}}
 *   params: the photo's fitted parameters (identity = the shared one).
 *   before/after: median landmark distance in pixels over landmarks with
 *   weight > 0, at the start and at the end.
 */
export function fitLandmarks(model, photos, options = {}) {
  if (!photos.length) throw new Error('fitLandmarks needs at least one photo');
  const M = model;
  const { L, I, E, J } = M;
  const F = photos.length;
  const K = 2 * L; // residual rows per photo
  const NP = 3 * J + 3; // pose vector: J rotation vectors, translation
  const HEAD = 1;
  const iterations = options.iterations ?? 8;
  const poseIterations = options.poseIterations ?? 2;
  const fitIdentity = options.fitIdentity !== false;
  const anchored = options.anchor != null;
  const anchorScale = options.anchorScale ?? 0.1;

  const lamB = (5e-2 * L) / E;
  const lamPose = (0.1 * L) / 3;
  const lamA = new Float64Array(I);
  for (let i = 0; i < I; i++) {
    lamA[i] = ((1e-3 * F * L) / I) * M.idPriorScale[i] + (anchored ? (anchorScale * F * L) / I : 0);
  }
  const muA = new Float64Array(I);
  if (anchored) muA.set(options.anchor);

  const alpha = new Float64Array(I);
  if (options.identity) alpha.set(options.identity);
  else for (const p of photos) for (let i = 0; i < I; i++) alpha[i] += p.params.identity[i] / F;

  const ws = makeWork(M);
  const states = photos.map((p) => {
    // A landmark counts only with a positive weight and finite coordinates;
    // the rest get weight 0 (and harmless coordinates, so 0 * NaN never occurs).
    const u = new Float64Array(K);
    const w = new Float64Array(L);
    for (let l = 0; l < L; l++) {
      const x = p.landmarks[2 * l], y = p.landmarks[2 * l + 1], wl = p.weights[l];
      if (!(wl > 0 && Number.isFinite(wl) && Number.isFinite(x) && Number.isFinite(y))) continue;
      u[2 * l] = x;
      u[2 * l + 1] = y;
      w[l] = wl;
    }
    const P = new Float64Array(NP);
    for (let j = 0; j < J; j++) matrixToRotvec(p.params.rotmats, 9 * j, P, 3 * j);
    for (let a = 0; a < 3; a++) P[3 * J + a] = p.params.translation[a];
    return {
      u,
      w,
      fx: p.K[0],
      fy: p.K[4],
      cx: p.K[2],
      cy: p.K[5],
      beta: Float64Array.from(p.params.expression),
      p: P,
      before: NaN,
    };
  });
  for (const ph of states) ph.before = medianPx(M, ws, ph, alpha);

  // Shape-step buffers, reused across rounds and photos.
  const A = new Float64Array(K * I);
  const B = new Float64Array(K * E);
  const r = new Float64Array(K);
  const JP = new Float64Array(4 * L); // per landmark: d(u)/dX row 0 (x, z), d(v)/dX row 1 (y, z)
  const Haa = new Float64Array(I * I);
  const ga = new Float64Array(I);
  const S = new Float64Array(E * E);
  const C = new Float64Array(E * I);
  const gb = new Float64Array(E);
  const aug = new Float64Array(E * (I + 1));
  const Xs = states.map(() => new Float64Array(E * I));
  const ys = states.map(() => new Float64Array(E));
  const tmpD = new Float64Array(3 * J);

  for (let it = 0; it < iterations; it++) {
    for (const ph of states) poseStep(M, ws, ph, alpha, poseIterations, lamPose, HEAD);

    if (fitIdentity) {
      Haa.fill(0);
      for (let i = 0; i < I; i++) {
        Haa[i * I + i] = lamA[i];
        ga[i] = lamA[i] * (alpha[i] - muA[i]);
      }
    }
    const m = fitIdentity ? I + 1 : 1; // columns solved against S: C (identity) and gb
    for (let f = 0; f < F; f++) {
      const ph = states[f];
      prepare(M, ws, alpha, ph.beta);
      evalPose(M, ws, ph.p);
      residualAndJac(M, ws, ph, JP, r);
      buildB(M, ws, JP, B);

      S.fill(0);
      accumGram(B, K, E, S);
      mirrorUpper(S, E);
      for (let e = 0; e < E; e++) S[e * E + e] += lamB;
      for (let e = 0; e < E; e++) gb[e] = lamB * ph.beta[e];
      for (let k = 0; k < K; k++) {
        const rk = r[k], bo = k * E;
        for (let e = 0; e < E; e++) gb[e] += B[bo + e] * rk;
      }

      if (fitIdentity) {
        buildA(M, ws, JP, tmpD, A);
        accumGram(A, K, I, Haa);
        for (let k = 0; k < K; k++) {
          const rk = r[k], ao = k * I;
          for (let i = 0; i < I; i++) ga[i] += A[ao + i] * rk;
        }
        C.fill(0);
        accumCross(B, A, K, E, I, C);
        for (let e = 0; e < E; e++) {
          for (let i = 0; i < I; i++) aug[e * m + i] = C[e * I + i];
        }
      }
      for (let e = 0; e < E; e++) aug[e * m + m - 1] = gb[e];
      if (!solveInPlace(S, E, aug, m)) throw new Error('shape step: singular expression system');

      for (let e = 0; e < E; e++) {
        if (fitIdentity) for (let i = 0; i < I; i++) Xs[f][e * I + i] = aug[e * m + i];
        ys[f][e] = aug[e * m + m - 1];
      }
      if (fitIdentity) {
        // Schur complement: Haa -= C^T X, ga -= C^T y (upper triangle of Haa).
        const X = Xs[f], y = ys[f];
        for (let e = 0; e < E; e++) {
          const co = e * I, ye = y[e];
          for (let i = 0; i < I; i++) {
            const ci = C[co + i];
            ga[i] -= ci * ye;
            const ho = i * I;
            for (let j = i; j < I; j++) Haa[ho + j] -= ci * X[co + j];
          }
        }
      }
    }

    const da = new Float64Array(I);
    if (fitIdentity) {
      mirrorUpper(Haa, I);
      for (let i = 0; i < I; i++) da[i] = -ga[i];
      if (!solveInPlace(Haa, I, da, 1)) da.fill(0);
    }
    for (let f = 0; f < F; f++) {
      const beta = states[f].beta, X = Xs[f], y = ys[f];
      for (let e = 0; e < E; e++) {
        let s = y[e];
        if (fitIdentity) {
          const co = e * I;
          for (let i = 0; i < I; i++) s += X[co + i] * da[i];
        }
        beta[e] -= s;
      }
    }
    for (let i = 0; i < I; i++) alpha[i] += da[i];
    options.onProgress?.(it + 1, iterations);
  }

  const identity = Float32Array.from(alpha);
  return {
    identity,
    photos: states.map((ph) => {
      const rotmats = new Float32Array(9 * J);
      for (let j = 0; j < J; j++) rodrigues(ph.p[3 * j], ph.p[3 * j + 1], ph.p[3 * j + 2], rotmats, 9 * j);
      return {
        params: {
          identity: Float32Array.from(alpha),
          expression: Float32Array.from(ph.beta),
          rotmats,
          translation: Float32Array.from(ph.p.subarray(3 * J, 3 * J + 3)),
        },
        before: ph.before,
        after: medianPx(M, ws, ph, alpha),
      };
    }),
  };
}

/**
 * One pose step for one photo: poseIterations rounds of Levenberg-Marquardt on
 * the rotation vectors and translation (lightfit.py pose_step). Updates ph.p.
 */
function poseStep(M, ws, ph, alpha, poseIterations, lamPose, headJoint) {
  const { L, J } = M;
  const NP = 3 * J + 3;
  const K = 2 * L;
  prepare(M, ws, alpha, ph.beta);
  const m = K + 3;
  const sLam = Math.sqrt(lamPose);
  const resid = (P, out) => {
    evalPose(M, ws, P);
    for (let l = 0; l < L; l++) {
      const x = ws.X[3 * l], y = ws.X[3 * l + 1], z = ws.X[3 * l + 2];
      const sq = Math.sqrt(ph.w[l]);
      out[2 * l] = sq * (ph.fx * x / z + ph.cx - ph.u[2 * l]);
      out[2 * l + 1] = sq * (ph.fy * y / z + ph.cy - ph.u[2 * l + 1]);
    }
    for (let k = 0; k < 3; k++) out[K + k] = sLam * P[3 * headJoint + k];
  };
  const p0 = new Float64Array(NP), p1 = new Float64Array(NP), pt = new Float64Array(NP);
  const s = new Float64Array(NP), g = new Float64Array(NP);
  const H = new Float64Array(NP * NP), Mt = new Float64Array(NP * NP);
  const r0 = new Float64Array(m), r1 = new Float64Array(m), rp = new Float64Array(m), rm = new Float64Array(m);
  const Jm = new Float64Array(m * NP);
  let mu = 1e-3;
  for (let it = 0; it < poseIterations; it++) {
    p0.set(ph.p);
    resid(p0, r0);
    for (let k = 0; k < NP; k++) {
      const h = k >= 3 * J ? 1e-5 : 1e-4;
      pt.set(p0);
      pt[k] += h;
      resid(pt, rp);
      pt.set(p0);
      pt[k] -= h;
      resid(pt, rm);
      for (let row = 0; row < m; row++) Jm[row * NP + k] = (rp[row] - rm[row]) / (2 * h);
    }
    H.fill(0);
    g.fill(0);
    let e0 = 0;
    for (let row = 0; row < m; row++) {
      const o = row * NP, rr = r0[row];
      e0 += rr * rr;
      for (let a = 0; a < NP; a++) {
        const ja = Jm[o + a];
        g[a] += ja * rr;
        const ho = a * NP;
        for (let b = 0; b < NP; b++) H[ho + b] += ja * Jm[o + b];
      }
    }
    for (let tries = 0; tries < 6; tries++) {
      Mt.set(H);
      for (let k = 0; k < NP; k++) Mt[k * NP + k] += mu * (H[k * NP + k] + 1e-9);
      s.set(g);
      if (solveInPlace(Mt, NP, s, 1)) {
        for (let k = 0; k < NP; k++) p1[k] = p0[k] - s[k];
        resid(p1, r1);
        let e1 = 0;
        for (let row = 0; row < m; row++) e1 += r1[row] * r1[row];
        if (e1 < e0) {
          mu *= 0.3;
          ph.p.set(p1);
          break;
        }
      }
      mu *= 10;
    }
  }
}

// --- forward model (mirrors Model.points / linear_maps in lightfit.py) ---

function makeWork(M) {
  const { L, J } = M;
  return {
    rest0: new Float64Array(3 * L), // template + identity*alpha + expression*beta
    rest: new Float64Array(3 * L),
    Jt: new Float64Array(3 * J), // joint positions
    Rl: new Float64Array(9 * J), // local rotations
    Rw: new Float64Array(9 * J), // world rotations
    feat: new Float64Array(9 * J),
    tw: new Float64Array(3 * J),
    tb: new Float64Array(3 * J),
    Mb: new Float64Array(9 * L), // per landmark: blended rotation
    Tb: new Float64Array(3 * L), // per landmark: blended translation
    X: new Float64Array(3 * L), // posed landmark positions
  };
}

/** rest0 and joint positions for a given identity and expression. */
function prepare(M, ws, alpha, beta) {
  const { L, I, E, J } = M;
  const LL = 3 * L, JJ = 3 * J;
  const r0 = ws.rest0;
  r0.set(M.template);
  for (let i = 0; i < I; i++) {
    const a = alpha[i];
    if (a === 0) continue;
    const off = i * LL;
    for (let n = 0; n < LL; n++) r0[n] += a * M.idBasis[off + n];
  }
  for (let e = 0; e < E; e++) {
    const b = beta[e];
    if (b === 0) continue;
    const off = e * LL;
    for (let n = 0; n < LL; n++) r0[n] += b * M.expBasis[off + n];
  }
  const Jt = ws.Jt;
  Jt.set(M.jointTemplate);
  for (let i = 0; i < I; i++) {
    const a = alpha[i];
    if (a === 0) continue;
    const off = i * JJ;
    for (let k = 0; k < JJ; k++) Jt[k] += a * M.jointIdBasis[off + k];
  }
}

/** Joint translations tw and skinning offsets tb for rotations Rw and joint positions Jt. */
function jointBlend(M, Rw, Jt, tw, tb) {
  const { J, parents } = M;
  for (let j = 0; j < J; j++) {
    const p = parents[j];
    for (let a = 0; a < 3; a++) {
      if (p < 0) {
        tw[3 * j + a] = Jt[3 * j + a];
      } else {
        let s = tw[3 * p + a];
        for (let b = 0; b < 3; b++) s += Rw[9 * p + 3 * a + b] * (Jt[3 * j + b] - Jt[3 * p + b]);
        tw[3 * j + a] = s;
      }
    }
  }
  for (let j = 0; j < J; j++) {
    for (let a = 0; a < 3; a++) {
      let s = tw[3 * j + a];
      for (let b = 0; b < 3; b++) s -= Rw[9 * j + 3 * a + b] * Jt[3 * j + b];
      tb[3 * j + a] = s;
    }
  }
}

/** Posed landmarks ws.X for pose P = [rotvecs (3J), translation (3)], using ws.rest0 and ws.Jt. */
function evalPose(M, ws, P) {
  const { L, J, parents, skinWeights: W, regressor } = M;
  const LL = 3 * L;
  const { rest0, rest, Rl, Rw, feat, tw, tb, Mb, Tb, X } = ws;
  for (let j = 0; j < J; j++) rodrigues(P[3 * j], P[3 * j + 1], P[3 * j + 2], Rl, 9 * j);
  rest.set(rest0);
  for (let k = 0; k < 9 * J; k++) {
    const q = k % 9;
    const f = Rl[k] - (Math.floor(q / 3) === q % 3 ? 1 : 0);
    feat[k] = f;
    if (f === 0) continue;
    const off = k * LL;
    for (let n = 0; n < LL; n++) rest[n] += f * regressor[off + n];
  }
  for (let j = 0; j < J; j++) {
    const p = parents[j];
    if (p < 0) {
      for (let k = 0; k < 9; k++) Rw[9 * j + k] = Rl[9 * j + k];
    } else {
      for (let a = 0; a < 3; a++) {
        for (let c = 0; c < 3; c++) {
          let s = 0;
          for (let b = 0; b < 3; b++) s += Rw[9 * p + 3 * a + b] * Rl[9 * j + 3 * b + c];
          Rw[9 * j + 3 * a + c] = s;
        }
      }
    }
  }
  jointBlend(M, Rw, ws.Jt, tw, tb);
  for (let l = 0; l < L; l++) {
    for (let k = 0; k < 9; k++) {
      let s = 0;
      for (let j = 0; j < J; j++) s += W[j * L + l] * Rw[9 * j + k];
      Mb[9 * l + k] = s;
    }
    for (let a = 0; a < 3; a++) {
      let s = 0;
      for (let j = 0; j < J; j++) s += W[j * L + l] * tb[3 * j + a];
      Tb[3 * l + a] = s;
    }
  }
  const tx = P[3 * J], ty = P[3 * J + 1], tz = P[3 * J + 2];
  for (let l = 0; l < L; l++) {
    const x0 = rest[3 * l], x1 = rest[3 * l + 1], x2 = rest[3 * l + 2];
    const o = 9 * l;
    X[3 * l] = Mb[o] * x0 + Mb[o + 1] * x1 + Mb[o + 2] * x2 + Tb[3 * l] + tx;
    X[3 * l + 1] = Mb[o + 3] * x0 + Mb[o + 4] * x1 + Mb[o + 5] * x2 + Tb[3 * l + 1] + ty;
    X[3 * l + 2] = Mb[o + 6] * x0 + Mb[o + 7] * x1 + Mb[o + 8] * x2 + Tb[3 * l + 2] + tz;
  }
}

/** Median landmark distance in pixels (weights > 0), as the test measures it. */
function medianPx(M, ws, ph, alpha) {
  prepare(M, ws, alpha, ph.beta);
  evalPose(M, ws, ph.p);
  const d = [];
  for (let l = 0; l < M.L; l++) {
    if (!(ph.w[l] > 0)) continue;
    const z = ws.X[3 * l + 2];
    d.push(
      Math.hypot(ph.fx * ws.X[3 * l] / z + ph.cx - ph.u[2 * l], ph.fy * ws.X[3 * l + 1] / z + ph.cy - ph.u[2 * l + 1]),
    );
  }
  if (!d.length) return NaN;
  d.sort((a, b) => a - b);
  return d[d.length >> 1];
}

/** Weighted residual r (2L) and the projection Jacobian rows JP (4 per landmark), from ws.X. */
function residualAndJac(M, ws, ph, JP, r) {
  for (let l = 0; l < M.L; l++) {
    const x = ws.X[3 * l], y = ws.X[3 * l + 1], z = ws.X[3 * l + 2];
    const sq = Math.sqrt(ph.w[l]);
    const iz = 1 / z;
    JP[4 * l] = sq * ph.fx * iz;
    JP[4 * l + 1] = (-sq * ph.fx * x * iz) * iz;
    JP[4 * l + 2] = sq * ph.fy * iz;
    JP[4 * l + 3] = (-sq * ph.fy * y * iz) * iz;
    r[2 * l] = sq * (ph.fx * x * iz + ph.cx - ph.u[2 * l]);
    r[2 * l + 1] = sq * (ph.fy * y * iz + ph.cy - ph.u[2 * l + 1]);
  }
}

/** B (2L x E): scaled projection Jacobian times d(points)/d(beta). */
function buildB(M, ws, JP, B) {
  const { L, E, expBasis } = M;
  const Mb = ws.Mb;
  for (let e = 0; e < E; e++) {
    for (let l = 0; l < L; l++) {
      const bo = (e * L + l) * 3;
      const v0 = expBasis[bo], v1 = expBasis[bo + 1], v2 = expBasis[bo + 2];
      const o = 9 * l;
      const d0 = Mb[o] * v0 + Mb[o + 1] * v1 + Mb[o + 2] * v2;
      const d1 = Mb[o + 3] * v0 + Mb[o + 4] * v1 + Mb[o + 5] * v2;
      const d2 = Mb[o + 6] * v0 + Mb[o + 7] * v1 + Mb[o + 8] * v2;
      B[(2 * l) * E + e] = JP[4 * l] * d0 + JP[4 * l + 1] * d2;
      B[(2 * l + 1) * E + e] = JP[4 * l + 2] * d1 + JP[4 * l + 3] * d2;
    }
  }
}

/** A (2L x I): scaled projection Jacobian times d(points)/d(alpha), joints included. */
function buildA(M, ws, JP, tmpD, A) {
  const { L, I, J, skinWeights: W, idBasis, jointIdBasis } = M;
  const Mb = ws.Mb;
  const JJ = 3 * J;
  const tbD = ws.tb, twD = ws.tw;
  for (let i = 0; i < I; i++) {
    for (let k = 0; k < JJ; k++) tmpD[k] = jointIdBasis[i * JJ + k];
    jointBlend(M, ws.Rw, tmpD, twD, tbD);
    for (let l = 0; l < L; l++) {
      const bo = (i * L + l) * 3;
      const v0 = idBasis[bo], v1 = idBasis[bo + 1], v2 = idBasis[bo + 2];
      let t0 = 0, t1 = 0, t2 = 0;
      for (let j = 0; j < J; j++) {
        const w = W[j * L + l];
        t0 += w * tbD[3 * j];
        t1 += w * tbD[3 * j + 1];
        t2 += w * tbD[3 * j + 2];
      }
      const o = 9 * l;
      const d0 = Mb[o] * v0 + Mb[o + 1] * v1 + Mb[o + 2] * v2 + t0;
      const d1 = Mb[o + 3] * v0 + Mb[o + 4] * v1 + Mb[o + 5] * v2 + t1;
      const d2 = Mb[o + 6] * v0 + Mb[o + 7] * v1 + Mb[o + 8] * v2 + t2;
      A[(2 * l) * I + i] = JP[4 * l] * d0 + JP[4 * l + 1] * d2;
      A[(2 * l + 1) * I + i] = JP[4 * l + 2] * d1 + JP[4 * l + 3] * d2;
    }
  }
}

// --- dense linear algebra (row-major Float64Array) ---

/** A (n x n) is destroyed; B (n x m) is overwritten with X where A X = B. False if singular. */
function solveInPlace(A, n, B, m) {
  for (let k = 0; k < n; k++) {
    let p = k, best = Math.abs(A[k * n + k]);
    for (let row = k + 1; row < n; row++) {
      const v = Math.abs(A[row * n + k]);
      if (v > best) {
        best = v;
        p = row;
      }
    }
    if (!(best > 0) || !Number.isFinite(best)) return false;
    if (p !== k) {
      for (let c = k; c < n; c++) {
        const t = A[k * n + c];
        A[k * n + c] = A[p * n + c];
        A[p * n + c] = t;
      }
      for (let c = 0; c < m; c++) {
        const t = B[k * m + c];
        B[k * m + c] = B[p * m + c];
        B[p * m + c] = t;
      }
    }
    const piv = A[k * n + k];
    for (let row = k + 1; row < n; row++) {
      const f = A[row * n + k] / piv;
      if (f === 0) continue;
      for (let c = k + 1; c < n; c++) A[row * n + c] -= f * A[k * n + c];
      for (let c = 0; c < m; c++) B[row * m + c] -= f * B[k * m + c];
    }
  }
  for (let k = n - 1; k >= 0; k--) {
    for (let j = k + 1; j < n; j++) {
      const f = A[k * n + j];
      if (f === 0) continue;
      for (let c = 0; c < m; c++) B[k * m + c] -= f * B[j * m + c];
    }
    const d = A[k * n + k];
    for (let c = 0; c < m; c++) B[k * m + c] /= d;
  }
  return true;
}

/** G += X^T X for X (K x n), upper triangle only. */
function accumGram(X, K, n, G) {
  for (let k = 0; k < K; k++) {
    const xo = k * n;
    for (let i = 0; i < n; i++) {
      const xi = X[xo + i];
      if (xi === 0) continue;
      const go = i * n;
      for (let j = i; j < n; j++) G[go + j] += xi * X[xo + j];
    }
  }
}

/** G (nx x ny) += X^T Y for X (K x nx), Y (K x ny). */
function accumCross(X, Y, K, nx, ny, G) {
  for (let k = 0; k < K; k++) {
    const xo = k * nx, yo = k * ny;
    for (let e = 0; e < nx; e++) {
      const xe = X[xo + e];
      if (xe === 0) continue;
      const go = e * ny;
      for (let i = 0; i < ny; i++) G[go + i] += xe * Y[yo + i];
    }
  }
}

function mirrorUpper(G, n) {
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) G[i * n + j] = G[j * n + i];
}

// --- rotations ---

/** Rodrigues: axis-angle (x, y, z) -> row-major 3x3 at out[o..o+8]. */
function rodrigues(x, y, z, out, o) {
  const th = Math.hypot(x, y, z);
  if (th < 1e-12) {
    out[o] = 1; out[o + 1] = -z; out[o + 2] = y;
    out[o + 3] = z; out[o + 4] = 1; out[o + 5] = -x;
    out[o + 6] = -y; out[o + 7] = x; out[o + 8] = 1;
    return;
  }
  const kx = x / th, ky = y / th, kz = z / th;
  const c = Math.cos(th), s = Math.sin(th), C = 1 - c;
  out[o] = c + C * kx * kx;
  out[o + 1] = -s * kz + C * kx * ky;
  out[o + 2] = s * ky + C * kx * kz;
  out[o + 3] = s * kz + C * kx * ky;
  out[o + 4] = c + C * ky * ky;
  out[o + 5] = -s * kx + C * ky * kz;
  out[o + 6] = -s * ky + C * kx * kz;
  out[o + 7] = s * kx + C * ky * kz;
  out[o + 8] = c + C * kz * kz;
}

/** Row-major 3x3 at m[o..o+8] (assumed a rotation) -> axis-angle at out[oo..oo+2] (via quaternion). */
function matrixToRotvec(m, o, out, oo) {
  const m00 = m[o], m01 = m[o + 1], m02 = m[o + 2];
  const m10 = m[o + 3], m11 = m[o + 4], m12 = m[o + 5];
  const m20 = m[o + 6], m21 = m[o + 7], m22 = m[o + 8];
  let w, x, y, z;
  const tr = m00 + m11 + m22;
  if (tr > 0) {
    const s = 2 * Math.sqrt(tr + 1);
    w = 0.25 * s; x = (m21 - m12) / s; y = (m02 - m20) / s; z = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    w = (m21 - m12) / s; x = 0.25 * s; y = (m01 + m10) / s; z = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    w = (m02 - m20) / s; x = (m01 + m10) / s; y = 0.25 * s; z = (m12 + m21) / s;
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    w = (m10 - m01) / s; x = (m02 + m20) / s; y = (m12 + m21) / s; z = 0.25 * s;
  }
  const n = Math.hypot(w, x, y, z);
  w /= n; x /= n; y /= n; z /= n;
  if (w < 0) { w = -w; x = -x; y = -y; z = -z; }
  const sv = Math.hypot(x, y, z);
  const k = sv < 1e-12 ? 2 : (2 * Math.atan2(sv, w)) / sv;
  out[oo] = x * k;
  out[oo + 1] = y * k;
  out[oo + 2] = z * k;
}
