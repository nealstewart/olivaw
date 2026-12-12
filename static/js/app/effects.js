/**
 * Single Elm-style post-commit Effect Runner (`store.subscribeEffects(runEffects)`).
 *
 * Replaces the entire event bus:
 *  - State transitions live 100% in `core/reducer.js`.
 *  - External side effects (WebAudio playback, wavetable synthesis/extraction,
 *    Worker/ONNX inference, file decode, .WAV download, `window.prompt`) live here.
 */

import { downloadWavetable } from '../wav-export.js';
import { extractSpeechWavetable } from '../neural-wt.js';
import { rootLabelFor, selectActiveAlgoKey } from '../core/selectors.js';
import { createNeuralEffects } from './neural-controller.js';

export function createEffectsRunner(ctx, wtSync) {
  const { store, audio } = ctx;
  const neural = createNeuralEffects(ctx);

  neural.probeServer();

  async function importAudioFile(file) {
    if (!file) return;
    try {
      store.dispatch({ type: 'SET_STATUS', payload: { message: `DECODING ${file.name}...`, busy: true } });
      const audioCtx = await audio.ensureStarted();
      const arrBuf = await file.arrayBuffer();
      const decoded = await audioCtx.decodeAudioData(arrBuf);
      const mono = new Float32Array(decoded.length);
      for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
        const data = decoded.getChannelData(ch);
        for (let i = 0; i < decoded.length; i++) mono[i] += data[i] / decoded.numberOfChannels;
      }

      const s = store.getState();
      const wt = extractSpeechWavetable({
        pcm: mono,
        sr: decoded.sampleRate,
        numFrames: s.numFrames,
        frameSize: s.frameSize,
        cyclesPerSlice: s.cyclesPerSlice,
        mode: s.neuralMode,
        adaptiveFlux: s.adaptiveFlux,
        consonantBoost: s.consonantGrit,
        smoothing: s.smoothing,
        formantShift: s.formantShift,
      });

      const next = store.dispatch({
        type: 'COMPLETE_FILE_IMPORT',
        payload: {
          baseName: file.name.replace(/\.[^.]+$/, ''),
          fileName: file.name,
          durationSec: decoded.duration,
          pcm: mono,
          sr: decoded.sampleRate,
          wt,
        },
      });
      audio.trig({ midi: next.lastMidi });
    } catch (err) {
      console.error(err);
      store.dispatch({ type: 'SET_STATUS', payload: { message: `AUDIO LOAD ERR: ${err.message}`, busy: true } });
    }
  }

  return function runEffects(action, state, prev) {
    // 1. Reactive wavetable rebuild (immediate for discrete actions, 25ms debounced for continuous)
    wtSync.onAction(action, state, prev);

    // 2. Imperative I/O & WebAudio effects
    switch (action?.type) {
      case 'FX_TRIG':
        audio.trig({ midi: state.lastMidi });
        break;

      case 'FX_PLAY_RAW':
        neural.playRawTts();
        break;

      case 'FX_RAW_WAVE_CLICK':
        if (state.engineMode === 'synth') audio.trig({ midi: state.lastMidi });
        else if (state.rawAudio) neural.playRawTts();
        break;

      case 'FX_TOGGLE_PLAY':
        if (state.seq.playing) {
          audio.stopSequencer();
          store.dispatch({ type: 'SEQ_SET_PLAYING', payload: false });
        } else {
          audio.startSequencer().then(() => {
            store.dispatch({ type: 'SEQ_SET_PLAYING', payload: true });
          });
        }
        break;

      case 'FX_GENERATE_NEURAL':
        neural.runNeuralGenerate();
        break;

      case 'FX_IMPORT_AUDIO_FILE':
        importAudioFile(action.payload);
        break;

      case 'FX_EXPORT_WAV':
        if (state.currentWt) {
          downloadWavetable(state.currentWt, {
            text: state.text,
            algorithm: selectActiveAlgoKey(state),
            numFrames: state.numFrames,
            rootLabel: rootLabelFor(state.frameSize),
            cyclesPerSlice: state.cyclesPerSlice,
          });
        }
        break;

      case 'FX_PROMPT_RENAME_VOICE': {
        const cv = state.customVoices.find((v) => v.id === state.activeCustomVoiceId);
        if (!cv) break;
        const nextName = window.prompt(`Rename Custom Voice ${cv.shortPin}:`, cv.customName || cv.label);
        if (nextName?.trim()) {
          store.dispatch({ type: 'RENAME_CUSTOM_VOICE', payload: nextName.trim() });
        }
        break;
      }

      case 'FX_SEQ_RANDOMIZE': {
        const minorScale = [43, 46, 48, 50, 51, 53, 55, 58, 60];
        const maxFrame = Math.max(1, state.numFrames - 1);
        const nextSteps = state.seq.steps.map((step, i) => {
          if (i >= state.seq.patternLength) return step;
          const isDownbeat = i % 4 === 0;
          const randFrame = Math.random() < 0.45 ? Math.floor(Math.random() * maxFrame * 0.75) : 0;
          return {
            active: isDownbeat ? Math.random() < 0.75 : Math.random() < 0.28,
            midi: minorScale[Math.floor(Math.random() * minorScale.length)],
            velocity: Math.round((0.55 + Math.random() * 0.45) * 100) / 100,
            startOffset: randFrame / maxFrame,
          };
        });
        store.dispatch({ type: 'SEQ_SET_STEPS', payload: nextSteps });
        break;
      }

      case 'SELECT_PRESET':
        if (state.engineMode === 'neural') neural.runNeuralGenerate();
        else if (state.engineMode === 'synth') audio.trig({ midi: state.lastMidi });
        break;

      case 'SET_ENGINE_MODE':
        if (state.engineMode === 'neural') neural.refreshAutoModelBadge();
        break;

      case 'SET_NEURAL_MODEL':
        neural.refreshAutoModelBadge();
        break;

      case 'PICK_NOTE': {
        const { stepIdx } = prev.notePicker;
        if (stepIdx === 'global') {
          audio.trig({ midi: action.payload });
        } else if (typeof stepIdx === 'number' && stepIdx >= 0) {
          const step = state.seq.steps[stepIdx];
          audio.trig({ midi: action.payload, startOffset: step?.startOffset ?? 0 });
        }
        break;
      }

      case 'RECALL_WAV':
      case 'SELECT_CUSTOM_VOICE':
      case 'SNAP_TO_VOICE':
      case 'SELECT_SPEECH_VOICE':
        // Audition newly recalled cached wavetable if this transition loaded one
        if (state.activeWavId && state.currentWt && state.currentWt !== prev.currentWt) {
          audio.trig({ midi: state.lastMidi });
        }
        break;
    }
  };
}
