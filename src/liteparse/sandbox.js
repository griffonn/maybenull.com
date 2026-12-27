// Runs a script in the Monty sandbox and answers its calls.
//
// The script can reach one thing outside the sandbox: liteparse(). When it calls it, Monty
// pauses, the host awaits LiteParse and Monty resumes with plain dicts and lists. The file's
// bytes never enter the sandbox. scripts/liteparse/test.mjs runs this same file in Node.
import { MontyComplete, NameLookupSnapshot } from '@pydantic/monty/wasm';

export const LIMITS = { maxFeedDurationSecs: 5, maxMemory: 128 * 1024 * 1024, maxRecursionDepth: 200 };
const MAX_PRINT = 100_000;

/** Returns { output: the printed text, error: a traceback or undefined }. */
export async function runScript(pool, code, parse) {
  let output = '';
  let error;
  let document;
  // A fresh session each time, so one run can't leave anything behind for the next.
  const session = await pool.checkout({ limits: LIMITS });
  try {
    let step = await session.feedStart(code, {
      printCallback: (_stream, text) => {
        if (output.length <= MAX_PRINT) output += text;
      },
    });
    while (!(step instanceof MontyComplete)) {
      if (step instanceof NameLookupSnapshot) {
        // A name used without calling it. Anything but liteparse is a NameError.
        step = await step.resume(step.variableName === 'liteparse' ? 'liteparse' : undefined);
      } else if (step.isOsFunction) {
        // Files, environment, clock, imports: nothing is mounted and nothing is handled.
        step = await step.resumeNotHandled();
      } else if (step.functionName !== 'liteparse') {
        step = await step.resumeNotFound();
      } else if (step.args.length || Object.keys(step.kwargs).length) {
        step = await step.resumeError(new TypeError('liteparse() takes no arguments'));
      } else {
        try {
          document ??= await parse();
        } catch (e) {
          step = await step.resumeError(new Error(`liteparse failed: ${e.message}`));
          continue;
        }
        step = await step.resume(document);
      }
    }
  } catch (e) {
    error = e.display?.('traceback') ?? `${e.name}: ${e.message}`;
  } finally {
    // A worker that was killed for running too long can't close cleanly; the pool replaces it.
    await session.close().catch(() => {});
  }
  if (output.length > MAX_PRINT) output = `${output.slice(0, MAX_PRINT)}\n… output cut off`;
  return { output, error };
}
