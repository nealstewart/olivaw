/**
 * Shared constants and algorithm metadata for the Speech-to-Wavetable DSP engine.
 */

export const SAMPLE_RATE = 48000;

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
