/**
 * Imperative Studio Controller (`createStudioController`):
 * Wraps the pure reactive `stores` (`ui`, `samples`, `speech`, `voiceLab`, `wt`, `synth`, `seq`)
 * with direct named command methods for WebAudio auditioning, Worker TTS generation,
 * audio file import/decode, `.WAV` export, and cross-store voice/sample recall with audition.
 */

import { downloadWavetable } from '../wav-export.js';
import { extractSpeechWavetable } from '../neural-wt.js';
import { createNeuralController } from './neural-controller.js';

export function createStudioController({ stores, audio, wtSync }, deps = {}) {
  const { ui, samples, speech, voiceLab, wt, synth, seq } = stores;
  const {
    neural = createNeuralController({ stores, audio }, deps),
    downloadWav = downloadWavetable,
    extractWt = extractSpeechWavetable,
    promptFn = (msg, def) => window.prompt(msg, def),
    rng = Math.random,
  } = deps;

  neural.probeServer();

  const auditionCurrentMidi = () => {
    audio.trig({ midi: synth.lastMidi.peek() });
  };

  async function importAudioFile(file) {
    if (!file) return;
    try {
      ui.setStatus(`DECODING ${file.name}...`, true);
      const audioCtx = await audio.ensureStarted();
      const arrBuf = await file.arrayBuffer();
      const decoded = await audioCtx.decodeAudioData(arrBuf);
      const mono = new Float32Array(decoded.length);
      for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
        const data = decoded.getChannelData(ch);
        for (let i = 0; i < decoded.length; i++) mono[i] += data[i] / decoded.numberOfChannels;
      }

      const extracted = extractWt({
        pcm: mono,
        sr: decoded.sampleRate,
        numFrames: wt.numFrames.peek(),
        frameSize: wt.frameSize.peek(),
        cyclesPerSlice: wt.cyclesPerSlice.peek(),
        mode: wt.neuralMode.peek(),
        adaptiveFlux: wt.adaptiveFlux.peek(),
        consonantBoost: wt.consonantGrit.peek(),
        smoothing: wt.smoothing.peek(),
        formantShift: wt.formantShift.peek(),
      });

      stores.completeFileImport({
        baseName: file.name.replace(/\.[^.]+$/, ''),
        fileName: file.name,
        durationSec: decoded.duration,
        pcm: mono,
        sr: decoded.sampleRate,
        wt: extracted,
      });
      auditionCurrentMidi();
    } catch (err) {
      console.error(err);
      ui.setStatus(`AUDIO LOAD ERR: ${err.message}`, false);
    }
  }

  return {
    // Domain signal stores (direct read `.value` & colocated mutator methods)
    ui,
    samples,
    speech,
    voiceLab,
    wt,
    synth,
    seq,

    // Pure cross-store workflows without audio I/O
    setRoot: stores.setRoot,

    // Coordinated state + WebAudio / Worker commands
    trig() {
      auditionCurrentMidi();
    },

    pressNote(midi) {
      synth.pressKey(midi);
      audio.trig({ midi, held: false });
    },

    releaseNote() {
      synth.releaseKey();
    },

    scrubWt(pos) {
      wt.setScrubPos(pos);
      audio.scrub(pos !== null, pos ?? 0, synth.lastMidi.peek());
    },

    playRaw() {
      return neural.playRawTts();
    },

    rawWaveClick() {
      if (speech.engineMode.peek() === 'synth') {
        return auditionCurrentMidi();
      }
      if (samples.rawAudio.peek()) {
        return neural.playRawTts();
      }
    },

    async togglePlay() {
      if (seq.playing.peek()) {
        audio.stopSequencer();
        seq.setPlaying(false);
        return;
      }
      await audio.startSequencer();
      seq.setPlaying(true);
    },

    generateNeural() {
      return neural.runNeuralGenerate();
    },

    importAudioFile,

    exportWav() {
      const curWt = wt.currentWt.peek();
      if (!curWt) return;
      downloadWav(curWt, {
        text: speech.text.peek(),
        algorithm: wt.activeAlgoKey.peek(),
        numFrames: wt.numFrames.peek(),
        rootLabel: wt.rootLabel.peek(),
        cyclesPerSlice: wt.cyclesPerSlice.peek(),
      });
    },

    promptRenameVoice() {
      const activeId = voiceLab.activeCustomVoiceId.peek();
      const cv = voiceLab.customVoices.peek().find((v) => v.id === activeId);
      if (!cv) return;
      const nextName = promptFn(`Rename Custom Voice ${cv.shortPin}:`, cv.customName || cv.label);
      if (nextName?.trim()) {
        voiceLab.renameCustomVoice(nextName.trim());
      }
    },

    randomizeSeq() {
      seq.randomize(wt.numFrames.peek(), rng);
    },

    selectPreset(phrase) {
      speech.setText(phrase);
      const mode = speech.engineMode.peek();
      if (mode === 'neural') return neural.runNeuralGenerate();
      if (mode === 'synth') {
        wtSync?.rebuildNow();
        auditionCurrentMidi();
      }
    },

    resetPhonemes() {
      speech.resetPhonemes();
      if (speech.engineMode.peek() === 'synth') {
        wtSync?.rebuildNow();
      }
    },

    setEngineMode(mode) {
      speech.setEngineMode(mode);
      if (mode === 'neural') return neural.refreshAutoModelBadge();
    },

    setNeuralModel(model) {
      speech.setModel(model);
      return neural.refreshAutoModelBadge();
    },

    pickNote(midi) {
      const { stepIdx, startOffset } = stores.pickNote(midi);
      if (stepIdx === 'global') {
        audio.trig({ midi });
      } else if (typeof stepIdx === 'number' && stepIdx >= 0) {
        audio.trig({ midi, startOffset });
      }
    },

    recallWav(wavId) {
      const { wtChanged } = stores.recallWav(wavId);
      if (wtChanged) auditionCurrentMidi();
    },

    selectCustomVoice(voiceId) {
      const { wtChanged } = stores.selectCustomVoice(voiceId);
      if (wtChanged) auditionCurrentMidi();
    },

    snapToVoice(voiceId, source = 'lab') {
      const { wtChanged } = stores.snapToVoice(voiceId, source);
      if (wtChanged) auditionCurrentMidi();
    },

    selectSpeechVoice(val) {
      const { wtChanged } = stores.selectSpeechVoice(val);
      if (wtChanged) auditionCurrentMidi();
    },
  };
}
