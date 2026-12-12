/**
 * Unit tests for the Imperative Studio Controller (`app/effects.js`)
 * and async Neural Synthesis controller (`app/neural-controller.js`).
 *
 * Pure ES module tests (zero DOM dependency — runs in both Browser & CLI runners).
 */

import {
  assert,
  assertEqual,
  assertApprox,
  assertDeepEqual,
  describe,
  it,
} from './test-harness.js';
import { PRESETS } from '../core/state.js';
import { createStudioStores } from '../core/stores.js';
import { createWavetableSync } from '../app/wavetable.js';
import { createStudioController } from '../app/effects.js';
import { createNeuralController } from '../app/neural-controller.js';

function makeFakeWt(numFrames = 64, frameSize = 734) {
  return {
    data: new Float32Array(numFrames * frameSize),
    numFrames,
    frameSize,
    sampleRate: 48000,
    rootHz: 65.4,
    durationSec: 0.5,
    spans: [],
    timeline: [],
  };
}

function makeTestRig(overrides = {}) {
  const calls = [];
  let decodeFn = overrides.decodeAudioData || (async () => ({
    length: 4,
    sampleRate: 24000,
    duration: 0.25,
    numberOfChannels: 2,
    getChannelData: (ch) => (ch === 0
      ? new Float32Array([0.8, -0.8, 0.4, -0.4])
      : new Float32Array([0.2, -0.2, 0.0, -0.4])),
  }));

  const audio = {
    ensureStarted: async () => ({
      currentTime: 0,
      destination: {},
      decodeAudioData: (buf) => decodeFn(buf),
    }),
    trig: (opts) => { calls.push(['trig', opts]); },
    release: () => { calls.push(['release']); },
    scrub: (active, pos, midi) => { calls.push(['scrub', active, pos, midi]); },
    startSequencer: async () => { calls.push(['startSeq']); },
    stopSequencer: () => { calls.push(['stopSeq']); },
  };

  const stores = createStudioStores();
  const wtSync = createWavetableSync(stores);

  const mockNeural = overrides.useRealNeural
    ? undefined
    : {
        probeServer: () => { calls.push(['probeServer']); },
        refreshAutoModelBadge: async () => { calls.push(['refreshBadge']); },
        runNeuralGenerate: async () => { calls.push(['runNeuralGenerate']); },
        playRawTts: async () => { calls.push(['playRawTts']); },
      };

  const exports = [];
  let promptReply = null;
  let rngIdx = 0;
  const rngSeq = [0.1, 0.5, 0.2, 0.3, 0.6, 0.9, 0.1, 0.4, 0.8];

  const studio = createStudioController(
    { stores, audio, wtSync },
    {
      ...(mockNeural ? { neural: mockNeural } : {}),
      downloadWav: (wt, meta) => exports.push({ numFrames: wt.numFrames, meta }),
      extractWt: overrides.extractWt || ((opts) => {
        calls.push(['extractWt', opts.pcm[0], opts.sr, opts.numFrames]);
        return makeFakeWt(opts.numFrames, opts.frameSize);
      }),
      promptFn: (msg, def) => {
        calls.push(['prompt', msg, def]);
        return promptReply;
      },
      rng: () => {
        const v = rngSeq[rngIdx % rngSeq.length];
        rngIdx++;
        return v;
      },
      ...overrides.deps,
    }
  );

  return {
    stores,
    studio,
    audio,
    wtSync,
    calls,
    exports,
    setPromptReply: (val) => { promptReply = val; },
    setDecodeFn: (fn) => { decodeFn = fn; },
  };
}

async function withSilencedConsoleError(fn) {
  const logged = [];
  const orig = console.error;
  console.error = (...args) => logged.push(args);
  try {
    await fn(logged);
  } finally {
    console.error = orig;
  }
}

describe('app/effects — Studio Controller synchronous & audio I/O commands', () => {
  it('routes trig, pressNote, scrubWt, playRaw, and rawWaveClick', () => {
    const rig = makeTestRig();
    const { stores, studio, calls } = rig;
    calls.length = 0;

    studio.trig();
    assertDeepEqual(calls, [['trig', { midi: 36 }]]);

    calls.length = 0;
    studio.pressNote(55);
    assertEqual(stores.synth.lastMidi.value, 55);
    assertEqual(stores.synth.heldMidi.value, 55);
    assertDeepEqual(calls, [['trig', { midi: 55, held: false }]]);

    calls.length = 0;
    studio.scrubWt(0.4);
    studio.scrubWt(null);
    assertDeepEqual(calls, [
      ['scrub', true, 0.4, 55],
      ['scrub', false, 0, 55],
    ]);

    calls.length = 0;
    studio.playRaw();
    assertDeepEqual(calls, [['playRawTts']]);

    calls.length = 0;
    studio.rawWaveClick();
    assertDeepEqual(calls, [['trig', { midi: 55 }]]);

    studio.setEngineMode('neural');
    calls.length = 0;
    studio.rawWaveClick();
    assertEqual(calls.length, 0, 'must not play raw TTS when rawAudio is null');

    stores.completeNeuralGen({
      pcm: new Float32Array(100),
      sr: 24000,
      wt: makeFakeWt(),
      elapsedSec: 0.2,
      statusMessage: 'OK',
    });
    calls.length = 0;
    studio.rawWaveClick();
    assertDeepEqual(calls, [['playRawTts']]);
    rig.wtSync.dispose();
  });

  it('toggles sequencer transport start/stop via togglePlay', async () => {
    const rig = makeTestRig();
    const { stores, studio, calls } = rig;
    calls.length = 0;

    assertEqual(stores.seq.playing.value, false);
    await studio.togglePlay();
    assertEqual(stores.seq.playing.value, true);
    assertDeepEqual(calls, [['startSeq']]);

    calls.length = 0;
    await studio.togglePlay();
    assertEqual(stores.seq.playing.value, false);
    assertDeepEqual(calls, [['stopSeq']]);
    rig.wtSync.dispose();
  });

  it('handles selectPreset in synth vs neural mode and auditions pickNote & cached sample recall', () => {
    const rig = makeTestRig();
    const { stores, studio, calls } = rig;
    calls.length = 0;

    studio.selectPreset(PRESETS[1]);
    assert(stores.wt.currentWt.value !== null, 'selectPreset in synth mode must populate currentWt');
    assert(calls.some((c) => c[0] === 'trig'), 'selectPreset in synth mode must audition synth');

    studio.setEngineMode('neural');
    calls.length = 0;
    studio.selectPreset(PRESETS[2]);
    assertDeepEqual(calls, [['runNeuralGenerate']]);

    stores.ui.openNotePicker('global', 48);
    calls.length = 0;
    studio.pickNote(60);
    assertDeepEqual(calls, [['trig', { midi: 60 }]]);

    stores.seq.patchStep(2, { startOffset: 0.35 });
    stores.ui.openNotePicker(2, 48);
    calls.length = 0;
    studio.pickNote(52);
    assertDeepEqual(calls, [['trig', { midi: 52, startOffset: 0.35 }]]);

    const wt1 = makeFakeWt();
    const wt2 = makeFakeWt();
    stores.speech.setText('one');
    stores.completeNeuralGen({ pcm: new Float32Array(64), sr: 24000, wt: wt1, elapsedSec: 0.1, statusMessage: '1' });
    stores.speech.setText('two');
    stores.completeNeuralGen({ pcm: new Float32Array(64), sr: 24000, wt: wt2, elapsedSec: 0.1, statusMessage: '2' });

    calls.length = 0;
    studio.recallWav('wav-1');
    assertEqual(stores.wt.currentWt.value, wt1);
    assertEqual(calls.length, 1);
    assertEqual(calls[0][0], 'trig');

    calls.length = 0;
    studio.recallWav('wav-1');
    assertEqual(calls.length, 0, 'recalling already-active wavetable must not re-trigger audio');
    rig.wtSync.dispose();
  });

  it('exports .WAV metadata, prompts for custom voice rename, and randomizes steps strictly within patternLength', () => {
    const rig = makeTestRig();
    const { stores, studio, wtSync, exports, setPromptReply } = rig;

    studio.exportWav();
    assertEqual(exports.length, 0);

    wtSync.rebuildNow();
    studio.exportWav();
    assertEqual(exports.length, 1);
    assertEqual(exports[0].numFrames, 64);
    assertEqual(exports[0].meta.rootLabel, 'C2');
    assertEqual(exports[0].meta.cyclesPerSlice, 1);

    stores.voiceLab.saveCustomVoice();
    setPromptReply('  Cyber Choir  ');
    studio.promptRenameVoice();
    assertEqual(stores.voiceLab.customVoices.value[0].customName, 'Cyber Choir');

    setPromptReply('   ');
    studio.promptRenameVoice();
    assertEqual(stores.voiceLab.customVoices.value[0].customName, 'Cyber Choir');

    setPromptReply(null);
    studio.promptRenameVoice();
    assertEqual(stores.voiceLab.customVoices.value[0].customName, 'Cyber Choir');

    stores.seq.setLength(8);
    const beforeSteps = stores.seq.steps.value;
    studio.randomizeSeq();
    const afterSteps = stores.seq.steps.value;
    const minorScale = new Set([43, 46, 48, 50, 51, 53, 55, 58, 60]);

    for (let i = 0; i < 8; i++) {
      assert(afterSteps[i] !== beforeSteps[i], `step ${i} inside patternLength must be replaced`);
      assert(minorScale.has(afterSteps[i].midi), `step ${i} midi ${afterSteps[i].midi} must be in minor scale`);
      assert(afterSteps[i].velocity >= 0.55 && afterSteps[i].velocity <= 1.0);
      assert(afterSteps[i].startOffset >= 0 && afterSteps[i].startOffset <= 0.75);
    }
    for (let i = 8; i < 32; i++) {
      assertEqual(afterSteps[i], beforeSteps[i], `step ${i} >= patternLength must remain untouched`);
    }
    wtSync.dispose();
  });
});

describe('app/effects & neural-controller — async audio import & neural generation (happy + error paths)', () => {
  it('importAudioFile downmixes stereo to mono, extracts wavetable, commits sample, and triggers audition', async () => {
    const rig = makeTestRig();
    const { stores, studio, calls } = rig;
    calls.length = 0;

    await studio.importAudioFile({
      name: 'vocoder_take.wav',
      arrayBuffer: async () => new ArrayBuffer(16),
    });

    assertEqual(stores.speech.engineMode.value, 'file');
    assertEqual(stores.samples.bank.value[0].text, 'vocoder_take');
    assertEqual(stores.samples.bank.value[0].isFile, true);
    assert(stores.ui.status.value.message.startsWith('LOADED vocoder_take.wav'));
    assertEqual(stores.samples.activeId.value, 'wav-1');
    assertEqual(stores.ui.status.value.busy, false);

    const extractCall = calls.find((c) => c[0] === 'extractWt');
    assert(Boolean(extractCall), 'extractWt must be called');
    assertApprox(extractCall[1], 0.5, 1e-6);
    assert(calls.some((c) => c[0] === 'trig'), 'must trigger audition after file import');
    rig.wtSync.dispose();
  });

  it('importAudioFile error path resets ui.status.busy to false', async () => {
    const rig = makeTestRig();
    const { stores, studio } = rig;
    rig.setDecodeFn(async () => {
      throw new Error('Corrupt WAV header');
    });

    await withSilencedConsoleError(async (logged) => {
      await studio.importAudioFile({
        name: 'broken.wav',
        arrayBuffer: async () => new ArrayBuffer(8),
      });
      assertEqual(logged.length, 1);
    });

    assertEqual(stores.ui.status.value.message, 'AUDIO LOAD ERR: Corrupt WAV header');
    assertEqual(stores.ui.status.value.busy, false);
    rig.wtSync.dispose();
  });

  it('createNeuralController streams progress phases, commits sample, and updates server badge', async () => {
    const stores = createStudioStores();
    const trigCalls = [];
    const fakeWt = makeFakeWt();

    const neural = createNeuralController(
      {
        stores,
        audio: {
          ensureStarted: async () => ({}),
          trig: (opts) => trigCalls.push(opts),
        },
      },
      {
        probeFn: async () => ({ available: true }),
        resolveFn: async () => ({ device: 'local-py', dtype: 'fp32', mobile: false, mt: true, threads: 4 }),
        synthesizeFn: async (opts) => {
          opts.onProgress({ message: 'DL', phase: 'download', pct: 50 });
          opts.onProgress({ message: 'INIT', phase: 'init' });
          opts.onProgress({ message: 'INFER', phase: 'infer' });
          opts.onProgress({ message: 'EXTRACT', phase: 'extract', pct: 100 });
          return {
            pcm: new Float32Array(4800),
            sr: 24000,
            wt: fakeWt,
            dtype: 'fp32',
            device: 'local-py',
            embedTelemetry: { deltaSigma: 1.25, normL2: 14.2 },
          };
        },
      }
    );

    await neural.probeServer();
    assertEqual(stores.speech.localServerAvailable.value, true);

    await neural.refreshAutoModelBadge();
    assertEqual(stores.ui.status.value.message, 'LOCAL SERVER · FP32 / PYTHON ONNX');
    assertEqual(stores.ui.status.value.busy, false);

    await neural.runNeuralGenerate();
    assertEqual(stores.speech.engineMode.value, 'neural');
    assertEqual(stores.speech.isGenerating.value, false);
    assertEqual(stores.samples.activeId.value, 'wav-1');
    assertEqual(stores.wt.currentWt.value, fakeWt);
    assertEqual(stores.speech.genProgress.value.mode, 'done');
    assertEqual(stores.speech.genProgress.value.timeBusy, false);
    assertEqual(stores.ui.status.value.busy, false);
    assert(stores.ui.status.value.message.includes('LOCAL-PY'));
    assertEqual(trigCalls.length, 1);
  });

  it('createNeuralController error path resets isGenerating, status.busy, and genProgress.timeBusy to false', async () => {
    const stores = createStudioStores();
    const neural = createNeuralController(
      {
        stores,
        audio: { ensureStarted: async () => ({}), trig: () => {} },
      },
      {
        probeFn: async () => ({ available: false }),
        resolveFn: async () => ({ device: 'wasm', dtype: 'q8', mobile: false, mt: false, threads: 1 }),
        synthesizeFn: async () => {
          throw new Error('ONNX worker OOM');
        },
      }
    );

    await withSilencedConsoleError(async (logged) => {
      await neural.runNeuralGenerate();
      assertEqual(logged.length, 1);
    });

    assertEqual(stores.speech.isGenerating.value, false);
    assertEqual(stores.speech.genProgress.value.mode, 'err');
    assertEqual(stores.speech.genProgress.value.timeText, '⏱ ERR');
    assertEqual(stores.speech.genProgress.value.timeBusy, false);
    assertEqual(stores.ui.status.value.message, 'ERR: ONNX worker OOM');
    assertEqual(stores.ui.status.value.busy, false);
  });
});
