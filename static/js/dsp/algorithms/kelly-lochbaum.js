/**
 * Algorithm 7: Kelly-Lochbaum 10-Section Physical Vocal-Tract Waveguide synthesis.
 */

import { NYQUIST_MID } from '../constants.js';
import {
  seedRng,
  conditionFrame,
  shiftFormants,
  rotateToRisingZero,
  resamplePeriodic,
  formantAutocorrelation,
  levinsonDurbinReflections,
} from '../helpers.js';

// 1962: Kelly & Lochbaum Bell Labs
const SEED = Object.freeze({ base: 1962, stride: 89 });

export const KL_TUBE_CFG = Object.freeze({
  tubeOrder: 10,
  formantMaxRatio: 0.88,
  specPoints: 96,
  specMaxHz: 6000,
  maxReflectionK: 0.91,
  decimationFactor: 4,
  minCycleSamples: 24,
  warmupCycles: 5,
  glottalOpenPhase: 0.42,
  glottalReturnEnd: 0.56,
  glottalReturnAmp: -0.45,
  glottalReflection: 0.72,
  lipReflection: -0.68,
  minNoise: 0.02,
  noiseGainBase: 0.55,
  noiseGainGrit: 0.9,
  airMinNoise: 0.25,
  airGainScale: 0.22,
});

export function synthKellyLochbaum(frame, frameIdx, frameSize, f0, params) {
  const C = KL_TUBE_CFG;
  const { f } = shiftFormants(frame, params.formantShift, NYQUIST_MID * C.formantMaxRatio);
  const rng = seedRng(SEED, frameIdx);

  // Derive tube reflection coefficients k[0..9] via target formant autocorrelation + Levinson-Durbin
  const r = formantAutocorrelation(f, frame.b, params.brightness, C.tubeOrder, C.specPoints, C.specMaxHz);
  const refl = levinsonDurbinReflections(r, C.tubeOrder, C.maxReflectionK);

  // Run 10-section bidirectional Kelly-Lochbaum lattice at 12 kHz (4x decimated from 48 kHz)
  const n12 = Math.max(C.minCycleSamples, Math.round(frameSize / C.decimationFactor));
  const total12 = n12 * C.warmupCycles;
  const captureStart = total12 - n12;
  const bwd = new Float64Array(C.tubeOrder + 1);
  const out12 = new Float32Array(n12);
  const noiseGain = frame.noise * (C.noiseGainBase + C.noiseGainGrit * params.consonantGrit);
  const returnSpan = C.glottalReturnEnd - C.glottalOpenPhase;

  for (let i = 0; i < total12; i++) {
    const u = (i % n12) / n12;
    // Rosenberg glottal pulse derivative (open phase -> return phase -> closed phase)
    const glottal = u < C.glottalOpenPhase
      ? Math.sin((Math.PI * u) / C.glottalOpenPhase)
      : (u < C.glottalReturnEnd ? C.glottalReturnAmp * Math.sin((Math.PI * (u - C.glottalOpenPhase)) / returnSpan) : 0);
    const noiseExc = frame.noise > C.minNoise ? (rng() * 2 - 1) * noiseGain : 0;

    // 2-multiplier Kelly-Lochbaum scattering lattice
    let fSig = glottal * frame.voiced + noiseExc + C.glottalReflection * bwd[0];
    for (let s = 0; s < C.tubeOrder; s++) {
      const k = refl[s];
      const nextF = fSig - k * bwd[s + 1];
      bwd[s] = bwd[s + 1] + k * nextF;
      fSig = nextF;
    }
    bwd[C.tubeOrder] = C.lipReflection * fSig;
    if (i >= captureStart) out12[i - captureStart] = fSig;
  }

  // Upsample 12 kHz tube output to 48 kHz frameSize + optional crisp high-freq fricative air
  const buf = resamplePeriodic(out12, frameSize);
  if (frame.noise > C.airMinNoise) {
    const airGain = frame.noise * C.airGainScale * params.consonantGrit;
    for (let n = 0; n < frameSize; n++) buf[n] += (rng() * 2 - 1) * airGain;
  }

  return conditionFrame(rotateToRisingZero(buf), frame.amp);
}
