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
  textToPhonemes,
  parsePhonemeString,
  formatPhonemeString,
} from '../phonemes.js';
import { ALGORITHMS, generateSpeechWavetable } from '../speech-dsp.js';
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
    for (const algo of [ALGORITHMS[0].id, ALGORITHMS[1].id, ALGORITHMS[2].id]) {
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

    for (const mode of ['world', 'tdpsola', 'sinusoidal', 'schroeder', 'spectral']) {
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
