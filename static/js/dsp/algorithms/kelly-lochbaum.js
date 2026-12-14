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
  lipRadiation: 0.85,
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

  // Run 10-section all-pole Kelly-Lochbaum / Markel-Gray synthesis lattice at 12 kHz (4x decimated)
  const n12 = Math.max(C.minCycleSamples, Math.round(frameSize / C.decimationFactor));
  const total12 = n12 * C.warmupCycles;
  const captureStart = total12 - n12;
  const bwd = new Float64Array(C.tubeOrder + 1);
  const out12 = new Float32Array(n12);
  const noiseGain = frame.noise * (C.noiseGainBase + C.noiseGainGrit * params.consonantGrit);
  const returnSpan = C.glottalReturnEnd - C.glottalOpenPhase;
  let prevTubeOut = 0;

  for (let i = 0; i < total12; i++) {
    const u = (i % n12) / n12;
    // Rosenberg glottal pulse derivative (open phase -> return phase -> closed phase)
    const glottal = u < C.glottalOpenPhase
      ? Math.sin((Math.PI * u) / C.glottalOpenPhase)
      : (u < C.glottalReturnEnd ? C.glottalReturnAmp * Math.sin((Math.PI * (u - C.glottalOpenPhase)) / returnSpan) : 0);
    const noiseExc = frame.noise > C.minNoise ? (rng() * 2 - 1) * noiseGain : 0;

    // Exact all-pole synthesis lattice H(z) = 1 / A(z) traversing k[order-1..0]
    let fSig = glottal * frame.voiced + noiseExc;
    for (let m = C.tubeOrder - 1; m >= 0; m--) {
      const k = refl[m];
      fSig -= k * bwd[m];
      bwd[m + 1] = bwd[m] + k * fSig;
    }
    bwd[0] = fSig;

    // Lip radiation first-difference high-pass (+6 dB/oct)
    const lipOut = fSig - C.lipRadiation * prevTubeOut;
    prevTubeOut = fSig;
    if (i >= captureStart) out12[i - captureStart] = lipOut;
  }

  // Upsample 12 kHz tube output to 48 kHz frameSize + optional crisp high-freq fricative air
  const buf = resamplePeriodic(out12, frameSize);
  if (frame.noise > C.airMinNoise) {
    const airGain = frame.noise * C.airGainScale * params.consonantGrit;
    for (let n = 0; n < frameSize; n++) buf[n] += (rng() * 2 - 1) * airGain;
  }

  return conditionFrame(rotateToRisingZero(buf), frame.amp);
}
