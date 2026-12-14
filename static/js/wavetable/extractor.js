/**
 * Pitch-synchronous Digitakt II wavetable extractor for any mono PCM audio source
 * (Neural TTS or uploaded WAV/MP3 files).
 *
 * Modes: WORLD, TD-PSOLA, Sinusoidal Peaks, SMS, HNM, Schroeder Phase,
 * Natural True-Envelope, and LPC-14 Formant.
 */

import { SAMPLE_RATE, TWO_PI } from '../dsp/constants.js';
import {
  mulberry32,
  addHarmonic,
  addCosineHarmonic,
  rotateToRisingZero,
  normalizeWavetablePeak,
} from '../dsp/helpers.js';
import { vec } from '../math/linalg.js';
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

const EXTRACTOR_CFG = Object.freeze({
  winLen: 1280,             // ~26.7 ms analysis window at 48 kHz
  fftSize: 2048,
  lpcOrder: 14,
  rngSeed: 2026,
  maxHarmonics: 180,
  lpcMaxFreqHz: 5600,
  lpcLookupCapHz: 5800,
  audioMaxFreqHz: 9800,
  nyquistRatio: 0.44,
  silenceGateRms: 0.045,
  ampCurveExp: 0.62,
  voicedThreshold: 0.45,
  targetPeakDb: 0.944,      // -0.5 dBFS
});

// ----------------------------------------------------------------------------
// Shared extractor helpers
// ----------------------------------------------------------------------------

function snapPeaksToHarmonics(peaks, maxH, wtF0, shiftRatio) {
  const harmMag = new Float32Array(maxH + 1);
  const harmPh = new Float32Array(maxH + 1);
  for (let p = 0; p < peaks.length; p++) {
    const pk = peaks[p];
    const h = Math.round((pk.freq * shiftRatio) / wtF0);
    if (h >= 1 && h <= maxH && pk.mag > harmMag[h]) {
      harmMag[h] = pk.mag;
      harmPh[h] = pk.phase;
    }
  }
  return { harmMag, harmPh };
}

function sampleSmoothedEnv(frames, i, b0, frac, smoothR, smoothing) {
  const numFrames = frames.length;
  const denom = Math.max(0.5, smoothing * 2.4);
  let mag = 0;
  let wSum = 0;
  for (let d = -smoothR; d <= smoothR; d++) {
    const j = Math.max(0, Math.min(numFrames - 1, i + d));
    const w = d === 0 ? 1.0 : Math.exp(-(d * d) / denom);
    const e = frames[j].env;
    mag += (e[b0] * (1 - frac) + e[b0 + 1] * frac) * w;
    wSum += w;
  }
  return mag / wSum;
}

// ----------------------------------------------------------------------------
// Per-mode single-cycle extraction functions
// ----------------------------------------------------------------------------

function extractTdPsolaFrame(ctx, i, cycIdx) {
  const { padded, centers, f0s, voicings, frameSize, cMult, winLen, shiftRatio } = ctx;
  const offsetC = Math.round(centers[i]) + (cycIdx - (cMult - 1) * 0.5) * Math.round(frameSize * 0.35);
  const safeC = Math.max(winLen >> 1, Math.min(padded.length - (winLen >> 1), offsetC));
  return extractTdPsolaCycle(padded, safeC, f0s[i], voicings[i], frameSize, shiftRatio);
}

function extractWorldOrSchroederFrame(ctx, i, isSchroeder) {
  const { worldFrames, frameSize, maxH, wtF0, shiftRatio, smoothR, smoothing, consonantBoost, rng } = ctx;
  const cycle = new Float32Array(frameSize);
  const wf = worldFrames[i];

  for (let h = 1; h <= maxH; h++) {
    const freq = h * wtF0;
    const binF = (freq / shiftRatio) / wf.hzPerBin;
    const b0 = Math.floor(binF);
    if (b0 >= wf.phase.length - 1) break;
    const frac = binF - b0;

    let mag = sampleSmoothedEnv(worldFrames, i, b0, frac, smoothR, smoothing);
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
    if (isSchroeder) {
      const schroederPh = (Math.PI * h * (h - 1)) / Math.max(1, maxH);
      phase = ap > 0.65 && freq > 2200 ? (rng() * 2 - 1) * Math.PI : schroederPh;
    } else {
      const minPh = wf.phase[b0] * (1 - frac) + wf.phase[b0 + 1] * frac;
      phase = minPh + ap * (rng() * 2 - 1) * Math.PI;
    }
    addCosineHarmonic(cycle, h, mag, phase);
  }
  return cycle;
}

const extractWorldFrame = (ctx, i) => extractWorldOrSchroederFrame(ctx, i, false);
const extractSchroederFrame = (ctx, i) => extractWorldOrSchroederFrame(ctx, i, true);

function extractSinusoidalFrame(ctx, i) {
  const { sinPeaks, voicings, frameSize, maxH, wtF0, shiftRatio, consonantBoost, rng } = ctx;
  const cycle = new Float32Array(frameSize);
  const { harmMag, harmPh } = snapPeaksToHarmonics(sinPeaks[i], maxH, wtF0, shiftRatio);
  const voicing = voicings[i];

  for (let h = 1; h <= maxH; h++) {
    let mag = harmMag[h];
    if (mag < 1e-6) continue;
    let phase = harmPh[h];
    if (voicing < 0.45 && h * wtF0 > 2000) {
      mag *= 0.9 + 1.2 * consonantBoost;
      phase = (rng() * 2 - 1) * Math.PI;
    }
    addCosineHarmonic(cycle, h, mag, phase);
  }
  return cycle;
}

function extractSmsFrame(ctx, i) {
  const { smsFrames, frameSize, maxH, wtF0, shiftRatio, consonantBoost, rng } = ctx;
  const cycle = new Float32Array(frameSize);
  const sf = smsFrames[i];
  const { harmMag, harmPh } = snapPeaksToHarmonics(sf.peaks, maxH, wtF0, shiftRatio);
  const resScale = 0.55 + 1.15 * consonantBoost;

  for (let h = 1; h <= maxH; h++) {
    const lookupBin = Math.floor(((h * wtF0) / shiftRatio) / sf.hzPerBin);
    const resMag = lookupBin < sf.smoothRes.length ? sf.smoothRes[lookupBin] * resScale : 0;
    if (harmMag[h] > 1e-6) addCosineHarmonic(cycle, h, harmMag[h], harmPh[h]);
    if (resMag > 1e-5) addCosineHarmonic(cycle, h, resMag, (rng() * 2 - 1) * Math.PI);
  }
  return cycle;
}

function extractHnmFrame(ctx, i) {
  const { smsFrames, frameSize, maxH, wtF0, shiftRatio, consonantBoost, rng } = ctx;
  const cycle = new Float32Array(frameSize);
  const sf = smsFrames[i];
  const fm = sf.fmHz * shiftRatio;
  const { harmMag } = snapPeaksToHarmonics(sf.peaks, maxH, wtF0, shiftRatio);

  for (let h = 1; h <= maxH; h++) {
    const freq = h * wtF0;
    if (freq <= fm) {
      if (harmMag[h] >= 1e-6) addHarmonic(cycle, h, harmMag[h]);
    } else {
      const lookupBin = Math.floor((freq / shiftRatio) / sf.hzPerBin);
      if (lookupBin >= sf.mags.length) break;
      const nMag = sf.mags[lookupBin] * (0.7 + 0.9 * consonantBoost);
      if (nMag >= 1e-5) addCosineHarmonic(cycle, h, nMag, (rng() * 2 - 1) * Math.PI);
    }
  }
  return cycle;
}

function extractNaturalFrame(ctx, i) {
  const { trueEnvs, voicings, frameSize, maxH, wtF0, shiftRatio, smoothR, smoothing, consonantBoost, rng } = ctx;
  const cycle = new Float32Array(frameSize);
  const te = trueEnvs[i];
  const voicing = voicings[i];

  for (let h = 1; h <= maxH; h++) {
    const freq = h * wtF0;
    const binF = (freq / shiftRatio) / te.hzPerBin;
    const b0 = Math.floor(binF);
    if (b0 >= te.phase.length - 1) break;
    const frac = binF - b0;

    let mag = sampleSmoothedEnv(trueEnvs, i, b0, frac, smoothR, smoothing);
    if (mag < 1e-6) continue;

    let phase = te.phase[b0] * (1 - frac) + te.phase[b0 + 1] * frac;
    if (voicing < 0.48 && freq > 2000) {
      mag *= 0.85 + 1.15 * consonantBoost;
      phase = rng() * TWO_PI;
    } else if (voicing >= 0.48 && freq > 3400) {
      phase += (rng() - 0.5) * 0.9;
    }
    addCosineHarmonic(cycle, h, mag, phase);
  }
  return cycle;
}

function extractLpcFrame(ctx, i) {
  const { lpcModels, voicings, numFrames, frameSize, maxH, wtF0, shiftRatio, smoothR, smoothing, consonantBoost, rng } = ctx;
  const cycle = new Float32Array(frameSize);
  const voicing = voicings[i];
  const denom = Math.max(0.5, smoothing * 2.5);

  for (let h = 1; h <= maxH; h++) {
    const freq = h * wtF0;
    const lookupHz = freq / shiftRatio;
    if (lookupHz >= EXTRACTOR_CFG.lpcLookupCapHz) break;

    let mag = 0;
    let wSum = 0;
    let phase = 0;
    for (let d = -smoothR; d <= smoothR; d++) {
      const j = Math.max(0, Math.min(numFrames - 1, i + d));
      const w = d === 0 ? 1.0 : Math.exp(-(d * d) / denom);
      const resp = evalLpcResponse(lpcModels[j].a, lookupHz);
      mag += resp.mag * w;
      if (d === 0) phase = resp.phase;
      wSum += w;
    }
    mag = (mag / wSum) / Math.pow(1.0 + freq / 1100.0, 0.45);

    if (voicing < 0.48 && freq > 1800) {
      mag *= 0.9 + 1.3 * consonantBoost;
      phase = rng() * TWO_PI;
    }
    addCosineHarmonic(cycle, h, mag, phase);
  }
  return cycle;
}

export const WAVETABLE_EXTRACTORS = Object.freeze({
  tdpsola: extractTdPsolaFrame,
  world: extractWorldFrame,
  schroeder: extractSchroederFrame,
  sinusoidal: extractSinusoidalFrame,
  sms: extractSmsFrame,
  hnm: extractHnmFrame,
  natural: extractNaturalFrame,
  spectral: extractLpcFrame,
});

// ----------------------------------------------------------------------------
// Timeline & span metadata builder for WavetableMapView
// ----------------------------------------------------------------------------

function buildSampleTimeline(numFrames, rmss, maxRms, voicings, f1f2s) {
  const timeline = [];
  const spans = [];
  let curCat = null;
  let spanStart = 0;

  for (let i = 0; i < numFrames; i++) {
    const r = Math.pow(Math.max(0.02, Math.min(1, rmss[i] / maxRms)), EXTRACTOR_CFG.ampCurveExp);
    const [f1, f2] = f1f2s[i];
    const cat = r < 0.14 ? 'pause' : (voicings[i] >= EXTRACTOR_CFG.voicedThreshold ? 'vowel' : 'fricative');
    const sym = cat === 'pause' ? '_' : (cat === 'vowel' ? 'V' : 'C');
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
  return { timeline, spans };
}

// ----------------------------------------------------------------------------
// Main entry point
// ----------------------------------------------------------------------------

/**
 * Convert raw Float32 mono audio (from Neural TTS or uploaded WAV/MP3)
 * into a Digitakt II-ready 48 kHz single-cycle wavetable.
 */
export function extractSpeechWavetable({
  pcm,
  sr = 24000,
  numFrames = 64,
  frameSize = 734,
  cyclesPerSlice = 1,
  mode = 'world',
  adaptiveFlux = false,
  consonantBoost = 0.5,
  smoothing = 0.35,
  formantShift = 0,
  onProgress = null,
}) {
  const C = EXTRACTOR_CFG;
  const cMult = Math.max(1, Math.min(4, cyclesPerSlice | 0));
  const sliceSamples = frameSize * cMult;
  const pcm48 = resampleLinear(pcm, sr, SAMPLE_RATE);
  const trimmed = trimSilence(pcm48, SAMPLE_RATE);
  const trimmedDurationSec = trimmed.length / SAMPLE_RATE;

  const wtF0 = SAMPLE_RATE / frameSize;
  const shiftRatio = Math.pow(2, formantShift / 12);

  // Pad signal so edge windows never go out of bounds
  const padded = new Float32Array(trimmed.length + C.winLen * 2);
  padded.set(trimmed, C.winLen);

  let centers;
  if (adaptiveFlux) {
    centers = computeAdaptiveCenters(trimmed, numFrames, C.winLen);
  } else {
    centers = new Float32Array(numFrames);
    const spanLen = Math.max(1, trimmed.length - 1);
    for (let i = 0; i < numFrames; i++) {
      centers[i] = C.winLen + (i / Math.max(1, numFrames - 1)) * spanLen;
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
    const seg = padded.subarray(ci - (C.winLen >> 1), ci + (C.winLen >> 1));
    const rms = vec(seg).rms();
    rmss[i] = rms;
    if (rms > maxRms) maxRms = rms;

    const { f0, voicing } = estimatePitchAndVoicing(seg.subarray(0, 1024), SAMPLE_RATE);
    f0s[i] = f0;
    voicings[i] = voicing;
    const lpc = computeLpc12k(seg, C.lpcOrder);
    lpcModels[i] = lpc;
    f1f2s[i] = estimateF1F2FromLpc(lpc.a);

    if (mode === 'natural') {
      trueEnvs[i] = computeTrueEnvelope(seg, f0, C.fftSize);
    } else if (mode === 'world' || mode === 'schroeder') {
      worldFrames[i] = computeWorldCheapTrick(padded, ci, f0, voicing, C.fftSize);
    } else if (mode === 'sinusoidal') {
      sinPeaks[i] = extractSinusoidalPeaks(seg, C.fftSize);
    } else if (mode === 'sms' || mode === 'hnm') {
      smsFrames[i] = analyzeSmsHnm(seg, voicing, C.fftSize);
    }
  }

  const maxFreqHz = mode === 'spectral' ? C.lpcMaxFreqHz : Math.min(C.audioMaxFreqHz, sr * C.nyquistRatio);
  const ctx = {
    padded,
    centers,
    f0s,
    voicings,
    lpcModels,
    trueEnvs,
    worldFrames,
    sinPeaks,
    smsFrames,
    numFrames,
    frameSize,
    cMult,
    winLen: C.winLen,
    wtF0,
    shiftRatio,
    maxH: Math.min(C.maxHarmonics, Math.floor(maxFreqHz / wtF0)),
    smoothR: Math.round(Math.max(0, Math.min(1, smoothing)) * 2),
    smoothing,
    consonantBoost,
    rng: mulberry32(C.rngSeed),
  };

  const extractFn = WAVETABLE_EXTRACTORS[mode] || extractLpcFrame;
  const data = new Float32Array(numFrames * sliceSamples);
  let prevCycle = null;

  for (let i = 0; i < numFrames; i++) {
    const relRms = rmss[i] / maxRms;
    // Hard gate silent frames so background noise never gets boosted into metallic ringing
    if (relRms < C.silenceGateRms) {
      prevCycle = null;
      continue;
    }

    const voicing = voicings[i];
    const normRms = (relRms - C.silenceGateRms) / (1.0 - C.silenceGateRms);
    let amp = Math.pow(Math.max(0, Math.min(1, normRms)), C.ampCurveExp);
    if (voicing < C.voicedThreshold) {
      amp = Math.min(1, amp * (0.85 + 0.75 * consonantBoost));
    }

    for (let cycIdx = 0; cycIdx < cMult; cycIdx++) {
      let cycle = extractFn(ctx, i, cycIdx);

      // Align phase to previous cycle/frame for seamless Digitakt II scanning
      if (prevCycle && voicing >= C.voicedThreshold && mode !== 'schroeder') {
        cycle = alignCycleToPrevious(cycle, prevCycle);
      } else {
        cycle = rotateToRisingZero(cycle);
      }

      conditionCycle(cycle, amp);
      prevCycle = voicing >= C.voicedThreshold ? cycle : null;
      data.set(cycle, i * sliceSamples + cycIdx * frameSize);
    }

    if (onProgress && (i % 4 === 0 || i === numFrames - 1)) {
      onProgress((i + 1) / numFrames);
    }
  }

  normalizeWavetablePeak(data, C.targetPeakDb);
  const { timeline, spans } = buildSampleTimeline(numFrames, rmss, maxRms, voicings, f1f2s);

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
