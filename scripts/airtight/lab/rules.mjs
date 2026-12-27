// Plays Airtight with other prices, without touching the game: RULES='{"tags":[3,1],"rest":6}'
// rewrites the constants of engine.js as it loads. Import this first, and the engine with
// a dynamic import() after it.
import { register } from 'node:module';
register('./rules-hook.mjs', import.meta.url);
