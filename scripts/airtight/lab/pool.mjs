// Deals games out over the CPU cores under one rule set and one network.
// A script calls share(here, rules, mind, job) and, at its end, worker(here, async (job, g, tools) => result).
import { fork } from 'node:child_process';
import { unlinkSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

export const rng = (s) => () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

export function share(here, rules, mind, job) {
  const of = availableParallelism();
  return Promise.all(Array.from({ length: of }, (_, me) => new Promise((resolve, reject) => {
    let got;
    const child = fork(fileURLToPath(here), [], { execArgv: [], env: { ...process.env, RULES: JSON.stringify(rules), MIND: mind ?? '', JOB: JSON.stringify({ ...job, me, of }) } });
    child.on('message', (m) => { got = m; });
    child.on('exit', (code) => (code || !got ? reject(new Error('a shard failed')) : resolve(got)));
  }))).then((parts) => parts.flat().sort((a, b) => a.game - b.game));
}

/** In a child: plays its share of job.games. Returns false in the parent, so the script goes on. */
export async function worker(here, one) {
  if (!process.env.JOB || process.argv[1] !== fileURLToPath(here)) return false;
  const job = JSON.parse(process.env.JOB);
  await import('./rules.mjs');
  const { load } = await import('../judge.mjs');
  const { weights } = await import('./weights.mjs');
  const tmp = `${tmpdir()}/airtight-mind-${process.pid}.json`;
  if (!process.env.MIND) writeFileSync(tmp, JSON.stringify(weights()));
  const judge = load(process.env.MIND || tmp);
  if (!process.env.MIND) unlinkSync(tmp);
  const tools = {
    judge, E: await import('../../../src/airtight/engine.js'), bot: await import('../../../src/airtight/bot.js'),
    choice: await import('./choice.mjs'), modules: await import('../../../src/airtight/modules.js'), features: await import('../../../src/airtight/features.js'),
  };
  const out = [];
  for (let g = job.me; g < job.games; g += job.of) out.push({ game: g, ...(await one(job, g, tools)) });
  process.send(out, () => process.exit());
  return true;
}

export const table = (players) => players.map((_, i) => ({ name: `${i}`, bot: true }));
