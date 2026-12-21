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
// STUB: fitLandmarks below only averages the identities. It is replaced by the
// real solver.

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
 * @property {ArrayLike<number>} weights    [L], 0.5 / sigma^2 (0 = ignore)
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
  const { I } = model;
  const identity = new Float32Array(I);
  if (options.identity) identity.set(options.identity);
  else for (const p of photos) for (let i = 0; i < I; i++) identity[i] += p.params.identity[i] / photos.length;
  options.onProgress?.(1, 1);
  return {
    identity,
    photos: photos.map((p) => ({
      params: {
        identity: Float32Array.from(options.fitIdentity === false ? p.params.identity : identity),
        expression: Float32Array.from(p.params.expression),
        rotmats: Float32Array.from(p.params.rotmats),
        translation: Float32Array.from(p.params.translation),
      },
      before: NaN,
      after: NaN,
    })),
  };
}
