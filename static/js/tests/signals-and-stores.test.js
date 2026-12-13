/**
 * Comprehensive unit test suite for:
 *  - `core/signals.js` (`signal`, `computed`, glitch-free diamond `effect`, `batch`, `untracked`, cleanup/dispose)
 *  - `core/fp.js` (`pipe`, `clamp`)
 *  - `core/stores.js` & the 7 domain signal stores (`ui`, `samples`, `speech`, `voiceLab`, `wt`, `synth`, `seq`)
 */

import {
  assert,
  assertEqual,
  assertApprox,
  assertDeepEqual,
  describe,
  it,
} from './test-harness.js';
import { pipe, clamp } from '../core/fp.js';
import {
  signal,
  computed,
  effect,
  batch,
  untracked,
  isSignal,
} from '../core/signals.js';
import { createStudioStores } from '../core/stores.js';

function makeFakeWt(durationSec = 0.8, numFrames = 64, frameSize = 734) {
  return {
    data: new Float32Array(numFrames * frameSize),
    numFrames,
    frameSize,
    baseFrameSize: frameSize,
    sampleRate: 48000,
    rootHz: 65.4,
    durationSec,
    spans: [],
    timeline: [],
  };
}

// ============================================================================
// 1. Reactive Signal Graph Primitives (`core/signals.js` & `core/fp.js`)
// ============================================================================
describe('core/signals & core/fp reactive graph primitives', () => {
  it('composes functions left-to-right with pipe and clamps bounds', () => {
    const fn = pipe((x) => x + 2, (x) => x * 3);
    assertEqual(fn(4), 18);
    assertEqual(clamp(-1, 1, 2.5), 1);
    assertEqual(clamp(-1, 1, -3), -1);
    assertEqual(clamp(-1, 1, 0.4), 0.4);
  });

  it('evaluates computed signals lazily, caches Object.is results, and prunes dynamic branches', () => {
    const toggle = signal(true);
    const left = signal(10);
    const right = signal(99);
    let runs = 0;

    const picked = computed(() => {
      runs++;
      return toggle.value ? left.value : right.value;
    });

    assert(isSignal(toggle) && isSignal(picked), 'isSignal must recognize signals & computeds');
    assertEqual(runs, 0, 'computed must be lazy before first read');
    assertEqual(picked.value, 10);
    assertEqual(runs, 1);

    // Changing inactive `right` branch must NOT invalidate `picked`
    right.value = 200;
    assertEqual(picked.value, 10);
    assertEqual(runs, 1, 'inactive branch write must not recompute');

    // Flipping `toggle` switches active branch to `right` and unlinks `left`
    toggle.value = false;
    assertEqual(picked.value, 200);
    assertEqual(runs, 2);

    left.value = 555;
    assertEqual(picked.value, 200);
    assertEqual(runs, 2, 'pruned branch write must not recompute');
  });

  it('prevents diamond glitches, skips Object.is-unchanged computeds, batches writes, and cleans up disposed effects', () => {
    const base = signal(2);
    const doubled = computed(() => base.value * 2);
    const parity = computed(() => (doubled.value % 2 === 0 ? 'even' : 'odd'));

    const diamondSeen = [];
    const paritySeen = [];
    let cleanups = 0;

    const disposeDiamond = effect(() => {
      diamondSeen.push([base.value, doubled.value]);
      return () => { cleanups++; };
    });
    const disposeParity = effect(() => {
      paritySeen.push(parity.value);
    });

    assertDeepEqual(diamondSeen, [[2, 4]]);
    assertDeepEqual(paritySeen, ['even']);

    // Updating base -> doubled changes, diamond effect runs ONCE with consistent [3, 6],
    // while parity remains 'even' so parity effect does NOT re-run!
    base.value = 3;
    assertDeepEqual(diamondSeen, [[2, 4], [3, 6]], 'diamond effect must run once without intermediate glitch');
    assertEqual(cleanups, 1, 'effect cleanup must run before re-execution');
    assertDeepEqual(paritySeen, ['even'], 'effect downstream of Object.is-equal computed must not re-run');

    // Batching multiple writes coalesces effect runs into one flush
    batch(() => {
      base.value = 4;
      base.value = 5;
      base.value = 10;
    });
    assertDeepEqual(diamondSeen, [[2, 4], [3, 6], [10, 20]]);

    // untracked() reads without subscribing
    let untrackedRuns = 0;
    const other = signal('a');
    const disposeUntracked = effect(() => {
      untrackedRuns++;
      void untracked(() => other.value);
    });
    assertEqual(untrackedRuns, 1);
    other.value = 'b';
    assertEqual(untrackedRuns, 1, 'untracked read must not subscribe effect');

    disposeDiamond();
    disposeParity();
    disposeUntracked();
    assertEqual(cleanups, 3, 'dispose() must invoke latest cleanup function');
    base.value = 99;
    assertEqual(diamondSeen.length, 3, 'disposed effect must never fire again');
  });

  it('flushes re-entrant signal writes inside effects sequentially in FIFO order', () => {
    const tab = signal('speech');
    const seen = [];

    const d1 = effect(() => {
      seen.push(tab.value);
    });
    const d2 = effect(() => {
      if (tab.value === 'embed') {
        tab.value = 'wt';
      }
    });

    tab.value = 'embed';
    assertDeepEqual(seen, ['speech', 'embed', 'wt']);
    assertEqual(tab.value, 'wt');
    d1();
    d2();
  });
});

// ============================================================================
// 2. Telemetry Noise Gate & No-Op Short-Circuits
// ============================================================================
describe('domain store no-op guards & telemetry gating', () => {
  it('short-circuits redundant mutations without firing effects', () => {
    const s = createStudioStores();
    let hits = 0;
    const dispose = effect(() => {
      void s.synth.heldMidi.value;
      void s.wt.scrubbingPos.value;
      void s.samples.playheadFrac.value;
      void s.voiceLab.hoveredPinId.value;
      void s.voiceLab.customVoices.value;
      void s.ui.notePicker.value;
      void s.ui.phonemeAc.value;
      hits++;
    });
    assertEqual(hits, 1);

    s.synth.releaseKey();
    s.wt.setScrubPos(null);
    s.samples.setPlayhead(-1);
    s.voiceLab.setHoveredPin(null);
    s.voiceLab.updateCustomVoice();
    s.voiceLab.deleteCustomVoice();
    s.voiceLab.renameCustomVoice('Test');
    s.ui.closeNotePicker();
    s.ui.closePhonemeAc();

    assertEqual(hits, 1, 'no-op store methods must not notify subscribers');
    dispose();
  });

  it('gates synth.setTelemetry when off-tab or when delta is below 1e-4', () => {
    const s = createStudioStores(); // ui.activeTab === 'speech'
    let telemetryUpdates = 0;
    const dispose = effect(() => {
      void s.synth.telemetry.value;
      telemetryUpdates++;
    });
    assertEqual(telemetryUpdates, 1);

    const sampleT = {
      framePos: 12.5,
      activeFrame: 12,
      envVal: 0.8,
      lfo1: 0.4,
      lfo1Phase: 0.4,
      lfo1Done: false,
      lfo2: 0,
      lfo2Phase: 0.1,
      lfo2Done: false,
    };

    s.synth.setTelemetry(sampleT);
    assertEqual(telemetryUpdates, 1, 'must ignore telemetry on speech tab');

    s.ui.setTab('wt');
    s.synth.setTelemetry(sampleT);
    assertEqual(telemetryUpdates, 2, 'must accept telemetry on wt tab');
    assertEqual(s.synth.telemetry.value.activeFrame, 12);

    // Sub-epsilon jitter must short-circuit
    s.synth.setTelemetry({ ...sampleT, framePos: 12.50002, lfo1: 0.40001 });
    assertEqual(telemetryUpdates, 2, 'must ignore <1e-4 telemetry jitter');
    dispose();
  });
});

// ============================================================================
// 3. Speech, G2P Phonemes, Engine Mode & Format/Root
// ============================================================================
describe('speech, G2P phonemes & format/root workflows', () => {
  it('auto-computes G2P phonemes on setText and supports manual override + resetPhonemes', () => {
    const s = createStudioStores();
    assert(s.speech.phonemes.value.length > 0, 'initial state should pre-populate G2P phonemes');
    assertEqual(s.speech.manualPhonemes.value, false);

    s.speech.setText('digitakt');
    assertEqual(s.speech.text.value, 'digitakt');
    assertEqual(s.speech.phonemeText.value, 'D IH JH IH T AE K T');
    assertEqual(s.speech.manualPhonemes.value, false);

    s.speech.setPhonemesText('R OW B AA T');
    assertEqual(s.speech.manualPhonemes.value, true);
    assertEqual(s.speech.phonemeText.value, 'R OW B AA T');
    assertDeepEqual(s.speech.phonemes.value, ['R', 'OW', 'B', 'AA', 'T']);

    s.ui.setPhonemeAc({ open: true, matches: [{ sym: 'AA' }], index: 0 });
    s.speech.resetPhonemes();
    assertEqual(s.speech.manualPhonemes.value, false);
    assertEqual(s.speech.phonemeText.value, 'D IH JH IH T AE K T');
    assertEqual(s.ui.phonemeAc.value.open, false);
  });

  it('updates root frameSize and snaps lastMidi for C-2 (734) and C-3 (367) only', () => {
    const s = createStudioStores();
    s.setRoot(367);
    assertEqual(s.wt.frameSize.value, 367);
    assertEqual(s.synth.lastMidi.value, 48); // C-3

    s.synth.setLastMidi(55);
    s.setRoot(1024);
    assertEqual(s.wt.frameSize.value, 1024);
    assertEqual(s.synth.lastMidi.value, 55, '1024 frame size should preserve custom lastMidi');

    s.setRoot(734);
    assertEqual(s.synth.lastMidi.value, 36); // C-2
  });

  it('sets contextual status message on setEngineMode and setDialect', () => {
    const s = createStudioStores();
    s.speech.setEngineMode('file');
    assert(s.ui.status.value.message.includes('LOAD AUDIO FILE'), 'empty file mode should prompt upload');

    s.samples.setRawAudio({ pcm: new Float32Array(100), sr: 24000 });
    assertEqual(s.samples.rawAvailable.value, true);
    s.speech.setEngineMode('synth');
    assertEqual(s.ui.status.value.message, 'SYNTH DSP · LIVE');
    s.speech.setEngineMode('file');
    assert(s.ui.status.value.message.includes('AUDIO SAMPLE READY'), 'loaded file mode should report ready');

    s.speech.setDialect('en-gb');
    assertEqual(s.speech.neuralDialect.value, 'en-gb');
    assert(s.ui.status.value.message.startsWith('DIALECT:'), 'dialect change should update status');
  });
});

// ============================================================================
// 4. Synth, LFO & Auto-Fit Timing
// ============================================================================
describe('synth, LFO & auto-fit timing', () => {
  it('disables autoFitLfo only when LFO 0 is switched to a tempo-synced division', () => {
    const s = createStudioStores();
    assertEqual(s.synth.autoFitLfo.value, true);

    s.synth.patchLfo(1, { sync: '1/4' });
    assertEqual(s.synth.autoFitLfo.value, true);

    s.synth.patchLfo(0, { sync: 'free', freeHz: 2.5 });
    assertEqual(s.synth.autoFitLfo.value, true);
    assertApprox(s.synth.lfos.value[0].freeHz, 2.5);

    s.synth.patchLfo(0, { sync: '1/4' });
    assertEqual(s.synth.autoFitLfo.value, false);
    assertEqual(s.synth.lfos.value[0].sync, '1/4');
  });

  it('auto-fits gateSec and LFO 0 freeHz on completeFileImport when autoFitLfo is enabled', () => {
    const s = createStudioStores();
    const wt = makeFakeWt(1.25);
    s.completeFileImport({
      baseName: 'vox',
      fileName: 'vox.wav',
      durationSec: 1.25,
      pcm: new Float32Array(24000),
      sr: 24000,
      wt,
    });
    assertEqual(s.speech.engineMode.value, 'file');
    assertEqual(s.samples.activeId.value, 'wav-1');
    assertEqual(s.samples.active.value?.id, 'wav-1');
    assertApprox(s.synth.params.value.gateSec, 1.25);
    assertEqual(s.synth.lfos.value[0].sync, 'free');
    assertApprox(s.synth.lfos.value[0].freeHz, 0.8);

    const sNoFit = createStudioStores();
    const defaultGate = sNoFit.synth.params.value.gateSec;
    sNoFit.synth.setAutoFitLfo(false);
    sNoFit.completeFileImport({
      baseName: 'vox2',
      fileName: 'vox2.wav',
      durationSec: 2.0,
      pcm: new Float32Array(24000),
      sr: 24000,
      wt: makeFakeWt(2.0),
    });
    assertApprox(sNoFit.synth.params.value.gateSec, defaultGate);
    assertEqual(sNoFit.synth.lfos.value[0].sync, '1/2');
  });
});

// ============================================================================
// 5. Sequencer, Keyboard & Note Picker
// ============================================================================
describe('sequencer, keyboard & note picker', () => {
  it('clamps BPM, toggles/patches/resets steps, applies groove, and clears', () => {
    const s = createStudioStores();
    s.seq.setBpm(999);
    assertEqual(s.seq.bpm.value, 220);
    s.seq.setBpm(10);
    assertEqual(s.seq.bpm.value, 40);

    s.seq.clear();
    assert(s.seq.steps.value.every((st) => !st.active), 'clear() must deactivate all 32 steps');

    s.seq.toggleStep(3);
    assertEqual(s.seq.steps.value[3].active, true);

    s.seq.patchStep(3, { velocity: 0.42, startOffset: 0.75, midi: 60 });
    assertApprox(s.seq.steps.value[3].velocity, 0.42);
    assertApprox(s.seq.steps.value[3].startOffset, 0.75);
    assertEqual(s.seq.steps.value[3].midi, 60);

    s.seq.resetStep(3);
    assertEqual(s.seq.steps.value[3].active, true);
    assertApprox(s.seq.steps.value[3].velocity, 1.0);
    assertApprox(s.seq.steps.value[3].startOffset, 0.0);
    assertEqual(s.seq.steps.value[3].midi, 60, 'resetStep preserves step pitch');

    s.seq.applyGroove();
    assert(s.seq.steps.value.filter((st) => st.active).length > 4, 'groove activates rhythmic steps');

    s.seq.setPlaying(true);
    s.seq.setCurrentStep(7);
    assertEqual(s.seq.currentStep.value, 7);
    s.seq.setPlaying(false);
    assertEqual(s.seq.playing.value, false);
    assertEqual(s.seq.currentStep.value, -1);
  });

  it('handles global vs per-step pickNote and octave clamping', () => {
    const s = createStudioStores();

    s.ui.openNotePicker('global', 36);
    assertEqual(s.ui.notePicker.value.stepIdx, 'global');
    assertEqual(s.ui.notePicker.value.octave, 2);
    s.ui.shiftPickerOctave(-5);
    assertEqual(s.ui.notePicker.value.octave, 1);
    s.ui.shiftPickerOctave(99);
    assertEqual(s.ui.notePicker.value.octave, 5);

    const prevStep2 = s.seq.steps.value[2];
    s.pickNote(52);
    assertEqual(s.synth.lastMidi.value, 52);
    assertEqual(s.ui.notePicker.value.stepIdx, -1);
    assertEqual(s.seq.steps.value[2], prevStep2, 'global pickNote must not mutate steps');

    s.seq.clear();
    s.ui.openNotePicker(5, 48);
    s.pickNote(55);
    assertEqual(s.synth.lastMidi.value, 55);
    assertEqual(s.seq.steps.value[5].active, true);
    assertEqual(s.seq.steps.value[5].midi, 55);
    assertEqual(s.ui.notePicker.value.stepIdx, -1);
  });

  it('tracks heldMidi for pressKey and releaseKey', () => {
    const s = createStudioStores();
    s.synth.pressKey(43);
    assertEqual(s.synth.lastMidi.value, 43);
    assertEqual(s.synth.heldMidi.value, 43);
    s.synth.releaseKey();
    assertEqual(s.synth.heldMidi.value, null);
    assertEqual(s.synth.lastMidi.value, 43);
  });
});

// ============================================================================
// 6. Voice Lab 5D Space, Custom Voices, Neural Generation & Sample Bank Recalls
// ============================================================================
describe('Voice Lab, Custom Voices & Sample Bank lifecycle', () => {
  it('solves 5D blends, clamps OOD coordinates, applies regimes, and resets cleanly', () => {
    const s = createStudioStores();
    assertEqual(s.voiceLab.isModified.value, false);

    s.voiceLab.setPos5d([9.0, -8.0, 0.5, -0.4, 0.2]);
    assertEqual(s.voiceLab.pos5d.value[0], 4.5);
    assertEqual(s.voiceLab.pos5d.value[1], -4.5);
    assertEqual(s.voiceLab.maxRange.value, 4.5);
    assert(s.voiceLab.oodRadius.value > 1.05);
    assertEqual(s.voiceLab.isModified.value, true);

    s.voiceLab.applyRegime('robot');
    assertEqual(s.voiceLab.prosodyScale.value, 0.0);
    assert(s.ui.status.value.message.includes('ROBOT MONOTONE'));

    s.voiceLab.setMutateVec({ x: 0.8, y: -0.6, z: 0, mag: 1.0 });
    s.voiceLab.zeroMutate();
    assertEqual(s.voiceLab.mutateVec.value.mag, 0);

    s.voiceLab.rollSeed(4242);
    assertEqual(s.voiceLab.seed.value, 4242);

    s.voiceLab.reset();
    assertEqual(s.voiceLab.prosodyScale.value, 1.0);
    assertEqual(s.voiceLab.activeCustomVoiceId.value, null);
    assertEqual(s.voiceLab.isModified.value, false);
  });

  it('manages custom voice save, update, rename (preserving customName), and delete', () => {
    const s = createStudioStores();
    s.voiceLab.applyRegime('metallic');
    s.voiceLab.saveCustomVoice();
    assertEqual(s.voiceLab.customVoices.value.length, 1);
    assertEqual(s.voiceLab.activeCustomVoiceId.value, 'v-1');
    assert(s.voiceLab.customVoices.value[0].label.startsWith('V1 · '));

    s.voiceLab.renameCustomVoice('Cyber Deck Voice');
    assertEqual(s.voiceLab.customVoices.value[0].label, 'V1 · Cyber Deck Voice');

    s.voiceLab.applyRegime('mumble');
    s.voiceLab.updateCustomVoice();
    assertEqual(s.voiceLab.customVoices.value[0].label, 'V1 · Cyber Deck Voice');
    assertApprox(s.voiceLab.customVoices.value[0].snap.slurAmount, 2.45);

    s.voiceLab.deleteCustomVoice();
    assertEqual(s.voiceLab.customVoices.value.length, 0);
    assertEqual(s.voiceLab.activeCustomVoiceId.value, null);
  });

  it('auto-saves V1 and activates wav-1 in samples store on completeNeuralGen, and tracks isDirty', () => {
    const s = createStudioStores();
    s.speech.setEngineMode('neural');
    s.voiceLab.applyRegime('robot');

    const wt1 = makeFakeWt(0.95);
    s.completeNeuralGen({
      pcm: new Float32Array(22800),
      sr: 24000,
      wt: wt1,
      elapsedSec: 0.62,
      statusMessage: 'DONE · INT8/LOCAL-PY · 0.62s',
    });

    assertEqual(s.speech.isGenerating.value, false);
    assertEqual(s.samples.rawAvailable.value, true);
    assertEqual(s.wt.currentWt.value, wt1);
    assertEqual(s.voiceLab.activeCustomVoiceId.value, 'v-1');
    assertEqual(s.samples.activeId.value, 'wav-1');
    assertEqual(s.samples.active.value?.id, 'wav-1');
    assertEqual(s.samples.bank.value.length, 1);
    assert(s.samples.bank.value[0].displayLabel.includes('V1'));
    assertEqual(s.voiceLab.isDirty.value, false);

    s.speech.setText('acid techno');
    assertEqual(s.voiceLab.isDirty.value, true);
    s.speech.setText('robot voice');
    assertEqual(s.voiceLab.isDirty.value, false);

    s.speech.setText('acid techno');
    s.voiceLab.applyRegime('metallic');
    const wt2 = makeFakeWt(1.1);
    s.completeNeuralGen({
      pcm: new Float32Array(26400),
      sr: 24000,
      wt: wt2,
      elapsedSec: 0.55,
      statusMessage: 'DONE · #2',
    });
    assertEqual(s.samples.activeId.value, 'wav-2');
    assertEqual(s.wt.currentWt.value, wt2);
    assertApprox(s.samples.bank.value[1].voiceSnap.metallicRing, 8.8, 1e-4);
  });

  it('recalls cached samples atomically across snapToVoice, selectSpeechVoice, and recallWav', () => {
    const s = createStudioStores();
    s.speech.setEngineMode('neural');

    const wtAdam = makeFakeWt(0.9);
    s.completeNeuralGen({
      pcm: new Float32Array(20000),
      sr: 24000,
      wt: wtAdam,
      elapsedSec: 0.5,
      statusMessage: 'DONE ADAM',
    });
    assertEqual(s.voiceLab.customVoices.value.length, 0);
    assertEqual(s.samples.activeId.value, 'wav-1');

    s.speech.setText('future');
    s.voiceLab.applyRegime('robot');
    const wtV1 = makeFakeWt(0.75);
    s.completeNeuralGen({
      pcm: new Float32Array(18000),
      sr: 24000,
      wt: wtV1,
      elapsedSec: 0.45,
      statusMessage: 'DONE V1',
    });
    assertEqual(s.voiceLab.activeCustomVoiceId.value, 'v-1');
    assertEqual(s.samples.activeId.value, 'wav-2');

    s.snapToVoice('bf_emma', 'lab');
    assertEqual(s.speech.neuralVoice.value, 'bf_emma');
    assertEqual(s.voiceLab.activeCustomVoiceId.value, null);
    assertEqual(s.samples.activeId.value, null);
    assertEqual(s.samples.active.value, null);

    s.snapToVoice('am_adam', 'lab');
    assertEqual(s.samples.activeId.value, 'wav-1');
    assertEqual(s.wt.currentWt.value, wtAdam);

    s.selectSpeechVoice('voice:v-1');
    assertEqual(s.voiceLab.activeCustomVoiceId.value, 'v-1');
    assertEqual(s.samples.activeId.value, 'wav-2');
    assertEqual(s.wt.currentWt.value, wtV1);
    assertEqual(s.voiceLab.prosodyScale.value, 0.0);

    s.recallWav('wav-1');
    assertEqual(s.samples.activeId.value, 'wav-1');
    assertEqual(s.speech.text.value, 'robot voice');
    assertEqual(s.voiceLab.activeCustomVoiceId.value, null);
    assertEqual(s.wt.currentWt.value, wtAdam);
    assertEqual(s.voiceLab.isDirty.value, false);
  });
});

// ============================================================================
// 7. Computed Signal Reference Stability & Edge-Case Guards
// ============================================================================
describe('computed signal reference stability & boundary guards', () => {
  it('preserves computed reference identity across 60 Hz telemetry & hover ticks', () => {
    const s = createStudioStores();
    s.ui.setTab('wt');
    s.wt.setWavetable(makeFakeWt(0.8));
    s.voiceLab.saveCustomVoice();

    const pins1 = s.voiceLab.customPins.value;
    const blend1 = s.voiceLab.planeBlend.value;
    const patch1 = s.wt.patchModel.value;
    const drift1 = s.voiceLab.drift.value;

    s.synth.setTelemetry({
      framePos: 22.4,
      activeFrame: 22,
      envVal: 0.9,
      lfo1: 0.35,
      lfo1Phase: 0.35,
      lfo1Done: false,
      lfo2: 0,
      lfo2Phase: 0,
      lfo2Done: false,
    });
    s.voiceLab.setHoveredPin('am_adam');

    assertEqual(s.voiceLab.drift.value, drift1, 'drift computed must not recompute on telemetry or pin hover');
    assertEqual(s.wt.patchModel.value, patch1, 'patchModel computed must preserve reference on telemetry');
    assertEqual(s.voiceLab.customPins.value, pins1, 'customPins computed must preserve array identity');
    assertEqual(s.voiceLab.planeBlend.value, blend1, 'planeBlend computed must preserve object identity');
  });

  it('enforces clamping, ring buffer caps (16 voices / 20 samples), and out-of-bounds guards', () => {
    const s = createStudioStores();

    assertEqual(s.ui.patchCardOpen.value, false);
    s.ui.togglePatchCard();
    assertEqual(s.ui.patchCardOpen.value, true);

    assertEqual(s.voiceLab.driftRefMode.value, 'base');
    s.voiceLab.toggleDriftRef();
    assertEqual(s.voiceLab.driftRefMode.value, 'prev');
    s.voiceLab.toggleDriftRef('base');
    assertEqual(s.voiceLab.driftRefMode.value, 'base');

    s.voiceLab.setCharYMode('rhotic');
    assertEqual(s.voiceLab.charYMode.value, 'rhotic');
    s.voiceLab.setCharYMode('bogus');
    assertEqual(s.voiceLab.charYMode.value, 'energy');

    s.voiceLab.setIncludeWorld(false);
    s.snapToVoice('ff_siwis', 'lab');
    assertEqual(s.voiceLab.includeWorld.value, true, 'snapping to world voice auto-enables includeWorld');

    s.speech.setSpeed(9.9);
    assertApprox(s.speech.neuralSpeed.value, 1.6);
    s.speech.setSpeed(0.1);
    assertApprox(s.speech.neuralSpeed.value, 0.6);

    s.voiceLab.setMaxRange(0.2);
    assertApprox(s.voiceLab.maxRange.value, 1.2);
    s.voiceLab.setMaxRange(9.9);
    assertApprox(s.voiceLab.maxRange.value, 4.5);

    const beforeSteps = s.seq.steps.value;
    s.seq.toggleStep(99);
    s.seq.patchStep(-1, { active: true });
    s.seq.resetStep(500);
    assertEqual(s.seq.steps.value, beforeSteps, 'out-of-bounds step indices must be pure no-ops');

    s.voiceLab.saveCustomVoice();
    s.voiceLab.renameCustomVoice('');
    s.voiceLab.renameCustomVoice('ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890');
    assertEqual(s.voiceLab.customVoices.value[0].customName.length, 28);

    const sCap = createStudioStores();
    for (let i = 0; i < 20; i++) sCap.voiceLab.saveCustomVoice();
    assertEqual(sCap.voiceLab.customVoices.value.length, 16);
    assertEqual(sCap.voiceLab.customVoices.value[0].id, 'v-5');
    assertEqual(sCap.voiceLab.customVoices.value[15].id, 'v-20');

    const wt = makeFakeWt(0.5);
    for (let i = 0; i < 24; i++) {
      sCap.completeFileImport({
        baseName: `s${i + 1}`,
        fileName: `s${i + 1}.wav`,
        durationSec: 0.5,
        pcm: new Float32Array(100),
        sr: 24000,
        wt,
      });
    }
    assertEqual(sCap.samples.bank.value.length, 20);
    assertEqual(sCap.samples.bank.value[0].id, 'wav-5');
    assertEqual(sCap.samples.bank.value[19].id, 'wav-24');
    assertEqual(sCap.samples.activeId.value, 'wav-24');

    sCap.wt.setMacro('formantShift', -5.5);
    sCap.wt.setMacro('brightness', 0.82);
    sCap.wt.setMacro('consonantGrit', 0.31);
    sCap.wt.setMacro('smoothing', 0.77);
    assertApprox(sCap.wt.formantShift.value, -5.5);
    assertApprox(sCap.wt.brightness.value, 0.82);
    assertApprox(sCap.wt.consonantGrit.value, 0.31);
    assertApprox(sCap.wt.smoothing.value, 0.77);
  });
});
