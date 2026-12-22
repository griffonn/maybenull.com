// Building names, for the content schema and page templates. Each has a picture for
// day and night in public/empire/, built and rendered by scripts/set/render.py.

/** @typedef {(typeof BUILDINGS)[number]} Building */

export const BUILDINGS = /** @type {const} */ (['granary', 'ziggurat', 'elders', 'ring', 'market', 'colossus', 'workshop', 'gate', 'tower']);

const SPARE = ['gate', 'tower', 'workshop'];

/** A post's building: the one in its frontmatter, or a spare one that stays the same for its id. */
export function buildingFor(post) {
  if (post.data.building) return post.data.building;
  let h = 0;
  for (const c of post.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return SPARE[h % SPARE.length];
}
