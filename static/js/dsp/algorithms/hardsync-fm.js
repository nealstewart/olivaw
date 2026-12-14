/**
 * Algorithm 4: Hard-Sync / Phase-Distortion Vocal synthesis.
 */

import { TWO_PI, NYQUIST_MID } from '../constants.js';
import {
  seedRng,
  conditionFrame,
  shiftFormants,
  fillCycle,
} from '../helpers.js';

const SEED = Object.freeze({ base: 9001, stride: 71 });

export const HARDSYNC_CFG = Object.freeze({
  formantMaxRatio: 0.88,
  pdIndexBase: 0.4,
  pdIndexBright: 1.6,
  c1PdWeight: 0.35,
  c2PdWeight: 0.55,
  c2GainBase: 0.78,
  c2GainBright: 0.2,
  c3Gain: 0.42,
  decayExp: 0.55,
  minNoise: 0.02,
  noiseGainBase: 0.4,
  noiseGainGrit: 0.85,
  fmModIndex: 4.5,
  fmInharmonicRatio: 1.414,
  fmPhaseJitter: 0.35,
});

export function synthHardSyncFm(frame, frameIdx, frameSize, f0, params) {
  const C = HARDSYNC_CFG;
  const { f } = shiftFormants(frame, params.formantShift, NYQUIST_MID * C.formantMaxRatio);
  const rng = seedRng(SEED, frameIdx);

  const [r1, r2, r3] = [f[0] / f0, f[1] / f0, f[2] / f0];
  const pdIndex = C.pdIndexBase + C.pdIndexBright * params.brightness;
  const c2Gain = C.c2GainBase + C.c2GainBright * params.brightness;
  const noiseGain = frame.noise * (C.noiseGainBase + C.noiseGainGrit * params.consonantGrit);
  const modFreq = frame.noiseFreq / f0;

  const buf = fillCycle(frameSize, (_n, u) => {
    // Raised-cosine window eliminates hard-sync discontinuity at cycle boundary (classic CZ resonance)
    const win = 0.5 * (1 - Math.cos(TWO_PI * u));
    const decay = Math.pow(1 - u, C.decayExp);
    const pdMod = Math.sin(TWO_PI * u);

    const c1 = Math.sin(TWO_PI * r1 * u + pdIndex * C.c1PdWeight * pdMod);
    const c2 = Math.sin(TWO_PI * r2 * u + pdIndex * C.c2PdWeight * pdMod);
    const c3 = Math.sin(TWO_PI * r3 * u);
    let v = frame.voiced * win * decay * (c1 + c2Gain * c2 + C.c3Gain * c3);

    if (frame.noise > C.minNoise) {
      const fm = Math.sin(
        TWO_PI * modFreq * u
          + C.fmModIndex * Math.sin(TWO_PI * (modFreq * C.fmInharmonicRatio) * u + rng() * C.fmPhaseJitter),
      );
      v += noiseGain * fm * win;
    }
    return v;
  });

  return conditionFrame(buf, frame.amp);
}
