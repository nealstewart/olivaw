/**
 * Shared global constants and algorithm catalog metadata for the Speech-to-Wavetable DSP engine.
 * Algorithm-specific constants live in `static/js/dsp/algorithms/*.js`.
 */

export const SAMPLE_RATE = 48000;
export const TWO_PI = Math.PI * 2;
export const SEMITONES_PER_OCTAVE = 12;

export const NYQUIST_HIGH = SAMPLE_RATE * 0.46;
export const NYQUIST_MID = SAMPLE_RATE * 0.45;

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
