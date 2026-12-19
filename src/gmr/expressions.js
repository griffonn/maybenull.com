// Faces the haunted portrait can pull. GNM's expression space is principal
// components per region (left eye, right eye, lower face, tongue), in units of
// standard deviations, with the right eye's components the mirror image of the
// left eye's. These recipes were made by looking at what each component does:
//   eye 0: squeezed shut (-) to wide open (+), brows included
//   eye 1: lid closes smoothly (-), a blink
//   lower 0: jaw opens (-)
//   lower 1: wide closed-lip grin (-) to a pucker (+)
//   lower 3: snarl, upper teeth showing (-) to a frown (+)
//   tongue 0: sticks out (+)
// Keys: eye_N sets both eyes, L_N / R_N one eye (the person's left or right),
// lower_N the lower face, any other key is a component name.

export const FACES = {
  smile: { lower_1: -2.5, lower_3: -1.2, eye_0: -0.8 },
  surprise: { lower_0: -3, eye_0: 2.5 },
  scream: { lower_0: -3.5, lower_3: -2, eye_0: 3 },
  wink: { L_1: -3, lower_1: -1.8, lower_3: -0.8 },
  kiss: { lower_1: 3, eye_1: -3 },
  grumpy: { lower_3: 3, eye_0: -1.5 },
  tongue: { lower_0: -2.2, tongue_000: 3.5 },
};

/** Component indices a recipe key refers to. */
function indicesOf(key, names) {
  const pad = (n) => String(n).padStart(3, '0');
  let list;
  if (key.startsWith('eye_')) list = [`left_eye_region_${pad(key.slice(4))}`, `right_eye_region_${pad(key.slice(4))}`];
  else if (key.startsWith('L_')) list = [`left_eye_region_${pad(key.slice(2))}`];
  else if (key.startsWith('R_')) list = [`right_eye_region_${pad(key.slice(2))}`];
  else if (key.startsWith('lower_')) list = [`lower_face_region_${pad(key.slice(6))}`];
  else list = [key];
  return list.map((n) => {
    const i = names.indexOf(n);
    if (i < 0) throw new Error(`GNM has no expression component ${n}`);
    return i;
  });
}

/**
 * The photo's expression with the components a recipe names replaced, so the
 * rest of the person's own expression stays.
 */
export function applyRecipe(base, recipe, names) {
  const out = Float32Array.from(base);
  for (const [key, value] of Object.entries(recipe)) for (const i of indicesOf(key, names)) out[i] = value;
  return out;
}

/** The same expression with both eyes shut, for blinking. */
export function eyesShut(coeffs, names) {
  const out = Float32Array.from(coeffs);
  for (const i of indicesOf('eye_1', names)) out[i] = -3.2;
  for (const i of indicesOf('eye_0', names)) out[i] = Math.min(out[i], 0);
  return out;
}
