/**
 * Speech text, preset chips, synth algorithm selector, format/root/cycles,
 * audio file import, DT2 patch card toggle, and .WAV export controls.
 */

import { ALGORITHMS } from '../speech-dsp.js';
import { downloadWavetable } from '../wav-export.js';
import { PRESETS, rootLabelFor } from './context.js';
import { initPhonemeAutocomplete } from './phoneme-autocomplete.js';

export function initSpeechControls(ctx) {
  const { el, state, runtime, engine, actions } = ctx;

  // Populate algorithm selects
  ALGORITHMS.forEach((a) => {
    [el.algo, el.wtAlgo].forEach((sel) => {
      if (!sel) return;
      const opt = document.createElement('option');
      opt.value = a.id;
      opt.textContent = a.name;
      sel.appendChild(opt);
    });
  });
  el.algoDesc.textContent = ALGORITHMS[0].desc;

  if (el.btnGotoWt) {
    el.btnGotoWt.addEventListener('click', () => actions.activateTab?.('wt'));
  }

  // Preset phrase chips
  PRESETS.forEach((phrase) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip';
    btn.textContent = phrase.toUpperCase();
    btn.addEventListener('click', () => {
      ctx.syncPhraseInputs(phrase);
      state.manualPhonemes = false;
      if (state.engineMode === 'neural') {
        ctx.updateNeuralDirtyState();
        actions.runNeuralGenerate();
      } else if (state.engineMode === 'synth') {
        actions.rebuildWavetable();
        engine.trig({ midi: state.lastMidi });
      }
    });
    el.presetChips.appendChild(btn);
  });

  // Phrase & speed inputs
  el.phrase.addEventListener('input', () => {
    ctx.syncPhraseInputs(el.phrase.value);
    state.manualPhonemes = false;
    if (state.engineMode === 'synth') {
      actions.scheduleRebuild();
    } else {
      ctx.updateNeuralDirtyState();
    }
  });
  if (el.embedPhrase) {
    el.embedPhrase.addEventListener('input', () => {
      ctx.syncPhraseInputs(el.embedPhrase.value);
      state.manualPhonemes = false;
      if (state.engineMode === 'synth') {
        actions.scheduleRebuild();
      } else {
        ctx.updateNeuralDirtyState();
      }
    });
  }
  if (el.ctlVoiceSpeed) {
    el.ctlVoiceSpeed.addEventListener('input', () => {
      ctx.syncSpeedInputs(parseFloat(el.ctlVoiceSpeed.value));
      ctx.updateNeuralDirtyState();
    });
  }

  // Token-aware phoneme autocomplete
  initPhonemeAutocomplete(ctx);

  // Algorithm selector
  function onAlgoSelectChange(newVal) {
    state.algorithm = newVal;
    if (el.algo && el.algo.value !== newVal) el.algo.value = newVal;
    if (el.wtAlgo && el.wtAlgo.value !== newVal) el.wtAlgo.value = newVal;
    const info = ALGORITHMS.find((a) => a.id === state.algorithm);
    el.algoDesc.textContent = info ? info.desc : '';
    actions.rebuildWavetable();
  }
  el.algo.addEventListener('change', () => onAlgoSelectChange(el.algo.value));
  if (el.wtAlgo) {
    el.wtAlgo.addEventListener('change', () => onAlgoSelectChange(el.wtAlgo.value));
  }

  // Format / Root / Cycles
  el.format.addEventListener('change', () => {
    state.numFrames = parseInt(el.format.value, 10);
    ctx.updateStartFrameReadout();
    actions.rebuildWavetable();
    actions.rerenderSequencerPads?.();
  });

  el.root.addEventListener('change', () => {
    state.frameSize = parseInt(el.root.value, 10);
    // Keep audition note aligned with the wavetable root so formants play 1:1 without octave shift
    if (state.frameSize === 734) ctx.syncLastMidi(36);      // C-2
    else if (state.frameSize === 367) ctx.syncLastMidi(48); // C-3
    actions.rebuildWavetable();
  });

  el.cycles.addEventListener('change', () => {
    state.cyclesPerSlice = parseInt(el.cycles.value, 10) || 1;
    actions.rebuildWavetable();
  });

  // Patch card toggle & WAV download
  el.btnPatchCard.addEventListener('click', () => {
    el.patchCard.classList.toggle('hidden');
  });

  el.btnDownload.addEventListener('click', () => {
    if (!runtime.currentWt) return;
    downloadWavetable(runtime.currentWt, {
      text: state.text,
      algorithm: ctx.activeAlgoKey(),
      numFrames: state.numFrames,
      rootLabel: rootLabelFor(state.frameSize),
      cyclesPerSlice: state.cyclesPerSlice,
    });
  });

  // Audio file import
  el.neuralFile.addEventListener('change', async () => {
    const file = el.neuralFile.files?.[0];
    if (!file) return;
    try {
      ctx.setNeuralStatus(`DECODING ${file.name}...`, true);
      await engine.ensureStarted();
      const arrBuf = await file.arrayBuffer();
      const decoded = await engine.ctx.decodeAudioData(arrBuf);
      const mono = new Float32Array(decoded.length);
      for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
        const data = decoded.getChannelData(ch);
        for (let i = 0; i < decoded.length; i++) mono[i] += data[i] / decoded.numberOfChannels;
      }
      runtime.lastNeuralAudio = { pcm: mono, sr: decoded.sampleRate };
      ctx.setRawButtonsEnabled(true);
      const baseName = file.name.replace(/\.[^.]+$/, '');
      if (state.engineMode !== 'file') actions.setEngineMode('file');
      actions.rebuildWavetable();
      if (runtime.currentWt?.durationSec) actions.autoFitNeuralTiming(runtime.currentWt.durationSec);

      runtime.wavCounter += 1;
      const wavId = `wav-${runtime.wavCounter}`;
      const displayLabel = `#${runtime.wavCounter} "${baseName.slice(0, 14)}" · FILE`;
      runtime.wavBank.push({
        id: wavId,
        displayLabel,
        text: baseName,
        voiceTag: 'FILE',
        isFile: true,
        customVoiceId: null,
        voiceSnap: null,
        vec: null,
        pcm: mono,
        sr: decoded.sampleRate,
        wt: runtime.currentWt,
      });
      if (runtime.wavBank.length > 20) runtime.wavBank.shift();
      runtime.activeWavId = wavId;
      actions.syncVoiceAndWavDropdowns();
      actions.updateSpeechAndWtMonitors();

      ctx.setNeuralStatus(`LOADED ${file.name} (${decoded.duration.toFixed(2)}s) · BANKED AS #${runtime.wavCounter}`, false);
      engine.trig({ midi: state.lastMidi });
    } catch (err) {
      console.error(err);
      ctx.setNeuralStatus(`AUDIO ERR: ${err.message || err}`, true);
    } finally {
      el.neuralFile.value = '';
    }
  });

  el.btnTrig.addEventListener('click', () => {
    engine.trig({ midi: state.lastMidi });
  });
}
