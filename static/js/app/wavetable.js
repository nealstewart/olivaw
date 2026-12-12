/**
 * Pure wavetable builder + reactive `effect()` synchronizer (`createWavetableSync(stores)`).
 *
 * - Discrete geometry/extractor/algorithm signal changes rebuild `wt.currentWt` synchronously.
 * - Continuous macro sliders and text/phoneme edits debounce rebuilds by 25 ms.
 * - Atomic cross-store batches that explicitly supply a cached/rendered `wt.currentWt`
 *   (e.g. `recallWav`, `completeNeuralGen`, `completeFileImport`) suppress redundant rebuilds
 *   during that exact synchronous flush epoch.
 */

import { generateSpeechWavetable } from '../speech-dsp.js';
import { extractSpeechWavetable } from '../neural-wt.js';
import { effect, untracked, getFlushEpoch } from '../core/signals.js';

export function buildWavetableForStores({ speech, samples, wt }) {
  const mode = speech.engineMode.peek();
  if (mode === 'neural' || mode === 'file') {
    const raw = samples.rawAudio.peek();
    if (!raw?.pcm?.length) return null;
    return extractSpeechWavetable({
      pcm: raw.pcm,
      sr: raw.sr,
      numFrames: wt.numFrames.peek(),
      frameSize: wt.frameSize.peek(),
      cyclesPerSlice: wt.cyclesPerSlice.peek(),
      mode: wt.neuralMode.peek(),
      adaptiveFlux: wt.adaptiveFlux.peek(),
      consonantBoost: wt.consonantGrit.peek(),
      smoothing: wt.smoothing.peek(),
      formantShift: wt.formantShift.peek(),
    });
  }

  return generateSpeechWavetable({
    phonemes: speech.phonemes.peek(),
    algorithm: speech.algorithm.peek(),
    numFrames: wt.numFrames.peek(),
    frameSize: wt.frameSize.peek(),
    cyclesPerSlice: wt.cyclesPerSlice.peek(),
    formantShift: wt.formantShift.peek(),
    brightness: wt.brightness.peek(),
    consonantGrit: wt.consonantGrit.peek(),
    smoothing: wt.smoothing.peek(),
  });
}

export function createWavetableSync(stores) {
  const { speech, wt } = stores;
  let rebuildTimer = null;
  let lastBuiltWt = wt.currentWt.peek();
  let externalWtEpoch = -1;

  const rebuildNow = () => {
    clearTimeout(rebuildTimer);
    rebuildTimer = null;
    const nextWt = untracked(() => buildWavetableForStores(stores));
    if (nextWt) {
      lastBuiltWt = nextWt;
      wt.setWavetable(nextWt);
    }
    return nextWt;
  };

  const scheduleRebuild = () => {
    clearTimeout(rebuildTimer);
    rebuildTimer = setTimeout(rebuildNow, 25);
  };

  // Registered first so external `wt.setWavetable(...)` writes in a batch mark this flush epoch
  let initTrack = false;
  const disposeTrackWt = effect(() => {
    const cur = wt.currentWt.value;
    if (!initTrack) {
      initTrack = true;
      return;
    }
    if (cur !== lastBuiltWt) {
      lastBuiltWt = cur;
      externalWtEpoch = getFlushEpoch();
      clearTimeout(rebuildTimer);
      rebuildTimer = null;
    }
  });

  const wasExternallySetThisFlush = () =>
    externalWtEpoch === getFlushEpoch() || wt.currentWt.peek() !== lastBuiltWt;

  let initDiscrete = false;
  const disposeDiscrete = effect(() => {
    void speech.engineMode.value;
    void speech.algorithm.value;
    void wt.numFrames.value;
    void wt.frameSize.value;
    void wt.cyclesPerSlice.value;
    void wt.neuralMode.value;
    void wt.adaptiveFlux.value;

    if (!initDiscrete) {
      initDiscrete = true;
      return;
    }
    if (wasExternallySetThisFlush()) return;
    rebuildNow();
  });

  let initMacros = false;
  const disposeMacros = effect(() => {
    void wt.formantShift.value;
    void wt.brightness.value;
    void wt.consonantGrit.value;
    void wt.smoothing.value;

    if (!initMacros) {
      initMacros = true;
      return;
    }
    if (wasExternallySetThisFlush()) return;
    scheduleRebuild();
  });

  let initPhonemes = false;
  const disposePhonemes = effect(() => {
    void speech.phonemes.value;

    if (!initPhonemes) {
      initPhonemes = true;
      return;
    }
    if (wasExternallySetThisFlush()) return;
    if (speech.engineMode.peek() === 'synth') {
      scheduleRebuild();
    }
  });

  return {
    rebuildNow,
    dispose() {
      clearTimeout(rebuildTimer);
      disposeTrackWt();
      disposeDiscrete();
      disposeMacros();
      disposePhonemes();
    },
  };
}
