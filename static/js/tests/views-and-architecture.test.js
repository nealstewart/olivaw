/**
 * Unit & integration tests for the signal-driven `lit-html` view layer & reactive effects:
 *  - `views/paint-directive.js` (`paint` static + fine-grained signal getter mode, `watch`, `syncValue`)
 *  - `views/svg-charts.js` (`adsrSvgView` & `embedDriftSvgView` WeakMap caching)
 *  - `views/app-view.js` + `views/render.js` (DOM projection, `<canvas>` node preservation,
 *    fine-grained 60 Hz telemetry updates bypassing root `appView`, and `<select>` option sync)
 *  - `app/engine-sync.js` (`mountEngineSync` reactive AudioWorklet delta posting)
 *  - `app/wavetable.js` (`createWavetableSync` immediate vs debounced signal rebuilds)
 */

import {
  assert,
  assertEqual,
  assertDeepEqual,
  describe,
  it,
} from './test-harness.js';
import { html, render } from '../../vendor/lit-html/lit-html.js';
import { signal } from '../core/signals.js';
import { createStudioStores } from '../core/stores.js';
import { paint, watch, syncValue } from '../views/paint-directive.js';
import { adsrSvgView, embedDriftSvgView } from '../views/svg-charts.js';
import { bipolarStyle } from '../views/topbar-view.js';
import { stepDisplayMetrics } from '../views/templates.js';
import { mountStudioDom } from '../views/render.js';
import { mountEngineSync } from '../app/engine-sync.js';
import { createWavetableSync } from '../app/wavetable.js';
import { createStudioController } from '../app/effects.js';

function makeSilentStudio() {
  const stores = createStudioStores();
  const audio = {
    ensureStarted: async () => ({}),
    trig: () => {},
    release: () => {},
    scrub: () => {},
    startSequencer: async () => {},
    stopSequencer: () => {},
  };
  const neural = {
    probeServer: () => {},
    refreshAutoModelBadge: async () => {},
    runNeuralGenerate: async () => {},
    playRawTts: async () => {},
  };
  const studio = createStudioController({ stores, audio, wtSync: null }, { neural });
  return { stores, studio };
}

describe('views/paint-directive & pure view helpers', () => {
  it('paint() supports both static shallow-equal objects and fine-grained signal getters', () => {
    const host = document.createElement('div');
    const calls = [];
    const drawFn = (canvas, data) => calls.push({ tag: canvas.tagName, ...data });
    const tpl = (data) => html`<canvas ${paint(drawFn, data)}></canvas>`;

    render(tpl({ a: 1, b: 'x' }), host);
    const canvas0 = host.querySelector('canvas');
    assertEqual(calls.length, 1);

    render(tpl({ a: 1, b: 'x' }), host);
    assertEqual(host.querySelector('canvas'), canvas0);
    assertEqual(calls.length, 1, 'shallow-equal static data must skip drawFn');

    render(tpl({ a: 2, b: 'x' }), host);
    assertEqual(calls.length, 2);
    assertEqual(calls[1].a, 2);

    // Reactive signal getter mode updates canvas directly without calling render()!
    const disposers = new Set();
    const frameSig = signal(10);
    const rxHost = document.createElement('div');
    const rxCalls = [];
    render(
      html`<canvas ${paint((c, d) => rxCalls.push(d.frame), () => ({ frame: frameSig.value }))}></canvas>`,
      rxHost,
      { disposers }
    );
    assertDeepEqual(rxCalls, [10]);
    frameSig.value = 24;
    assertDeepEqual(rxCalls, [10, 24], 'signal mutation must repaint canvas directly without render()');
    disposers.forEach((d) => d());
    frameSig.value = 99;
    assertDeepEqual(rxCalls, [10, 24], 'disposed paint directive must stop repainting');
  });

  it('watch() updates text ChildPart directly on signal mutation without re-rendering host template', () => {
    const disposers = new Set();
    const host = document.createElement('div');
    const lfoSig = signal(0.25);
    render(html`<span id="out">${watch(() => lfoSig.value.toFixed(2))}</span>`, host, { disposers });
    assertEqual(host.querySelector('#out').textContent, '0.25');

    lfoSig.value = 0.85;
    assertEqual(host.querySelector('#out').textContent, '0.85');
    disposers.forEach((d) => d());
  });

  it('syncValue() preserves mid-string selection when value already matches', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const tpl = (val) => html`<input type="text" ${syncValue(val)} />`;
    try {
      render(tpl('R OW B'), host);
      const input = host.querySelector('input');
      assertEqual(input.value, 'R OW B');

      input.focus();
      input.setSelectionRange(2, 2);
      render(tpl('R OW B'), host);
      assertEqual(host.querySelector('input'), input);
      assertEqual(input.selectionStart, 2);

      render(tpl('D IH JH'), host);
      assertEqual(input.value, 'D IH JH');
    } finally {
      host.remove();
    }
  });

  it('memoizes adsrSvgView and embedDriftSvgView TemplateResults and computes bipolarStyle / stepDisplayMetrics', () => {
    const { stores } = makeSilentStudio();
    const sy = stores.synth.params.value;
    assertEqual(adsrSvgView(sy), adsrSvgView(sy));

    const fakeDrift = { canvasData: { refVec: new Float32Array(256), delta: new Float32Array(256), refSigma: 0.1, angleDeg: 10 } };
    assertEqual(embedDriftSvgView(fakeDrift), embedDriftSvgView(fakeDrift));

    assertEqual(bipolarStyle(0, -12, 12), '--fill-start:50.00%;--fill-end:50.00%');
    assertEqual(bipolarStyle(-6, -12, 12), '--fill-start:25.00%;--fill-end:50.00%');

    const m = stepDisplayMetrics({ midi: 48, velocity: 0.75, startOffset: 0.5 }, 64);
    assertEqual(m.velPct, 75);
    assertEqual(m.frameIdx, 32);
    assertEqual(m.frameTag, 'F32');
    assertEqual(m.noteTxt, 'C-3');
  });
});

describe('views/render full-app reactive signal DOM cycle & invariants', () => {
  it('preserves <canvas> instances across signal updates, routes @click events, and updates 60 Hz telemetry fine-grained', () => {
    const root = document.createElement('div');
    const { stores, studio } = makeSilentStudio();
    const dispose = mountStudioDom(root, studio);

    try {
      const cRaw0 = root.querySelector('#canvas-raw-wave');
      const cWt0 = root.querySelector('#canvas-wt');
      const cId0 = root.querySelector('#canvas-xy-identity');
      const svgAdsr0 = root.querySelector('svg#canvas-adsr');
      const svgDrift0 = root.querySelector('svg#canvas-embed-drift');
      assert(cRaw0 && cWt0 && cId0 && svgAdsr0 && svgDrift0, 'expected all canvases and SVGs to mount');

      const voiceLabBtn = root.querySelector('[data-tab="embed"]');
      voiceLabBtn.click();
      assertEqual(stores.ui.activeTab.value, 'embed');
      assert(root.querySelector('.page-embed').classList.contains('active'));

      const presetChip = root.querySelector('.chip');
      presetChip.click();
      assertEqual(root.querySelector('#canvas-raw-wave'), cRaw0);
      assertEqual(root.querySelector('#canvas-wt'), cWt0);
      assertEqual(root.querySelector('#canvas-xy-identity'), cId0);

      // 60 Hz telemetry update on SYNTH/LFO tab updates #lfo0-readout directly via watch()
      stores.ui.setTab('mod');
      stores.synth.setTelemetry({
        framePos: 15,
        activeFrame: 15,
        envVal: 0.9,
        lfo1: 0.73,
        lfo1Phase: 0.73,
        lfo1Done: false,
        lfo2: -0.42,
        lfo2Phase: 0.2,
        lfo2Done: false,
      });
      assertEqual(root.querySelector('#lfo0-readout').textContent, '+0.73');
      assertEqual(root.querySelector('#lfo1-readout').textContent, '-0.42');
    } finally {
      dispose();
    }
  });

  it('selects newly appended samples.bank & customVoices <option> items immediately on completeNeuralGen', () => {
    const root = document.createElement('div');
    const { stores, studio } = makeSilentStudio();
    const dispose = mountStudioDom(root, studio);

    try {
      stores.speech.setEngineMode('neural');
      stores.voiceLab.applyRegime('robot');
      stores.completeNeuralGen({
        pcm: new Float32Array(12000),
        sr: 24000,
        wt: {
          data: new Float32Array(64 * 734),
          numFrames: 64,
          frameSize: 734,
          sampleRate: 48000,
          rootHz: 65.4,
          durationSec: 0.5,
          spans: [],
          timeline: [],
        },
        elapsedSec: 0.4,
        statusMessage: 'DONE',
      });

      assertEqual(root.querySelector('#embed-build-select').value, 'wav-1');
      assertEqual(root.querySelector('#wt-wav-select').value, 'wav-1');
      assertEqual(root.querySelector('#neural-wav-select').value, 'wav-1');
      assertEqual(root.querySelector('#embed-custom-voice-select').value, 'v-1');
      assertEqual(root.querySelector('#neural-voice').value, 'voice:v-1');
    } finally {
      dispose();
    }
  });
});

describe('app/engine-sync & app/wavetable reactive signal effects', () => {
  it('mountEngineSync posts only changed deltas (wavetable, synth, LFOs, and BPM-driven LFO rates)', () => {
    const posted = [];
    const mockAudio = {
      postWavetable: (wt) => posted.push(['wt', wt.numFrames]),
      postParam: (sy) => posted.push(['param', sy.cutoffHz]),
      postLfo: (idx, cfg, bpm) => posted.push(['lfo', idx, cfg.wave, bpm]),
    };

    const stores = createStudioStores();
    const dispose = mountEngineSync(stores, mockAudio);

    try {
      stores.ui.setTab('mod');
      assertEqual(posted.length, 0);

      stores.synth.patchParams({ cutoffHz: 3200 });
      assertDeepEqual(posted, [['param', 3200]]);

      posted.length = 0;
      stores.synth.patchLfo(1, { wave: 'SQR' });
      assertDeepEqual(posted, [['lfo', 1, 'SQR', 118]]);

      posted.length = 0;
      stores.seq.setBpm(140);
      assertDeepEqual(posted, [
        ['lfo', 0, 'RAMP', 140],
        ['lfo', 1, 'SQR', 140],
      ]);
    } finally {
      dispose();
    }
  });

  it('createWavetableSync rebuilds immediately on discrete signal changes and debounces continuous macros', async () => {
    const stores = createStudioStores();
    const wtSync = createWavetableSync(stores);

    try {
      assertEqual(stores.wt.currentWt.value, null);

      stores.wt.setFormat(120);
      const wt120 = stores.wt.currentWt.value;
      assert(wt120 !== null && wt120.numFrames === 120, 'setFormat must rebuild wavetable synchronously');

      stores.wt.setMacro('formantShift', 4);
      assertEqual(stores.wt.currentWt.value, wt120, 'setMacro must debounce synchronous rebuild');

      await new Promise((r) => setTimeout(r, 45));
      assert(stores.wt.currentWt.value !== wt120, 'debounced setMacro must update currentWt after timer');
    } finally {
      wtSync.dispose();
    }
  });
});
