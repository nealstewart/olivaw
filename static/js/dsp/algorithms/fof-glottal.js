/**
 * Algorithm 2: FOF / Glottal Pulse-Train (VOSIM) synthesis.
 */

import { SAMPLE_RATE, TWO_PI, NYQUIST_HIGH } from '../constants.js';
import {
  seedRng,
  conditionFrame,
  shiftFormants,
  fillCycle,
  addHarmonic,
} from '../helpers.js';

const SEED = Object.freeze({ base: 4242, stride: 131 });

export const FOF_CFG = Object.freeze({
  formantWeights: Object.freeze([1.0, 0.78, 0.46, 0.25]),
  formantMaxRatio: 0.9,
  minVoiced: 0.02,
  minNoise: 0.02,
  tailFadeSamples: 16,
  dampBase: 1.15,
  dampBrightScale: 0.45,
  attackBaseSec: 0.0005,
  attackFormantStepSec: 0.0004,
  upperFormantBrightBoost: 0.35,
  noiseGainBase: 0.35,
  noiseGainGrit: 0.85,
  noiseBandLowRatio: 0.55,
  noiseBandHighRatio: 1.65,
  noiseHarmonicMin: 2,
  noiseHarmonicStep: 2,
  noiseBandwidthHz: 1100,
});

export function synthFofGlottal(frame, frameIdx, frameSize, f0, params) {
  const C = FOF_CFG;
  const N = frameSize;
  const { f } = shiftFormants(frame, params.formantShift, NYQUIST_HIGH * C.formantMaxRatio);
  const rng = seedRng(SEED, frameIdx);
  const T = N / SAMPLE_RATE;

  // Voiced FOF bursts: 4 parallel windowed, exponentially damped sinusoids with wrap-around tail
  const buf = frame.voiced > C.minVoiced
    ? fillCycle(N, (n) => {
      const t = n / SAMPLE_RATE;
      const tailFade = n > N - C.tailFadeSamples ? (N - 1 - n) / C.tailFadeSamples : 1.0;
      let sum = 0;
      for (let k = 0; k < C.formantWeights.length; k++) {
        const fk = f[k];
        const damp = Math.PI * frame.b[k] * (C.dampBase - C.dampBrightScale * params.brightness);
        const attack = C.attackBaseSec + C.attackFormantStepSec * k;
        const wGain = C.formantWeights[k] * frame.voiced * (1 + (k >= 1 ? C.upperFormantBrightBoost * params.brightness : 0));
        const skirt = t < attack ? 0.5 * (1 - Math.cos((Math.PI * t) / attack)) : 1.0;
        const env = skirt * Math.exp(-damp * t) * tailFade;
        const prevEnv = Math.exp(-damp * (t + T));
        sum += wGain * (env * Math.sin(TWO_PI * fk * t) + prevEnv * Math.sin(TWO_PI * fk * (t + T)));
      }
      return sum;
    })
    : new Float32Array(N);

  // Consonant noise component via windowed burst harmonics
  if (frame.noise > C.minNoise) {
    const nf = Math.min(NYQUIST_HIGH * C.formantMaxRatio, frame.noiseFreq);
    const nGain = frame.noise * (C.noiseGainBase + C.noiseGainGrit * params.consonantGrit);
    const hStart = Math.max(C.noiseHarmonicMin, Math.floor((nf * C.noiseBandLowRatio) / f0));
    const hEnd = Math.min(Math.floor(NYQUIST_HIGH / f0), Math.ceil((nf * C.noiseBandHighRatio) / f0));
    const normFactor = Math.sqrt(Math.max(1, hEnd - hStart));

    for (let h = hStart; h <= hEnd; h += C.noiseHarmonicStep) {
      const d = (h * f0 - nf) / C.noiseBandwidthHz;
      addHarmonic(buf, h, nGain / (1 + d * d) / normFactor, rng() * TWO_PI);
    }
  }

  return conditionFrame(buf, frame.amp);
}
