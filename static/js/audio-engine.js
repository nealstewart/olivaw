/**
 * Web Audio host + Digitakt-style 16-step sequencer clock.
 */

export const SYNC_DIVISIONS = [
  { id: '2bar',  label: '2 BAR',  beats: 8 },
  { id: '1bar',  label: '1 BAR',  beats: 4 },
  { id: '1/2',   label: '1/2',    beats: 2 },
  { id: '1/4',   label: '1/4',    beats: 1 },
  { id: '1/8',   label: '1/8',    beats: 0.5 },
  { id: '1/16',  label: '1/16',   beats: 0.25 },
  { id: 'free',  label: 'FREE Hz', beats: null },
];

export function midiToHz(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export function midiToName(midi) {
  const oct = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES[((midi % 12) + 12) % 12]}${oct}`;
}

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.node = null;
    this.ready = false;
    this.pendingWavetable = null;

    // Sequencer state (up to 32 steps, selectable 8 / 16 / 32)
    this.bpm = 118;
    this.playing = false;
    this.patternLength = 16;
    this.currentStep = -1;
    this.nextNoteTime = 0;
    this.timerId = null;

    // Default pattern: triggers on step 1 and step 9 (and 17 / 25 in 32-step mode)
    this.steps = Array.from({ length: 32 }, (_, i) => ({
      active: i % 8 === 0,
      midi: i % 16 === 8 ? 51 : 48, // C3, D#3
      startOffset: 0.0,             // -0.9..+0.9 p-lock start offset
      velocity: 1.0,                // 0.1..1.0 per-step velocity
    }));

    // LFO sync config mirror so BPM changes update LFO rates automatically
    this.lfoConfigs = [
      { mode: 'ONE',  wave: 'RAMP', dest: 'POS',   sync: '1/2',  freeHz: 1.0, depth: 1.0 },
      { mode: 'TRIG', wave: 'SIN',  dest: 'PITCH', sync: '1/8',  freeHz: 5.0, depth: 0.0 },
    ];

    this.synthParams = {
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
    };

    this.onTelemetry = null;
    this.onStep = null;
  }

  async ensureStarted() {
    if (this.ready) {
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AudioCtx({ sampleRate: 48000 });
    await this.ctx.audioWorklet.addModule('./js/worklet.js');

    this.node = new AudioWorkletNode(this.ctx, 'digitakt-wt-processor', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });
    this.node.connect(this.ctx.destination);
    this.node.port.onmessage = (e) => {
      if (e.data?.type === 'telemetry' && this.onTelemetry) {
        this.onTelemetry(e.data);
      }
    };

    this.ready = true;

    // Push initial state
    this.node.port.postMessage({ type: 'param', ...this.synthParams });
    this.syncLfo(0);
    this.syncLfo(1);
    if (this.pendingWavetable) {
      this.loadWavetable(this.pendingWavetable);
      this.pendingWavetable = null;
    }
  }

  loadWavetable(wt) {
    if (!this.ready) {
      this.pendingWavetable = wt;
      return;
    }
    // Clone Float32Array so UI visualizer keeps its own copy
    const copy = new Float32Array(wt.data);
    this.node.port.postMessage(
      {
        type: 'wavetable',
        data: copy,
        numFrames: wt.numFrames,
        frameSize: wt.frameSize,
        baseFrameSize: wt.baseFrameSize || wt.frameSize,
        rootHz: wt.rootHz,
      },
      [copy.buffer]
    );
  }

  setParam(patch) {
    Object.assign(this.synthParams, patch);
    if (this.ready) {
      this.node.port.postMessage({ type: 'param', ...patch });
    }
  }

  computeLfoRateHz(cfg) {
    const div = SYNC_DIVISIONS.find((d) => d.id === cfg.sync);
    if (!div || div.beats === null) return cfg.freeHz;
    const secPerBeat = 60 / this.bpm;
    return 1.0 / (div.beats * secPerBeat);
  }

  syncLfo(index) {
    const cfg = this.lfoConfigs[index];
    const rateHz = this.computeLfoRateHz(cfg);
    if (this.ready) {
      this.node.port.postMessage({
        type: 'lfo',
        index,
        mode: cfg.mode,
        wave: cfg.wave,
        dest: cfg.dest,
        rateHz,
        depth: cfg.depth,
      });
    }
  }

  setLfo(index, patch) {
    Object.assign(this.lfoConfigs[index], patch);
    this.syncLfo(index);
  }

  setBpm(bpm) {
    this.bpm = Math.max(40, Math.min(220, bpm));
    this.syncLfo(0);
    this.syncLfo(1);
  }

  async trig({ midi = 48, startOffset = 0, held = false, gateSec = undefined } = {}) {
    await this.ensureStarted();
    this.node.port.postMessage({
      type: 'trig',
      freq: midiToHz(midi),
      velocity: 1.0,
      startOffset,
      held,
      gateSec: gateSec ?? this.synthParams.gateSec,
    });
  }

  release() {
    if (this.ready) {
      this.node.port.postMessage({ type: 'release' });
    }
  }

  async scrub(active, pos, midi = 48) {
    if (active) await this.ensureStarted();
    if (!this.ready) return;
    this.node.port.postMessage({
      type: 'scrub',
      active,
      pos,
      freq: midiToHz(midi),
    });
  }

  // ---- 16-step Sequencer ----
  async startSequencer() {
    await this.ensureStarted();
    if (this.playing) return;
    this.playing = true;
    this.currentStep = -1;
    this.nextNoteTime = this.ctx.currentTime + 0.03;

    const lookaheadMs = 25;
    const scheduleAheadSec = 0.08;

    const tick = () => {
      if (!this.playing) return;
      while (this.nextNoteTime < this.ctx.currentTime + scheduleAheadSec) {
        this.currentStep = (this.currentStep + 1) % this.patternLength;
        const stepIdx = this.currentStep;
        const step = this.steps[stepIdx];
        const delayMs = Math.max(0, (this.nextNoteTime - this.ctx.currentTime) * 1000);

        setTimeout(() => {
          if (!this.playing) return;
          if (this.onStep) this.onStep(stepIdx);
          if (step.active) {
            this.node.port.postMessage({
              type: 'trig',
              freq: midiToHz(step.midi),
              velocity: step.velocity ?? 1.0,
              startOffset: step.startOffset,
              held: false,
              gateSec: this.synthParams.gateSec,
            });
          }
        }, delayMs);

        const stepSec = (60 / this.bpm) / 4; // 16th note
        this.nextNoteTime += stepSec;
      }
      this.timerId = setTimeout(tick, lookaheadMs);
    };

    tick();
  }

  stopSequencer() {
    this.playing = false;
    if (this.timerId) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
    this.currentStep = -1;
    this.release();
    if (this.onStep) this.onStep(-1);
  }
}
