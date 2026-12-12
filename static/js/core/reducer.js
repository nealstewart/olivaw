/**
 * Pure Reducer: (state, action) => newState.
 * Every user interaction transitions state atomically in ONE pass (1 action -> 1 render).
 * Side effects (WebAudio playback, Worker inference, File I/O, prompt) run post-commit via `subscribeEffects`.
 */

import { VOICE_SEMANTIC_META } from '../voice-vectors.js';
import { getVoicePos5D, solveSemanticBlend5D } from '../voice-axes-2d.js';
import { textToPhonemes, parsePhonemeString } from '../phonemes.js';
import {
  DIALECT_OPTIONS,
  computeEmbeddingPreview,
  compareEmbeddings,
} from '../neural-wt.js';
import { clamp } from './fp.js';
import { DEFAULT_SEQ_HINT } from './state.js';
import {
  shortVoiceName,
  formatCustomVoiceLabel,
  selectCurrentEmbedConfig,
  selectIsEmbedModified,
  selectNeuralSourceSig,
  selectLatestSampleForCustomVoice,
  selectLatestSampleForStockVoice,
} from './selectors.js';

const REGIME_PRESETS = {
  human:    { prosodyScale: 1.0,   metallicRing: 0.0, slurAmount: 1.0  },
  robot:    { prosodyScale: 0.0,   metallicRing: 0.0, slurAmount: 1.0  },
  metallic: { prosodyScale: 0.25,  metallicRing: 2.8, slurAmount: 1.0  },
  mumble:   { prosodyScale: 0.85,  metallicRing: 0.0, slurAmount: 2.45 },
  collapse: { prosodyScale: -0.25, metallicRing: 0.6, slurAmount: 1.35 },
};

const REGIME_STATUS = {
  human:    'REGIME: HUMAN 1.0× · NATURAL PROSODY & CLEAN TIMBRE',
  robot:    'REGIME: ROBOT MONOTONE (PROSODY CARRIER 0.0× · PITCH VARIANCE HALVED)',
  metallic: 'REGIME: METALLIC DSP COMB RINGING (TAIL SVD +2.80 · FLAT PROSODY)',
  mumble:   'REGIME: SLURRED CONSONANT MUMBLE (TIMBRE OVERDRIVE 2.45×)',
  collapse: 'REGIME: TIME-WARPED PROSODY COLLAPSE (NEGATIVE CARRIER -0.25×)',
};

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

function solvePos5DUpdate(state, rawPos5d, includeWorldOverride = null) {
  if (!Array.isArray(rawPos5d) || rawPos5d.length < 4) return state;
  const lim = 4.5;
  const pos5d = [
    clamp(-lim, lim, rawPos5d[0] ?? 0),
    clamp(-lim, lim, rawPos5d[1] ?? 0),
    clamp(-lim, lim, rawPos5d[2] ?? 0),
    clamp(-lim, lim, rawPos5d[3] ?? 0),
    clamp(-lim, lim, rawPos5d[4] ?? 0),
  ];
  const includeWorld = includeWorldOverride ?? state.embed.includeWorld;
  const maxCoord = Math.max(...pos5d.map(Math.abs));
  const maxRange = maxCoord > state.embed.maxRange * 0.96
    ? Math.min(4.5, Math.ceil(maxCoord * 10) / 10 + 0.2)
    : state.embed.maxRange;

  const blend = solveSemanticBlend5D(pos5d, includeWorld);
  return {
    ...state,
    neuralVoice: blend.primaryVoice,
    embed: {
      ...state.embed,
      pos5d,
      maxRange,
      includeWorld,
      voiceWeights: blend.voiceWeights,
      semanticExtrude: blend.semanticExtrude,
      oodRadius: blend.oodRadius,
    },
  };
}

function snapToStockVoice(state, voiceId) {
  const found = VOICE_SEMANTIC_META.find((m) => m.id === voiceId);
  if (!found) return { ...state, neuralVoice: voiceId };
  const includeWorld = found.world ? true : state.embed.includeWorld;
  return solvePos5DUpdate(state, getVoicePos5D(found), includeWorld);
}

function applyAutoFitTiming(state, durationSec) {
  if (!state.autoFitLfo || !durationSec || durationSec < 0.15) return state;
  const clampedSec = clamp(0.25, 3.0, durationSec);
  const hz = clamp(0.2, 8.0, 1.0 / clampedSec);
  const lfo0 = state.lfos[0];
  const nextLfos = (lfo0.mode === 'ONE' && lfo0.dest === 'POS')
    ? state.lfos.with(0, { ...lfo0, sync: 'free', freeHz: hz })
    : state.lfos;
  return {
    ...state,
    lfos: nextLfos,
    synth: { ...state.synth, gateSec: clampedSec },
  };
}

function applyVoiceSnapshotState(state, s) {
  const p5 = Array.isArray(s.pos5d) ? s.pos5d : (Array.isArray(s.pos4d) ? [...s.pos4d, 0] : null);
  const base = {
    ...state,
    neuralVoice: s.voiceA || 'am_adam',
    neuralDialect: s.dialect || state.neuralDialect,
    neuralSpeed: clamp(0.6, 1.6, s.speed ?? 1.0),
    embed: {
      ...state.embed,
      includeWorld: Boolean(s.includeWorld),
      charYMode: s.charYMode || state.embed.charYMode || 'energy',
      seed: s.seed ?? 1337,
      perturbScale: s.perturbScale ?? 1.5,
      prosodyScale: s.prosodyScale ?? 1.0,
      metallicRing: s.metallicRing ?? 0.0,
      slurAmount: s.slurAmount ?? 1.0,
      timbreProsodyBias: s.timbreProsodyBias ?? 0,
      normLock: Boolean(s.normLock),
      mutateVec: { ...(s.mutateVec || { x: 0, y: 0, z: 0, mag: 0 }) },
    },
  };
  return p5 ? solvePos5DUpdate(base, p5, base.embed.includeWorld) : snapToStockVoice(base, base.neuralVoice);
}

function captureVoiceSnapshot(s) {
  const preview = computeEmbeddingPreview({
    voiceA: s.neuralVoice,
    embedConfig: selectCurrentEmbedConfig(s),
  });
  const vsBase = compareEmbeddings(preview.baseStyle, preview.style);
  return {
    vec: new Float32Array(preview.style),
    deltaSigma: vsBase.deltaSigma,
    snap: {
      voiceA: s.neuralVoice,
      dialect: s.neuralDialect,
      pos5d: [...s.embed.pos5d],
      charYMode: s.embed.charYMode,
      includeWorld: s.embed.includeWorld,
      voiceWeights: (s.embed.voiceWeights || []).map((vw) => ({ ...vw })),
      semanticExtrude: { ...s.embed.semanticExtrude },
      oodRadius: s.embed.oodRadius,
      mutateVec: { ...s.embed.mutateVec },
      seed: s.embed.seed,
      perturbScale: s.embed.perturbScale,
      prosodyScale: s.embed.prosodyScale,
      metallicRing: s.embed.metallicRing,
      slurAmount: s.embed.slurAmount,
      timbreProsodyBias: s.embed.timbreProsodyBias,
      normLock: s.embed.normLock,
      speed: s.neuralSpeed,
    },
  };
}

function saveCustomVoiceEntry(state) {
  const captured = captureVoiceSnapshot(state);
  const nextNum = state.customVoiceCounter + 1;
  const id = `v-${nextNum}`;
  const entry = {
    id,
    shortPin: `V${nextNum}`,
    label: formatCustomVoiceLabel(nextNum, captured.snap, captured.deltaSigma),
    vec: captured.vec,
    snap: captured.snap,
  };
  return {
    entry,
    nextState: {
      ...state,
      customVoiceCounter: nextNum,
      customVoices: [...state.customVoices, entry].slice(-16),
      activeCustomVoiceId: id,
    },
  };
}

function activateCachedSample(state, entry) {
  let next = { ...state, activeWavId: entry.id };
  if (entry.pcm && entry.sr) {
    next = { ...next, rawAudio: { pcm: entry.pcm, sr: entry.sr }, rawAvailable: true };
  }
  if (entry.wt) {
    next = { ...next, currentWt: entry.wt };
    if (entry.wt.durationSec) next = applyAutoFitTiming(next, entry.wt.durationSec);
  }
  if (entry.vec) {
    next = { ...next, lastGenVec: entry.vec };
  }
  return next;
}

function appendWavBankEntry(state, p) {
  const nextNum = state.wavCounter + 1;
  const wavId = `wav-${nextNum}`;
  const phraseShort = (p.text || 'robot voice').trim().slice(0, 14);
  const entry = {
    id: wavId,
    displayLabel: `#${nextNum} "${phraseShort}" · ${p.voiceTag}`,
    text: p.text,
    voiceTag: p.voiceTag,
    isFile: Boolean(p.isFile),
    customVoiceId: p.customVoiceId ?? null,
    voiceSnap: p.voiceSnap ?? null,
    vec: p.vec ?? null,
    pcm: p.pcm ?? null,
    sr: p.sr ?? null,
    wt: p.wt ?? null,
  };
  return {
    ...state,
    wavCounter: nextNum,
    wavBank: [...state.wavBank, entry].slice(-20),
    activeWavId: wavId,
  };
}

function recallCustomVoiceState(state, voiceId) {
  if (!voiceId) return { ...state, activeCustomVoiceId: null };
  const cv = state.customVoices.find((v) => v.id === voiceId);
  if (!cv) return state;

  let next = applyVoiceSnapshotState({ ...state, engineMode: 'neural' }, cv.snap);
  next = { ...next, activeCustomVoiceId: cv.id };

  const latest = selectLatestSampleForCustomVoice(next, cv.id);
  if (latest) {
    next = activateCachedSample(next, latest);
    if (latest.text === next.text) {
      next = { ...next, lastRenderedSig: selectNeuralSourceSig(next) };
    }
    return {
      ...next,
      status: { message: `VOICE ${cv.shortPin} · LOADED ${latest.displayLabel}`, busy: false },
    };
  }
  return {
    ...next,
    activeWavId: null,
    status: { message: `VOICE ${cv.label} SELECTED — CLICK GENERATE TO RENDER SAMPLE`, busy: false },
  };
}

function snapToStockVoiceState(state, voiceId, source = 'lab') {
  let base = source === 'lab' && state.engineMode !== 'neural'
    ? { ...state, engineMode: 'neural' }
    : state;
  let next = snapToStockVoice(base, voiceId);
  next = {
    ...next,
    activeCustomVoiceId: null,
    embed: { ...next.embed, mutateVec: { x: 0, y: 0, z: 0, mag: 0 } },
  };

  const latest = selectLatestSampleForStockVoice(next, voiceId);
  if (latest) {
    next = activateCachedSample(next, latest);
    if (latest.text === next.text) {
      next = { ...next, lastRenderedSig: selectNeuralSourceSig(next) };
    }
    return {
      ...next,
      status: { message: `VOICE: ${shortVoiceName(voiceId)} · LOADED ${latest.displayLabel}`, busy: false },
    };
  }

  const message = source === 'speech'
    ? `VOICE: ${shortVoiceName(voiceId)} — CLICK GENERATE TO RENDER SAMPLE`
    : `SNAP TO VOICE: ${shortVoiceName(voiceId)}`;
  return {
    ...next,
    activeWavId: null,
    status: { message, busy: false },
  };
}

export function reducer(state, action) {
  const p = action?.payload;

  switch (action?.type) {
    case 'SET_TAB':
      return { ...state, activeTab: p };

    case 'TOGGLE_PATCH_CARD':
      return { ...state, patchCardOpen: !state.patchCardOpen };

    case 'SET_ENGINE_MODE': {
      let status = state.status;
      if (p === 'synth') {
        status = { message: 'SYNTH DSP · LIVE', busy: false };
      } else if (p === 'file') {
        status = {
          message: state.rawAudio ? 'AUDIO SAMPLE READY · TWEAK EXTRACTOR LIVE' : 'CLICK ↑ LOAD AUDIO FILE TO IMPORT WAV/MP3',
          busy: false,
        };
      }
      return { ...state, engineMode: p, status };
    }

    case 'SET_WAVETABLE':
      return { ...state, currentWt: p };

    case 'SET_RAW_AUDIO':
      return { ...state, rawAudio: p, rawAvailable: Boolean(p?.pcm?.length) };

    case 'SET_TEXT':
    case 'SELECT_PRESET':
      return {
        ...state,
        text: p,
        phonemes: textToPhonemes(p),
        manualPhonemes: false,
      };

    case 'SET_PHONEMES_TEXT':
      return {
        ...state,
        phonemes: parsePhonemeString(p),
        manualPhonemes: true,
      };

    case 'RESET_PHONEMES':
      return {
        ...state,
        phonemes: textToPhonemes(state.text),
        manualPhonemes: false,
        phonemeAc: { open: false, matches: [], index: 0 },
      };

    case 'SET_ALGORITHM':
      return { ...state, algorithm: p };

    case 'SET_FORMAT':
      return { ...state, numFrames: p };

    case 'SET_ROOT': {
      const nextMidi = p === 734 ? 36 : (p === 367 ? 48 : state.lastMidi);
      return { ...state, frameSize: p, lastMidi: nextMidi };
    }

    case 'SET_CYCLES':
      return { ...state, cyclesPerSlice: p || 1 };

    case 'SET_MACRO':
      return { ...state, [p.key]: p.value };

    case 'SET_LAST_MIDI':
      return { ...state, lastMidi: p };

    case 'SET_AUTO_FIT_LFO':
      return { ...state, autoFitLfo: Boolean(p) };

    case 'SET_STATUS':
      return { ...state, status: { message: p.message, busy: Boolean(p.busy) } };

    case 'SET_GEN_PROGRESS':
      return { ...state, genProgress: { ...state.genProgress, ...p } };

    case 'SET_LOCAL_SERVER':
      return { ...state, localServerAvailable: Boolean(p) };

    case 'SET_NEURAL_DIALECT': {
      const nextDialect = p || 'auto';
      const lbl = DIALECT_OPTIONS.find((d) => d.id === nextDialect)?.label || nextDialect;
      return {
        ...state,
        neuralDialect: nextDialect,
        status: { message: `DIALECT: ${lbl.toUpperCase()}`, busy: false },
      };
    }

    case 'SET_NEURAL_SPEED':
      return { ...state, neuralSpeed: clamp(0.6, 1.6, Number(p) || 1.0) };

    case 'SET_NEURAL_MODE':
      return { ...state, neuralMode: p };

    case 'SET_NEURAL_MODEL':
      return { ...state, neuralModel: p };

    case 'SET_ADAPTIVE_FLUX':
      return { ...state, adaptiveFlux: Boolean(p) };

    case 'SET_GENERATING':
      return { ...state, isGeneratingNeural: Boolean(p) };

    case 'COMPLETE_NEURAL_GEN': {
      let next = {
        ...state,
        rawAudio: { pcm: p.pcm, sr: p.sr },
        rawAvailable: true,
        currentWt: p.wt || state.currentWt,
        isGeneratingNeural: false,
        genProgress: {
          ...state.genProgress,
          pct: 100,
          mode: 'done',
          timeText: `⏱ ${p.elapsedSec.toFixed(2)}s`,
          timeBusy: false,
          btnText: null,
        },
      };
      if (next.currentWt?.durationSec) {
        next = applyAutoFitTiming(next, next.currentWt.durationSec);
      }

      let voiceTag = shortVoiceName(next.neuralVoice);
      let voiceSnap;
      let vecCopy;
      if (selectIsEmbedModified(next)) {
        let cv = next.activeCustomVoiceId
          ? next.customVoices.find((v) => v.id === next.activeCustomVoiceId)
          : null;
        if (!cv) {
          const saved = saveCustomVoiceEntry(next);
          cv = saved.entry;
          next = saved.nextState;
        }
        voiceTag = cv.shortPin;
        voiceSnap = cv.snap;
        vecCopy = cv.vec;
      } else {
        const cap = captureVoiceSnapshot(next);
        voiceSnap = cap.snap;
        vecCopy = cap.vec;
      }

      next = appendWavBankEntry(next, {
        text: next.text,
        voiceTag,
        customVoiceId: next.activeCustomVoiceId,
        voiceSnap,
        vec: vecCopy,
        pcm: p.pcm,
        sr: p.sr,
        wt: next.currentWt,
      });

      return {
        ...next,
        lastGenVec: vecCopy,
        lastRenderedSig: selectNeuralSourceSig(next),
        status: { message: p.statusMessage, busy: false },
      };
    }

    case 'COMPLETE_FILE_IMPORT': {
      let next = {
        ...state,
        engineMode: 'file',
        rawAudio: { pcm: p.pcm, sr: p.sr },
        rawAvailable: true,
        currentWt: p.wt,
      };
      if (p.wt?.durationSec) {
        next = applyAutoFitTiming(next, p.wt.durationSec);
      }
      next = appendWavBankEntry(next, {
        text: p.baseName,
        voiceTag: 'FILE',
        isFile: true,
        pcm: p.pcm,
        sr: p.sr,
        wt: p.wt,
      });
      return {
        ...next,
        status: {
          message: `LOADED ${p.fileName} (${p.durationSec.toFixed(2)}s) · BANKED AS #${next.wavCounter}`,
          busy: false,
        },
      };
    }

    // ---- Synth & LFO ----
    case 'SET_SYNTH_PARAM':
      return { ...state, synth: { ...state.synth, ...p } };

    case 'SET_LFO': {
      const { idx, patch } = p;
      const nextLfos = state.lfos.with(idx, { ...state.lfos[idx], ...patch });
      const disableAutoFit = idx === 0 && patch.sync && patch.sync !== 'free' && state.autoFitLfo;
      return {
        ...state,
        lfos: nextLfos,
        autoFitLfo: disableAutoFit ? false : state.autoFitLfo,
      };
    }

    // ---- Sequencer ----
    case 'SEQ_SET_PLAYING':
      return {
        ...state,
        seq: {
          ...state.seq,
          playing: Boolean(p),
          currentStep: p ? state.seq.currentStep : -1,
        },
      };

    case 'SEQ_SET_BPM':
      return { ...state, seq: { ...state.seq, bpm: clamp(40, 220, Number(p) || 118) } };

    case 'SEQ_SET_LENGTH':
      return { ...state, seq: { ...state.seq, patternLength: p } };

    case 'SEQ_SET_CURRENT_STEP':
      return { ...state, seq: { ...state.seq, currentStep: p } };

    case 'SEQ_SET_STATUS':
      return {
        ...state,
        seq: {
          ...state.seq,
          statusText: p.text ?? DEFAULT_SEQ_HINT,
          statusLive: Boolean(p.isLive),
        },
      };

    case 'SEQ_TOGGLE_STEP': {
      const cur = state.seq.steps[p];
      if (!cur) return state;
      return {
        ...state,
        seq: {
          ...state.seq,
          steps: state.seq.steps.with(p, { ...cur, active: !cur.active }),
        },
      };
    }

    case 'SEQ_PATCH_STEP': {
      const { idx, patch } = p;
      const cur = state.seq.steps[idx];
      if (!cur) return state;
      return {
        ...state,
        seq: {
          ...state.seq,
          steps: state.seq.steps.with(idx, { ...cur, ...patch }),
        },
      };
    }

    case 'SEQ_RESET_STEP': {
      const cur = state.seq.steps[p];
      if (!cur) return state;
      return {
        ...state,
        seq: {
          ...state.seq,
          steps: state.seq.steps.with(p, { ...cur, active: true, startOffset: 0, velocity: 1.0 }),
        },
      };
    }

    case 'SEQ_CLEAR':
      return {
        ...state,
        seq: {
          ...state.seq,
          steps: state.seq.steps.map((s) => ({ ...s, active: false, startOffset: 0, velocity: 1.0 })),
        },
      };

    case 'SEQ_APPLY_GROOVE':
      return {
        ...state,
        seq: {
          ...state.seq,
          steps: state.seq.steps.map((s, idx) => {
            const g = GROOVE_PATTERN[idx % GROOVE_PATTERN.length];
            return { ...s, active: g.a, midi: g.m, startOffset: g.o, velocity: g.v };
          }),
        },
      };

    case 'SEQ_SET_STEPS':
      return {
        ...state,
        seq: { ...state.seq, steps: p },
      };

    // ---- 02:VOICE LAB & VOICE / WAV BANK ----
    case 'SET_EMBED_POS5D':
      return solvePos5DUpdate(state, p);

    case 'SET_EMBED_RANGE':
      return {
        ...state,
        embed: { ...state.embed, maxRange: clamp(1.2, 4.5, Number(p) || 2.6) },
      };

    case 'SET_EMBED_CHAR_Y_MODE':
      return {
        ...state,
        embed: { ...state.embed, charYMode: p === 'rhotic' ? 'rhotic' : 'energy' },
      };

    case 'SET_EMBED_HOVER_PIN':
      return state.embed.hoveredPinId === p
        ? state
        : { ...state, embed: { ...state.embed, hoveredPinId: p } };

    case 'SET_EMBED_INCLUDE_WORLD':
      return solvePos5DUpdate(state, state.embed.pos5d, Boolean(p));

    case 'SET_EMBED_MUTATE':
      return {
        ...state,
        embed: { ...state.embed, mutateVec: { ...p } },
      };

    case 'ZERO_EMBED_MUTATE':
      return {
        ...state,
        embed: { ...state.embed, mutateVec: { x: 0, y: 0, z: 0, mag: 0 } },
        status: { message: '2D ALIEN MUTATE ZEROED', busy: false },
      };

    case 'ROLL_EMBED_SEED':
      return {
        ...state,
        embed: { ...state.embed, seed: p },
        status: { message: `NEW MUTATE BASIS SEED #${p} · READY`, busy: false },
      };

    case 'SET_EMBED_PARAM':
      return {
        ...state,
        embed: { ...state.embed, ...p },
      };

    case 'APPLY_REGIME': {
      const preset = REGIME_PRESETS[p];
      if (!preset) return state;
      return {
        ...state,
        embed: { ...state.embed, ...preset },
        status: REGIME_STATUS[p] ? { message: REGIME_STATUS[p], busy: false } : state.status,
      };
    }

    case 'RESET_EMBED': {
      const snapped = snapToStockVoice(state, state.neuralVoice);
      return {
        ...snapped,
        activeCustomVoiceId: null,
        neuralDialect: 'auto',
        neuralSpeed: 1.0,
        embed: {
          ...snapped.embed,
          mutateVec: { x: 0, y: 0, z: 0, mag: 0 },
          perturbScale: 1.5,
          prosodyScale: 1.0,
          metallicRing: 0.0,
          slurAmount: 1.0,
          timbreProsodyBias: 0.0,
          normLock: false,
        },
        status: {
          message: `2D AXES & REGIMES RESET TO ${shortVoiceName(state.neuralVoice).toUpperCase()}`,
          busy: false,
        },
      };
    }

    case 'SAVE_CUSTOM_VOICE': {
      const { entry, nextState } = saveCustomVoiceEntry(state);
      return {
        ...nextState,
        status: { message: `SAVED CUSTOM VOICE ${entry.label}`, busy: false },
      };
    }

    case 'UPDATE_CUSTOM_VOICE': {
      if (!state.activeCustomVoiceId) return state;
      const cap = captureVoiceSnapshot(state);
      let updatedLabel = '';
      const customVoices = state.customVoices.map((cv) => {
        if (cv.id !== state.activeCustomVoiceId) return cv;
        const idxNum = parseInt(cv.shortPin.replace(/\D+/g, ''), 10) || 1;
        const label = cv.customName ? cv.label : formatCustomVoiceLabel(idxNum, cap.snap, cap.deltaSigma);
        updatedLabel = label;
        return { ...cv, vec: cap.vec, snap: cap.snap, label };
      });
      return {
        ...state,
        customVoices,
        status: updatedLabel ? { message: `UPDATED ${updatedLabel}`, busy: false } : state.status,
      };
    }

    case 'RENAME_CUSTOM_VOICE': {
      if (!state.activeCustomVoiceId || !p) return state;
      const cleanName = p.slice(0, 28);
      let renamedLabel = '';
      const customVoices = state.customVoices.map((cv) => {
        if (cv.id !== state.activeCustomVoiceId) return cv;
        renamedLabel = `${cv.shortPin} · ${cleanName}`;
        return { ...cv, customName: cleanName, label: renamedLabel };
      });
      return {
        ...state,
        customVoices,
        status: renamedLabel ? { message: `RENAMED ${renamedLabel}`, busy: false } : state.status,
      };
    }

    case 'DELETE_CUSTOM_VOICE': {
      if (!state.activeCustomVoiceId) return state;
      const target = state.customVoices.find((cv) => cv.id === state.activeCustomVoiceId);
      return {
        ...state,
        customVoices: state.customVoices.filter((cv) => cv.id !== state.activeCustomVoiceId),
        activeCustomVoiceId: null,
        status: target ? { message: `DELETED ${target.label}`, busy: false } : state.status,
      };
    }

    case 'SELECT_CUSTOM_VOICE':
      return recallCustomVoiceState(state, p);

    case 'SNAP_TO_VOICE':
      return snapToStockVoiceState(state, p.voiceId, p.source || 'lab');

    case 'SELECT_SPEECH_VOICE':
      return typeof p === 'string' && p.startsWith('voice:')
        ? recallCustomVoiceState(state, p.slice(6))
        : snapToStockVoiceState(state, p, 'speech');

    case 'RECALL_WAV': {
      const entry = state.wavBank.find((w) => w.id === p);
      if (!entry) return state;
      let next = {
        ...state,
        engineMode: entry.isFile ? 'file' : 'neural',
        text: entry.text || state.text,
        phonemes: entry.text ? textToPhonemes(entry.text) : state.phonemes,
        manualPhonemes: false,
      };
      if (entry.voiceSnap) next = applyVoiceSnapshotState(next, entry.voiceSnap);
      next = { ...next, activeCustomVoiceId: entry.customVoiceId || null };
      next = activateCachedSample(next, entry);
      if (!entry.isFile) {
        next = { ...next, lastRenderedSig: selectNeuralSourceSig(next) };
      }
      return {
        ...next,
        status: { message: `LOADED SAMPLE ${entry.displayLabel}`, busy: false },
      };
    }

    case 'TOGGLE_DRIFT_REF':
      return {
        ...state,
        driftRefMode: p ? p : (state.driftRefMode === 'base' ? 'prev' : 'base'),
      };

    case 'OPEN_NOTE_PICKER':
      return {
        ...state,
        notePicker: {
          stepIdx: p.stepIdx,
          octave: clamp(1, 5, Math.floor(p.midi / 12) - 1),
        },
      };

    case 'CLOSE_NOTE_PICKER':
      return { ...state, notePicker: { ...state.notePicker, stepIdx: -1 } };

    case 'SHIFT_PICKER_OCTAVE':
      return {
        ...state,
        notePicker: {
          ...state.notePicker,
          octave: clamp(1, 5, state.notePicker.octave + p),
        },
      };

    case 'PICK_NOTE': {
      const midi = p;
      const { stepIdx } = state.notePicker;
      let nextSteps = state.seq.steps;
      if (typeof stepIdx === 'number' && stepIdx >= 0 && nextSteps[stepIdx]) {
        nextSteps = nextSteps.with(stepIdx, { ...nextSteps[stepIdx], midi, active: true });
      }
      return {
        ...state,
        lastMidi: midi,
        seq: nextSteps === state.seq.steps ? state.seq : { ...state.seq, steps: nextSteps },
        notePicker: { ...state.notePicker, stepIdx: -1 },
      };
    }

    case 'SET_PHONEME_AC':
      return {
        ...state,
        phonemeAc: {
          open: Boolean(p.open),
          matches: p.matches ?? state.phonemeAc.matches,
          index: p.index ?? 0,
        },
      };

    case 'CLOSE_PHONEME_AC':
      return { ...state, phonemeAc: { open: false, matches: [], index: 0 } };

    default:
      return state;
  }
}
