/**
 * Reactive `effect()` AudioWorklet synchronizer (`mountEngineSync(stores, audio)`).
 *
 * Watches only `wt.currentWt`, `synth.params`, `synth.lfos[0]`, `synth.lfos[1]`, and `seq.bpm`.
 * Unrelated UI or 60 Hz telemetry updates never wake these effects.
 */

import { computed, effect } from '../core/signals.js';

function effectOnChange(readDeps, onChange) {
  let initialized = false;
  return effect(() => {
    const val = readDeps();
    if (!initialized) {
      initialized = true;
      return;
    }
    onChange(val);
  });
}

export function mountEngineSync(stores, audio) {
  const lfo0 = computed(() => stores.synth.lfos.value[0]);
  const lfo1 = computed(() => stores.synth.lfos.value[1]);

  const disposers = [
    effectOnChange(
      () => stores.wt.currentWt.value,
      (wt) => { if (wt) audio.postWavetable(wt); }
    ),
    effectOnChange(
      () => stores.synth.params.value,
      (sy) => audio.postParam(sy)
    ),
    effectOnChange(
      () => [lfo0.value, stores.seq.bpm.value],
      ([cfg, bpm]) => audio.postLfo(0, cfg, bpm)
    ),
    effectOnChange(
      () => [lfo1.value, stores.seq.bpm.value],
      ([cfg, bpm]) => audio.postLfo(1, cfg, bpm)
    ),
  ];

  return () => disposers.forEach((d) => d());
}
