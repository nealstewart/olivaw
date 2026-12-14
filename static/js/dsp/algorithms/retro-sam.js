/**
 * Algorithm 3: Retro 8-bit (SAM / Speak & Spell) synthesis.
 */

import { SAMPLE_RATE, TWO_PI, NYQUIST_MID } from '../constants.js';
import {
  seedRng,
  conditionFrame,
  shiftFormants,
  fillCycle,
} from '../helpers.js';

const SEED = Object.freeze({ base: 8080, stride: 53 });

export const SAM_CFG = Object.freeze({
  f12MaxRatio: 0.85,
  f3MaxRatio: 0.9,
  f2GainBase: 0.72,
  f2GainBright: 0.25,
  f3GainBase: 0.35,
  f3GainBright: 0.35,
  glottalFloor: 0.25,
  glottalPeak: 0.75,
  glottalDecayExp: 0.75,
  minNoise: 0.02,
  lfsrRateMult: 2.2,
  noiseGainBase: 0.45,
  noiseGainGrit: 0.8,
  quantLevelsMax: 28,
  quantLevelsGritSpan: 18,
});

export function synthRetroSam(frame, frameIdx, frameSize, f0, params) {
  const C = SAM_CFG;
  const { shift } = shiftFormants(frame, params.formantShift, NYQUIST_MID * C.f3MaxRatio);
  const f1 = Math.min(NYQUIST_MID * C.f12MaxRatio, frame.f[0] * shift);
  const f2 = Math.min(NYQUIST_MID * C.f12MaxRatio, frame.f[1] * shift);
  const f3 = Math.min(NYQUIST_MID * C.f3MaxRatio, frame.f[2] * shift);
  const rng = seedRng(SEED, frameIdx);

  // Quantize formant ratios to integer multiples of f0 (like SAM pitch-synchronous reset)
  const r1 = Math.max(1, Math.round(f1 / f0));
  const r2 = Math.max(r1 + 1, Math.round(f2 / f0));
  const r3 = Math.max(r2 + 1, Math.round(f3 / f0));

  const g1 = frame.voiced;
  const g2 = (C.f2GainBase + C.f2GainBright * params.brightness) * frame.voiced;
  const g3 = (C.f3GainBase + C.f3GainBright * params.brightness) * frame.voiced;
  const bitStep = Math.max(1, Math.round(SAMPLE_RATE / (frame.noiseFreq * C.lfsrRateMult)));
  const noiseGain = frame.noise * (C.noiseGainBase + C.noiseGainGrit * params.consonantGrit);
  const levels = Math.round(C.quantLevelsMax - C.quantLevelsGritSpan * params.consonantGrit);

  let lfsr = 0;
  const buf = fillCycle(frameSize, (n, u) => {
    const glottalEnv = C.glottalFloor + C.glottalPeak * Math.pow(1 - u, C.glottalDecayExp);
    const s1 = Math.sin(TWO_PI * r1 * u);
    const s2 = Math.sin(TWO_PI * r2 * u);
    const s3 = Math.sin(TWO_PI * r3 * u) >= 0 ? 1 : -1; // rectangular pulse for F3
    let sample = glottalEnv * (g1 * s1 + g2 * s2 + g3 * s3);

    if (frame.noise > C.minNoise) {
      if (n % bitStep === 0) lfsr = rng() > 0.5 ? 1 : -1;
      sample += lfsr * noiseGain;
    }
    return Math.round(sample * levels) / levels;
  });

  return conditionFrame(buf, frame.amp);
}
