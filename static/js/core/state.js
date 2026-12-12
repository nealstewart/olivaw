/**
 * Static studio constants and initial step factory for ROBOTVOICE.
 */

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
