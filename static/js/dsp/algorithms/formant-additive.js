/**
 * Algorithm 1: Klatt-style Formant Additive synthesis.
 */

import { TWO_PI, NYQUIST_HIGH } from '../constants.js';
import {
  seedRng,
  conditionFrame,
  formantResponse,
  shiftFormants,
  addHarmonic,
} from '../helpers.js';

const SEED = Object.freeze({ base: 1337, stride: 97 });

export const KLATT_CFG = Object.freeze({
  maxHarmonics: 180,
  formantMaxRatio: 0.9,
  minNoise: 0.01,
  noiseFreqMaxRatio: 0.95,
  noiseShiftBase: 0.7,
  noiseShiftWeight: 0.3,
  noiseBwBaseHz: 950,
  noiseBwGritSpanHz: 600,
  noiseGainBase: 0.45,
  noiseGainGrit: 0.95,
  minHarmonicMag: 1e-4,
  noisePhaseThreshold: 0.45,
});

export function synthFormantAdditive(frame, frameIdx, frameSize, f0, params) {
  const C = KLATT_CFG;
  const buf = new Float32Array(frameSize);
  const maxH = Math.min(C.maxHarmonics, Math.floor(NYQUIST_HIGH / f0));
  const rng = seedRng(SEED, frameIdx);
  const { shift, f } = shiftFormants(frame, params.formantShift, NYQUIST_HIGH * C.formantMaxRatio);
  const grit = params.consonantGrit;

  for (let h = 1; h <= maxH; h++) {
    const freq = h * f0;
    const voicedMag = frame.voiced * formantResponse(freq, f, frame.b, params.brightness);

    // Fricative / aspiration energy modeled as high-freq randomized-phase harmonics
    let noiseMag = 0;
    if (frame.noise > C.minNoise) {
      const nf = Math.min(
        NYQUIST_HIGH * C.noiseFreqMaxRatio,
        frame.noiseFreq * (C.noiseShiftBase + C.noiseShiftWeight * shift),
      );
      const d = (freq - nf) / (C.noiseBwBaseHz + C.noiseBwGritSpanHz * (1 - grit));
      noiseMag = (frame.noise * (C.noiseGainBase + C.noiseGainGrit * grit)) / (1.0 + d * d);
    }

    const totalMag = voicedMag + noiseMag;
    if (totalMag < C.minHarmonicMag) continue;

    // Coherent sine phase for voiced harmonics (0 at sample 0); randomized phase for noise harmonics
    const noiseRatio = noiseMag / (totalMag + 1e-9);
    const phase = noiseRatio > C.noisePhaseThreshold ? rng() * TWO_PI * noiseRatio : 0;
    addHarmonic(buf, h, totalMag, phase);
  }

  return conditionFrame(buf, frame.amp);
}
