/**
 * Imperative Shell Context:
 * Creates `store`, `send(type, payload)` (direct alias to `store.dispatch`), and `audio` driver,
 * mounts the initial `lit-html` shell, and queries only the minimal DOM refs needed
 * for pointer capture, cursor selection, and 60fps telemetry.
 * Zero event bus, zero shadow state.
 */

import { createAudioDriver } from '../audio-engine.js';
import { drawWavetableMap, drawOscilloscope, drawLfoScope, bindWavetableScrub } from '../visualizers.js';
import { createStore } from '../core/fp.js';
import { createInitialState } from '../core/state.js';
import { reducer } from '../core/reducer.js';
import { mountInitialShell } from '../views/render.js';

export function queryDom() {
  const $ = (id) => document.getElementById(id);
  return {
    phoneme: $('phoneme-input'),
    phonemeAcList: $('phoneme-ac-list'),
    seqGrid: $('seq-grid'),
    miniKbd: $('mini-kbd'),
    lfoReadout0: $('lfo0-readout'),
    lfoReadout1: $('lfo1-readout'),
    canvasRawWave: $('canvas-raw-wave'),
    canvasWt: $('canvas-wt'),
    canvasScope: $('canvas-scope'),
    canvasLfo0: $('canvas-lfo-0'),
    canvasLfo1: $('canvas-lfo-1'),
  };
}

export function createAppContext() {
  const root = document.getElementById('app-root');
  const store = createStore(reducer, createInitialState());
  const send = (type, payload = undefined) => store.dispatch({ type, payload });

  // Mount the declarative lit-html shell once so all static DOM/canvas nodes exist
  mountInitialShell(root, store.getState(), send);

  const el = queryDom();
  let isScrubbingWt = () => false;

  const audio = createAudioDriver(store, (t) => {
    const s = store.getState();
    if (!isScrubbingWt()) {
      drawWavetableMap(el.canvasWt, { wt: s.currentWt, playheadFrame: t.framePos, envVal: t.envVal });
    }
    drawOscilloscope(el.canvasScope, { wt: s.currentWt, frameIdx: t.activeFrame });
    drawLfoScope(el.canvasLfo0, { cfg: s.lfos[0], phase: t.lfo1Phase, outVal: t.lfo1, done: t.lfo1Done, accent: '#cc4444' });
    drawLfoScope(el.canvasLfo1, { cfg: s.lfos[1], phase: t.lfo2Phase, outVal: t.lfo2, done: t.lfo2Done, accent: '#b8bdc7' });
    el.lfoReadout0.textContent = `${t.lfo1 >= 0 ? '+' : ''}${t.lfo1.toFixed(2)}`;
    el.lfoReadout1.textContent = `${t.lfo2 >= 0 ? '+' : ''}${t.lfo2.toFixed(2)}`;
  });

  isScrubbingWt = bindWavetableScrub(
    el.canvasWt,
    () => store.getState().currentWt,
    (active, pos) => {
      const s = store.getState();
      audio.scrub(active, pos, s.lastMidi);
      if (active && s.currentWt) {
        drawOscilloscope(el.canvasScope, {
          wt: s.currentWt,
          frameIdx: Math.round(pos * (s.currentWt.numFrames - 1)),
        });
      }
    }
  );

  return { root, el, store, send, audio };
}
