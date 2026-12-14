/**
 * Unit tests for ARPAbet G2P (`phonemes.js`), Speech DSP (`speech-dsp.js`),
 * 256-D Neural Embeddings & Pitch-Synchronous Wavetable Extractor (`neural-wt.js`),
 * Audio Driver Tempo/MIDI Math (`audio-engine.js`), and 16-bit WAV Export (`wav-export.js`).
 */

import {
  assert,
  assertEqual,
  assertApprox,
  assertDeepEqual,
  describe,
  it,
} from './test-harness.js';
import {
  PHONEMES,
  textToPhonemes,
  parsePhonemeString,
  formatPhonemeString,
} from '../phonemes.js';
import { ALGORITHMS, generateSpeechWavetable } from '../speech-dsp.js';
import { SYNTH_ALGORITHMS } from '../dsp/algorithms.js';
import { SAMPLE_RATE } from '../dsp/constants.js';
import {
  designBandpassBiquad,
  formantAutocorrelation,
  levinsonDurbinReflections,
} from '../dsp/helpers.js';
import {
  computeEmbeddingPreview,
  compareEmbeddings,
  extractSpeechWavetable,
} from '../neural-wt.js';
import { norm } from '../math/linalg.js';
import { midiToHz, midiToName, computeLfoRateHz } from '../audio-engine.js';
import { encodeWav16BitMono, buildExportFilename } from '../wav-export.js';

describe('phonemes G2P & ARPAbet round-trip', () => {
  it('converts English phrases to ARPAbet and round-trips formatted phoneme strings', () => {
    const p = textToPhonemes('robot voice');
    assert(p.includes('R') && p.includes('_') && p.includes('V'), 'expected R, word gap _, and V');
    const str = formatPhonemeString(p);
    assertDeepEqual(parsePhonemeString(str), p);
  });
});

describe('speech-dsp synthetic wavetable generation', () => {
  it('generates normalized finite wavetables with exact Digitakt II geometry across algorithms', () => {
    const phonemes = textToPhonemes('digitakt');
    for (const algo of ALGORITHMS.map((a) => a.id)) {
      const wt = generateSpeechWavetable({
        phonemes,
        algorithm: algo,
        numFrames: 64,
        frameSize: 367,
        cyclesPerSlice: 1,
        formantShift: 0,
        brightness: 0.5,
        consonantGrit: 0.5,
        smoothing: 0.4,
      });
      assertEqual(wt.numFrames, 64);
      assertEqual(wt.frameSize, 367);
      assertEqual(wt.data.length, 64 * 367);
      assertEqual(wt.timeline.length, 64);
      assert(wt.spans.length > 0);
      let peak = 0;
      for (let i = 0; i < wt.data.length; i++) {
        assert(Number.isFinite(wt.data[i]), `non-finite sample in ${algo}`);
        peak = Math.max(peak, Math.abs(wt.data[i]));
      }
      assert(peak > 0.1 && peak <= 1.0001, `expected normalized peak in (0.1, 1.0], got ${peak}`);
    }
  });

  it('verifies spectral formant tracking, fricative contrast, formant shift, and boundary invariants across all 7 algorithms', () => {
    const N = 734; // C-2 @ 48 kHz (~65.4 Hz)
    const f0 = SAMPLE_RATE / N;
    const baseParams = { formantShift: 0, brightness: 0.5, consonantGrit: 0.5 };

    const harmonicSpectrum = (buf, maxH = 100) => {
      const mags = new Float64Array(maxH + 1);
      for (let h = 1; h <= maxH; h++) {
        let re = 0;
        let im = 0;
        const w = (2 * Math.PI * h) / buf.length;
        for (let n = 0; n < buf.length; n++) {
          re += buf[n] * Math.cos(w * n);
          im -= buf[n] * Math.sin(w * n);
        }
        mags[h] = Math.hypot(re, im);
      }
      return mags;
    };

    const peakInBandHz = (mags, loHz, hiHz) => {
      let bestH = 1;
      let bestMag = -1;
      for (let h = 1; h < mags.length; h++) {
        const hz = h * f0;
        if (hz < loHz || hz > hiHz) continue;
        if (mags[h] > bestMag) {
          bestMag = mags[h];
          bestH = h;
        }
      }
      return bestH * f0;
    };

    const spectralCentroidHz = (mags) => {
      let num = 0;
      let den = 0;
      for (let h = 1; h < mags.length; h++) {
        const p = mags[h] * mags[h];
        num += (h * f0) * p;
        den += p;
      }
      return den > 0 ? num / den : 0;
    };

    const meanAbs = (buf) => {
      let s = 0;
      for (let i = 0; i < buf.length; i++) s += buf[i];
      return Math.abs(s / buf.length);
    };

    for (const [id, synthFn] of Object.entries(SYNTH_ALGORITHMS)) {
      const aa = synthFn(PHONEMES.AA, 0, N, f0, baseParams);
      const iy = synthFn(PHONEMES.IY, 0, N, f0, baseParams);
      const uw = synthFn(PHONEMES.UW, 0, N, f0, baseParams);
      const ss = synthFn(PHONEMES.S,  0, N, f0, baseParams);

      // 1. Click-free cycle boundary & DC rejection
      for (const [label, buf] of [['AA', aa], ['IY', iy], ['UW', uw], ['S', ss]]) {
        assertEqual(buf[0], 0, `${id} ${label}: buf[0] must be 0`);
        assert(meanAbs(buf) < 0.02, `${id} ${label}: DC offset ${meanAbs(buf).toFixed(4)} too high`);
      }

      // 2. Vowel formant discrimination:
      //    /AA/ (F1=730) has higher F1 peak than /IY/ (F1=270);
      //    /IY/ (F2=2290) has higher F2 peak than /UW/ (F2=870).
      const specAA = harmonicSpectrum(aa);
      const specIY = harmonicSpectrum(iy);
      const specUW = harmonicSpectrum(uw);
      const specS  = harmonicSpectrum(ss);

      const f1AA = peakInBandHz(specAA, 180, 1000);
      const f1IY = peakInBandHz(specIY, 180, 1000);
      assert(f1AA > f1IY + 120, `${id}: expected F1(/AA/)=${f1AA.toFixed(0)}Hz > F1(/IY/)=${f1IY.toFixed(0)}Hz + 120Hz`);

      const f2IY = peakInBandHz(specIY, 750, 2800);
      const f2UW = peakInBandHz(specUW, 750, 2800);
      assert(f2IY > f2UW + 350, `${id}: expected F2(/IY/)=${f2IY.toFixed(0)}Hz > F2(/UW/)=${f2UW.toFixed(0)}Hz + 350Hz`);

      // 3. Fricative /S/ must be brighter (higher spectral centroid) than dark vowel /UW/
      const centS = spectralCentroidHz(specS);
      const centUW = spectralCentroidHz(specUW);
      assert(centS > centUW + 300, `${id}: expected centroid(/S/)=${centS.toFixed(0)}Hz > centroid(/UW/)=${centUW.toFixed(0)}Hz + 300Hz`);

      // 4. Formant shift monotonicity (+7 st raises centroid vs -7 st on /AA/)
      const aaDown = synthFn(PHONEMES.AA, 0, N, f0, { ...baseParams, formantShift: -7 });
      const aaUp   = synthFn(PHONEMES.AA, 0, N, f0, { ...baseParams, formantShift: +7 });
      const centDown = spectralCentroidHz(harmonicSpectrum(aaDown));
      const centUp   = spectralCentroidHz(harmonicSpectrum(aaUp));
      assert(centUp > centDown + 80, `${id}: expected +7st centroid (${centUp.toFixed(0)}Hz) > -7st (${centDown.toFixed(0)}Hz)`);
    }

    // 5. Kelly-Lochbaum reflection stability: all |k_m| < 1
    const r = formantAutocorrelation(PHONEMES.AA.f, PHONEMES.AA.b, 0.5, 10, 96, 6000);
    const refl = levinsonDurbinReflections(r, 10, 0.91);
    for (let i = 0; i < refl.length; i++) {
      assert(Math.abs(refl[i]) <= 0.9101, `KL reflection k[${i}]=${refl[i]} out of stable bounds`);
    }

    // 6. Biquad bandpass unity peak gain at center frequency fc
    const fc = 1200;
    const q = 8;
    const flt = designBandpassBiquad(fc, q, 1.0, SAMPLE_RATE);
    const w0 = (2 * Math.PI * fc) / SAMPLE_RATE;
    // Evaluate |H(e^{jw0})| = |b0 + b2*e^{-2jw0}| / |1 + a1*e^{-jw0} + a2*e^{-2jw0}|
    const numRe = flt.b0 + flt.b2 * Math.cos(2 * w0);
    const numIm = -flt.b2 * Math.sin(2 * w0);
    const denRe = 1 + flt.a1 * Math.cos(w0) + flt.a2 * Math.cos(2 * w0);
    const denIm = -flt.a1 * Math.sin(w0) - flt.a2 * Math.sin(2 * w0);
    const peakGain = Math.hypot(numRe, numIm) / Math.hypot(denRe, denIm);
    assertApprox(peakGain, 1.0, 1e-3, `biquad bandpass peak gain at fc should be 1.0, got ${peakGain.toFixed(4)}`);

    // 7. Waldorf PPG half-sample mirror symmetry: sin(2πh(n+0.5)/128) satisfies wave[127-n] === -wave[n]
    //    so a high harmonic (h=40) mirrored into 128 samples has zero splice leakage into adjacent bins
    const ppgHalf = new Float32Array(64);
    const hTest = 40;
    for (let n = 0; n < 64; n++) ppgHalf[n] = Math.sin((2 * Math.PI * hTest * (n + 0.5)) / 128);
    const ppgFull = new Float32Array(128);
    for (let n = 0; n < 64; n++) {
      ppgFull[n] = ppgHalf[n];
      ppgFull[127 - n] = -ppgHalf[n];
    }
    const ppgSpec = harmonicSpectrum(ppgFull, 60);
    assert(ppgSpec[hTest] > 60, `PPG h=${hTest} bin should retain full amplitude`);
    assert(ppgSpec[hTest - 1] < 1e-4 && ppgSpec[hTest + 1] < 1e-4, 'PPG mirror splice must not leak into adjacent harmonics');
  });
});

describe('neural-wt 256-D embedding synthesis & pitch-synchronous wavetable extractor', () => {
  it('applies prosody carrier regimes, tail SVD metallic ring, and sphere clamp (normLock)', () => {
    // Robotic monotone (prosodyScale = 0) scales prosody half (128..255) to zero
    const robot = computeEmbeddingPreview({
      voiceA: 'am_adam',
      embedConfig: {
        voiceWeights: [{ id: 'am_adam', weight: 1.0 }],
        prosodyScale: 0.0,
        metallicRing: 0.0,
        slurAmount: 1.0,
        mutateVec: { x: 0, y: 0, z: 0, mag: 0 },
        perturbScale: 1.5,
        normLock: false,
      },
    });
    assertEqual(robot.style.length, 256);
    assertApprox(norm(robot.style, 128, 128), 0, 1e-5, 'prosodyScale=0 must zero prosody dims 128..255');

    // Heavy OOD mutation grows norm when normLock=false, and clamps back to base norm when normLock=true
    const baseNorm = norm(robot.baseStyle);
    const oodCfg = {
      voiceWeights: [{ id: 'am_adam', weight: 1.0 }],
      semanticExtrude: { gender: 2.5, accent: -2.0, weight: 1.5, energy: 0, rhotic: 0 },
      mutateVec: { x: 1.2, y: 1.1, z: 0, mag: Math.hypot(1.2, 1.1) },
      perturbScale: 3.5,
      prosodyScale: 1.0,
      metallicRing: 8.8,
      slurAmount: 1.0,
      seed: 1337,
    };
    const freeOod = computeEmbeddingPreview({ voiceA: 'am_adam', embedConfig: { ...oodCfg, normLock: false } });
    const clampedOod = computeEmbeddingPreview({ voiceA: 'am_adam', embedConfig: { ...oodCfg, normLock: true } });
    assert(norm(freeOod.style) > baseNorm * 1.8, 'normLock=false allows super-metallic nullspace OOD norm growth');
    assertApprox(norm(clampedOod.style), baseNorm, 0.05, 'normLock=true clamps back to human sphere');

    // Pure metallic DSP regime (+8.8) rotates timbre half dramatically away from base human carrier
    const metalDsp = computeEmbeddingPreview({
      voiceA: 'am_adam',
      embedConfig: {
        voiceWeights: [{ id: 'am_adam', weight: 1.0 }],
        prosodyScale: 0.12,
        metallicRing: 8.8,
        slurAmount: 1.0,
        mutateVec: { x: 0, y: 0, z: 0, mag: 0 },
        perturbScale: 1.5,
        normLock: false,
      },
    });
    const metalCmp = compareEmbeddings(metalDsp.baseStyle, metalDsp.style);
    assert(metalCmp.timbreSigma > 3.0 && metalCmp.angleDeg > 45, 'expected strong nullspace metallic timbre displacement');

    const cmp = compareEmbeddings(freeOod.baseStyle, freeOod.style);
    assert(cmp.deltaSigma > 0.5 && cmp.angleDeg > 5);
  });

  it('extracts Digitakt II wavetables from raw harmonic speech-like PCM across extractor modes', () => {
    const sr = 24000;
    const len = Math.floor(sr * 0.35);
    const pcm = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const f0 = 130 + 20 * Math.sin(2 * Math.PI * 3 * t);
      pcm[i] = 0.6 * Math.sin(2 * Math.PI * f0 * t) + 0.25 * Math.sin(2 * Math.PI * 3 * f0 * t);
    }

    for (const mode of ['world', 'tdpsola', 'sinusoidal', 'sms', 'hnm', 'schroeder', 'natural', 'spectral']) {
      const wt = extractSpeechWavetable({
        pcm,
        sr,
        numFrames: 32,
        frameSize: 367,
        cyclesPerSlice: 1,
        mode,
      });
      assertEqual(wt.numFrames, 32);
      assertEqual(wt.frameSize, 367);
      assertEqual(wt.data.length, 32 * 367);
      for (let i = 0; i < wt.data.length; i++) {
        assert(Number.isFinite(wt.data[i]), `non-finite sample in extractor mode ${mode}`);
      }
    }
  });
});

describe('audio-engine math & wav-export 16-bit RIFF PCM encoding', () => {
  it('computes MIDI frequencies, note names, and tempo-synced LFO rates', () => {
    assertApprox(midiToHz(69), 440, 1e-4);
    assertApprox(midiToHz(57), 220, 1e-4);
    assertEqual(midiToName(36), 'C2');
    assertEqual(midiToName(48), 'C3');
    assertEqual(midiToName(61), 'C#4');

    // At 120 BPM: 1 beat = 0.5s -> '1/4' (1 beat) = 2.0 Hz; '1/2' (2 beats) = 1.0 Hz
    assertApprox(computeLfoRateHz({ sync: '1/4', freeHz: 9 }, 120), 2.0, 1e-5);
    assertApprox(computeLfoRateHz({ sync: '1/2', freeHz: 9 }, 120), 1.0, 1e-5);
    assertApprox(computeLfoRateHz({ sync: 'free', freeHz: 4.25 }, 120), 4.25, 1e-5);
  });

  it('encodes valid 48 kHz 16-bit Mono RIFF/WAVE headers and builds Digitakt II filenames', async () => {
    const fname = buildExportFilename({
      text: 'Robot Voice!',
      algorithm: 'neural_world',
      numFrames: 64,
      rootLabel: 'C2',
      cyclesPerSlice: 2,
    });
    assertEqual(fname, 'DT2_robot_voice_world_64f_2x_C2_48k.wav');

    const samples = new Float32Array([0.0, 1.0, -1.0, 0.5]);
    const blob = encodeWav16BitMono(samples, 48000);
    assertEqual(blob.size, 44 + samples.length * 2);

    const dv = new DataView(await blob.arrayBuffer());
    const ascii = (off, n) => String.fromCharCode(...new Uint8Array(dv.buffer, off, n));
    assertEqual(ascii(0, 4), 'RIFF');
    assertEqual(ascii(8, 4), 'WAVE');
    assertEqual(ascii(12, 4), 'fmt ');
    assertEqual(dv.getUint16(20, true), 1); // PCM
    assertEqual(dv.getUint16(22, true), 1); // Mono
    assertEqual(dv.getUint32(24, true), 48000);
    assertEqual(dv.getUint16(34, true), 16); // 16-bit
    assertEqual(ascii(36, 4), 'data');
    assertEqual(dv.getUint32(40, true), 8);
    assertEqual(dv.getInt16(44, true), 0);
    assertEqual(dv.getInt16(46, true), 32767);
    assertEqual(dv.getInt16(48, true), -32768);
  });
});
