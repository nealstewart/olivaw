/**
 * Pitch-synchronous Digitakt II wavetable extractor (WORLD, TD-PSOLA, Sinusoidal,
 * SMS, HNM, Schroeder, Natural True-Envelope, and LPC-14 modes).
 */

import { SAMPLE_RATE } from '../dsp/constants.js';
import { mulberry32 } from '../dsp/helpers.js';
import {
  resampleLinear,
  trimSilence,
  estimatePitchAndVoicing,
  computeAdaptiveCenters,
  analyzeSmsHnm,
  extractSinusoidalPeaks,
  computeWorldCheapTrick,
  extractTdPsolaCycle,
  computeTrueEnvelope,
  alignCycleToPrevious,
  computeLpc12k,
  evalLpcResponse,
  estimateF1F2FromLpc,
  conditionCycle,
} from './dsp-analysis.js';

/**
 * Convert raw Float32 mono audio (from Kokoro WASM or uploaded WAV/MP3)
 * into a Digitakt II-ready 48 kHz single-cycle wavetable.
 */
export function extractSpeechWavetable({
  pcm,
  sr = 24000,
  numFrames = 64,
  frameSize = 734,
  cyclesPerSlice = 1,    // 1, 2, or 4 cycles per Grid slice
  mode = 'world',        // 'world' | 'tdpsola' | 'sinusoidal' | 'schroeder' | 'natural' | 'spectral' | 'sms' | 'hnm'
  adaptiveFlux = false,  // true -> spectral-flux adaptive frame spacing
  consonantBoost = 0.5,  // 0..1
  smoothing = 0.35,      // 0..1
  formantShift = 0,      // -12..+12 semitones
  onProgress = null,
}) {
  const cMult = Math.max(1, Math.min(4, cyclesPerSlice | 0));
  const sliceSamples = frameSize * cMult;
  const pcm48 = resampleLinear(pcm, sr, SAMPLE_RATE);
  const trimmed = trimSilence(pcm48, SAMPLE_RATE);
  const trimmedDurationSec = trimmed.length / SAMPLE_RATE;

  const winLen = 1280; // ~26.7 ms at 48 kHz
  const wtF0 = SAMPLE_RATE / frameSize;
  const shiftRatio = Math.pow(2, formantShift / 12);

  // Pad signal so edge windows never go out of bounds
  const padded = new Float32Array(trimmed.length + winLen * 2);
  padded.set(trimmed, winLen);

  let centers;
  if (adaptiveFlux) {
    centers = computeAdaptiveCenters(trimmed, numFrames, winLen);
  } else {
    centers = new Float32Array(numFrames);
    const spanLen = Math.max(1, trimmed.length - 1);
    for (let i = 0; i < numFrames; i++) {
      centers[i] = winLen + (i / Math.max(1, numFrames - 1)) * spanLen;
    }
  }

  const lpcModels = new Array(numFrames);
  const trueEnvs = new Array(numFrames);
  const worldFrames = new Array(numFrames);
  const sinPeaks = new Array(numFrames);
  const smsFrames = new Array(numFrames);
  const f0s = new Float32Array(numFrames);
  const voicings = new Float32Array(numFrames);
  const rmss = new Float32Array(numFrames);
  const f1f2s = new Array(numFrames);

  let maxRms = 1e-8;
  for (let i = 0; i < numFrames; i++) {
    const ci = Math.round(centers[i]);
    const seg = padded.subarray(ci - (winLen >> 1), ci + (winLen >> 1));
    let sumSq = 0;
    for (let j = 0; j < seg.length; j++) sumSq += seg[j] * seg[j];
    const rms = Math.sqrt(sumSq / seg.length + 1e-12);
    rmss[i] = rms;
    if (rms > maxRms) maxRms = rms;

    const { f0, voicing } = estimatePitchAndVoicing(seg.subarray(0, 1024), SAMPLE_RATE);
    f0s[i] = f0;
    voicings[i] = voicing;
    const lpc = computeLpc12k(seg, 14);
    lpcModels[i] = lpc;
    f1f2s[i] = estimateF1F2FromLpc(lpc.a);
    if (mode === 'natural') {
      trueEnvs[i] = computeTrueEnvelope(seg, f0, 2048);
    } else if (mode === 'world' || mode === 'schroeder') {
      worldFrames[i] = computeWorldCheapTrick(padded, ci, f0, voicing, 2048);
    } else if (mode === 'sinusoidal') {
      sinPeaks[i] = extractSinusoidalPeaks(seg, 2048);
    } else if (mode === 'sms' || mode === 'hnm') {
      smsFrames[i] = analyzeSmsHnm(seg, voicing, 2048);
    }
  }

  const data = new Float32Array(numFrames * sliceSamples);
  const maxFreqHz = (mode === 'spectral') ? 5600 : Math.min(9800, sr * 0.44);
  const maxH = Math.min(180, Math.floor(maxFreqHz / wtF0));
  const rng = mulberry32(2026);
  const smoothR = Math.round(Math.max(0, Math.min(1, smoothing)) * 2);
  let prevCycle = null;

  for (let i = 0; i < numFrames; i++) {
    const relRms = rmss[i] / maxRms;
    // Hard gate silent frames so background noise never gets boosted into metallic ringing
    if (relRms < 0.045) {
      prevCycle = null;
      continue;
    }

    const voicing = voicings[i];
    const normRms = (relRms - 0.045) / (1.0 - 0.045);
    let amp = Math.pow(Math.max(0, Math.min(1, normRms)), 0.62);
    if (voicing < 0.45) {
      amp = Math.min(1, amp * (0.85 + 0.75 * consonantBoost));
    }

    for (let cycIdx = 0; cycIdx < cMult; cycIdx++) {
      let cycle = new Float32Array(frameSize);

      if (mode === 'tdpsola') {
        const offsetC = Math.round(centers[i]) + (cycIdx - (cMult - 1) * 0.5) * Math.round(frameSize * 0.35);
        const safeC = Math.max(winLen >> 1, Math.min(padded.length - (winLen >> 1), offsetC));
        cycle = extractTdPsolaCycle(padded, safeC, f0s[i], voicing, frameSize, shiftRatio);
      } else if (mode === 'world' || mode === 'schroeder') {
        const wf = worldFrames[i];
        const hzPerBin = wf.hzPerBin;
        for (let h = 1; h <= maxH; h++) {
          const freq = h * wtF0;
          const lookupHz = freq / shiftRatio;
          const binF = lookupHz / hzPerBin;
          const b0 = Math.floor(binF);
          if (b0 >= wf.phase.length - 1) break;
          const frac = binF - b0;

          let mag = 0;
          let wSum = 0;
          for (let d = -smoothR; d <= smoothR; d++) {
            const j = Math.max(0, Math.min(numFrames - 1, i + d));
            const w = d === 0 ? 1.0 : Math.exp(-(d * d) / Math.max(0.5, smoothing * 2.4));
            const e = worldFrames[j].env;
            mag += (e[b0] * (1 - frac) + e[b0 + 1] * frac) * w;
            wSum += w;
          }
          mag /= wSum;
          if (mag < 1e-6) continue;

          let bandIdx = 5;
          for (let b = 0; b < 6; b++) {
            if (freq < wf.bandEdges[b + 1]) { bandIdx = b; break; }
          }
          const ap = wf.bandAp[bandIdx];
          if (ap > 0.55 && freq > 1800) {
            mag *= 0.85 + 1.1 * consonantBoost * ap;
          }

          let phase;
          if (mode === 'schroeder') {
            const schroederPh = (Math.PI * h * (h - 1)) / Math.max(1, maxH);
            phase = ap > 0.65 && freq > 2200 ? (rng() * 2 - 1) * Math.PI : schroederPh;
          } else {
            const minPh = wf.phase[b0] * (1 - frac) + wf.phase[b0 + 1] * frac;
            const randPh = (rng() * 2 - 1) * Math.PI;
            phase = minPh + ap * randPh;
          }

          const w = (2 * Math.PI * h) / frameSize;
          const cw = Math.cos(w);
          const sw = Math.sin(w);
          let c = mag * Math.cos(phase);
          let s = mag * Math.sin(phase);
          for (let n = 0; n < frameSize; n++) {
            cycle[n] += c;
            const cNext = c * cw - s * sw;
            s = s * cw + c * sw;
            c = cNext;
          }
        }
      } else if (mode === 'sinusoidal') {
        const harmMag = new Float32Array(maxH + 1);
        const harmPh = new Float32Array(maxH + 1);
        const peaks = sinPeaks[i];
        for (let p = 0; p < peaks.length; p++) {
          const pk = peaks[p];
          const targetFreq = pk.freq * shiftRatio;
          const h = Math.round(targetFreq / wtF0);
          if (h >= 1 && h <= maxH && pk.mag > harmMag[h]) {
            harmMag[h] = pk.mag;
            harmPh[h] = pk.phase;
          }
        }
        for (let h = 1; h <= maxH; h++) {
          let mag = harmMag[h];
          if (mag < 1e-6) continue;
          const freq = h * wtF0;
          let phase = harmPh[h];
          if (voicing < 0.45 && freq > 2000) {
            mag *= 0.9 + 1.2 * consonantBoost;
            phase = (rng() * 2 - 1) * Math.PI;
          }
          const w = (2 * Math.PI * h) / frameSize;
          const cw = Math.cos(w);
          const sw = Math.sin(w);
          let c = mag * Math.cos(phase);
          let s = mag * Math.sin(phase);
          for (let n = 0; n < frameSize; n++) {
            cycle[n] += c;
            const cNext = c * cw - s * sw;
            s = s * cw + c * sw;
            c = cNext;
          }
        }
      } else if (mode === 'sms') {
        const sf = smsFrames[i];
        const harmMag = new Float32Array(maxH + 1);
        const harmPh = new Float32Array(maxH + 1);
        for (let p = 0; p < sf.peaks.length; p++) {
          const pk = sf.peaks[p];
          const h = Math.round((pk.freq * shiftRatio) / wtF0);
          if (h >= 1 && h <= maxH && pk.mag > harmMag[h]) {
            harmMag[h] = pk.mag;
            harmPh[h] = pk.phase;
          }
        }
        const resScale = 0.55 + 1.15 * consonantBoost;
        for (let h = 1; h <= maxH; h++) {
          const freq = h * wtF0;
          const lookupBin = Math.floor((freq / shiftRatio) / sf.hzPerBin);
          const resMag = lookupBin < sf.smoothRes.length ? sf.smoothRes[lookupBin] * resScale : 0;
          const sinMag = harmMag[h];
          const w = (2 * Math.PI * h) / frameSize;

          if (sinMag > 1e-6) {
            const ph = harmPh[h];
            for (let n = 0; n < frameSize; n++) {
              cycle[n] += sinMag * Math.cos(w * n + ph);
            }
          }
          if (resMag > 1e-5) {
            const rPh = (rng() * 2 - 1) * Math.PI;
            for (let n = 0; n < frameSize; n++) {
              cycle[n] += resMag * Math.cos(w * n + rPh);
            }
          }
        }
      } else if (mode === 'hnm') {
        const sf = smsFrames[i];
        const fm = sf.fmHz * shiftRatio;
        const harmMag = new Float32Array(maxH + 1);
        for (let p = 0; p < sf.peaks.length; p++) {
          const pk = sf.peaks[p];
          const h = Math.round((pk.freq * shiftRatio) / wtF0);
          if (h >= 1 && h <= maxH && pk.mag > harmMag[h]) {
            harmMag[h] = pk.mag;
          }
        }
        for (let h = 1; h <= maxH; h++) {
          const freq = h * wtF0;
          const w = (2 * Math.PI * h) / frameSize;
          if (freq <= fm) {
            const mag = harmMag[h];
            if (mag < 1e-6) continue;
            for (let n = 0; n < frameSize; n++) {
              cycle[n] += mag * Math.sin(w * n);
            }
          } else {
            const lookupBin = Math.floor((freq / shiftRatio) / sf.hzPerBin);
            if (lookupBin >= sf.mags.length) break;
            const nMag = sf.mags[lookupBin] * (0.7 + 0.9 * consonantBoost);
            if (nMag < 1e-5) continue;
            const rPh = (rng() * 2 - 1) * Math.PI;
            for (let n = 0; n < frameSize; n++) {
              cycle[n] += nMag * Math.cos(w * n + rPh);
            }
          }
        }
      } else if (mode === 'natural') {
        const hzPerBin = trueEnvs[i].hzPerBin;
        const phArr = trueEnvs[i].phase;
        for (let h = 1; h <= maxH; h++) {
          const freq = h * wtF0;
          const lookupHz = freq / shiftRatio;
          const binF = lookupHz / hzPerBin;
          const b0 = Math.floor(binF);
          if (b0 >= phArr.length - 1) break;
          const frac = binF - b0;

          let mag = 0;
          let wSum = 0;
          for (let d = -smoothR; d <= smoothR; d++) {
            const j = Math.max(0, Math.min(numFrames - 1, i + d));
            const w = d === 0 ? 1.0 : Math.exp(-(d * d) / Math.max(0.5, smoothing * 2.4));
            const e = trueEnvs[j].env;
            mag += (e[b0] * (1 - frac) + e[b0 + 1] * frac) * w;
            wSum += w;
          }
          mag /= wSum;
          if (mag < 1e-6) continue;

          const isUnvoicedHi = voicing < 0.48 && freq > 2000;
          const isBreathyHi = voicing >= 0.48 && freq > 3400;
          let phase = phArr[b0] * (1 - frac) + phArr[b0 + 1] * frac;
          if (isUnvoicedHi) {
            mag *= 0.85 + 1.15 * consonantBoost;
            phase = rng() * Math.PI * 2;
          } else if (isBreathyHi) {
            phase += (rng() - 0.5) * 0.9;
          }

          const w = (2 * Math.PI * h) / frameSize;
          const cw = Math.cos(w);
          const sw = Math.sin(w);
          let c = mag * Math.cos(phase);
          let s = mag * Math.sin(phase);
          for (let n = 0; n < frameSize; n++) {
            cycle[n] += c;
            const cNext = c * cw - s * sw;
            s = s * cw + c * sw;
            c = cNext;
          }
        }
      } else {
        // LPC-14 All-Pole Vocal-Tract Resynthesis
        for (let h = 1; h <= maxH; h++) {
          const freq = h * wtF0;
          const lookupHz = freq / shiftRatio;
          if (lookupHz >= 5800) break;

          let mag = 0;
          let wSum = 0;
          let phase = 0;
          for (let d = -smoothR; d <= smoothR; d++) {
            const j = Math.max(0, Math.min(numFrames - 1, i + d));
            const w = d === 0 ? 1.0 : Math.exp(-(d * d) / Math.max(0.5, smoothing * 2.5));
            const resp = evalLpcResponse(lpcModels[j].a, lookupHz);
            mag += resp.mag * w;
            if (d === 0) phase = resp.phase;
            wSum += w;
          }
          mag /= wSum;
          mag *= 1.0 / Math.pow(1.0 + freq / 1100.0, 0.45);

          const isUnvoicedHi = voicing < 0.48 && freq > 1800;
          if (isUnvoicedHi) {
            mag *= 0.9 + 1.3 * consonantBoost;
            phase = rng() * Math.PI * 2;
          }

          const w = (2 * Math.PI * h) / frameSize;
          const cw = Math.cos(w);
          const sw = Math.sin(w);
          let c = mag * Math.cos(phase);
          let s = mag * Math.sin(phase);
          for (let n = 0; n < frameSize; n++) {
            cycle[n] += c;
            const cNext = c * cw - s * sw;
            s = s * cw + c * sw;
            c = cNext;
          }
        }
      }

      // Align phase to previous cycle/frame for seamless Digitakt II scanning
      if (prevCycle && voicing >= 0.45 && mode !== 'schroeder') {
        cycle = alignCycleToPrevious(cycle, prevCycle);
      } else {
        let bestZero = 0;
        for (let n = 1; n < frameSize; n++) {
          if (cycle[n - 1] <= 0 && cycle[n] > 0) {
            bestZero = n;
            break;
          }
        }
        if (bestZero > 0) {
          const rot = new Float32Array(frameSize);
          for (let n = 0; n < frameSize; n++) rot[n] = cycle[(n + bestZero) % frameSize];
          cycle = rot;
        }
      }

      conditionCycle(cycle, amp);
      prevCycle = voicing >= 0.45 ? cycle : null;
      data.set(cycle, i * sliceSamples + cycIdx * frameSize);
    }
    if (onProgress && (i % 4 === 0 || i === numFrames - 1)) {
      onProgress((i + 1) / numFrames);
    }
  }

  // Global peak normalization to -0.5 dBFS
  let globalPeak = 0;
  for (let i = 0; i < data.length; i++) {
    const a = Math.abs(data[i]);
    if (a > globalPeak) globalPeak = a;
  }
  if (globalPeak > 1e-6) {
    const g = 0.944 / globalPeak;
    for (let i = 0; i < data.length; i++) data[i] *= g;
  }

  // Build timeline & spans metadata for WavetableMapView
  const timeline = [];
  const spans = [];
  let curCat = null;
  let spanStart = 0;

  for (let i = 0; i < numFrames; i++) {
    const r = Math.pow(Math.max(0.02, Math.min(1, rmss[i] / maxRms)), 0.62);
    const v = voicings[i];
    const [f1, f2] = f1f2s[i];
    let cat, sym;
    if (r < 0.14) {
      cat = 'pause'; sym = '_';
    } else if (v >= 0.45) {
      cat = 'vowel'; sym = 'V';
    } else {
      cat = 'fricative'; sym = 'C';
    }
    timeline.push({ sym, cat, f: [f1, f2, 2500, 3500] });

    if (cat !== curCat) {
      if (curCat !== null) {
        spans.push({
          sym: curCat === 'pause' ? '_' : (curCat === 'vowel' ? 'VOX' : 'CONS'),
          cat: curCat,
          startFrame: spanStart,
          endFrame: i,
          startFrac: spanStart / numFrames,
          endFrac: i / numFrames,
        });
      }
      curCat = cat;
      spanStart = i;
    }
  }
  if (curCat !== null) {
    spans.push({
      sym: curCat === 'pause' ? '_' : (curCat === 'vowel' ? 'VOX' : 'CONS'),
      cat: curCat,
      startFrame: spanStart,
      endFrame: numFrames,
      startFrac: spanStart / numFrames,
      endFrac: 1.0,
    });
  }

  return {
    data,
    numFrames,
    frameSize: sliceSamples,
    baseFrameSize: frameSize,
    cyclesPerSlice: cMult,
    sampleRate: SAMPLE_RATE,
    rootHz: wtF0,
    durationSec: trimmedDurationSec,
    spans,
    timeline,
  };
}
