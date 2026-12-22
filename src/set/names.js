// Landmark names, without three.js, for the content schema and page templates.
// The builders are in landmarks.js.

/** @typedef {(typeof LANDMARKS)[number]} Landmark */

export const LANDMARKS = /** @type {const} */ (['columns', 'steps', 'pair', 'void', 'faces', 'head', 'blocks', 'arch', 'tower']);

const SPARE = ['arch', 'tower', 'blocks'];

/** A post's landmark: the one in its frontmatter, or a spare one that stays the same for its id. */
export function landmarkFor(post) {
  if (post.data.landmark) return post.data.landmark;
  let h = 0;
  for (const c of post.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return SPARE[h % SPARE.length];
}
