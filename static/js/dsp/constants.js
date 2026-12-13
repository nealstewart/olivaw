/**
 * Shared constants, algorithm metadata, and named DSP parameter blocks
 * for the Speech-to-Wavetable engine.
 */

export const SAMPLE_RATE = 48000;
export const TWO_PI = Math.PI * 2;
export const SEMITONES_PER_OCTAVE = 12;

export const NYQUIST_HIGH = SAMPLE_RATE * 0.46;
export const NYQUIST_MID = SAMPLE_RATE * 0.45;

/** Deterministic Mulberry32 PRNG seeds (base + frameIdx * stride) per synthesis algorithm. */
export const DSP_SEEDS = Object.freeze({
  formantAdditive: Object.freeze({ base: 1337, stride: 97 }),
  fofGlottal:      Object.freeze({ base: 4242, stride: 131 }),
  retroSam:        Object.freeze({ base: 8080, stride: 53 }),
  hardSyncFm:      Object.freeze({ base: 9001, stride: 71 }),
  filterbankSaw:   Object.freeze({ base: 5555, stride: 173 }),
  waldorfPpg:      Object.freeze({ base: 1989, stride: 101 }), // 1989: Waldorf Microwave launch year
  kellyLochbaum:   Object.freeze({ base: 1962, stride: 89 }),  // 1962: Kelly & Lochbaum Bell Labs
});

/** Shared vocal-tract formant response & cycle conditioning constants (`helpers.js`). */
export const DSP_HELPER_CFG = Object.freeze({
  formantCount: 4,
  formantWeights: Object.freeze([1.0, 0.85, 0.52, 0.28]),
  formantBwBase: 1.08,
  formantBwBrightScale: 0.35,
  formantBwScale: 0.65,
  minFormantBwHz: 30,
  spectralTiltKneeHz: 650,
  spectralTiltExpBase: 1.35,
  spectralTiltExpBright: 0.85,
  diphthongGlideStart: 0.15,
  diphthongGlideEnd: 0.85,
  coarticulationMaxRadius: 4,
  coarticulationMinSigma: 0.6,
  coarticulationSigmaScale: 2.1,
  conditionRmsWeight: 0.65,
  conditionPeakWeight: 0.35,
  conditionHeadroom: 0.52,
  conditionMinSignal: 1e-7,
  edgeTaperSecondSample: 0.5,
  edgeTaperLastSample: 0.25,
  autocorrFloor: 1e-8,
  autocorrWhiteNoiseBoost: 1.02,
});

/** Algorithm 1: Klatt-style Formant Additive constants. */
export const KLATT_CFG = Object.freeze({
  maxHarmonics: 180,
  formantMaxRatio: 0.9,
  minNoise: 0.01,
  noiseFreqMaxRatio: 0.95,
  noiseShiftBase: 0.7,
  noiseShiftWeight: 0.3,
  noiseBwBaseHz: 950,
  noiseBwGritSpanHz: 600,
  noiseGainBase: 0.45,
  noiseGainGrit: 0.95,
  minHarmonicMag: 1e-4,
  noisePhaseThreshold: 0.45,
});

/** Algorithm 2: FOF / Glottal Pulse-Train (VOSIM) constants. */
export const FOF_CFG = Object.freeze({
  formantWeights: Object.freeze([1.0, 0.78, 0.46, 0.25]),
  formantMaxRatio: 0.9,
  minVoiced: 0.02,
  minNoise: 0.02,
  tailFadeSamples: 16,
  dampBase: 1.15,
  dampBrightScale: 0.45,
  attackBaseSec: 0.0005,
  attackFormantStepSec: 0.0004,
  upperFormantBrightBoost: 0.35,
  noiseGainBase: 0.35,
  noiseGainGrit: 0.85,
  noiseBandLowRatio: 0.55,
  noiseBandHighRatio: 1.65,
  noiseHarmonicMin: 2,
  noiseHarmonicStep: 2,
  noiseBandwidthHz: 1100,
});

/** Algorithm 3: Retro 8-bit (SAM / Speak & Spell) constants. */
export const SAM_CFG = Object.freeze({
  f12MaxRatio: 0.85,
  f3MaxRatio: 0.9,
  f2GainBase: 0.72,
  f2GainBright: 0.25,
  f3GainBase: 0.35,
  f3GainBright: 0.35,
  glottalFloor: 0.25,
  glottalPeak: 0.75,
  glottalDecayExp: 0.75,
  minNoise: 0.02,
  lfsrRateMult: 2.2,
  noiseGainBase: 0.45,
  noiseGainGrit: 0.8,
  quantLevelsMax: 28,
  quantLevelsGritSpan: 18,
});

/** Algorithm 4: Hard-Sync / Phase-Distortion Vocal constants. */
export const HARDSYNC_CFG = Object.freeze({
  formantMaxRatio: 0.88,
  pdIndexBase: 0.4,
  pdIndexBright: 1.6,
  c1PdWeight: 0.35,
  c2PdWeight: 0.55,
  c2GainBase: 0.78,
  c2GainBright: 0.2,
  c3Gain: 0.42,
  decayExp: 0.55,
  minNoise: 0.02,
  noiseGainBase: 0.4,
  noiseGainGrit: 0.85,
  fmModIndex: 4.5,
  fmInharmonicRatio: 1.414,
  fmPhaseJitter: 0.35,
});

/** Algorithm 5: Resonant Filterbank (Sawtooth -> 4-Band IIR Talkbox) constants. */
export const FILTERBANK_CFG = Object.freeze({
  formantMaxRatio: 0.88,
  maxHarmonics: 90,
  sawBrightBase: 0.55,
  sawBrightScale: 0.45,
  sawExpBase: 1.15,
  sawExpScale: 0.45,
  minNoise: 0.02,
  noiseExcBase: 0.6,
  noiseExcGrit: 1.1,
  bandGains: Object.freeze([1.0, 0.88, 0.58, 0.34]),
  minBandBwHz: 45,
  bwBrightNarrow: 0.35,
  minBandQ: 1.5,
  fricativeMinNoise: 0.15,
  fricativeMaxRatio: 0.9,
  fricativeQ: 1.5,
  fricativeGainBase: 0.7,
  fricativeGainGrit: 0.9,
  warmupCycles: 5,
});

/** Algorithm 6: Waldorf Microwave / PPG Wave (8-bit, 128-sample mirrored) constants. */
export const PPG_CFG = Object.freeze({
  tableSize: 128,
  halfSize: 64,
  maxHarmonics: 63,
  formantMaxRatio: 0.9,
  minNoise: 0.01,
  noiseFreqMaxRatio: 0.92,
  noiseShiftBase: 0.7,
  noiseShiftWeight: 0.3,
  noiseBwBaseHz: 900,
  noiseBwGritSpanHz: 500,
  noiseGainBase: 0.5,
  noiseGainGrit: 0.9,
  minHarmonicMag: 1e-4,
  baseBits: 8,
  gritBitDrop: 2,
  minPeak: 1e-6,
  stairMixBase: 0.35,
  stairMixGrit: 0.55,
});

/** Algorithm 7: Kelly-Lochbaum 10-Section Physical Vocal-Tract Waveguide constants. */
export const KL_TUBE_CFG = Object.freeze({
  tubeOrder: 10,
  formantMaxRatio: 0.88,
  specPoints: 96,
  specMaxHz: 6000,
  maxReflectionK: 0.91,
  decimationFactor: 4,
  minCycleSamples: 24,
  warmupCycles: 5,
  glottalOpenPhase: 0.42,
  glottalReturnEnd: 0.56,
  glottalReturnAmp: -0.45,
  glottalReflection: 0.72,
  lipReflection: -0.68,
  minNoise: 0.02,
  noiseGainBase: 0.55,
  noiseGainGrit: 0.9,
  airMinNoise: 0.25,
  airGainScale: 0.22,
});

export const ALGORITHMS = [
  {
    id: 'formant_additive',
    name: 'Formant Additive (Klatt)',
    short: 'Klatt Formant',
    desc: 'Clean, intelligible harmonic vocal-tract model with smooth zero-phase alignment.',
  },
  {
    id: 'fof_glottal',
    name: 'FOF Glottal Pulse (VOSIM)',
    short: 'FOF Glottal',
    desc: 'Time-domain damped formant bursts triggered at glottal closure. Warm, singing-synth resonance.',
  },
  {
    id: 'retro_sam',
    name: 'Retro 8-bit (SAM / C64)',
    short: 'Retro SAM',
    desc: 'Quantized 3-formant oscillators with stepped consonant bursts and classic robot crunch.',
  },
  {
    id: 'hardsync_fm',
    name: 'Hard-Sync / PD Vocal',
    short: 'Sync / PD',
    desc: 'Formant carriers hard-synced to the cycle period. Aggressive, glassy, bass-friendly talkbox.',
  },
  {
    id: 'filterbank_saw',
    name: 'Resonant Filterbank (Talkbox)',
    short: 'Filterbank',
    desc: 'Bandlimited sawtooth excited through a 4-band resonant vocal filterbank captured at steady state.',
  },
  {
    id: 'waldorf_ppg',
    name: 'Waldorf Microwave (8-bit PPG)',
    short: 'Waldorf PPG',
    desc: '64-byte mirrored 128-sample sine-harmonic resynthesis quantized to 8-bit with vintage PPG/Microwave DAC grit.',
  },
  {
    id: 'kelly_lochbaum',
    name: 'Kelly-Lochbaum Tube (Physical)',
    short: 'KL Tube',
    desc: '10-section physical vocal-tract waveguide lattice excited by a Rosenberg glottal pulse. Hollow, organic Bell Labs character.',
  },
];
