/**
 * Shared DSP helpers: PRNG, phoneme timeline builder, cycle conditioning, and formant response.
 */

import { PHONEMES } from '../phonemes.js';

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
      const glide = smoothstep(0.15, 0.85, localT);
      for (let k = 0; k < 4; k++) {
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
  const radius = Math.round(smoothing * 4);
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
    const sigma = Math.max(0.6, smoothing * 2.1);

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
  if (peak < 1e-7 || rms < 1e-7) {
    buf.fill(0);
    return buf;
  }

  // Blend RMS and peak normalization so thin/bright vowels don't get crushed
  const scale = (targetAmp / (0.65 * rms + 0.35 * peak)) * 0.52;
  for (let i = 0; i < N; i++) {
    buf[i] *= scale;
  }

  // 3. Soft edge taper at the extreme 2 samples to guarantee exact 0.0 boundary continuity
  buf[0] *= 0.0;
  buf[1] *= 0.5;
  buf[N - 1] *= 0.25;

  return buf;
}

/**
 * Evaluate parallel vocal-tract formant spectral magnitude at frequency freqHz.
 */
export function formantResponse(freqHz, f, b, brightness) {
  let resp = 0;
  const weights = [1.0, 0.85, 0.52, 0.28];
  for (let k = 0; k < 4; k++) {
    const fk = f[k];
    const bk = b[k] * (1.08 - 0.35 * brightness);
    const diff = (freqHz - fk) / Math.max(30, bk * 0.65);
    resp += weights[k] / (1.0 + diff * diff);
  }
  // Glottal spectral tilt (brightness shifts roll-off)
  const tiltExp = 1.35 - 0.85 * brightness;
  const tilt = 1.0 / Math.pow(1.0 + freqHz / 650, tiltExp);
  return resp * tilt;
}
