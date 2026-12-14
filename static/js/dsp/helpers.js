/**
 * Shared DSP helpers: PRNG, phoneme timeline builder, cycle conditioning, and formant response.
 */

import { PHONEMES } from '../phonemes.js';
import { TWO_PI, SEMITONES_PER_OCTAVE, DSP_HELPER_CFG } from './constants.js';

// Deterministic PRNG (Mulberry32) so consonant noise frames are reproducible per phoneme/frame
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Create a frame-deterministic Mulberry32 PRNG from `{ base, stride }` and `frameIdx`. */
export const seedRng = (seedSpec, frameIdx) => mulberry32(seedSpec.base + frameIdx * seedSpec.stride);

export function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Build per-frame acoustic parameter timeline + phoneme span metadata.
 */
export function buildFrameTimeline(phonemeList, numFrames, smoothing) {
  const specs = phonemeList.map((sym) => ({
    sym,
    ...(PHONEMES[sym] || PHONEMES.AH),
  }));

  const totalDur = specs.reduce((acc, s) => acc + s.dur, 0) || 1;
  const spans = [];
  let cursor = 0;

  specs.forEach((s, idx) => {
    const startFrac = cursor / totalDur;
    cursor += s.dur;
    const endFrac = idx === specs.length - 1 ? 1.0 : cursor / totalDur;
    spans.push({
      sym: s.sym,
      cat: s.cat,
      startFrame: Math.floor(startFrac * numFrames),
      endFrame: Math.max(Math.floor(startFrac * numFrames) + 1, Math.round(endFrac * numFrames)),
      startFrac,
      endFrac,
      spec: s,
    });
  });

  // Sample raw per-frame parameters
  const raw = new Array(numFrames);
  for (let i = 0; i < numFrames; i++) {
    const frac = (i + 0.5) / numFrames;
    let span = spans[spans.length - 1];
    for (let s = 0; s < spans.length; s++) {
      if (frac >= spans[s].startFrac && frac <= spans[s].endFrac) {
        span = spans[s];
        break;
      }
    }
    const localT = Math.max(0, Math.min(1, (frac - span.startFrac) / Math.max(1e-6, span.endFrac - span.startFrac)));
    const p = span.spec;

    // Diphthong glide across the phoneme span
    const f = p.f.slice();
    if (p.f2) {
      const glide = smoothstep(DSP_HELPER_CFG.diphthongGlideStart, DSP_HELPER_CFG.diphthongGlideEnd, localT);
      for (let k = 0; k < DSP_HELPER_CFG.formantCount; k++) {
        f[k] = p.f[k] + (p.f2[k] - p.f[k]) * glide;
      }
    }

    // Plosive envelope: closure dip then burst release
    let amp = p.amp;
    let voiced = p.voiced;
    let noise = p.noise;
    if (p.cat === 'plosive') {
      const cEnd = p.closure ?? 0.5;
      if (localT < cEnd) {
        amp *= voiced > 0.2 ? 0.22 : 0.05;
        noise *= 0.1;
      } else {
        const burstT = (localT - cEnd) / Math.max(1e-4, 1 - cEnd);
        const burstEnv = Math.exp(-burstT * 2.2);
        amp *= 0.45 + 0.75 * burstEnv;
        noise = Math.min(1.0, noise * (0.6 + 0.6 * burstEnv));
      }
    }

    raw[i] = {
      sym: p.sym,
      cat: p.cat,
      f,
      b: p.b.slice(),
      voiced,
      noise,
      noiseFreq: p.noiseFreq,
      amp,
    };
  }

  // Coarticulation smoothing pass (Gaussian-like neighbor blend on formants/amp)
  const radius = Math.round(smoothing * DSP_HELPER_CFG.coarticulationMaxRadius);
  if (radius <= 0) return { timeline: raw, spans };

  const smoothed = new Array(numFrames);
  for (let i = 0; i < numFrames; i++) {
    const out = {
      sym: raw[i].sym,
      cat: raw[i].cat,
      f: [0, 0, 0, 0],
      b: [0, 0, 0, 0],
      voiced: 0,
      noise: 0,
      noiseFreq: 0,
      amp: 0,
    };
    let wSum = 0;
    const sigma = Math.max(DSP_HELPER_CFG.coarticulationMinSigma, smoothing * DSP_HELPER_CFG.coarticulationSigmaScale);

    for (let d = -radius; d <= radius; d++) {
      const j = Math.max(0, Math.min(numFrames - 1, i + d));
      // Keep plosives & pauses crisper by attenuating blend across silence/closure
      const weight = Math.exp(-(d * d) / (2 * sigma * sigma));
      wSum += weight;
      for (let k = 0; k < 4; k++) {
        out.f[k] += raw[j].f[k] * weight;
        out.b[k] += raw[j].b[k] * weight;
      }
      out.voiced += raw[j].voiced * weight;
      out.noise += raw[j].noise * weight;
      out.noiseFreq += raw[j].noiseFreq * weight;
      out.amp += raw[j].amp * weight;
    }

    for (let k = 0; k < 4; k++) {
      out.f[k] /= wSum;
      out.b[k] /= wSum;
    }
    out.voiced /= wSum;
    out.noise /= wSum;
    out.noiseFreq /= wSum;
    out.amp /= wSum;
    smoothed[i] = out;
  }

  return { timeline: smoothed, spans };
}

/**
 * Remove DC offset and rotate/align single cycle to a clean rising zero-crossing
 * (or exact endpoint zeroing) so Digitakt II frame switching stays click-free.
 */
export function conditionFrame(buf, targetAmp) {
  const N = buf.length;

  // 1. Remove DC offset
  let mean = 0;
  for (let i = 0; i < N; i++) mean += buf[i];
  mean /= N;
  for (let i = 0; i < N; i++) buf[i] -= mean;

  // 2. Measure RMS & peak to normalize gently while honoring speech dynamics
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < N; i++) {
    const v = buf[i];
    sumSq += v * v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
  }
  const rms = Math.sqrt(sumSq / N);
  if (peak < DSP_HELPER_CFG.conditionMinSignal || rms < DSP_HELPER_CFG.conditionMinSignal) {
    buf.fill(0);
    return buf;
  }

  // Blend RMS and peak normalization so thin/bright vowels don't get crushed
  const scale = (targetAmp / (DSP_HELPER_CFG.conditionRmsWeight * rms + DSP_HELPER_CFG.conditionPeakWeight * peak))
    * DSP_HELPER_CFG.conditionHeadroom;
  for (let i = 0; i < N; i++) {
    buf[i] *= scale;
  }

  // 3. Soft edge taper at the extreme 2 samples to guarantee exact 0.0 boundary continuity
  buf[0] = 0;
  buf[1] *= DSP_HELPER_CFG.edgeTaperSecondSample;
  buf[N - 1] *= DSP_HELPER_CFG.edgeTaperLastSample;

  return buf;
}

/**
 * Evaluate parallel vocal-tract formant spectral magnitude at frequency freqHz.
 */
export function formantResponse(freqHz, f, b, brightness) {
  const C = DSP_HELPER_CFG;
  let resp = 0;
  for (let k = 0; k < C.formantCount; k++) {
    const fk = f[k];
    const bk = b[k] * (C.formantBwBase - C.formantBwBrightScale * brightness);
    const diff = (freqHz - fk) / Math.max(C.minFormantBwHz, bk * C.formantBwScale);
    resp += C.formantWeights[k] / (1.0 + diff * diff);
  }
  // Glottal spectral tilt (brightness shifts roll-off)
  const tiltExp = C.spectralTiltExpBase - C.spectralTiltExpBright * brightness;
  const tilt = 1.0 / Math.pow(1.0 + freqHz / C.spectralTiltKneeHz, tiltExp);
  return resp * tilt;
}

/** Pitch-shift a frame's formant frequencies by `shiftSemitones`, clamped to `maxHz`. */
export function shiftFormants(frame, shiftSemitones, maxHz) {
  const shift = Math.pow(2, shiftSemitones / SEMITONES_PER_OCTAVE);
  const f = frame.f.map((v) => Math.min(maxHz, v * shift));
  return { shift, f };
}

/** Allocate and populate a `Float32Array(length)` via `sampleFn(n, u)` where `u = n / length`. */
export function fillCycle(length, sampleFn) {
  const buf = new Float32Array(length);
  for (let n = 0; n < length; n++) {
    buf[n] = sampleFn(n, n / length);
  }
  return buf;
}

/** Accumulate a single harmonic sinusoid into `buf`: `buf[n] += amp * sin(2π * h * n / period + phase)`. */
export function addHarmonic(buf, harmonic, amp, phase = 0, period = buf.length) {
  const w = (TWO_PI * harmonic) / period;
  for (let n = 0; n < buf.length; n++) {
    buf[n] += amp * Math.sin(w * n + phase);
  }
}

/** Accumulate a single cosine harmonic into `buf` via fast rotation recurrence: `buf[n] += amp * cos(2π * h * n / N + phase)`. */
export function addCosineHarmonic(buf, harmonic, amp, phase = 0) {
  const w = (TWO_PI * harmonic) / buf.length;
  const cw = Math.cos(w);
  const sw = Math.sin(w);
  let c = amp * Math.cos(phase);
  let s = amp * Math.sin(phase);
  for (let n = 0; n < buf.length; n++) {
    buf[n] += c;
    const cNext = c * cw - s * sw;
    s = s * cw + c * sw;
    c = cNext;
  }
}

/** Maximum absolute sample value in `buf`. */
export function peakAbs(buf) {
  let peak = 0;
  for (let n = 0; n < buf.length; n++) {
    const a = Math.abs(buf[n]);
    if (a > peak) peak = a;
  }
  return peak;
}

/** Global peak normalization to `targetPeak` (default -0.5 dBFS = 0.944) preserving relative dynamics. */
export function normalizeWavetablePeak(data, targetPeak = 0.944) {
  const globalPeak = peakAbs(data);
  if (globalPeak > 1e-6) {
    const gain = targetPeak / globalPeak;
    for (let i = 0; i < data.length; i++) data[i] *= gain;
  }
  return data;
}

/** Rotate a periodic cycle buffer to start at its nearest rising zero-crossing. */
export function rotateToRisingZero(buf) {
  const N = buf.length;
  let bestZero = 0;
  for (let n = 1; n < N; n++) {
    if (buf[n - 1] <= 0 && buf[n] > 0) {
      bestZero = n;
      break;
    }
  }
  if (bestZero === 0) return buf;
  return fillCycle(N, (n) => buf[(n + bestZero) % N]);
}

/**
 * Periodically resample `src` to `targetLen` samples, optionally blending
 * linear interpolation with zero-order-hold staircase (`stairMix` in 0..1).
 */
export function resamplePeriodic(src, targetLen, stairMix = 0) {
  const srcLen = src.length;
  return fillCycle(targetLen, (i) => {
    const pos = (i / targetLen) * srcLen;
    const i0 = Math.floor(pos) % srcLen;
    const i1 = (i0 + 1) % srcLen;
    const frac = pos - Math.floor(pos);
    const lin = src[i0] * (1 - frac) + src[i1] * frac;
    return stairMix > 0 ? lin * (1 - stairMix) + src[i0] * stairMix : lin;
  });
}

/** Design a constant-0 dB-peak-gain RBJ biquad bandpass filter at `fc` Hz with quality factor `q`. */
export function designBandpassBiquad(fc, q, gain, sampleRate) {
  const w0 = (TWO_PI * fc) / sampleRate;
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: alpha / a0,
    b2: -alpha / a0,
    a1: (-2 * Math.cos(w0)) / a0,
    a2: (1 - alpha) / a0,
    x1: 0, x2: 0, y1: 0, y2: 0,
    gain,
  };
}

/** Drive a parallel bank of biquad filters with periodic `exc` for `warmupCycles`, returning the final cycle. */
export function runBiquadBank(exc, filters, warmupCycles) {
  const N = exc.length;
  const totalSamples = N * warmupCycles;
  const captureStart = totalSamples - N;
  const out = new Float32Array(N);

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
    if (i >= captureStart) out[i - captureStart] = sum;
  }
  return out;
}

/** Compute autocorrelation lags `r[0..order]` of a target formant power spectrum up to `maxHz`. */
export function formantAutocorrelation(f, b, brightness, order, specPts, maxHz) {
  const r = new Float64Array(order + 1);
  for (let m = 0; m < specPts; m++) {
    const freq = ((m + 0.5) / specPts) * maxHz;
    const mag = formantResponse(freq, f, b, brightness);
    const pow = mag * mag;
    const w = (Math.PI * (m + 0.5)) / specPts;
    for (let lag = 0; lag <= order; lag++) {
      r[lag] += pow * Math.cos(w * lag);
    }
  }
  r[0] = Math.max(r[0], DSP_HELPER_CFG.autocorrFloor) * DSP_HELPER_CFG.autocorrWhiteNoiseBoost;
  return r;
}

/** Solve Levinson-Durbin recursion for tube reflection coefficients `k[0..order-1]`, clamped to `±maxAbsK`. */
export function levinsonDurbinReflections(r, order, maxAbsK = 0.91) {
  const a = new Float64Array(order + 1);
  const aPrev = new Float64Array(order + 1);
  const refl = new Float64Array(order);
  a[0] = 1.0;
  let err = r[0];

  for (let m = 1; m <= order; m++) {
    let acc = r[m];
    for (let j = 1; j < m; j++) acc += a[j] * r[m - j];
    const km = Math.max(-maxAbsK, Math.min(maxAbsK, -acc / (err + 1e-12)));
    refl[m - 1] = km;
    aPrev.set(a);
    a[m] = km;
    for (let j = 1; j < m; j++) a[j] = aPrev[j] + km * aPrev[m - j];
    err *= 1.0 - km * km;
  }
  return refl;
}
