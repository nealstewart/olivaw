/**
 * Pure-JS Radix-2 FFT, pitch/voicing estimation, LPC-14, CheapTrick, SMS/HNM,
 * TD-PSOLA, true spectral envelope, and cycle alignment helpers for wavetable extraction.
 */

import { SAMPLE_RATE } from '../dsp/constants.js';

export function fftInPlace(re, im, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }

  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (sign * 2 * Math.PI) / len;
    const wLenRe = Math.cos(ang);
    const wLenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextWRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextWRe;
      }
    }
  }

  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

export function resampleLinear(pcm, srcSr, dstSr) {
  if (srcSr === dstSr || pcm.length === 0) return pcm;
  const ratio = srcSr / dstSr;
  const outLen = Math.max(1, Math.round(pcm.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(pcm.length - 1, i0 + 1);
    const frac = pos - i0;
    out[i] = pcm[i0] * (1 - frac) + pcm[i1] * frac;
  }
  return out;
}

export function trimSilence(pcm, sr = SAMPLE_RATE) {
  if (pcm.length < 1024) return pcm;
  const hop = Math.max(128, Math.floor(sr * 0.008));
  const win = hop * 2;
  const nHops = Math.max(1, Math.floor((pcm.length - win) / hop));
  const energies = new Float32Array(nHops);
  let peakE = 0;
  for (let i = 0; i < nHops; i++) {
    let sum = 0;
    const base = i * hop;
    for (let j = 0; j < win; j++) {
      const v = pcm[base + j];
      sum += v * v;
    }
    const rms = Math.sqrt(sum / win);
    energies[i] = rms;
    if (rms > peakE) peakE = rms;
  }
  if (peakE < 1e-6) return pcm;

  // Require 2 consecutive hops above 6% of peak RMS so stray clicks/pops never keep leading silence
  const thresh = peakE * 0.06;
  let first = -1;
  let last = -1;
  for (let i = 0; i < nHops; i++) {
    const active = energies[i] >= thresh && (i + 1 < nHops ? energies[i + 1] >= thresh * 0.7 : true);
    if (active) {
      if (first < 0) first = i;
      last = i;
    }
  }
  if (first < 0) return pcm;
  const pad = Math.floor(sr * 0.008);
  const start = Math.max(0, first * hop - pad);
  const end = Math.min(pcm.length, last * hop + win + pad);
  if (end - start < 1024) return pcm;
  return pcm.subarray(start, end);
}

export function estimatePitchAndVoicing(seg, sr = SAMPLE_RATE) {
  const n = seg.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += seg[i];
  mean /= n;

  const x = new Float32Array(n);
  let energy = 0;
  let zc = 0;
  for (let i = 0; i < n; i++) {
    x[i] = seg[i] - mean;
    energy += x[i] * x[i];
    if (i > 0 && x[i - 1] * x[i] < 0) zc++;
  }
  if (energy < 1e-8) return { f0: 130, voicing: 0 };

  const zcr = zc / n;
  const minLag = Math.max(16, Math.floor(sr / 420));
  const maxLag = Math.min(n - 1, Math.floor(sr / 65));

  // Fast FFT autocorrelation
  const fftN = 2048;
  const re = new Float32Array(fftN);
  const im = new Float32Array(fftN);
  re.set(x, 0);
  fftInPlace(re, im, false);
  for (let i = 0; i < fftN; i++) {
    re[i] = re[i] * re[i] + im[i] * im[i];
    im[i] = 0;
  }
  fftInPlace(re, im, true);

  const ac0 = re[0] + 1e-12;
  let bestLag = minLag;
  let bestVal = -1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const val = re[lag] / ac0;
    if (val > bestVal) {
      bestVal = val;
      bestLag = lag;
    }
  }

  let voicing = Math.max(0, Math.min(1, (bestVal - 0.18) / 0.52));
  if (zcr > 0.18) voicing *= Math.max(0, 1 - (zcr - 0.18) * 3.5);
  return { f0: sr / bestLag, voicing };
}

/**
 * Spectral-Flux Adaptive Frame Placement:
 * Allocates more frames where spectral flux is high (consonants & formant glides)
 * and fewer on static held vowels, dramatically sharpening 64-slice Grid articulation.
 */
export function computeAdaptiveCenters(trimmed, numFrames, winLen) {
  const centers = new Float32Array(numFrames);
  const spanLen = Math.max(1, trimmed.length - 1);
  const hop = 384; // 8 ms at 48 kHz
  const fftN = 512;
  const nHops = Math.max(2, Math.floor((trimmed.length - fftN) / hop));
  if (nHops < numFrames / 2) {
    for (let i = 0; i < numFrames; i++) {
      centers[i] = winLen + (i / Math.max(1, numFrames - 1)) * spanLen;
    }
    return centers;
  }

  const half = (fftN >> 1) + 1;
  const prevMag = new Float32Array(half);
  const flux = new Float32Array(nHops);
  const re = new Float32Array(fftN);
  const im = new Float32Array(fftN);

  for (let h = 0; h < nHops; h++) {
    const base = h * hop;
    for (let i = 0; i < fftN; i++) {
      const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftN - 1)));
      re[i] = trimmed[base + i] * w;
      im[i] = 0;
    }
    fftInPlace(re, im, false);
    let fSum = 0;
    for (let k = 1; k < half; k++) {
      const m = Math.log1p(Math.hypot(re[k], im[k]) * 12.0);
      const diff = m - prevMag[k];
      if (diff > 0) fSum += diff;
      prevMag[k] = m;
    }
    flux[h] = h === 0 ? 0 : fSum;
  }

  // Blend 45% uniform time + 55% normalized spectral flux into a monotonic CDF
  let meanFlux = 1e-6;
  for (let h = 0; h < nHops; h++) meanFlux += flux[h];
  meanFlux /= nHops;

  const cdf = new Float64Array(nHops);
  let acc = 0;
  for (let h = 0; h < nHops; h++) {
    acc += 0.45 + 0.55 * (flux[h] / meanFlux);
    cdf[h] = acc;
  }
  const total = cdf[nHops - 1] || 1;
  for (let h = 0; h < nHops; h++) cdf[h] /= total;

  let cursor = 0;
  for (let i = 0; i < numFrames; i++) {
    const target = i / Math.max(1, numFrames - 1);
    while (cursor < nHops - 1 && cdf[cursor] < target) cursor++;
    const posInTrimmed = Math.min(spanLen, cursor * hop + (fftN >> 1));
    centers[i] = winLen + posInTrimmed;
  }
  return centers;
}

/**
 * SMS (Spectral Modeling Synthesis) & HNM (Harmonic-plus-Noise Model) analyzer.
 */
export function analyzeSmsHnm(seg48k, voicing, fftN = 2048) {
  const re = new Float32Array(fftN);
  const im = new Float32Array(fftN);
  const n = Math.min(seg48k.length, fftN);
  const halfN = n >> 1;
  for (let i = 0; i < n; i++) {
    const win = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    const dst = (i - halfN + fftN) % fftN;
    re[dst] = seg48k[i] * win;
  }
  fftInPlace(re, im, false);

  const half = (fftN >> 1) + 1;
  const hzPerBin = SAMPLE_RATE / fftN;
  const mags = new Float32Array(half);
  const phs = new Float32Array(half);
  for (let k = 0; k < half; k++) {
    mags[k] = Math.hypot(re[k], im[k]);
    phs[k] = Math.atan2(im[k], re[k]);
  }

  const peaks = [];
  const residual = new Float32Array(mags);
  for (let k = 2; k < half - 2; k++) {
    const m = mags[k];
    if (m > mags[k - 1] && m >= mags[k + 1] && m > 1e-4) {
      const a = mags[k - 1], b = m, c = mags[k + 1];
      const denom = a - 2 * b + c;
      const delta = Math.abs(denom) > 1e-9 ? 0.5 * (a - c) / denom : 0;
      const freq = (k + Math.max(-0.5, Math.min(0.5, delta))) * hzPerBin;
      peaks.push({ freq, mag: b, phase: phs[k] });
      residual[k] *= 0.12;
      residual[k - 1] *= 0.35;
      residual[k + 1] *= 0.35;
    }
  }

  const smoothRes = new Float32Array(half);
  for (let k = 1; k < half - 1; k++) {
    smoothRes[k] = 0.25 * residual[k - 1] + 0.5 * residual[k] + 0.25 * residual[k + 1];
  }

  let fmHz = 0;
  if (voicing >= 0.4) {
    fmHz = 1800;
    const bandWidth = 450;
    for (let f = 1800; f <= 4400; f += bandWidth) {
      const b0 = Math.max(1, Math.floor(f / hzPerBin));
      const b1 = Math.min(half - 1, Math.floor((f + bandWidth) / hzPerBin));
      let peakE = 0, resE = 0;
      for (let k = b0; k <= b1; k++) {
        peakE += Math.max(0, mags[k] - smoothRes[k]);
        resE += smoothRes[k];
      }
      if (peakE > resE * 0.65) {
        fmHz = f + bandWidth;
      } else {
        break;
      }
    }
  }

  return { peaks, mags, smoothRes, fmHz, hzPerBin };
}

/**
 * Sinusoidal Peak Tracking (McAulay-Quatieri / Serum-style).
 */
export function extractSinusoidalPeaks(seg48k, fftN = 2048) {
  const re = new Float32Array(fftN);
  const im = new Float32Array(fftN);
  const n = Math.min(seg48k.length, fftN);
  const halfN = n >> 1;
  for (let i = 0; i < n; i++) {
    const win = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    const dst = (i - halfN + fftN) % fftN;
    re[dst] = seg48k[i] * win;
  }
  fftInPlace(re, im, false);

  const half = (fftN >> 1) + 1;
  const hzPerBin = SAMPLE_RATE / fftN;
  const mags = new Float32Array(half);
  const phs = new Float32Array(half);
  for (let k = 0; k < half; k++) {
    mags[k] = Math.hypot(re[k], im[k]);
    phs[k] = Math.atan2(im[k], re[k]);
  }

  const peaks = [];
  for (let k = 2; k < half - 2; k++) {
    const m = mags[k];
    if (m > mags[k - 1] && m >= mags[k + 1] && m > 1e-4) {
      const a = mags[k - 1], b = m, c = mags[k + 1];
      const denom = a - 2 * b + c;
      const delta = Math.abs(denom) > 1e-9 ? 0.5 * (a - c) / denom : 0;
      const freq = (k + Math.max(-0.5, Math.min(0.5, delta))) * hzPerBin;
      peaks.push({ freq, mag: b, phase: phs[k] });
    }
  }
  return peaks;
}

/**
 * WORLD-style CheapTrick spectral envelope + D4C-inspired band aperiodicity.
 */
export function computeWorldCheapTrick(padded, centerIdx, f0Hint, voicing, fftN = 2048) {
  const f0 = Math.max(70, Math.min(420, f0Hint || 130));
  const t0Smp = SAMPLE_RATE / f0;
  const winLen = Math.max(256, Math.min(fftN, Math.round(3.0 * t0Smp)));
  const start = Math.max(0, Math.min(padded.length - winLen, centerIdx - (winLen >> 1)));

  const re = new Float32Array(fftN);
  const im = new Float32Array(fftN);
  for (let i = 0; i < winLen; i++) {
    const win = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (winLen - 1)));
    re[i] = padded[start + i] * win;
  }
  fftInPlace(re, im, false);

  const half = (fftN >> 1) + 1;
  const hzPerBin = SAMPLE_RATE / fftN;
  const power = new Float32Array(half);
  for (let i = 0; i < half; i++) {
    power[i] = re[i] * re[i] + im[i] * im[i] + 1e-12;
  }

  const smoothHalf = Math.max(1, Math.round((f0 / 3.0) / hzPerBin));
  const smoothedPow = new Float32Array(half);
  const pref = new Float64Array(half + 1);
  for (let i = 0; i < half; i++) pref[i + 1] = pref[i] + power[i];
  for (let i = 0; i < half; i++) {
    const lo = Math.max(0, i - smoothHalf);
    const hi = Math.min(half - 1, i + smoothHalf);
    smoothedPow[i] = (pref[hi + 1] - pref[lo]) / (hi - lo + 1);
  }

  const cRe = new Float32Array(fftN);
  const cIm = new Float32Array(fftN);
  for (let i = 0; i < half; i++) {
    const lp = 0.5 * Math.log(smoothedPow[i] + 1e-12);
    cRe[i] = lp;
    if (i > 0 && i < half - 1) cRe[fftN - i] = lp;
  }
  fftInPlace(cRe, cIm, true);

  const q1 = -0.15;
  const q0 = 1.0 - 2.0 * q1;
  const maxQ = Math.max(16, Math.min(fftN >> 1, Math.floor(0.95 * t0Smp)));
  for (let q = 1; q < fftN; q++) {
    const dist = Math.min(q, fftN - q);
    if (dist > maxQ) {
      cRe[q] = 0;
    } else {
      const x = Math.PI * (dist / t0Smp);
      const sinc = x > 1e-5 ? Math.sin(x) / x : 1.0;
      const lifter = sinc * (q0 + 2.0 * q1 * Math.cos(2.0 * x));
      cRe[q] = q < (fftN >> 1) ? cRe[q] * lifter * 2.0 : 0.0;
    }
    cIm[q] = 0;
  }
  fftInPlace(cRe, cIm, false);

  const env = new Float32Array(half);
  const phase = new Float32Array(half);
  for (let i = 0; i < half; i++) {
    env[i] = Math.exp(Math.max(-18, Math.min(18, cRe[i])));
    phase[i] = cIm[i];
  }

  const bandEdges = [0, 800, 1600, 2800, 4500, 7000, 10500];
  const bandAp = new Float32Array(6);
  for (let b = 0; b < 6; b++) {
    const b0 = Math.max(1, Math.floor(bandEdges[b] / hzPerBin));
    const b1 = Math.min(half - 1, Math.floor(bandEdges[b + 1] / hzPerBin));
    let logSum = 0;
    let linSum = 0;
    let cnt = 0;
    for (let k = b0; k <= b1; k++) {
      const m = Math.sqrt(power[k]);
      logSum += Math.log(m + 1e-8);
      linSum += m;
      cnt++;
    }
    const flatness = cnt > 0 ? Math.exp(logSum / cnt) / (linSum / cnt + 1e-8) : 1.0;
    const freqBias = b * 0.08;
    const rawAp = flatness * 1.15 + (1.0 - voicing) * 0.65 + freqBias - 0.35;
    bandAp[b] = Math.max(0.0, Math.min(1.0, rawAp));
  }

  return { env, phase, bandAp, bandEdges, hzPerBin };
}

/**
 * TD-PSOLA Circular Overlap-Add.
 */
export function extractTdPsolaCycle(padded, centerIdx, f0Hint, voicing, frameSize, shiftRatio) {
  const cycle = new Float32Array(frameSize);
  const f0 = Math.max(65, Math.min(420, f0Hint || 130));
  const t0 = Math.round(SAMPLE_RATE / f0);

  if (voicing < 0.32) {
    const burstLen = Math.min(frameSize, Math.max(256, t0 * 2));
    const s0 = Math.max(0, Math.min(padded.length - burstLen, centerIdx - (burstLen >> 1)));
    for (let k = 0; k < burstLen; k++) {
      const win = 0.5 * (1 - Math.cos((2 * Math.PI * k) / (burstLen - 1)));
      cycle[k % frameSize] += padded[s0 + k] * win;
    }
    return cycle;
  }

  const searchLo = Math.max(t0, centerIdx - (t0 >> 1));
  const searchHi = Math.min(padded.length - t0 - 1, centerIdx + (t0 >> 1));
  let peakIdx = centerIdx;
  let peakVal = -Infinity;
  for (let p = searchLo; p <= searchHi; p++) {
    if (padded[p] > peakVal) {
      peakVal = padded[p];
      peakIdx = p;
    }
  }

  const grainLen = Math.max(32, Math.round((2 * t0) / shiftRatio));
  const halfGrain = grainLen >> 1;
  for (let k = 0; k < grainLen; k++) {
    const win = 0.5 * (1 - Math.cos((2 * Math.PI * k) / (grainLen - 1)));
    const srcOffset = (k - halfGrain) * shiftRatio;
    const srcPos = peakIdx + srcOffset;
    const i0 = Math.max(0, Math.min(padded.length - 2, Math.floor(srcPos)));
    const frac = srcPos - Math.floor(srcPos);
    const sample = padded[i0] * (1 - frac) + padded[i0 + 1] * frac;

    const dst = (((k - halfGrain + (frameSize >> 1)) % frameSize) + frameSize) % frameSize;
    cycle[dst] += sample * win;
  }

  return cycle;
}

/**
 * True Spectral Envelope (iteratively tracks actual harmonic peaks of the real voice).
 */
export function computeTrueEnvelope(seg48k, f0Hint = 130, fftN = 2048) {
  const re = new Float32Array(fftN);
  const im = new Float32Array(fftN);
  const n = Math.min(seg48k.length, fftN);
  for (let i = 0; i < n; i++) {
    const win = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    re[i] = seg48k[i] * win;
  }
  fftInPlace(re, im, false);

  const half = (fftN >> 1) + 1;
  const hzPerBin = SAMPLE_RATE / fftN;
  const rawMag = new Float32Array(half);
  for (let i = 0; i < half; i++) {
    rawMag[i] = Math.hypot(re[i], im[i]);
  }

  const winBins = Math.max(2, Math.min(18, Math.round((f0Hint * 0.65) / hzPerBin)));
  const peakEnv = new Float32Array(half);
  for (let i = 0; i < half; i++) {
    let mx = 0;
    const lo = Math.max(0, i - winBins);
    const hi = Math.min(half - 1, i + winBins);
    for (let b = lo; b <= hi; b++) {
      if (rawMag[b] > mx) mx = rawMag[b];
    }
    peakEnv[i] = mx;
  }

  const smoothBins = Math.max(2, Math.round(winBins * 0.75));
  const env = new Float32Array(half);
  for (let i = 0; i < half; i++) {
    let sum = 0;
    let wSum = 0;
    const lo = Math.max(0, i - smoothBins);
    const hi = Math.min(half - 1, i + smoothBins);
    for (let b = lo; b <= hi; b++) {
      const w = 1.0 - Math.abs(b - i) / (smoothBins + 1);
      sum += peakEnv[b] * w;
      wSum += w;
    }
    env[i] = sum / wSum;
  }

  const cRe = new Float32Array(fftN);
  const cIm = new Float32Array(fftN);
  for (let i = 0; i < half; i++) {
    const lm = Math.log(env[i] + 1e-6);
    cRe[i] = lm;
    if (i > 0 && i < half - 1) cRe[fftN - i] = lm;
  }
  fftInPlace(cRe, cIm, true);
  const halfN = fftN >> 1;
  for (let i = 1; i < halfN; i++) cRe[i] *= 2.0;
  for (let i = halfN + 1; i < fftN; i++) cRe[i] = 0.0;
  cIm.fill(0);
  fftInPlace(cRe, cIm, false);

  const phase = new Float32Array(half);
  for (let i = 0; i < half; i++) phase[i] = cIm[i];
  return { env, phase, hzPerBin };
}

/**
 * Circularly rotate `cycle` to maximize correlation with `prevCycle`.
 */
export function alignCycleToPrevious(cycle, prevCycle) {
  const N = cycle.length;
  if (!prevCycle) return cycle;
  let bestShift = 0;
  let bestDot = -Infinity;
  const stride = N > 512 ? 4 : 2;
  for (let shift = 0; shift < N; shift += stride) {
    let dot = 0;
    for (let n = 0; n < N; n += stride) {
      dot += prevCycle[n] * cycle[(n + shift) % N];
    }
    if (dot > bestDot) {
      bestDot = dot;
      bestShift = shift;
    }
  }
  let fineShift = bestShift;
  for (let s = bestShift - stride; s <= bestShift + stride; s++) {
    const sh = ((s % N) + N) % N;
    let dot = 0;
    for (let n = 0; n < N; n += 2) {
      dot += prevCycle[n] * cycle[(n + sh) % N];
    }
    if (dot > bestDot) {
      bestDot = dot;
      fineShift = sh;
    }
  }
  if (fineShift === 0) return cycle;
  const out = new Float32Array(N);
  for (let n = 0; n < N; n++) out[n] = cycle[(n + fineShift) % N];
  return out;
}

/**
 * Pre-emphasized LPC-14 (Levinson-Durbin) all-pole vocal-tract analyzer at 12 kHz.
 */
export function computeLpc12k(seg48k, order = 14) {
  const n12 = Math.floor(seg48k.length / 4);
  const x = new Float32Array(n12);
  for (let i = 0; i < n12; i++) {
    const b = i * 4;
    x[i] = 0.25 * (seg48k[b] + seg48k[b + 1] + seg48k[b + 2] + seg48k[b + 3]);
  }

  const pre = new Float32Array(n12);
  let prev = 0;
  for (let i = 0; i < n12; i++) {
    const p = x[i] - 0.94 * prev;
    prev = x[i];
    const win = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n12 - 1)));
    pre[i] = p * win;
  }

  const r = new Float64Array(order + 1);
  for (let lag = 0; lag <= order; lag++) {
    let sum = 0;
    for (let i = 0; i < n12 - lag; i++) sum += pre[i] * pre[i + lag];
    r[lag] = sum;
  }

  const a = new Float64Array(order + 1);
  a[0] = 1.0;
  if (r[0] < 1e-8) return { a, gain: 0 };

  r[0] *= 1.018;
  for (let lag = 1; lag <= order; lag++) {
    const bw = 95.0;
    const s = (Math.PI * bw * lag) / 12000.0;
    r[lag] *= Math.exp(-0.5 * s * s);
  }

  let err = r[0];
  const aPrev = new Float64Array(order + 1);
  for (let m = 1; m <= order; m++) {
    let acc = r[m];
    for (let k = 1; k < m; k++) acc += a[k] * r[m - k];
    const km = -acc / (err + 1e-12);
    const kClamped = Math.max(-0.92, Math.min(0.92, km));

    aPrev.set(a);
    a[m] = kClamped;
    for (let k = 1; k < m; k++) {
      a[k] = aPrev[k] + kClamped * aPrev[m - k];
    }
    err *= 1.0 - kClamped * kClamped;
    if (err < 1e-12) break;
  }

  return { a, gain: Math.sqrt(Math.max(1e-12, err)) };
}

/**
 * Evaluate complex all-pole vocal-tract transfer function H(e^{jw}) = 1 / A(e^{jw}) at freqHz (12 kHz basis).
 */
export function evalLpcResponse(a, freqHz) {
  const w = (2 * Math.PI * freqHz) / 12000.0;
  let re = 1.0;
  let im = 0.0;
  for (let k = 1; k < a.length; k++) {
    re += a[k] * Math.cos(w * k);
    im -= a[k] * Math.sin(w * k);
  }
  const denom = re * re + im * im + 1e-9;
  const hRe = re / denom;
  const hIm = -im / denom;
  return {
    mag: Math.hypot(hRe, hIm),
    phase: Math.atan2(hIm, hRe),
  };
}

export function estimateF1F2FromLpc(a) {
  let bestF1 = 500, bestM1 = -1;
  for (let f = 220; f <= 920; f += 25) {
    const m = evalLpcResponse(a, f).mag;
    if (m > bestM1) { bestM1 = m; bestF1 = f; }
  }
  let bestF2 = 1500, bestM2 = -1;
  for (let f = 950; f <= 2850; f += 40) {
    const m = evalLpcResponse(a, f).mag;
    if (m > bestM2) { bestM2 = m; bestF2 = f; }
  }
  return [bestF1, bestF2];
}

export function conditionCycle(buf, targetAmp) {
  const N = buf.length;
  let mean = 0;
  for (let i = 0; i < N; i++) mean += buf[i];
  mean /= N;
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < N; i++) {
    buf[i] -= mean;
    sumSq += buf[i] * buf[i];
    const a = Math.abs(buf[i]);
    if (a > peak) peak = a;
  }
  const rms = Math.sqrt(sumSq / N);
  if (peak < 1e-7 || rms < 1e-7) {
    buf.fill(0);
    return buf;
  }
  const scale = (targetAmp / (0.65 * rms + 0.35 * peak)) * 0.55;
  for (let i = 0; i < N; i++) buf[i] *= scale;
  buf[0] = 0;
  buf[1] *= 0.5;
  buf[N - 1] *= 0.25;
  return buf;
}
