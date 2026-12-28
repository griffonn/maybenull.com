const RULES = {
  // Airtight's line of PRICES. Classic's is not touched.
  tags: [/(random: \{ tags: )\[[^\]]*\]/, (v) => JSON.stringify(v)],
  stipend: [/(random: \{[^}]*stipend: )\d+/, String],
  rest: [/(random: \{[^}]*rest: )\d+/, String],
  /** Airtight's extra coins by building order in round one: { 2: [...], 3: [...], 4: [...] }. */
  extra: [/(EXTRA_COINS = \{\s*random: )\{[^}]*\}/, (v) => JSON.stringify(v)],
  start: [/(export const START_COINS = )\d+/, String],
  /** Coins off the bank's price for every round a module goes unsold. */
  dust: [/(dust: m\.dust \+ )1/, String],
};

export async function load(url, context, next) {
  const out = await next(url, context);
  if (!url.endsWith('/src/airtight/engine.js')) return out;
  let source = out.source.toString();
  for (const [name, value] of Object.entries(JSON.parse(process.env.RULES || '{}'))) {
    const [find, write] = RULES[name] ?? [];
    if (!find?.test(source)) throw new Error(`rules-hook: cannot set "${name}" in engine.js`);
    source = source.replace(find, (_, head) => head + write(value));
  }
  return { ...out, source };
}
