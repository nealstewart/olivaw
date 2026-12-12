/**
 * Pure initial state factory and static constants for ROBOTVOICE.
 * Every piece of UI, synth, LFO, sequencer, and voice-lab state lives here.
 */

import { VOICE_SEMANTIC_META } from '../voice-vectors.js';
import { getVoicePos5D } from '../voice-axes-2d.js';
import { textToPhonemes } from '../phonemes.js';

export const PRESETS = Object.freeze([
  'robot voice',
  'digitakt',
  'hello world',
  'one two three',
  'acid techno',
  'future machine',
  'yes no',
  'system override',
]);

export const DEFAULT_SEQ_HINT = 'TAP: ON/OFF · DRAG ↕: VEL · DRAG ↔: FRAME · DBL-TAP: RESET';

export const NEURAL_MODES_WITH_SMOOTH = new Set(['world', 'schroeder', 'natural', 'spectral']);

export function createInitialSteps() {
  return Array.from({ length: 32 }, (_, i) => ({
    active: i % 8 === 0,
    midi: i % 16 === 8 ? 51 : 48, // C3, D#3
    startOffset: 0.0,
    velocity: 1.0,
  }));
}

export function createInitialState() {
  const adamMeta = VOICE_SEMANTIC_META.find((m) => m.id === 'am_adam') || VOICE_SEMANTIC_META[0];
  const defaultPos5D = getVoicePos5D(adamMeta);

  return {
    activeTab: 'speech',
    patchCardOpen: false,

    engineMode: 'synth', // 'synth' | 'neural' | 'file'
    text: 'robot voice',
    phonemes: textToPhonemes('robot voice'),
    manualPhonemes: false,
    algorithm: 'formant_additive',

    neuralVoice: 'am_adam',
    neuralDialect: 'auto',
    neuralSpeed: 1.0,
    neuralMode: 'world',
    neuralModel: 'auto',
    adaptiveFlux: false,
    localServerAvailable: false,
    rawAvailable: false,
    isGeneratingNeural: false,
    lastRenderedSig: null,

    status: {
      message: 'SYNTH DSP · LIVE',
      busy: false,
    },
    genProgress: {
      pct: 0,
      mode: 'idle', // 'idle' | 'busy' | 'infer' | 'done' | 'err'
      timeText: '⏱ —',
      timeBusy: false,
      btnText: null, // null -> derive from dirty state
    },

    embed: {
      pos5d: [...defaultPos5D],
      charYMode: 'energy', // 'energy' | 'rhotic'
      maxRange: 2.6,
      includeWorld: false,
      voiceWeights: [{ id: 'am_adam', name: 'Adam', weight: 1.0 }],
      semanticExtrude: { gender: 0, accent: 0, weight: 0, energy: 0, rhotic: 0 },
      oodRadius: Math.max(...defaultPos5D.map(Math.abs)),
      mutateVec: { x: 0, y: 0, z: 0, mag: 0 },
      perturbScale: 1.5,
      prosodyScale: 1.0,
      metallicRing: 0.0,
      slurAmount: 1.0,
      timbreProsodyBias: 0.0,
      normLock: false,
      seed: 1337,
      hoveredPinId: null,
    },

    numFrames: 64,
    frameSize: 734,
    cyclesPerSlice: 1,
    formantShift: 0,
    brightness: 0.55,
    consonantGrit: 0.50,
    smoothing: 0.45,
    lastMidi: 36,
    autoFitLfo: true,
    currentWt: null,
    rawAudio: null,   // { pcm: Float32Array, sr: number }
    lastGenVec: null, // Float32Array(256)

    synth: {
      basePos: 0.0,
      transposeSemi: 0,
      interpolateFrames: false,
      volume: 0.78,
      attackSec: 0.008,
      decaySec: 0.18,
      sustainLevel: 0.85,
      releaseSec: 0.22,
      gateSec: 0.90,
      filterType: 'lp',
      cutoffHz: 14000,
      resonance: 0.12,
    },

    lfos: [
      { mode: 'ONE',  wave: 'RAMP', dest: 'POS',   sync: '1/2', freeHz: 1.0, depth: 1.0 },
      { mode: 'TRIG', wave: 'SIN',  dest: 'PITCH', sync: '1/8', freeHz: 5.0, depth: 0.0 },
    ],

    seq: {
      bpm: 118,
      playing: false,
      patternLength: 16,
      currentStep: -1,
      steps: createInitialSteps(),
      statusText: DEFAULT_SEQ_HINT,
      statusLive: false,
    },

    customVoices: [],
    customVoiceCounter: 0,
    activeCustomVoiceId: null,

    wavBank: [],
    wavCounter: 0,
    activeWavId: null,
    driftRefMode: 'base', // 'base' | 'prev'

    notePicker: {
      stepIdx: -1, // -1 closed | 'global' | 0..31
      octave: 3,
    },
    phonemeAc: {
      open: false,
      matches: [],
      index: 0,
    },
  };
}
