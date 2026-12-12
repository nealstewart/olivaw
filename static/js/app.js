/**
 * Main entry point for ROBOTVOICE — Digitakt II Speech Wavetable Studio.
 *
 * Reactive Signal Architecture:
 *  - 7 domain signal stores (`ui`, `samples`, `speech`, `voiceLab`, `wt`, `synth`, `seq`)
 *  - Reactive `effect()` synchronizers: `wavetable.js`, `engine-sync.js`, `views/render.js`,
 *    and fine-grained 60 Hz canvas `paint()` effects
 *  - Direct named methods & `studio` commands (zero string action bus / reducer switch)
 */

import { createAppContext } from './app/context.js';
import { initGlobalKeys } from './app/sequencer.js';

const ctx = createAppContext();
initGlobalKeys(ctx.studio);
