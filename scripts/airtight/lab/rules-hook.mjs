const RULES = {
  tags: [/(export const TAGS = )\[[^\]]*\]/, (v) => JSON.stringify(v)],
  stipend: [/(export const STIPEND = )\d+/, String],
  rest: [/(export const REST = )\d+/, String],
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
