/**
 * Algorithm 6: Waldorf Microwave / PPG Wave (8-bit, 128-sample mirrored) synthesis.
 */

import { NYQUIST_HIGH } from '../constants.js';
import {
  seedRng,
  conditionFrame,
  formantResponse,
  shiftFormants,
  addHarmonic,
  peakAbs,
  resamplePeriodic,
} from '../helpers.js';

// 1989: Waldorf Microwave launch year
const SEED = Object.freeze({ base: 1989, stride: 101 });

export const PPG_CFG = Object.freeze({
  tableSize: 128,
  halfSize: 64,
  maxHarmonics: 63,
  formantMaxRatio: 0.9,
  minNoise: 0.01,
  noiseFreqMaxRatio: 0.92,
  noiseShiftBase: 0.7,
  noiseShiftWeight: 0.3,
  noiseBwBaseHz: 900,
  noiseBwGritSpanHz: 500,
  noiseGainBase: 0.5,
  noiseGainGrit: 0.9,
  minHarmonicMag: 1e-4,
  baseBits: 8,
  gritBitDrop: 2,
  minPeak: 1e-6,
  stairMixBase: 0.35,
  stairMixGrit: 0.55,
});

export function synthWaldorfPpg(frame, frameIdx, frameSize, f0, params) {
  const C = PPG_CFG;
  const halfWave = new Float32Array(C.halfSize);
  const { shift, f } = shiftFormants(frame, params.formantShift, NYQUIST_HIGH * C.formantMaxRatio);
  const rng = seedRng(SEED, frameIdx);

  // Synthesize first 64 samples using up to 63 harmonics (all sine phases -> exact PPG mirror symmetry)
  const maxH = Math.min(C.maxHarmonics, Math.floor(NYQUIST_HIGH / f0));
  for (let h = 1; h <= maxH; h++) {
    const freq = h * f0;
    const voicedMag = frame.voiced * formantResponse(freq, f, frame.b, params.brightness);

    let noiseMag = 0;
    if (frame.noise > C.minNoise) {
      const nf = Math.min(
        NYQUIST_HIGH * C.noiseFreqMaxRatio,
        frame.noiseFreq * (C.noiseShiftBase + C.noiseShiftWeight * shift),
      );
      const d = (freq - nf) / (C.noiseBwBaseHz + C.noiseBwGritSpanHz * (1 - params.consonantGrit));
      noiseMag = (frame.noise * (C.noiseGainBase + C.noiseGainGrit * params.consonantGrit)) / (1.0 + d * d);
    }

    const mag = voicedMag + noiseMag;
    if (mag < C.minHarmonicMag) continue;

    // Alternating/random sign on noise-dominated harmonics preserves mirror symmetry while adding metallic grit.
    // Half-sample phase offset (+0.5 sample) makes wave[127 - n] === -wave[n] exact for every harmonic h = 1..63.
    const sign = noiseMag > voicedMag && rng() > 0.5 ? -1 : 1;
    const halfSamplePhase = (Math.PI * h) / C.tableSize;
    addHarmonic(halfWave, h, sign * mag, halfSamplePhase, C.tableSize);
  }

  // Quantize 64-byte half-wave (8-bit -> 6-bit with grit) and mirror into 128-sample PPG wave
  const peak = peakAbs(halfWave);
  const bits = Math.round(C.baseBits - params.consonantGrit * C.gritBitDrop);
  const qLevels = (1 << (bits - 1)) - 1;
  const ppgWave = new Float32Array(C.tableSize);
  if (peak > C.minPeak) {
    for (let n = 0; n < C.halfSize; n++) {
      const q = Math.round((halfWave[n] / peak) * qLevels) / qLevels;
      ppgWave[n] = q;
      ppgWave[C.tableSize - 1 - n] = -q;
    }
  }

  // Upsample 128-sample PPG table into Digitakt II frameSize with vintage staircase-blended DAC character
  const stairMix = C.stairMixBase + C.stairMixGrit * params.consonantGrit;
  return conditionFrame(resamplePeriodic(ppgWave, frameSize, stairMix), frame.amp);
}
