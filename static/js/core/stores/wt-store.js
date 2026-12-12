/**
 * Stage-3 Digitakt II Wavetable Store (`wt`):
 * Slice geometry (`numFrames`, `frameSize`, `cyclesPerSlice`), pitch-synchronous extractor
 * mode & macros (`formantShift`, `brightness`, `consonantGrit`, `smoothing`), the active
 * `currentWt` buffer, interactive pointer scrub position, and auto-memoized `computed`
 * hardware patch card & badges.
 */

import { ALGORITHMS } from '../../speech-dsp.js';
import { buildExportFilename } from '../../wav-export.js';
import { signal, computed } from '../signals.js';
import { rootLabelFor } from '../selectors.js';

export function createWtStore({ speech, samples }) {
  const numFrames = signal(64);
  const frameSize = signal(734);
  const cyclesPerSlice = signal(1);
  const neuralMode = signal('world');
  const adaptiveFlux = signal(false);

  const formantShift = signal(0);
  const brightness = signal(0.55);
  const consonantGrit = signal(0.50);
  const smoothing = signal(0.45);

  const currentWt = signal(null);
  const scrubbingPos = signal(null);

  const rootLabel = computed(() => rootLabelFor(frameSize.value));

  const activeAlgoKey = computed(() => {
    const mode = speech.engineMode.value;
    if (mode === 'file') return `file_${neuralMode.value}`;
    return mode === 'neural' ? `neural_${neuralMode.value}` : speech.algorithm.value;
  });

  const rawMonitorMeta = computed(() => {
    if (speech.engineMode.value === 'synth') {
      const pCount = (speech.phonemes.value || []).filter((p) => p !== '_').length;
      return `${pCount} PHONEMES · SYNTH DIRECT → 03:WAVETABLE`;
    }
    const raw = samples.rawAudio.value;
    if (raw?.pcm?.length) {
      const dur = (raw.pcm.length / raw.sr).toFixed(2);
      const khz = (raw.sr / 1000).toFixed(1);
      return `${dur}s · ${khz} kHz RAW PCM · ${numFrames.value} SLICE TICKS`;
    }
    return 'AWAITING SAMPLE';
  });

  const inputBadge = computed(() => {
    if (speech.engineMode.value === 'synth') {
      const algoId = speech.algorithm.value;
      const info = ALGORITHMS.find((a) => a.id === algoId);
      return `INPUT: SYNTH · ${(info?.name || algoId).toUpperCase()}`;
    }
    const activeSample = samples.active.value;
    if (activeSample) return `INPUT: ${activeSample.displayLabel}`;
    return samples.rawAudio.value ? 'INPUT: LIVE SAMPLE' : 'INPUT: NO SAMPLE YET';
  });

  const patchModel = computed(() => {
    const wt = currentWt.value;
    if (!wt) return null;
    const nf = numFrames.value;
    const fs = frameSize.value;
    const cyc = cyclesPerSlice.value;
    const rootLbl = rootLabel.value;
    const totalSamples = wt.data.length;
    const durationMs = ((totalSamples / wt.sampleRate) * 1000).toFixed(0);

    const fname = buildExportFilename({
      text: speech.text.value,
      algorithm: activeAlgoKey.value,
      numFrames: nf,
      rootLabel: rootLbl,
      cyclesPerSlice: cyc,
    });
    const cycNote = cyc > 1 ? ` · ${cyc}× cycles/slice` : '';
    const cycShort = cyc > 1 ? `×${cyc}` : '';
    const rootDash = fs === 734 ? 'C-2' : fs === 367 ? 'C-3' : 'STD';

    const items = nf === 120
      ? [
          ['SRC MACHINE', ['ONE SHOT']],
          ['PLAY MODE', ['FWD.L (Forward Loop)']],
          ['START / LEN', ['STA: 0.00', 'LEN: 1.00']],
          ['LFO 1 (SPEECH SWEEP)', ['MODE: ONE', 'WAVE: RAMP', 'DEST: STA', 'DEP: +60']],
          ['AMP PAGE', ['ATK: 2', 'HLD: match LFO', 'DEC: 20']],
          ['TUNING', [`${rootLbl} (${wt.rootHz.toFixed(1)} Hz) — plays in tune`]],
        ]
      : [
          ['SRC MACHINE', ['GRID']],
          ['GRID SLICES', ['64 SLICES', 'LEN: 1', 'LOOP: ON']],
          ['SLICE', ['SLC: 1 (base frame)']],
          ['LFO 1 (SPEECH SWEEP)', ['MODE: ONE', 'WAVE: RAMP', 'DEST: SLC', 'DEP: +63']],
          ['AMP PAGE', ['ATK: 2', 'HLD: match LFO', 'DEC: 20']],
          ['TUNING', [`${rootLbl} (${wt.rootHz.toFixed(1)} Hz) — plays in tune`]],
        ];

    return {
      metaText: `${fname} · 48 kHz 16-bit Mono · ${totalSamples.toLocaleString()} smp (${durationMs} ms)${cycNote} · Filter/ADSR/LFOs are preview-only`,
      badgeText: `${nf}×${fs}${cycShort} · ${rootDash}`,
      items,
    };
  });

  const macroSignals = { formantShift, brightness, consonantGrit, smoothing };

  return {
    numFrames,
    frameSize,
    cyclesPerSlice,
    neuralMode,
    adaptiveFlux,
    formantShift,
    brightness,
    consonantGrit,
    smoothing,
    currentWt,
    scrubbingPos,

    rootLabel,
    activeAlgoKey,
    rawMonitorMeta,
    inputBadge,
    patchModel,

    setFormat(n) {
      numFrames.value = n;
    },

    setFrameSize(n) {
      frameSize.value = n;
    },

    setCycles(n) {
      cyclesPerSlice.value = n || 1;
    },

    setExtractorMode(mode) {
      neuralMode.value = mode;
    },

    setAdaptiveFlux(flag) {
      adaptiveFlux.value = Boolean(flag);
    },

    setMacro(key, val) {
      const target = macroSignals[key];
      if (target) target.value = val;
    },

    setWavetable(wtObj) {
      currentWt.value = wtObj;
    },

    setScrubPos(pos) {
      scrubbingPos.value = pos;
    },
  };
}
