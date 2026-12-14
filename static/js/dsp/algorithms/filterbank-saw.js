/**
 * Algorithm 5: Resonant Filterbank (Sawtooth -> 4-Band IIR Talkbox) synthesis.
 */

import { SAMPLE_RATE, NYQUIST_MID } from '../constants.js';
import {
  seedRng,
  conditionFrame,
  shiftFormants,
  addHarmonic,
  rotateToRisingZero,
  designBandpassBiquad,
  runBiquadBank,
} from '../helpers.js';

const SEED = Object.freeze({ base: 5555, stride: 173 });

export const FILTERBANK_CFG = Object.freeze({
  formantMaxRatio: 0.88,
  maxHarmonics: 90,
  sawBrightBase: 0.55,
  sawBrightScale: 0.45,
  sawExpBase: 1.15,
  sawExpScale: 0.45,
  minNoise: 0.02,
  noiseExcBase: 0.6,
  noiseExcGrit: 1.1,
  bandGains: Object.freeze([1.0, 0.88, 0.58, 0.34]),
  minBandBwHz: 45,
  bwBrightNarrow: 0.35,
  minBandQ: 1.5,
  fricativeMinNoise: 0.15,
  fricativeMaxRatio: 0.9,
  fricativeQ: 1.5,
  fricativeGainBase: 0.7,
  fricativeGainGrit: 0.9,
  warmupCycles: 5,
});

export function synthFilterbankSaw(frame, frameIdx, frameSize, f0, params) {
  const C = FILTERBANK_CFG;
  const { f } = shiftFormants(frame, params.formantShift, NYQUIST_MID * C.formantMaxRatio);
  const rng = seedRng(SEED, frameIdx);

  // 1-cycle excitation: bandlimited sawtooth + consonant noise
  const exc = new Float32Array(frameSize);
  const maxH = Math.min(C.maxHarmonics, Math.floor(NYQUIST_MID / f0));
  const sawBright = C.sawBrightBase + C.sawBrightScale * params.brightness;
  const sawExp = C.sawExpBase - C.sawExpScale * sawBright;
  for (let h = 1; h <= maxH; h++) {
    addHarmonic(exc, h, frame.voiced / Math.pow(h, sawExp));
  }
  if (frame.noise > C.minNoise) {
    const nAmt = frame.noise * (C.noiseExcBase + C.noiseExcGrit * params.consonantGrit);
    for (let n = 0; n < frameSize; n++) exc[n] += (rng() * 2 - 1) * nAmt;
  }

  // 4 formant bandpass biquads + optional fricative high-band filter
  const filters = C.bandGains.map((gain, k) => {
    const bw = Math.max(C.minBandBwHz, frame.b[k] * (1.0 - C.bwBrightNarrow * params.brightness));
    return designBandpassBiquad(f[k], Math.max(C.minBandQ, f[k] / bw), gain, SAMPLE_RATE);
  });
  if (frame.noise > C.fricativeMinNoise) {
    const fc = Math.min(NYQUIST_MID * C.fricativeMaxRatio, frame.noiseFreq);
    const fricGain = frame.noise * (C.fricativeGainBase + C.fricativeGainGrit * params.consonantGrit);
    filters.push(designBandpassBiquad(fc, C.fricativeQ, fricGain, SAMPLE_RATE));
  }

  // Run warmup cycles through the parallel bank, capture steady state, and align to rising zero-crossing
  const steadyCycle = runBiquadBank(exc, filters, C.warmupCycles);
  return conditionFrame(rotateToRisingZero(steadyCycle), frame.amp);
}
