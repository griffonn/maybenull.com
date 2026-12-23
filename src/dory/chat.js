// Text in, tokens out: the chat format, and picking the next token.

export const END = [2, 11]; // </s>, <|im_end|>

/**
 * The text to add to the context for a new message. The model's state can't be
 * rolled back, so a conversation only ever grows: earlier thinking stays in it,
 * which NVIDIA's chat template allows (truncate_history_thinking = false).
 * @param {string} text
 * @param {object} o
 * @param {boolean} o.first     nothing in the context yet
 * @param {boolean} o.think     let the model think before it answers
 * @param {boolean} o.openThought the last answer was stopped while still thinking
 */
export function turn(text, { first, think, openThought }) {
  const before = first ? '<|im_start|>system\n<|im_end|>\n' : `${openThought ? '</think>' : ''}<|im_end|>\n`;
  const start = think ? '<think>\n' : '<think></think>';
  return `${before}<|im_start|>user\n${text}<|im_end|>\n<|im_start|>assistant\n${start}`;
}

/** Someone typing "<|im_end|>" means the characters, not the control token. */
export function plain(text) {
  return text.replace(/<(?=\|im_(start|end)\||\/?think>|\/?s>)/g, '<\u200b');
}

/** Nucleus sampling, as recommended: temperature 1, top_p 0.95. */
export function sample(logits, { temperature = 1, topP = 0.95, random = Math.random } = {}) {
  let top = 0;
  for (let i = 1; i < logits.length; i++) if (logits[i] > logits[top]) top = i;
  if (temperature === 0) return top;
  let sum = 0;
  const p = new Float32Array(logits.length);
  for (let i = 0; i < p.length; i++) sum += p[i] = Math.exp((logits[i] - logits[top]) / temperature);
  // Tokens below this can't all together make up the last 5%'s worth of mass.
  const floor = ((1 - topP) * sum) / p.length;
  const ids = [];
  for (let i = 0; i < p.length; i++) if (p[i] >= floor) ids.push(i);
  ids.sort((a, b) => p[b] - p[a]);
  let mass = 0;
  let n = 0;
  while (n < ids.length && mass < topP * sum) mass += p[ids[n++]];
  let r = random() * mass;
  for (let i = 0; i < n; i++) if ((r -= p[ids[i]]) <= 0) return ids[i];
  return ids[n - 1];
}
