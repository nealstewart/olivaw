/**
 * Single-cycle speech synthesis algorithms for the Digitakt II wavetable generator.
 */

import {
  SAMPLE_RATE,
  TWO_PI,
  NYQUIST_HIGH,
  NYQUIST_MID,
  DSP_SEEDS,
  KLATT_CFG,
  FOF_CFG,
  SAM_CFG,
  HARDSYNC_CFG,
  FILTERBANK_CFG,
  PPG_CFG,
  KL_TUBE_CFG,
} from './constants.js';
import {
  mulberry32,
  conditionFrame,
  formantResponse,
  shiftFormants,
  fillCycle,
  addHarmonic,
  peakAbs,
  rotateToRisingZero,
  resamplePeriodic,
  designBandpassBiquad,
  runBiquadBank,
  formantAutocorrelation,
  levinsonDurbinReflections,
} from './helpers.js';

const seedRng = (seedSpec, frameIdx) => mulberry32(seedSpec.base + frameIdx * seedSpec.stride);

// ============================================================================
// ALGORITHM 1: Klatt-style Formant Additive
// ============================================================================
export function synthFormantAdditive(frame, frameIdx, frameSize, f0, params) {
  const C = KLATT_CFG;
  const buf = new Float32Array(frameSize);
  const maxH = Math.min(C.maxHarmonics, Math.floor(NYQUIST_HIGH / f0));
  const rng = seedRng(DSP_SEEDS.formantAdditive, frameIdx);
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

// ============================================================================
// ALGORITHM 2: FOF / Glottal Pulse-Train (VOSIM)
// ============================================================================
export function synthFofGlottal(frame, frameIdx, frameSize, f0, params) {
  const C = FOF_CFG;
  const N = frameSize;
  const { f } = shiftFormants(frame, params.formantShift, NYQUIST_HIGH * C.formantMaxRatio);
  const rng = seedRng(DSP_SEEDS.fofGlottal, frameIdx);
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

// ============================================================================
// ALGORITHM 3: Retro 8-bit (SAM / Speak & Spell style)
// ============================================================================
export function synthRetroSam(frame, frameIdx, frameSize, f0, params) {
  const C = SAM_CFG;
  const { shift } = shiftFormants(frame, params.formantShift, NYQUIST_MID * C.f3MaxRatio);
  const f1 = Math.min(NYQUIST_MID * C.f12MaxRatio, frame.f[0] * shift);
  const f2 = Math.min(NYQUIST_MID * C.f12MaxRatio, frame.f[1] * shift);
  const f3 = Math.min(NYQUIST_MID * C.f3MaxRatio, frame.f[2] * shift);
  const rng = seedRng(DSP_SEEDS.retroSam, frameIdx);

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

// ============================================================================
// ALGORITHM 4: Hard-Sync / Phase-Distortion Vocal
// ============================================================================
export function synthHardSyncFm(frame, frameIdx, frameSize, f0, params) {
  const C = HARDSYNC_CFG;
  const { f } = shiftFormants(frame, params.formantShift, NYQUIST_MID * C.formantMaxRatio);
  const rng = seedRng(DSP_SEEDS.hardSyncFm, frameIdx);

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

// ============================================================================
// ALGORITHM 5: Resonant Filterbank (Sawtooth -> 4-Band IIR Talkbox)
// ============================================================================
export function synthFilterbankSaw(frame, frameIdx, frameSize, f0, params) {
  const C = FILTERBANK_CFG;
  const { f } = shiftFormants(frame, params.formantShift, NYQUIST_MID * C.formantMaxRatio);
  const rng = seedRng(DSP_SEEDS.filterbankSaw, frameIdx);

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

// ============================================================================
// ALGORITHM 6: Waldorf Microwave / PPG Wave (8-bit, 128-sample mirrored)
// ============================================================================
export function synthWaldorfPpg(frame, frameIdx, frameSize, f0, params) {
  const C = PPG_CFG;
  const halfWave = new Float32Array(C.halfSize);
  const { shift, f } = shiftFormants(frame, params.formantShift, NYQUIST_HIGH * C.formantMaxRatio);
  const rng = seedRng(DSP_SEEDS.waldorfPpg, frameIdx);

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

    // Alternating/random sign on noise-dominated harmonics preserves mirror symmetry while adding metallic grit
    const sign = noiseMag > voicedMag && rng() > 0.5 ? -1 : 1;
    addHarmonic(halfWave, h, sign * mag, 0, C.tableSize);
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

// ============================================================================
// ALGORITHM 7: Kelly-Lochbaum 10-Section Physical Vocal-Tract Waveguide
// ============================================================================
export function synthKellyLochbaum(frame, frameIdx, frameSize, f0, params) {
  const C = KL_TUBE_CFG;
  const { f } = shiftFormants(frame, params.formantShift, NYQUIST_MID * C.formantMaxRatio);
  const rng = seedRng(DSP_SEEDS.kellyLochbaum, frameIdx);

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

export const SYNTH_ALGORITHMS = {
  formant_additive: synthFormantAdditive,
  fof_glottal: synthFofGlottal,
  retro_sam: synthRetroSam,
  hardsync_fm: synthHardSyncFm,
  filterbank_saw: synthFilterbankSaw,
  waldorf_ppg: synthWaldorfPpg,
  kelly_lochbaum: synthKellyLochbaum,
};
