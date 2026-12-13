/**
 * Single-cycle speech synthesis algorithms for the Digitakt II wavetable generator.
 */

import { SAMPLE_RATE } from './constants.js';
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

// ============================================================================
// ALGORITHM 1: Klatt-style Formant Additive
// ============================================================================
export function synthFormantAdditive(frame, frameIdx, frameSize, f0, params) {
  const buf = new Float32Array(frameSize);
  const nyquist = SAMPLE_RATE * 0.46;
  const maxH = Math.min(180, Math.floor(nyquist / f0));
  const rng = mulberry32(1337 + frameIdx * 97);
  const { shift, f } = shiftFormants(frame, params.formantShift, nyquist * 0.9);
  const grit = params.consonantGrit;

  for (let h = 1; h <= maxH; h++) {
    const freq = h * f0;
    const voicedMag = frame.voiced * formantResponse(freq, f, frame.b, params.brightness);

    // Fricative / aspiration energy modeled as high-freq randomized-phase harmonics
    let noiseMag = 0;
    if (frame.noise > 0.01) {
      const nf = Math.min(nyquist * 0.95, frame.noiseFreq * (0.7 + 0.3 * shift));
      const d = (freq - nf) / (950 + 600 * (1 - grit));
      noiseMag = frame.noise * (0.45 + 0.95 * grit) / (1.0 + d * d);
    }

    const totalMag = voicedMag + noiseMag;
    if (totalMag < 1e-4) continue;

    // Coherent sine phase for voiced harmonics (0 at sample 0); randomized phase for noise harmonics
    const noiseRatio = noiseMag / (totalMag + 1e-9);
    const phase = noiseRatio > 0.45 ? rng() * Math.PI * 2 * noiseRatio : 0;
    addHarmonic(buf, h, totalMag, phase);
  }

  return conditionFrame(buf, frame.amp);
}

// ============================================================================
// ALGORITHM 2: FOF / Glottal Pulse-Train (VOSIM)
// ============================================================================
export function synthFofGlottal(frame, frameIdx, frameSize, f0, params) {
  const N = frameSize;
  const nyquist = SAMPLE_RATE * 0.46;
  const { f } = shiftFormants(frame, params.formantShift, nyquist * 0.9);
  const rng = mulberry32(4242 + frameIdx * 131);
  const weights = [1.0, 0.78, 0.46, 0.25];
  const T = N / SAMPLE_RATE;

  // Voiced FOF bursts: 4 parallel windowed, exponentially damped sinusoids with wrap-around tail
  const buf = frame.voiced > 0.02
    ? fillCycle(N, (n) => {
      const t = n / SAMPLE_RATE;
      const tailFade = n > N - 16 ? (N - 1 - n) / 16 : 1.0;
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        const fk = f[k];
        const damp = Math.PI * frame.b[k] * (1.15 - 0.45 * params.brightness);
        const attack = 0.0005 + 0.0004 * k;
        const wGain = weights[k] * frame.voiced * (1 + (k >= 1 ? 0.35 * params.brightness : 0));
        const skirt = t < attack ? 0.5 * (1 - Math.cos((Math.PI * t) / attack)) : 1.0;
        const env = skirt * Math.exp(-damp * t) * tailFade;
        const prevEnv = Math.exp(-damp * (t + T));
        sum += wGain * (env * Math.sin(2 * Math.PI * fk * t) + prevEnv * Math.sin(2 * Math.PI * fk * (t + T)));
      }
      return sum;
    })
    : new Float32Array(N);

  // Consonant noise component via windowed burst harmonics
  if (frame.noise > 0.02) {
    const nf = Math.min(nyquist * 0.9, frame.noiseFreq);
    const nGain = frame.noise * (0.35 + 0.85 * params.consonantGrit);
    const hStart = Math.max(2, Math.floor((nf * 0.55) / f0));
    const hEnd = Math.min(Math.floor(nyquist / f0), Math.ceil((nf * 1.65) / f0));
    const normFactor = Math.sqrt(Math.max(1, hEnd - hStart));

    for (let h = hStart; h <= hEnd; h += 2) {
      const d = (h * f0 - nf) / 1100;
      addHarmonic(buf, h, nGain / (1 + d * d) / normFactor, rng() * Math.PI * 2);
    }
  }

  return conditionFrame(buf, frame.amp);
}

// ============================================================================
// ALGORITHM 3: Retro 8-bit (SAM / Speak & Spell style)
// ============================================================================
export function synthRetroSam(frame, frameIdx, frameSize, f0, params) {
  const nyquist = SAMPLE_RATE * 0.45;
  const { shift } = shiftFormants(frame, params.formantShift, nyquist * 0.9);
  const f1 = Math.min(nyquist * 0.85, frame.f[0] * shift);
  const f2 = Math.min(nyquist * 0.85, frame.f[1] * shift);
  const f3 = Math.min(nyquist * 0.9, frame.f[2] * shift);
  const rng = mulberry32(8080 + frameIdx * 53);

  // Quantize formant ratios to integer multiples of f0 (like SAM pitch-synchronous reset)
  const r1 = Math.max(1, Math.round(f1 / f0));
  const r2 = Math.max(r1 + 1, Math.round(f2 / f0));
  const r3 = Math.max(r2 + 1, Math.round(f3 / f0));

  const g1 = 1.0 * frame.voiced;
  const g2 = (0.72 + 0.25 * params.brightness) * frame.voiced;
  const g3 = (0.35 + 0.35 * params.brightness) * frame.voiced;
  const bitStep = Math.max(1, Math.round(SAMPLE_RATE / (frame.noiseFreq * 2.2)));
  const noiseGain = frame.noise * (0.45 + 0.8 * params.consonantGrit);
  const levels = Math.round(28 - 18 * params.consonantGrit); // 10..28 levels (4..6-bit grit)

  let lfsr = 0;
  const buf = fillCycle(frameSize, (n, u) => {
    const glottalEnv = 0.25 + 0.75 * Math.pow(1 - u, 0.75);
    const s1 = Math.sin(2 * Math.PI * r1 * u);
    const s2 = Math.sin(2 * Math.PI * r2 * u);
    const s3 = Math.sin(2 * Math.PI * r3 * u) >= 0 ? 1 : -1; // rectangular pulse for F3
    let sample = glottalEnv * (g1 * s1 + g2 * s2 + g3 * s3);

    if (frame.noise > 0.02) {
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
  const nyquist = SAMPLE_RATE * 0.45;
  const { f } = shiftFormants(frame, params.formantShift, nyquist * 0.88);
  const rng = mulberry32(9001 + frameIdx * 71);

  const [r1, r2, r3] = [f[0] / f0, f[1] / f0, f[2] / f0];
  const pdIndex = 0.4 + 1.6 * params.brightness;
  const c2Gain = 0.78 + 0.2 * params.brightness;
  const noiseGain = frame.noise * (0.4 + 0.85 * params.consonantGrit);
  const modFreq = frame.noiseFreq / f0;

  const buf = fillCycle(frameSize, (_n, u) => {
    // Raised-cosine window eliminates hard-sync discontinuity at cycle boundary (classic CZ resonance)
    const win = 0.5 * (1 - Math.cos(2 * Math.PI * u));
    const decay = Math.pow(1 - u, 0.55);
    const pdMod = Math.sin(2 * Math.PI * u);

    const c1 = Math.sin(2 * Math.PI * r1 * u + pdIndex * 0.35 * pdMod);
    const c2 = Math.sin(2 * Math.PI * r2 * u + pdIndex * 0.55 * pdMod);
    const c3 = Math.sin(2 * Math.PI * r3 * u);
    let v = frame.voiced * win * decay * (c1 + c2Gain * c2 + 0.42 * c3);

    if (frame.noise > 0.02) {
      const fm = Math.sin(2 * Math.PI * modFreq * u + 4.5 * Math.sin(2 * Math.PI * (modFreq * 1.414) * u + rng() * 0.35));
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
  const nyquist = SAMPLE_RATE * 0.45;
  const { f } = shiftFormants(frame, params.formantShift, nyquist * 0.88);
  const rng = mulberry32(5555 + frameIdx * 173);

  // 1-cycle excitation: bandlimited sawtooth + consonant noise
  const exc = new Float32Array(frameSize);
  const maxH = Math.min(90, Math.floor(nyquist / f0));
  const sawExp = 1.15 - 0.45 * (0.55 + 0.45 * params.brightness);
  for (let h = 1; h <= maxH; h++) {
    addHarmonic(exc, h, frame.voiced / Math.pow(h, sawExp));
  }
  if (frame.noise > 0.02) {
    const nAmt = frame.noise * (0.6 + 1.1 * params.consonantGrit);
    for (let n = 0; n < frameSize; n++) exc[n] += (rng() * 2 - 1) * nAmt;
  }

  // 4 formant bandpass biquads + optional fricative high-band filter
  const gains = [1.0, 0.88, 0.58, 0.34];
  const filters = gains.map((gain, k) => {
    const bw = Math.max(45, frame.b[k] * (1.0 - 0.35 * params.brightness));
    return designBandpassBiquad(f[k], Math.max(1.5, f[k] / bw), gain, SAMPLE_RATE);
  });
  if (frame.noise > 0.15) {
    const fc = Math.min(nyquist * 0.9, frame.noiseFreq);
    filters.push(designBandpassBiquad(fc, 1.5, frame.noise * (0.7 + 0.9 * params.consonantGrit), SAMPLE_RATE));
  }

  // Run 5 cycles through the parallel bank, capture steady state, and align to rising zero-crossing
  const steadyCycle = runBiquadBank(exc, filters, 5);
  return conditionFrame(rotateToRisingZero(steadyCycle), frame.amp);
}

// ============================================================================
// ALGORITHM 6: Waldorf Microwave / PPG Wave (8-bit, 128-sample mirrored)
// ============================================================================
export function synthWaldorfPpg(frame, frameIdx, frameSize, f0, params) {
  const PPG_N = 128;
  const HALF = 64;
  const halfWave = new Float32Array(HALF);
  const nyquist = SAMPLE_RATE * 0.46;
  const { shift, f } = shiftFormants(frame, params.formantShift, nyquist * 0.9);
  const rng = mulberry32(1989 + frameIdx * 101); // 1989: Waldorf Microwave launch year

  // Synthesize first 64 samples using up to 63 harmonics (all sine phases -> exact PPG mirror symmetry)
  const maxH = Math.min(63, Math.floor(nyquist / f0));
  for (let h = 1; h <= maxH; h++) {
    const freq = h * f0;
    const voicedMag = frame.voiced * formantResponse(freq, f, frame.b, params.brightness);

    let noiseMag = 0;
    if (frame.noise > 0.01) {
      const nf = Math.min(nyquist * 0.92, frame.noiseFreq * (0.7 + 0.3 * shift));
      const d = (freq - nf) / (900 + 500 * (1 - params.consonantGrit));
      noiseMag = frame.noise * (0.5 + 0.9 * params.consonantGrit) / (1.0 + d * d);
    }

    const mag = voicedMag + noiseMag;
    if (mag < 1e-4) continue;

    // Alternating/random sign on noise-dominated harmonics preserves mirror symmetry while adding metallic grit
    const sign = noiseMag > voicedMag && rng() > 0.5 ? -1 : 1;
    addHarmonic(halfWave, h, sign * mag, 0, PPG_N);
  }

  // Quantize 64-byte half-wave (8-bit -> 6-bit with grit) and mirror into 128-sample PPG wave
  const peak = peakAbs(halfWave);
  const bits = Math.round(8 - params.consonantGrit * 2);
  const qLevels = (1 << (bits - 1)) - 1; // 127 at 8-bit, 31 at 6-bit
  const ppgWave = new Float32Array(PPG_N);
  if (peak > 1e-6) {
    for (let n = 0; n < HALF; n++) {
      const q = Math.round((halfWave[n] / peak) * qLevels) / qLevels;
      ppgWave[n] = q;
      ppgWave[PPG_N - 1 - n] = -q;
    }
  }

  // Upsample 128-sample PPG table into Digitakt II frameSize with vintage staircase-blended DAC character
  const stairMix = 0.35 + 0.55 * params.consonantGrit;
  return conditionFrame(resamplePeriodic(ppgWave, frameSize, stairMix), frame.amp);
}

// ============================================================================
// ALGORITHM 7: Kelly-Lochbaum 10-Section Physical Vocal-Tract Waveguide
// ============================================================================
export function synthKellyLochbaum(frame, frameIdx, frameSize, f0, params) {
  const order = 10; // 10-section acoustic tube (glottis -> pharynx -> mouth -> lips)
  const nyquist = SAMPLE_RATE * 0.45;
  const { f } = shiftFormants(frame, params.formantShift, nyquist * 0.88);
  const rng = mulberry32(1962 + frameIdx * 89); // 1962: Kelly & Lochbaum Bell Labs

  // Derive tube reflection coefficients k[0..9] via target formant autocorrelation + Levinson-Durbin
  const r = formantAutocorrelation(f, frame.b, params.brightness, order, 96, 6000);
  const refl = levinsonDurbinReflections(r, order, 0.91);

  // Run 10-section bidirectional Kelly-Lochbaum lattice at 12 kHz (4x decimated from 48 kHz)
  const n12 = Math.max(24, Math.round(frameSize / 4));
  const total12 = n12 * 5;
  const captureStart = total12 - n12;
  const bwd = new Float64Array(order + 1);
  const out12 = new Float32Array(n12);
  const noiseGain = frame.noise * (0.55 + 0.9 * params.consonantGrit);

  for (let i = 0; i < total12; i++) {
    const u = (i % n12) / n12;
    // Rosenberg glottal pulse derivative (open phase 0..0.42, return 0.42..0.56)
    const glottal = u < 0.42
      ? Math.sin((Math.PI * u) / 0.42)
      : (u < 0.56 ? -0.45 * Math.sin((Math.PI * (u - 0.42)) / 0.14) : 0);
    const noiseExc = frame.noise > 0.02 ? (rng() * 2 - 1) * noiseGain : 0;

    // 2-multiplier Kelly-Lochbaum scattering lattice
    let fSig = glottal * frame.voiced + noiseExc + 0.72 * bwd[0]; // glottal reflection
    for (let s = 0; s < order; s++) {
      const k = refl[s];
      const nextF = fSig - k * bwd[s + 1];
      bwd[s] = bwd[s + 1] + k * nextF;
      fSig = nextF;
    }
    bwd[order] = -0.68 * fSig; // lip reflection
    if (i >= captureStart) out12[i - captureStart] = fSig;
  }

  // Upsample 12 kHz tube output to 48 kHz frameSize + optional crisp high-freq fricative air
  const buf = resamplePeriodic(out12, frameSize);
  if (frame.noise > 0.25) {
    const airGain = frame.noise * 0.22 * params.consonantGrit;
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
