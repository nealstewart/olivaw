/**
 * Thin WebAudio & Sequencer Clock closure driver (`createAudioDriver(stores, onTelemetry)`).
 *
 * Zero shadow state:
 *  - Holds ONLY the 4 non-serializable browser runtime handles (`audioCtx`, `workletNode`, `timerId`, `nextNoteTime`).
 *  - Reads signals via `.peek()` directly when booting the AudioWorklet or scheduling sequencer steps.
 *  - Worklet parameter/LFO/wavetable deltas are posted reactively from `app/engine-sync.js`.
 */

export const SYNC_DIVISIONS = [
  { id: '2bar',  label: '2 BAR',   beats: 8 },
  { id: '1bar',  label: '1 BAR',   beats: 4 },
  { id: '1/2',   label: '1/2',     beats: 2 },
  { id: '1/4',   label: '1/4',     beats: 1 },
  { id: '1/8',   label: '1/8',     beats: 0.5 },
  { id: '1/16',  label: '1/16',    beats: 0.25 },
  { id: 'free',  label: 'FREE Hz', beats: null },
];

export const midiToHz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const midiToName = (midi) => {
  const oct = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES[((midi % 12) + 12) % 12]}${oct}`;
};

export const computeLfoRateHz = (cfg, bpm) => {
  const div = SYNC_DIVISIONS.find((d) => d.id === cfg.sync);
  if (!div || div.beats === null) return cfg.freeHz;
  const secPerBeat = 60 / Math.max(40, Math.min(220, bpm));
  return 1.0 / (div.beats * secPerBeat);
};

export function createAudioDriver(stores, onTelemetry = null) {
  let audioCtx = null;
  let workletNode = null;
  let timerId = null;
  let nextNoteTime = 0;

  const postWavetable = (wt) => {
    if (!workletNode || !wt) return;
    const copy = new Float32Array(wt.data);
    workletNode.port.postMessage(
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
  };

  const postParam = (synthParams) => {
    if (!workletNode) return;
    workletNode.port.postMessage({ type: 'param', ...synthParams });
  };

  const postLfo = (index, cfg, bpm) => {
    if (!workletNode) return;
    workletNode.port.postMessage({
      type: 'lfo',
      index,
      mode: cfg.mode,
      wave: cfg.wave,
      dest: cfg.dest,
      rateHz: computeLfoRateHz(cfg, bpm),
      depth: cfg.depth,
    });
  };

  const ensureStarted = async () => {
    if (workletNode) {
      if (audioCtx.state === 'suspended') await audioCtx.resume();
      return audioCtx;
    }

    if (!audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AudioCtx({ sampleRate: 48000 });
    }
    await audioCtx.audioWorklet.addModule('./js/worklet.js');

    if (!workletNode) {
      workletNode = new AudioWorkletNode(audioCtx, 'digitakt-wt-processor', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [1],
      });
      workletNode.connect(audioCtx.destination);
      workletNode.port.onmessage = (e) => {
        if (e.data?.type === 'telemetry' && onTelemetry) onTelemetry(e.data);
      };

      // Hydrate worklet directly from current signals (zero shadow state)
      const sy = stores.synth.params.peek();
      const lfos = stores.synth.lfos.peek();
      const bpm = stores.seq.bpm.peek();
      const curWt = stores.wt.currentWt.peek();
      postParam(sy);
      postLfo(0, lfos[0], bpm);
      postLfo(1, lfos[1], bpm);
      if (curWt) postWavetable(curWt);
    }

    if (audioCtx.state === 'suspended') await audioCtx.resume();
    return audioCtx;
  };

  const trig = async ({ midi = 48, startOffset = 0, held = false, gateSec = undefined } = {}) => {
    await ensureStarted();
    workletNode.port.postMessage({
      type: 'trig',
      freq: midiToHz(midi),
      velocity: 1.0,
      startOffset,
      held,
      gateSec: gateSec ?? stores.synth.params.peek().gateSec,
    });
  };

  const release = () => {
    if (workletNode) workletNode.port.postMessage({ type: 'release' });
  };

  const scrub = async (active, pos, midi = 48) => {
    if (active) await ensureStarted();
    if (!workletNode) return;
    workletNode.port.postMessage({
      type: 'scrub',
      active,
      pos,
      freq: midiToHz(midi),
    });
  };

  const startSequencer = async () => {
    await ensureStarted();
    if (timerId !== null) return;
    nextNoteTime = audioCtx.currentTime + 0.03;
    let scheduledStep = -1;

    const lookaheadMs = 25;
    const scheduleAheadSec = 0.08;

    const tick = () => {
      if (timerId === null) return;
      const bpm = Math.max(40, Math.min(220, stores.seq.bpm.peek()));
      const patternLen = Math.max(1, stores.seq.patternLength.peek());

      while (nextNoteTime < audioCtx.currentTime + scheduleAheadSec) {
        scheduledStep = (scheduledStep + 1) % patternLen;
        const stepIdx = scheduledStep;
        const delayMs = Math.max(0, (nextNoteTime - audioCtx.currentTime) * 1000);

        setTimeout(() => {
          if (timerId === null) return;
          stores.seq.setCurrentStep(stepIdx);
          const step = stores.seq.steps.peek()[stepIdx];
          if (step?.active && workletNode) {
            workletNode.port.postMessage({
              type: 'trig',
              freq: midiToHz(step.midi),
              velocity: step.velocity ?? 1.0,
              startOffset: step.startOffset,
              held: false,
              gateSec: stores.synth.params.peek().gateSec,
            });
          }
        }, delayMs);

        nextNoteTime += (60 / bpm) / 4; // 16th note
      }
      timerId = setTimeout(tick, lookaheadMs);
    };

    timerId = setTimeout(tick, 0);
  };

  const stopSequencer = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    release();
  };

  return {
    ensureStarted,
    postWavetable,
    postParam,
    postLfo,
    trig,
    release,
    scrub,
    startSequencer,
    stopSequencer,
  };
}
