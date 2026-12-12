/**
 * Tab 05 Tracker XY Step Sequencer Store (`seq`):
 * Tempo, transport flag, pattern length, isolated 16th-note `currentStep` clock signal,
 * 32-step grid state, live gesture hint banner, and minor-scale step randomizer.
 */

import { clamp } from '../fp.js';
import { signal, batch } from '../signals.js';
import { DEFAULT_SEQ_HINT, createInitialSteps } from '../state.js';

const GROOVE_PATTERN = [
  { a: true,  m: 48, o: 0.00, v: 1.00 },
  { a: false, m: 48, o: 0.00, v: 0.80 },
  { a: false, m: 48, o: 0.00, v: 0.80 },
  { a: false, m: 48, o: 0.00, v: 0.80 },
  { a: false, m: 48, o: 0.00, v: 0.80 },
  { a: false, m: 48, o: 0.00, v: 0.80 },
  { a: true,  m: 43, o: 0.45, v: 0.72 },
  { a: false, m: 48, o: 0.00, v: 0.80 },
  { a: true,  m: 51, o: 0.00, v: 0.96 },
  { a: false, m: 51, o: 0.00, v: 0.80 },
  { a: false, m: 51, o: 0.00, v: 0.80 },
  { a: false, m: 51, o: 0.00, v: 0.80 },
  { a: true,  m: 46, o: 0.25, v: 0.65 },
  { a: false, m: 46, o: 0.00, v: 0.80 },
  { a: true,  m: 50, o: 0.60, v: 0.82 },
  { a: false, m: 48, o: 0.00, v: 0.80 },
];

const MINOR_SCALE = [43, 46, 48, 50, 51, 53, 55, 58, 60];

export function createSeqStore() {
  const bpm = signal(118);
  const playing = signal(false);
  const patternLength = signal(16);
  const currentStep = signal(-1); // Isolated 16th-note clock signal
  const steps = signal(createInitialSteps());
  const statusText = signal(DEFAULT_SEQ_HINT);
  const statusLive = signal(false);
  const draggingPadIdx = signal(-1);
  const scrubbingNoteIdx = signal(-1);

  return {
    bpm,
    playing,
    patternLength,
    currentStep,
    steps,
    statusText,
    statusLive,
    draggingPadIdx,
    scrubbingNoteIdx,

    setPlaying(flag) {
      batch(() => {
        const on = Boolean(flag);
        playing.value = on;
        if (!on) currentStep.value = -1;
      });
    },

    setBpm(val) {
      bpm.value = clamp(40, 220, Number(val) || 118);
    },

    setLength(len) {
      patternLength.value = len;
    },

    setCurrentStep(idx) {
      currentStep.value = idx;
    },

    setStatus(text = DEFAULT_SEQ_HINT, isLive = false) {
      batch(() => {
        statusText.value = text ?? DEFAULT_SEQ_HINT;
        statusLive.value = Boolean(isLive);
      });
    },

    setDragState(patch) {
      batch(() => {
        if (patch.draggingPadIdx !== undefined) draggingPadIdx.value = patch.draggingPadIdx;
        if (patch.scrubbingNoteIdx !== undefined) scrubbingNoteIdx.value = patch.scrubbingNoteIdx;
      });
    },

    toggleStep(idx) {
      const cur = steps.peek();
      if (idx < 0 || idx >= cur.length || !cur[idx]) return;
      steps.value = cur.with(idx, { ...cur[idx], active: !cur[idx].active });
    },

    patchStep(idx, patch) {
      const cur = steps.peek();
      if (idx < 0 || idx >= cur.length || !cur[idx]) return;
      steps.value = cur.with(idx, { ...cur[idx], ...patch });
    },

    resetStep(idx) {
      const cur = steps.peek();
      if (idx < 0 || idx >= cur.length || !cur[idx]) return;
      steps.value = cur.with(idx, { ...cur[idx], active: true, startOffset: 0, velocity: 1.0 });
    },

    clear() {
      steps.value = steps.peek().map((s) => ({ ...s, active: false, startOffset: 0, velocity: 1.0 }));
    },

    applyGroove() {
      steps.value = steps.peek().map((s, idx) => {
        const g = GROOVE_PATTERN[idx % GROOVE_PATTERN.length];
        return { ...s, active: g.a, midi: g.m, startOffset: g.o, velocity: g.v };
      });
    },

    setSteps(nextSteps) {
      steps.value = nextSteps;
    },

    randomize(numFrames, rng = Math.random) {
      const len = patternLength.peek();
      const maxFrame = Math.max(1, numFrames - 1);
      steps.value = steps.peek().map((step, i) => {
        if (i >= len) return step;
        const isDownbeat = i % 4 === 0;
        const randFrame = rng() < 0.45 ? Math.floor(rng() * maxFrame * 0.75) : 0;
        return {
          active: isDownbeat ? rng() < 0.75 : rng() < 0.28,
          midi: MINOR_SCALE[Math.floor(rng() * MINOR_SCALE.length)],
          velocity: Math.round((0.55 + rng() * 0.45) * 100) / 100,
          startOffset: randFrame / maxFrame,
        };
      });
    },
  };
}
