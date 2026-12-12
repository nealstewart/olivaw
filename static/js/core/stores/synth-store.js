/**
 * Stage-4 Browser Preview Synth & LFO Store (`synth`):
 * ADSR/filter/pitch preview parameters, Dual LFO modulation configs, Auto-Fit LFO timing,
 * keyboard audition pitch (`lastMidi` / `heldMidi`), and isolated 60 Hz AudioWorklet `telemetry`.
 */

import { clamp } from '../fp.js';
import { signal, batch } from '../signals.js';

export function createSynthStore({ ui }) {
  const params = signal({
    basePos: 0.0,
    transposeSemi: 0,
    interpolateFrames: false,
    volume: 0.78,
    attackSec: 0.008,
    decaySec: 0.18,
    sustainLevel: 0.85,
    releaseSec: 0.22,
    gateSec: 0.90,
    filterType: 'lp',
    cutoffHz: 14000,
    resonance: 0.12,
  });

  const lfos = signal([
    { mode: 'ONE',  wave: 'RAMP', dest: 'POS',   sync: '1/2', freeHz: 1.0, depth: 1.0 },
    { mode: 'TRIG', wave: 'SIN',  dest: 'PITCH', sync: '1/8', freeHz: 5.0, depth: 0.0 },
  ]);

  const autoFitLfo = signal(true);
  const lastMidi = signal(36);
  const heldMidi = signal(null);

  const telemetry = signal({
    framePos: 0,
    activeFrame: 0,
    envVal: 0,
    lfo1: 0,
    lfo1Phase: 0,
    lfo1Done: false,
    lfo2: 0,
    lfo2Phase: 0,
    lfo2Done: false,
  });

  return {
    params,
    lfos,
    autoFitLfo,
    lastMidi,
    heldMidi,
    telemetry,

    patchParams(patch) {
      params.value = { ...params.peek(), ...patch };
    },

    patchLfo(idx, patch) {
      const cur = lfos.peek();
      if (idx < 0 || idx >= cur.length) return;
      batch(() => {
        lfos.value = cur.with(idx, { ...cur[idx], ...patch });
        if (idx === 0 && patch.sync && patch.sync !== 'free' && autoFitLfo.peek()) {
          autoFitLfo.value = false;
        }
      });
    },

    setAutoFitLfo(flag) {
      autoFitLfo.value = Boolean(flag);
    },

    autoFitDuration(durationSec) {
      if (!autoFitLfo.peek() || !durationSec || durationSec < 0.15) return;
      batch(() => {
        const clampedSec = clamp(0.25, 3.0, durationSec);
        const hz = clamp(0.2, 8.0, 1.0 / clampedSec);
        const curLfos = lfos.peek();
        const lfo0 = curLfos[0];
        if (lfo0.mode === 'ONE' && lfo0.dest === 'POS') {
          lfos.value = curLfos.with(0, { ...lfo0, sync: 'free', freeHz: hz });
        }
        params.value = { ...params.peek(), gateSec: clampedSec };
      });
    },

    setLastMidi(midi) {
      lastMidi.value = midi;
    },

    pressKey(midi) {
      batch(() => {
        lastMidi.value = midi;
        heldMidi.value = midi;
      });
    },

    releaseKey() {
      if (heldMidi.peek() !== null) {
        heldMidi.value = null;
      }
    },

    setTelemetry(p) {
      const tab = ui.activeTab.peek();
      if (tab !== 'wt' && tab !== 'mod') return;
      const cur = telemetry.peek();
      if (
        Math.abs(cur.framePos - p.framePos) < 1e-4 &&
        cur.activeFrame === p.activeFrame &&
        Math.abs(cur.envVal - p.envVal) < 1e-4 &&
        Math.abs(cur.lfo1 - p.lfo1) < 1e-4 &&
        Math.abs(cur.lfo1Phase - p.lfo1Phase) < 1e-4 &&
        cur.lfo1Done === p.lfo1Done &&
        Math.abs(cur.lfo2 - p.lfo2) < 1e-4 &&
        Math.abs(cur.lfo2Phase - p.lfo2Phase) < 1e-4 &&
        cur.lfo2Done === p.lfo2Done
      ) {
        return;
      }
      telemetry.value = p;
    },
  };
}
