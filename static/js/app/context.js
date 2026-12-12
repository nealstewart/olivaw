/**
 * Shared application state, runtime store, DOM references, views, and small UI helpers.
 */

import { AudioEngine, midiToName } from '../audio-engine.js';
import {
  WavetableMapView,
  OscilloscopeView,
  LfoScopeView,
  RawSampleView,
} from '../visualizers.js';
import { VOICE_SEMANTIC_META } from '../voice-vectors.js';
import { NEURAL_VOICES } from '../neural-wt.js';
import { getVoicePos5D } from '../voice-axes-2d.js';

export const PRESETS = [
  'robot voice',
  'digitakt',
  'hello world',
  'one two three',
  'acid techno',
  'future machine',
  'yes no',
  'system override',
];

export const NEURAL_MODES_WITH_SMOOTH = new Set(['world', 'schroeder', 'natural', 'spectral']);

export function trackerNoteName(midi) {
  const raw = midiToName(midi);
  return raw.length === 2 ? `${raw[0]}-${raw[1]}` : raw;
}

export function updateBipolarSlider(input) {
  const min = parseFloat(input.min);
  const max = parseFloat(input.max);
  const val = parseFloat(input.value);
  const pct = ((val - min) / (max - min)) * 100;
  const zeroPct = ((0 - min) / (max - min)) * 100;
  const start = Math.min(zeroPct, pct);
  const end = Math.max(zeroPct, pct);
  input.style.setProperty('--fill-start', `${start.toFixed(2)}%`);
  input.style.setProperty('--fill-end', `${end.toFixed(2)}%`);
}

export function rootLabelFor(frameSize) {
  if (frameSize === 367) return 'C3';
  if (frameSize === 734) return 'C2';
  return `${frameSize}smp`;
}

export function shortVoiceName(voiceId) {
  const meta = VOICE_SEMANTIC_META.find((m) => m.id === voiceId);
  if (meta) return meta.name;
  const found = NEURAL_VOICES.find((v) => v.id === voiceId);
  if (!found) return voiceId;
  return found.label.split(' ')[0];
}

export function queryDom() {
  const $ = (id) => document.getElementById(id);
  return {
    phrase: $('phrase-input'),
    phoneme: $('phoneme-input'),
    phonemeAcList: $('phoneme-ac-list'),
    resetPhonemes: $('btn-reset-phonemes'),
    algo: $('algo-select'),
    wtAlgo: $('wt-algo-select'),
    wtWavSelect: $('wt-wav-select'),
    wtInputBadge: $('wt-input-badge'),
    rawMonitorTitle: $('raw-monitor-title'),
    rawMonitorMeta: $('raw-monitor-meta'),
    btnGotoWt: $('btn-goto-wt'),
    algoDesc: $('algo-desc'),
    neuralVoice: $('neural-voice'),
    neuralDialect: $('neural-dialect'),
    embedDialect: $('embed-dialect'),
    neuralMode: $('neural-mode'),
    neuralModel: $('neural-model'),
    neuralFlux: $('neural-flux'),
    btnNeuralGen: $('btn-neural-gen'),
    btnNeuralRaw: $('btn-neural-raw'),
    neuralFile: $('neural-file-input'),
    neuralTime: $('neural-time'),
    neuralStatus: $('neural-status'),
    format: $('format-select'),
    root: $('root-select'),
    cycles: $('cycles-select'),
    btnTrig: $('btn-trig'),
    btnTopPitch: $('btn-top-pitch'),
    btnTopRaw: $('btn-top-raw'),
    exportSpecBadge: $('export-spec-badge'),
    sourceDirtyPill: $('source-dirty-pill'),
    ctlVoiceSpeed: $('ctl-voice-speed'),
    scopeInterpBadge: $('scope-interp-badge'),
    tabBtnEmbed: $('tab-btn-embed'),
    embedModeBanner: $('embed-mode-banner'),
    embedBannerMode: $('embed-banner-mode'),
    btnActivateNeural: $('btn-activate-neural'),
    embedPhrase: $('embed-phrase-input'),
    embedCustomVoiceSelect: $('embed-custom-voice-select'),
    btnEmbedUpdateVoice: $('btn-embed-update-voice'),
    btnEmbedRenameVoice: $('btn-embed-rename-voice'),
    btnEmbedDeleteVoice: $('btn-embed-delete-voice'),
    ctlAutoFitLfo: $('ctl-autofit-lfo'),
    btnDownload: $('btn-download'),
    btnPatchCard: $('btn-patch-card'),
    patchCard: $('patch-card'),
    patchMeta: $('patch-file-meta'),
    patchGrid: $('patch-card-grid'),
    presetChips: $('preset-chips'),

    // Macros
    knobFormant: $('knob-formant'),
    knobBright: $('knob-bright'),
    knobGrit: $('knob-grit'),
    knobSmooth: $('knob-smooth'),
    lblSmooth: $('lbl-smooth'),
    formant: $('ctl-formant'),
    bright: $('ctl-bright'),
    grit: $('ctl-grit'),
    smooth: $('ctl-smooth'),
    valFormant: $('val-formant'),
    valBright: $('val-bright'),
    valGrit: $('val-grit'),
    valSmooth: $('val-smooth'),

    // Voice / Filter / ADSR
    interp: $('ctl-interp'),
    pos: $('ctl-pos'),
    tune: $('ctl-tune'),
    fltType: $('ctl-flttype'),
    cutoff: $('ctl-cutoff'),
    reso: $('ctl-reso'),
    attack: $('ctl-attack'),
    decay: $('ctl-decay'),
    sustain: $('ctl-sustain'),
    release: $('ctl-release'),
    gate: $('ctl-gate'),
    adsrCanvas: $('canvas-adsr'),
    valPos: $('val-pos'),
    valTune: $('val-tune'),
    valCutoff: $('val-cutoff'),
    valReso: $('val-reso'),
    valAttack: $('val-attack'),
    valDecay: $('val-decay'),
    valSustain: $('val-sustain'),
    valRelease: $('val-release'),
    valGate: $('val-gate'),

    // Sequencer
    btnPlay: $('btn-play'),
    bpm: $('ctl-bpm'),
    btnClear: $('btn-seq-clear'),
    btnGroove: $('btn-seq-groove'),
    btnRand: $('btn-seq-rand'),
    seqStatus: $('seq-status'),
    seqGrid: $('seq-grid'),
    miniKbd: $('mini-kbd'),

    // Note picker popover
    npBackdrop: $('note-picker-backdrop'),
    npTitle: $('note-picker-title'),
    npOctLabel: $('np-oct-label'),
    npOctDown: $('np-oct-down'),
    npOctUp: $('np-oct-up'),
    npClose: $('np-close'),
    npKeys: $('note-picker-keys'),

    // 02:VOICE LAB tab refs
    embedVoiceA: $('embed-voice-a'),
    neuralWavSelect: $('neural-wav-select'),
    embedBuildSelect: $('embed-build-select'),
    embedModelSelect: $('embed-model-select'),
    btnEmbedSaveVoice: $('btn-embed-save-voice'),
    btnEmbedGen: $('btn-embed-gen'),
    embedTime: $('embed-time'),
    neuralProgressWrap: $('neural-progress-wrap'),
    neuralProgressFill: $('neural-progress-fill'),
    neuralProgressPct: $('neural-progress-pct'),
    embedProgressWrap: $('embed-progress-wrap'),
    embedProgressFill: $('embed-progress-fill'),
    embedProgressPct: $('embed-progress-pct'),
    btnDriftRef: $('btn-drift-ref'),
    driftZone: $('drift-zone'),
    driftNear: $('drift-near'),
    driftMain: $('drift-main'),
    driftSplit: $('drift-split'),
    driftPrev: $('drift-prev'),
    btnEmbedRaw: $('btn-embed-raw'),
    btnEmbedSeed: $('btn-embed-seed'),
    btnEmbedReset: $('btn-embed-reset'),
    valConstellationBlend: $('val-constellation-blend'),
    valXyIdentity: $('val-xy-identity'),
    titleXyCharacter: $('title-xy-character'),
    valXyCharacter: $('val-xy-character'),
    btnCenterIdentity: $('btn-center-identity'),
    btnCenterCharacter: $('btn-center-character'),
    ctlWorldVoices: $('ctl-world-voices'),
    btnMutateZero: $('btn-mutate-zero'),
    valOrbMutate: $('val-orb-mutate'),
    subOrbMutate: $('sub-orb-mutate'),
    ctlProsodyScale: $('ctl-prosody-scale'),
    valProsodyScale: $('val-prosody-scale'),
    ctlMetallicRing: $('ctl-metallic-ring'),
    valMetallicRing: $('val-metallic-ring'),
    ctlSlurAmount: $('ctl-slur-amount'),
    valSlurAmount: $('val-slur-amount'),
    ctlEmbedScale: $('ctl-embed-scale'),
    ctlEmbedBias: $('ctl-embed-bias'),
    ctlEmbedSpeed: $('ctl-embed-speed'),
    ctlEmbedNorm: $('ctl-embed-norm'),
    valEmbedScale: $('val-embed-scale'),
    valEmbedBias: $('val-embed-bias'),
    valEmbedSpeed: $('val-embed-speed'),
    embedTelemetry: $('embed-telemetry'),

    // LFO readouts
    lfoReadout0: $('lfo0-readout'),
    lfoReadout1: $('lfo1-readout'),
  };
}

export function createAppContext() {
  const DEFAULT_ADAM_META = VOICE_SEMANTIC_META.find((m) => m.id === 'am_adam') || VOICE_SEMANTIC_META[0];
  const DEFAULT_POS_5D = getVoicePos5D(DEFAULT_ADAM_META);

  const el = queryDom();
  const engine = new AudioEngine();

  const state = {
    engineMode: 'synth', // 'synth' | 'neural' | 'file'
    text: 'robot voice',
    phonemes: [],
    manualPhonemes: false,
    algorithm: 'formant_additive',
    neuralVoice: 'am_adam',
    neuralDialect: 'auto',
    neuralSpeed: 1.0,
    neuralMode: 'world',
    neuralModel: 'auto',
    adaptiveFlux: false,
    embed: {
      pos5d: [...DEFAULT_POS_5D],
      charYMode: 'energy', // 'energy' | 'rhotic'
      maxRange: 2.6,
      includeWorld: false,
      voiceWeights: [{ id: 'am_adam', name: 'Adam', weight: 1.0 }],
      semanticExtrude: { gender: 0, accent: 0, weight: 0, energy: 0, rhotic: 0 },
      oodRadius: Math.max(...DEFAULT_POS_5D.map(Math.abs)),
      mutateVec: { x: 0, y: 0, z: 0, mag: 0 },
      perturbScale: 1.5,
      prosodyScale: 1.0,
      metallicRing: 0.0,
      slurAmount: 1.0,
      timbreProsodyBias: 0.0,
      normLock: false,
      seed: 1337,
    },
    numFrames: 64,
    frameSize: 734,
    cyclesPerSlice: 1,
    formantShift: 0,
    brightness: 0.55,
    consonantGrit: 0.50,
    smoothing: 0.45,
    lastMidi: 36,
    autoFitLfo: true,
  };

  const runtime = {
    currentWt: null,
    lastNeuralAudio: null, // { pcm: Float32Array, sr: number }
    lastRenderedSig: null,
    isGeneratingNeural: false,
    customVoices: [],
    customVoiceCounter: 0,
    activeCustomVoiceId: null,
    wavBank: [],
    wavCounter: 0,
    activeWavId: null,
    isRecallingVoice: false,
    driftRefMode: 'base',
    lastGenVec: null,
  };

  const actions = {};

  const scopeView = new OscilloscopeView(document.getElementById('canvas-scope'));
  const wtView = new WavetableMapView(
    document.getElementById('canvas-wt'),
    (active, pos) => {
      engine.scrub(active, pos, state.lastMidi);
      if (active && runtime.currentWt) {
        scopeView.setActiveFrame(Math.round(pos * (runtime.currentWt.numFrames - 1)));
      }
    }
  );
  const lfoViews = [
    new LfoScopeView(document.getElementById('canvas-lfo-0'), '#cc4444'),
    new LfoScopeView(document.getElementById('canvas-lfo-1'), '#b8bdc7'),
  ];
  const rawSampleView = new RawSampleView(document.getElementById('canvas-raw-wave'), () => {
    if (state.engineMode === 'synth') {
      engine.trig({ midi: state.lastMidi });
    } else if (runtime.lastNeuralAudio) {
      actions.playRawTts?.();
    }
  });

  const ctx = {
    el,
    engine,
    state,
    runtime,
    views: {
      wtView,
      scopeView,
      lfoViews,
      rawSampleView,
      planeIdentity2D: null,
      planeCharacter2D: null,
      mutatePad2D: null,
      embedDriftView: null,
    },
    actions,

    activeAlgoKey() {
      if (state.engineMode === 'file') return `file_${state.neuralMode}`;
      return state.engineMode === 'neural' ? `neural_${state.neuralMode}` : state.algorithm;
    },

    setRawButtonsEnabled(enabled) {
      if (el.btnNeuralRaw) el.btnNeuralRaw.disabled = !enabled;
      if (el.btnEmbedRaw) el.btnEmbedRaw.disabled = !enabled;
      if (el.btnTopRaw) el.btnTopRaw.disabled = !enabled;
    },

    syncLastMidi(midi) {
      state.lastMidi = midi;
      if (el.btnTopPitch) {
        el.btnTopPitch.textContent = trackerNoteName(midi);
      }
    },

    updateStartFrameReadout() {
      if (!el.pos || !el.valPos) return;
      const v = parseFloat(el.pos.value) || 0;
      const maxIdx = Math.max(1, state.numFrames - 1);
      const idx = Math.round(v * maxIdx);
      const pad = state.numFrames >= 100 ? 3 : 2;
      el.valPos.textContent = `F${String(idx).padStart(pad, '0')}`;
    },

    computeNeuralSourceSig() {
      const e = state.embed;
      const r = (n) => Number(n || 0).toFixed(2);
      return [
        (state.text || '').trim().toLowerCase(),
        state.neuralDialect,
        r(state.neuralSpeed),
        state.neuralVoice,
        r(e.pos5d[0]), r(e.pos5d[1]), r(e.pos5d[2]), r(e.pos5d[3]), r(e.pos5d[4]),
        r(e.mutateVec.x), r(e.mutateVec.y),
        r(e.perturbScale),
        r(e.prosodyScale), r(e.metallicRing), r(e.slurAmount),
        r(e.timbreProsodyBias),
        e.normLock ? '1' : '0',
        String(e.seed),
      ].join('|');
    },

    updateNeuralDirtyState() {
      if (runtime.isGeneratingNeural) return;
      const isNeural = state.engineMode === 'neural';
      const isDirty = isNeural && (runtime.lastRenderedSig === null || ctx.computeNeuralSourceSig() !== runtime.lastRenderedSig);
      if (el.sourceDirtyPill) {
        el.sourceDirtyPill.classList.toggle('hidden', !isDirty || runtime.lastRenderedSig === null);
      }
      const label = isDirty && runtime.lastRenderedSig !== null ? '⚡ GENERATE SAMPLE *' : '⚡ GENERATE SAMPLE';
      if (el.btnNeuralGen) {
        el.btnNeuralGen.textContent = label;
        el.btnNeuralGen.classList.toggle('needs-render', isDirty && runtime.lastRenderedSig !== null);
      }
      if (el.btnEmbedGen) {
        el.btnEmbedGen.textContent = label;
        el.btnEmbedGen.classList.toggle('needs-render', isDirty && runtime.lastRenderedSig !== null);
      }
    },

    setNeuralStatus(msg, busy = false) {
      el.neuralStatus.textContent = msg;
      el.neuralStatus.classList.toggle('busy', busy);
      if (el.embedTelemetry) {
        el.embedTelemetry.textContent = msg;
        el.embedTelemetry.classList.toggle('busy', busy);
      }
    },

    syncPhraseInputs(val) {
      state.text = val;
      if (el.phrase && el.phrase.value !== val) el.phrase.value = val;
      if (el.embedPhrase && el.embedPhrase.value !== val) el.embedPhrase.value = val;
    },

    syncSpeedInputs(val) {
      const clamped = Math.max(0.6, Math.min(1.6, Number(val) || 1.0));
      state.neuralSpeed = clamped;
      if (el.ctlVoiceSpeed) el.ctlVoiceSpeed.value = clamped.toFixed(2);
      if (el.ctlEmbedSpeed) el.ctlEmbedSpeed.value = String(clamped);
      if (el.valEmbedSpeed) el.valEmbedSpeed.textContent = `${clamped.toFixed(2)}×`;
    },

    syncDialectInputs(val) {
      state.neuralDialect = val || 'auto';
      if (el.neuralDialect && el.neuralDialect.value !== state.neuralDialect) {
        el.neuralDialect.value = state.neuralDialect;
      }
      if (el.embedDialect && el.embedDialect.value !== state.neuralDialect) {
        el.embedDialect.value = state.neuralDialect;
      }
      ctx.updateNeuralDirtyState();
    },
  };

  return ctx;
}
