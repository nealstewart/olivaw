/**
 * Single-cycle speech synthesis algorithms for the Digitakt II wavetable generator.
 */

import { SAMPLE_RATE } from './constants.js';
import { mulberry32, conditionFrame, formantResponse } from './helpers.js';

// ============================================================================
// ALGORITHM 1: Klatt-style Formant Additive
// ============================================================================
export function synthFormantAdditive(frame, frameIdx, frameSize, f0, params) {
  const N = frameSize;
  const buf = new Float32Array(N);
  const nyquist = SAMPLE_RATE * 0.46;
  const maxH = Math.min(180, Math.floor(nyquist / f0));
  const rng = mulberry32(1337 + frameIdx * 97);

  const shift = Math.pow(2, params.formantShift / 12);
  const f = frame.f.map((v) => Math.min(nyquist * 0.9, v * shift));
  const b = frame.b;
  const grit = params.consonantGrit;

  for (let h = 1; h <= maxH; h++) {
    const freq = h * f0;
    const voicedMag = frame.voiced * formantResponse(freq, f, b, params.brightness);

    // Fricative / aspiration energy modeled as high-freq randomized-phase harmonics
    let noiseMag = 0;
    if (frame.noise > 0.01) {
      const nf = Math.min(nyquist * 0.95, frame.noiseFreq * (0.7 + 0.3 * shift));
      const bw = 950 + 600 * (1 - grit);
      const d = (freq - nf) / bw;
      noiseMag = frame.noise * (0.45 + 0.95 * grit) * (1.0 / (1.0 + d * d));
    }

    const totalMag = voicedMag + noiseMag;
    if (totalMag < 1e-4) continue;

    // Coherent sine phase for voiced harmonics (naturally 0 at sample 0!);
    // randomized phase only for noise-dominated high harmonics.
    const noiseRatio = noiseMag / (totalMag + 1e-9);
    const phase = noiseRatio > 0.45 ? (rng() * Math.PI * 2 * noiseRatio) : 0;
    const w = (2 * Math.PI * h) / N;

    for (let n = 0; n < N; n++) {
      buf[n] += totalMag * Math.sin(w * n + phase);
    }
  }

  return conditionFrame(buf, frame.amp);
}

// ============================================================================
// ALGORITHM 2: FOF / Glottal Pulse-Train (VOSIM)
// ============================================================================
export function synthFofGlottal(frame, frameIdx, frameSize, f0, params) {
  const N = frameSize;
  const buf = new Float32Array(N);
  const nyquist = SAMPLE_RATE * 0.46;
  const shift = Math.pow(2, params.formantShift / 12);
  const f = frame.f.map((v) => Math.min(nyquist * 0.9, v * shift));
  const b = frame.b;
  const rng = mulberry32(4242 + frameIdx * 131);

  const weights = [1.0, 0.78, 0.46, 0.25];
  const T = N / SAMPLE_RATE;

  // Voiced FOF bursts: each formant is a windowed, exponentially damped sinusoid
  if (frame.voiced > 0.02) {
    for (let k = 0; k < 4; k++) {
      const fk = f[k];
      const damp = Math.PI * b[k] * (1.15 - 0.45 * params.brightness);
      const attack = 0.0005 + 0.0004 * k;
      const wGain = weights[k] * frame.voiced * (1 + (k >= 1 ? 0.35 * params.brightness : 0));

      for (let n = 0; n < N; n++) {
        const t = n / SAMPLE_RATE;
        // Skirt attack + exponential decay + smooth wrap-down at end of cycle
        const skirt = t < attack ? 0.5 * (1 - Math.cos((Math.PI * t) / attack)) : 1.0;
        const tailFade = n > N - 16 ? (N - 1 - n) / 16 : 1.0;
        const env = skirt * Math.exp(-damp * t) * tailFade;
        // Wrap-around second tail from previous period for natural continuity
        const prevEnv = Math.exp(-damp * (t + T));
        buf[n] += wGain * (env * Math.sin(2 * Math.PI * fk * t) + prevEnv * Math.sin(2 * Math.PI * fk * (t + T)));
      }
    }
  }

  // Consonant noise component via windowed burst harmonics
  if (frame.noise > 0.02) {
    const nf = Math.min(nyquist * 0.9, frame.noiseFreq);
    const nGain = frame.noise * (0.35 + 0.85 * params.consonantGrit);
    const hStart = Math.max(2, Math.floor((nf * 0.55) / f0));
    const hEnd = Math.min(Math.floor(nyquist / f0), Math.ceil((nf * 1.65) / f0));
    for (let h = hStart; h <= hEnd; h += 2) {
      const ph = rng() * Math.PI * 2;
      const w = (2 * Math.PI * h) / N;
      const d = (h * f0 - nf) / 1100;
      const mag = nGain / (1 + d * d) / Math.sqrt(Math.max(1, hEnd - hStart));
      for (let n = 0; n < N; n++) {
        buf[n] += mag * Math.sin(w * n + ph);
      }
    }
  }

  return conditionFrame(buf, frame.amp);
}

// ============================================================================
// ALGORITHM 3: Retro 8-bit (SAM / Speak & Spell style)
// ============================================================================
export function synthRetroSam(frame, frameIdx, frameSize, f0, params) {
  const N = frameSize;
  const buf = new Float32Array(N);
  const nyquist = SAMPLE_RATE * 0.45;
  const shift = Math.pow(2, params.formantShift / 12);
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

  // Classic SAM uses sine for F1/F2 and rectangular pulse for F3
  for (let n = 0; n < N; n++) {
    const u = n / N;
    // Glottal window envelope (gives SAM its buzzy nasal timbre)
    const glottalEnv = 0.25 + 0.75 * Math.pow(1 - u, 0.75);
    const s1 = Math.sin(2 * Math.PI * r1 * u);
    const s2 = Math.sin(2 * Math.PI * r2 * u);
    const s3 = Math.sin(2 * Math.PI * r3 * u) >= 0 ? 1 : -1;

    let sample = glottalEnv * (g1 * s1 + g2 * s2 + g3 * s3);

    // 8-bit LFSR-style consonant noise
    if (frame.noise > 0.02) {
      const bitStep = Math.max(1, Math.round(SAMPLE_RATE / (frame.noiseFreq * 2.2)));
      if (n % bitStep === 0) {
        buf[n] = rng() > 0.5 ? 1 : -1;
      } else {
        buf[n] = n > 0 ? buf[n - 1] : 0;
      }
      sample += buf[n] * frame.noise * (0.45 + 0.8 * params.consonantGrit);
    }

    // 4-to-6-bit amplitude quantization for authentic Speak & Spell / C64 grit
    const levels = Math.round(28 - 18 * params.consonantGrit); // 10..28 levels
    buf[n] = Math.round(sample * levels) / levels;
  }

  return conditionFrame(buf, frame.amp);
}

// ============================================================================
// ALGORITHM 4: Hard-Sync / Phase-Distortion Vocal
// ============================================================================
export function synthHardSyncFm(frame, frameIdx, frameSize, f0, params) {
  const N = frameSize;
  const buf = new Float32Array(N);
  const nyquist = SAMPLE_RATE * 0.45;
  const shift = Math.pow(2, params.formantShift / 12);
  const f = frame.f.map((v) => Math.min(nyquist * 0.88, v * shift));
  const rng = mulberry32(9001 + frameIdx * 71);

  const r1 = f[0] / f0;
  const r2 = f[1] / f0;
  const r3 = f[2] / f0;
  const pdIndex = 0.4 + 1.6 * params.brightness;

  for (let n = 0; n < N; n++) {
    const u = n / N; // 0..1 master phase
    // Raised-cosine window eliminates hard-sync discontinuity at cycle boundary (classic CZ resonance!)
    const win = 0.5 * (1 - Math.cos(2 * Math.PI * u));
    const decay = Math.pow(1 - u, 0.55);

    // Phase-distorted resonant carriers synced to master cycle
    const c1 = Math.sin(2 * Math.PI * r1 * u + pdIndex * 0.35 * Math.sin(2 * Math.PI * u));
    const c2 = Math.sin(2 * Math.PI * r2 * u + pdIndex * 0.55 * Math.sin(2 * Math.PI * u));
    const c3 = Math.sin(2 * Math.PI * r3 * u);

    let v = frame.voiced * win * decay * (1.0 * c1 + (0.78 + 0.2 * params.brightness) * c2 + 0.42 * c3);

    // Metallic FM-noise consonants
    if (frame.noise > 0.02) {
      const modFreq = frame.noiseFreq / f0;
      const fm = Math.sin(2 * Math.PI * modFreq * u + 4.5 * Math.sin(2 * Math.PI * (modFreq * 1.414) * u + rng() * 0.35));
      v += frame.noise * (0.4 + 0.85 * params.consonantGrit) * fm * win;
    }

    buf[n] = v;
  }

  return conditionFrame(buf, frame.amp);
}

// ============================================================================
// ALGORITHM 5: Resonant Filterbank (Sawtooth -> 4-Band IIR Talkbox)
// ============================================================================
export function synthFilterbankSaw(frame, frameIdx, frameSize, f0, params) {
  const N = frameSize;
  const nyquist = SAMPLE_RATE * 0.45;
  const shift = Math.pow(2, params.formantShift / 12);
  const f = frame.f.map((v) => Math.min(nyquist * 0.88, v * shift));
  const b = frame.b;
  const rng = mulberry32(5555 + frameIdx * 173);

  // Run 5 cycles through 4 parallel biquad bandpass filters and capture the final steady-state cycle
  const warmupCycles = 5;
  const totalSamples = N * warmupCycles;

  // Precompute 1-cycle excitation (bandlimited sawtooth + consonant noise)
  const exc = new Float32Array(N);
  const maxH = Math.min(90, Math.floor(nyquist / f0));
  const sawBright = 0.55 + 0.45 * params.brightness;
  for (let h = 1; h <= maxH; h++) {
    const mag = (1 / Math.pow(h, 1.15 - 0.45 * sawBright)) * frame.voiced;
    const w = (2 * Math.PI * h) / N;
    for (let n = 0; n < N; n++) {
      exc[n] += mag * Math.sin(w * n);
    }
  }
  if (frame.noise > 0.02) {
    const nAmt = frame.noise * (0.6 + 1.1 * params.consonantGrit);
    for (let n = 0; n < N; n++) {
      exc[n] += (rng() * 2 - 1) * nAmt;
    }
  }

  // Design 4 constant-peak-gain biquad bandpass filters
  const filters = [];
  const gains = [1.0, 0.88, 0.58, 0.34];
  for (let k = 0; k < 4; k++) {
    const fc = f[k];
    const bw = Math.max(45, b[k] * (1.0 - 0.35 * params.brightness));
    const w0 = (2 * Math.PI * fc) / SAMPLE_RATE;
    const q = Math.max(1.5, fc / bw);
    const alpha = Math.sin(w0) / (2 * q);
    const b0 = alpha * q; // peak gain normalized
    const b2 = -alpha * q;
    const a0 = 1 + alpha;
    const a1 = -2 * Math.cos(w0);
    const a2 = 1 - alpha;
    filters.push({
      b0: b0 / a0,
      b2: b2 / a0,
      a1: a1 / a0,
      a2: a2 / a0,
      x1: 0, x2: 0, y1: 0, y2: 0,
      gain: gains[k],
    });
  }

  // Extra high-shelf fricative bandpass when noise is present
  if (frame.noise > 0.15) {
    const fc = Math.min(nyquist * 0.9, frame.noiseFreq);
    const w0 = (2 * Math.PI * fc) / SAMPLE_RATE;
    const alpha = Math.sin(w0) / 3.0;
    const a0 = 1 + alpha;
    filters.push({
      b0: (alpha * 1.5) / a0,
      b2: (-alpha * 1.5) / a0,
      a1: (-2 * Math.cos(w0)) / a0,
      a2: (1 - alpha) / a0,
      x1: 0, x2: 0, y1: 0, y2: 0,
      gain: frame.noise * (0.7 + 0.9 * params.consonantGrit),
    });
  }

  const out = new Float32Array(N);
  const captureStart = totalSamples - N;

  for (let i = 0; i < totalSamples; i++) {
    const x = exc[i % N];
    let sum = 0;
    for (let k = 0; k < filters.length; k++) {
      const flt = filters[k];
      const y = flt.b0 * x + flt.b2 * flt.x2 - flt.a1 * flt.y1 - flt.a2 * flt.y2;
      flt.x2 = flt.x1;
      flt.x1 = x;
      flt.y2 = flt.y1;
      flt.y1 = y;
      sum += y * flt.gain;
    }
    if (i >= captureStart) {
      out[i - captureStart] = sum;
    }
  }

  // Rotate output to start at the nearest rising zero-crossing for click-free frame scanning
  let bestZero = 0;
  for (let n = 1; n < N; n++) {
    if (out[n - 1] <= 0 && out[n] > 0) {
      bestZero = n;
      break;
    }
  }
  const rotated = new Float32Array(N);
  for (let n = 0; n < N; n++) {
    rotated[n] = out[(n + bestZero) % N];
  }

  return conditionFrame(rotated, frame.amp);
}

// ============================================================================
// ALGORITHM 6: Waldorf Microwave / PPG Wave (8-bit, 128-sample mirrored)
// ============================================================================
export function synthWaldorfPpg(frame, frameIdx, frameSize, f0, params) {
  const PPG_N = 128;
  const HALF = 64;
  const halfWave = new Float32Array(HALF);
  const nyquist = SAMPLE_RATE * 0.46;
  const shift = Math.pow(2, params.formantShift / 12);
  const f = frame.f.map((v) => Math.min(nyquist * 0.9, v * shift));
  const b = frame.b;
  const rng = mulberry32(1989 + frameIdx * 101); // 1989: Waldorf Microwave launch year

  // Synthesize first 64 samples using up to 63 harmonics (all sine phases -> exact PPG mirror symmetry)
  const maxH = Math.min(63, Math.floor(nyquist / f0));
  for (let h = 1; h <= maxH; h++) {
    const freq = h * f0;
    const voicedMag = frame.voiced * formantResponse(freq, f, b, params.brightness);

    let noiseMag = 0;
    if (frame.noise > 0.01) {
      const nf = Math.min(nyquist * 0.92, frame.noiseFreq * (0.7 + 0.3 * shift));
      const d = (freq - nf) / (900 + 500 * (1 - params.consonantGrit));
      noiseMag = frame.noise * (0.5 + 0.9 * params.consonantGrit) * (1.0 / (1.0 + d * d));
    }

    const mag = voicedMag + noiseMag;
    if (mag < 1e-4) continue;

    // Alternating/random sign on noise-dominated harmonics preserves mirror symmetry while adding metallic grit
    const sign = noiseMag > voicedMag && rng() > 0.5 ? -1 : 1;
    const w = (2 * Math.PI * h) / PPG_N;
    for (let n = 0; n < HALF; n++) {
      halfWave[n] += sign * mag * Math.sin(w * n);
    }
  }

  // Normalize 64-byte half-wave to full 8-bit dynamic range, then quantize (8-bit -> 6-bit with grit)
  let peak = 0;
  for (let n = 0; n < HALF; n++) {
    const a = Math.abs(halfWave[n]);
    if (a > peak) peak = a;
  }
  const bits = Math.round(8 - params.consonantGrit * 2); // 8-bit down to 6-bit
  const qLevels = (1 << (bits - 1)) - 1; // 127 at 8-bit, 31 at 6-bit
  const ppgWave = new Float32Array(PPG_N);
  if (peak > 1e-6) {
    for (let n = 0; n < HALF; n++) {
      const q = Math.round((halfWave[n] / peak) * qLevels) / qLevels;
      ppgWave[n] = q;
      // Classic PPG/Microwave mirrored second half: wave[127 - n] = -wave[n]
      ppgWave[PPG_N - 1 - n] = -q;
    }
  }

  // Upsample 128-sample PPG table into Digitakt II frameSize with vintage staircase-blended DAC character
  const buf = new Float32Array(frameSize);
  const stairMix = 0.35 + 0.55 * params.consonantGrit; // blend between linear and ZOH staircase
  for (let i = 0; i < frameSize; i++) {
    const pos = (i / frameSize) * PPG_N;
    const i0 = Math.floor(pos) % PPG_N;
    const i1 = (i0 + 1) % PPG_N;
    const frac = pos - Math.floor(pos);
    const lin = ppgWave[i0] * (1 - frac) + ppgWave[i1] * frac;
    const zoh = ppgWave[i0];
    buf[i] = lin * (1 - stairMix) + zoh * stairMix;
  }

  return conditionFrame(buf, frame.amp);
}

// ============================================================================
// ALGORITHM 7: Kelly-Lochbaum 10-Section Physical Vocal-Tract Waveguide
// ============================================================================
export function synthKellyLochbaum(frame, frameIdx, frameSize, f0, params) {
  const N = frameSize;
  const order = 10; // 10-section acoustic tube (glottis -> pharynx -> mouth -> lips)
  const nyquist = SAMPLE_RATE * 0.45;
  const shift = Math.pow(2, params.formantShift / 12);
  const f = frame.f.map((v) => Math.min(nyquist * 0.88, v * shift));
  const b = frame.b;
  const rng = mulberry32(1962 + frameIdx * 89); // 1962: Kelly & Lochbaum Bell Labs

  // Derive physically valid tube reflection coefficients k[1..10] from target formant spectrum
  // via autocorrelation of the 12 kHz target power spectrum + Levinson-Durbin
  const r = new Float64Array(order + 1);
  const specPts = 96;
  for (let m = 0; m < specPts; m++) {
    const freq = ((m + 0.5) / specPts) * 6000;
    const mag = formantResponse(freq, f, b, params.brightness);
    const pow = mag * mag;
    const w = (Math.PI * (m + 0.5)) / specPts;
    for (let lag = 0; lag <= order; lag++) {
      r[lag] += pow * Math.cos(w * lag);
    }
  }
  r[0] = Math.max(r[0], 1e-8) * 1.02;

  const a = new Float64Array(order + 1);
  const aPrev = new Float64Array(order + 1);
  const refl = new Float64Array(order); // Kelly-Lochbaum scattering reflection coefficients
  a[0] = 1.0;
  let err = r[0];
  for (let m = 1; m <= order; m++) {
    let acc = r[m];
    for (let j = 1; j < m; j++) acc += a[j] * r[m - j];
    const km = Math.max(-0.91, Math.min(0.91, -acc / (err + 1e-12)));
    refl[m - 1] = km;
    aPrev.set(a);
    a[m] = km;
    for (let j = 1; j < m; j++) a[j] = aPrev[j] + km * aPrev[m - j];
    err *= 1.0 - km * km;
  }

  // Run 10-section bidirectional Kelly-Lochbaum lattice at 12 kHz (4x decimated from 48 kHz)
  const n12 = Math.max(24, Math.round(N / 4));
  const warmup = 5;
  const total12 = n12 * warmup;
  const bwd = new Float64Array(order + 1);
  const out12 = new Float32Array(n12);
  const captureStart = total12 - n12;

  for (let i = 0; i < total12; i++) {
    const u = (i % n12) / n12;
    // Rosenberg glottal pulse derivative (open phase 0..0.42, return 0.42..0.55)
    let glottal = 0;
    if (u < 0.42) {
      glottal = Math.sin((Math.PI * u) / 0.42);
    } else if (u < 0.56) {
      glottal = -0.45 * Math.sin((Math.PI * (u - 0.42)) / 0.14);
    }
    const noiseExc = frame.noise > 0.02 ? (rng() * 2 - 1) * frame.noise * (0.55 + 0.9 * params.consonantGrit) : 0;
    let x = glottal * frame.voiced + noiseExc;

    // Kelly-Lochbaum 2-multiplier scattering lattice
    let fSig = x + 0.72 * bwd[0]; // glottal reflection
    for (let s = 0; s < order; s++) {
      const k = refl[s];
      const nextF = fSig - k * bwd[s + 1];
      bwd[s] = bwd[s + 1] + k * nextF;
      fSig = nextF;
    }
    // Lip radiation (first-difference high-pass) & reflection
    const lipOut = fSig;
    bwd[order] = -0.68 * fSig;

    if (i >= captureStart) {
      out12[i - captureStart] = lipOut;
    }
  }

  // Upsample 12 kHz tube output smoothly to 48 kHz frameSize + add crisp high-freq fricative air
  const buf = new Float32Array(N);
  for (let n = 0; n < N; n++) {
    const pos = (n / N) * n12;
    const i0 = Math.floor(pos) % n12;
    const i1 = (i0 + 1) % n12;
    const frac = pos - Math.floor(pos);
    let y = out12[i0] * (1 - frac) + out12[i1] * frac;
    if (frame.noise > 0.25) {
      y += (rng() * 2 - 1) * frame.noise * 0.22 * params.consonantGrit;
    }
    buf[n] = y;
  }

  // Rotate to nearest rising zero-crossing
  let bestZero = 0;
  for (let n = 1; n < N; n++) {
    if (buf[n - 1] <= 0 && buf[n] > 0) {
      bestZero = n;
      break;
    }
  }
  const rotated = new Float32Array(N);
  for (let n = 0; n < N; n++) rotated[n] = buf[(n + bestZero) % N];
  return conditionFrame(rotated, frame.amp);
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
