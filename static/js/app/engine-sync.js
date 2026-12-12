/**
 * Store subscriber that posts AudioWorklet deltas whenever `currentWt`, `synth`,
 * `lfos`, or `seq.bpm` change in `store`.
 * Zero shadow state: before the worklet boots, `post*` is a no-op because `ensureStarted()`
 * hydrates directly from `store.getState()`.
 */

export function createEngineSync(audio) {
  return (s, prev = null) => {
    if (!prev) return;

    if (s.currentWt && s.currentWt !== prev.currentWt) {
      audio.postWavetable(s.currentWt);
    }
    if (s.synth !== prev.synth) {
      audio.postParam(s.synth);
    }
    const bpmChanged = s.seq.bpm !== prev.seq.bpm;
    for (let i = 0; i < 2; i++) {
      if (bpmChanged || s.lfos[i] !== prev.lfos[i]) {
        audio.postLfo(i, s.lfos[i], s.seq.bpm);
      }
    }
  };
}
