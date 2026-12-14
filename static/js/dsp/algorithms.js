/**
 * Barrel export for all single-cycle speech synthesis algorithms.
 */

import { synthFormantAdditive } from './algorithms/formant-additive.js';
import { synthFofGlottal } from './algorithms/fof-glottal.js';
import { synthRetroSam } from './algorithms/retro-sam.js';
import { synthHardSyncFm } from './algorithms/hardsync-fm.js';
import { synthFilterbankSaw } from './algorithms/filterbank-saw.js';
import { synthWaldorfPpg } from './algorithms/waldorf-ppg.js';
import { synthKellyLochbaum } from './algorithms/kelly-lochbaum.js';

export {
  synthFormantAdditive,
  synthFofGlottal,
  synthRetroSam,
  synthHardSyncFm,
  synthFilterbankSaw,
  synthWaldorfPpg,
  synthKellyLochbaum,
};

export const SYNTH_ALGORITHMS = {
  formant_additive: synthFormantAdditive,
  fof_glottal: synthFofGlottal,
  retro_sam: synthRetroSam,
  hardsync_fm: synthHardSyncFm,
  filterbank_saw: synthFilterbankSaw,
  waldorf_ppg: synthWaldorfPpg,
  kelly_lochbaum: synthKellyLochbaum,
};
