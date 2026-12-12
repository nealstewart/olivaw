/**
 * Stage-1 Speech & Utterance Source Store (`speech`):
 * Engine mode ('synth' | 'neural' | 'file'), text & ARPAbet G2P phonemes,
 * synth algorithm selection, Kokoro neural voice/dialect/speed/runtime settings,
 * and generation progress state.
 */

import { textToPhonemes, parsePhonemeString, formatPhonemeString } from '../../phonemes.js';
import { DIALECT_OPTIONS } from '../../neural-wt.js';
import { clamp } from '../fp.js';
import { signal, batch } from '../signals.js';

export function createSpeechStore({ ui, samples }) {
  const initPhonemes = textToPhonemes('robot voice');

  const engineMode = signal('synth'); // 'synth' | 'neural' | 'file'
  const text = signal('robot voice');
  const phonemes = signal(initPhonemes);
  const phonemeText = signal(formatPhonemeString(initPhonemes));
  const manualPhonemes = signal(false);
  const algorithm = signal('formant_additive');

  const neuralVoice = signal('am_adam');
  const neuralDialect = signal('auto');
  const neuralSpeed = signal(1.0);
  const neuralModel = signal('auto');
  const localServerAvailable = signal(false);
  const isGenerating = signal(false);
  const lastRenderedSig = signal(null);

  const genProgress = signal({
    pct: 0,
    mode: 'idle', // 'idle' | 'busy' | 'infer' | 'done' | 'err'
    timeText: '⏱ —',
    timeBusy: false,
    btnText: null,
  });

  return {
    engineMode,
    text,
    phonemes,
    phonemeText,
    manualPhonemes,
    algorithm,
    neuralVoice,
    neuralDialect,
    neuralSpeed,
    neuralModel,
    localServerAvailable,
    isGenerating,
    lastRenderedSig,
    genProgress,

    setEngineMode(mode) {
      batch(() => {
        engineMode.value = mode;
        if (mode === 'synth') {
          ui.setStatus('SYNTH DSP · LIVE', false);
        } else if (mode === 'file') {
          ui.setStatus(
            samples.rawAvailable.peek()
              ? 'AUDIO SAMPLE READY · TWEAK EXTRACTOR LIVE'
              : 'CLICK ↑ LOAD AUDIO FILE TO IMPORT WAV/MP3',
            false
          );
        }
      });
    },

    setText(nextText) {
      batch(() => {
        const ph = textToPhonemes(nextText);
        text.value = nextText;
        phonemes.value = ph;
        phonemeText.value = formatPhonemeString(ph);
        manualPhonemes.value = false;
      });
    },

    setPhonemesText(raw) {
      batch(() => {
        phonemeText.value = raw;
        phonemes.value = parsePhonemeString(raw);
        manualPhonemes.value = true;
      });
    },

    resetPhonemes() {
      batch(() => {
        const ph = textToPhonemes(text.peek());
        phonemes.value = ph;
        phonemeText.value = formatPhonemeString(ph);
        manualPhonemes.value = false;
        ui.closePhonemeAc();
      });
    },

    setAlgorithm(id) {
      algorithm.value = id;
    },

    setDialect(id) {
      batch(() => {
        const next = id || 'auto';
        const lbl = DIALECT_OPTIONS.find((d) => d.id === next)?.label || next;
        neuralDialect.value = next;
        ui.setStatus(`DIALECT: ${lbl.toUpperCase()}`, false);
      });
    },

    setSpeed(v) {
      neuralSpeed.value = clamp(0.6, 1.6, Number(v) || 1.0);
    },

    setModel(id) {
      neuralModel.value = id;
    },

    setLocalServer(avail) {
      localServerAvailable.value = Boolean(avail);
    },

    setGenerating(flag) {
      isGenerating.value = Boolean(flag);
    },

    patchGenProgress(patch) {
      genProgress.value = { ...genProgress.peek(), ...patch };
    },
  };
}
