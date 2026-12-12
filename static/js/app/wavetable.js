/**
 * Pure wavetable builder + reactive store/effect sync (zero event bus).
 *  - `buildWavetableForState(s)`: pure function `(state) => Wavetable | null`.
 *  - `createWavetableSync({ el, store })`: syncs `#phoneme-input` when auto-G2P updates
 *    and rebuilds wavetables immediately on discrete actions or debounced (25ms) on sliders/typing.
 */

import { formatPhonemeString } from '../phonemes.js';
import { generateSpeechWavetable } from '../speech-dsp.js';
import { extractSpeechWavetable } from '../neural-wt.js';

const IMMEDIATE_WT_ACTIONS = new Set([
  'SELECT_PRESET',
  'RESET_PHONEMES',
  'SET_ALGORITHM',
  'SET_FORMAT',
  'SET_ROOT',
  'SET_CYCLES',
  'SET_NEURAL_MODE',
  'SET_ADAPTIVE_FLUX',
  'SET_ENGINE_MODE',
]);

const DEBOUNCED_WT_ACTIONS = new Set([
  'SET_PHONEMES_TEXT',
  'SET_MACRO',
]);

export function buildWavetableForState(s) {
  if (s.engineMode === 'neural' || s.engineMode === 'file') {
    if (!s.rawAudio?.pcm?.length) return null;
    return extractSpeechWavetable({
      pcm: s.rawAudio.pcm,
      sr: s.rawAudio.sr,
      numFrames: s.numFrames,
      frameSize: s.frameSize,
      cyclesPerSlice: s.cyclesPerSlice,
      mode: s.neuralMode,
      adaptiveFlux: s.adaptiveFlux,
      consonantBoost: s.consonantGrit,
      smoothing: s.smoothing,
      formantShift: s.formantShift,
    });
  }

  return generateSpeechWavetable({
    phonemes: s.phonemes,
    algorithm: s.algorithm,
    numFrames: s.numFrames,
    frameSize: s.frameSize,
    cyclesPerSlice: s.cyclesPerSlice,
    formantShift: s.formantShift,
    brightness: s.brightness,
    consonantGrit: s.consonantGrit,
    smoothing: s.smoothing,
  });
}

export function createWavetableSync({ el, store }) {
  let rebuildTimer = null;

  const rebuildNow = () => {
    clearTimeout(rebuildTimer);
    const wt = buildWavetableForState(store.getState());
    if (wt) store.dispatch({ type: 'SET_WAVETABLE', payload: wt });
  };

  const scheduleRebuild = () => {
    clearTimeout(rebuildTimer);
    rebuildTimer = setTimeout(rebuildNow, 25);
  };

  const syncPhonemeInput = (s, prev = null) => {
    if (!s.manualPhonemes && (!prev || s.phonemes !== prev.phonemes || prev.manualPhonemes)) {
      const formatted = formatPhonemeString(s.phonemes);
      if (el.phoneme && el.phoneme.value !== formatted) {
        el.phoneme.value = formatted;
      }
    }
  };

  const onAction = (action, s) => {
    const type = action?.type;
    if (type === 'SELECT_PRESET' && s.engineMode === 'neural') return;
    if (IMMEDIATE_WT_ACTIONS.has(type)) {
      rebuildNow();
    } else if (DEBOUNCED_WT_ACTIONS.has(type) || (type === 'SET_TEXT' && s.engineMode === 'synth')) {
      scheduleRebuild();
    }
  };

  return { rebuildNow, syncPhonemeInput, onAction };
}
