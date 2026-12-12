/**
 * Speech-to-Wavetable DSP Engine for Elektron Digitakt II.
 *
 * Generates phase-coherent, zero-crossing-aligned single-cycle wavetables
 * at 48 kHz tuned to C3 (367 samples/frame) or C2 (734 samples/frame),
 * in 120-frame (One Shot) or 64-frame (Grid) layouts.
 */

import { SAMPLE_RATE, ALGORITHMS } from './dsp/constants.js';
import { buildFrameTimeline } from './dsp/helpers.js';
import { SYNTH_ALGORITHMS, synthFormantAdditive } from './dsp/algorithms.js';

export { SAMPLE_RATE, ALGORITHMS };

/**
 * Main entry point: synthesize a full Digitakt II-ready wavetable.
 */
export function generateSpeechWavetable({
  phonemes,
  algorithm = 'formant_additive',
  numFrames = 64,
  frameSize = 734,
  cyclesPerSlice = 1,   // 1, 2, or 4 cycles per Grid slice (multi-cycle gives cleaner non-repeating consonants)
  formantShift = 0,     // semitones (-12 .. +12)
  brightness = 0.55,    // 0 .. 1
  consonantGrit = 0.5,  // 0 .. 1
  smoothing = 0.45,     // 0 .. 1
}) {
  const cMult = Math.max(1, Math.min(4, cyclesPerSlice | 0));
  const sliceSamples = frameSize * cMult;
  const f0 = SAMPLE_RATE / frameSize;
  const { timeline, spans } = buildFrameTimeline(phonemes, numFrames, smoothing);

  const synthFn = SYNTH_ALGORITHMS[algorithm] || synthFormantAdditive;
  const params = { formantShift, brightness, consonantGrit, smoothing };
  const data = new Float32Array(numFrames * sliceSamples);

  for (let i = 0; i < numFrames; i++) {
    if (cMult === 1) {
      const frameBuf = synthFn(timeline[i], i, frameSize, f0, params);
      data.set(frameBuf, i * sliceSamples);
    } else {
      // Multi-cycle slice: synthesize each cycle with fresh consonant RNG seed so noise doesn't buzz-repeat
      for (let c = 0; c < cMult; c++) {
        const cycBuf = synthFn(timeline[i], i * 17 + c * 313, frameSize, f0, params);
        data.set(cycBuf, i * sliceSamples + c * frameSize);
      }
    }
  }

  // Global peak normalization to -0.5 dBFS (0.944) preserving relative speech dynamics
  let globalPeak = 0;
  for (let i = 0; i < data.length; i++) {
    const a = Math.abs(data[i]);
    if (a > globalPeak) globalPeak = a;
  }
  if (globalPeak > 1e-6) {
    const gain = 0.944 / globalPeak;
    for (let i = 0; i < data.length; i++) {
      data[i] *= gain;
    }
  }

  return {
    data,
    numFrames,
    frameSize: sliceSamples,
    baseFrameSize: frameSize,
    cyclesPerSlice: cMult,
    sampleRate: SAMPLE_RATE,
    rootHz: f0,
    spans,
    timeline,
  };
}
