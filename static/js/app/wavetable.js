/**
 * Wavetable synthesis/extraction coordination, monitor updates, and Digitakt II patch card.
 */

import { textToPhonemes, parsePhonemeString, formatPhonemeString } from '../phonemes.js';
import { ALGORITHMS, generateSpeechWavetable } from '../speech-dsp.js';
import { extractSpeechWavetable } from '../neural-wt.js';
import { buildExportFilename } from '../wav-export.js';
import { NEURAL_MODES_WITH_SMOOTH, rootLabelFor } from './context.js';

export function initWavetableController(ctx) {
  const { el, state, runtime, engine, views } = ctx;
  let rebuildTimer = null;

  function updateWavKnobVisibility() {
    const isSampleMode = state.engineMode === 'neural' || state.engineMode === 'file';
    if (el.knobBright) el.knobBright.classList.toggle('hidden', isSampleMode);
    const showSmooth = !isSampleMode || NEURAL_MODES_WITH_SMOOTH.has(state.neuralMode);
    if (el.knobSmooth) el.knobSmooth.classList.toggle('hidden', !showSmooth);
    if (el.lblSmooth) el.lblSmooth.textContent = isSampleMode ? 'FRAME SMOOTH' : 'COARTICULATION';
  }

  function updateEmbedBannerVisibility() {
    const isNeural = state.engineMode === 'neural';
    if (el.tabBtnEmbed) el.tabBtnEmbed.classList.toggle('tab-dimmed', !isNeural);
    if (el.embedModeBanner) el.embedModeBanner.classList.toggle('hidden', isNeural);
    if (el.embedBannerMode) el.embedBannerMode.textContent = state.engineMode.toUpperCase();
  }

  function updateSpeechAndWtMonitors() {
    if (state.engineMode === 'synth') {
      if (el.rawMonitorTitle) {
        el.rawMonitorTitle.innerHTML = 'UTTERANCE &amp; PHONEME TIMELINE · <span class="mono-dim">CLICK TO SPEAK</span>';
      }
      if (el.rawMonitorMeta) {
        const pCount = (state.phonemes || []).filter((p) => p !== '_').length;
        el.rawMonitorMeta.textContent = `${pCount} PHONEMES · SYNTH DIRECT → 03:WAVETABLE`;
      }
    } else {
      if (el.rawMonitorTitle) {
        el.rawMonitorTitle.innerHTML = 'RAW SPEECH SAMPLE WAVEFORM · <span class="mono-dim">CLICK TO PLAY RAW</span>';
      }
      if (el.rawMonitorMeta) {
        if (runtime.lastNeuralAudio?.pcm?.length) {
          const dur = (runtime.lastNeuralAudio.pcm.length / runtime.lastNeuralAudio.sr).toFixed(2);
          const khz = (runtime.lastNeuralAudio.sr / 1000).toFixed(1);
          el.rawMonitorMeta.textContent = `${dur}s · ${khz} kHz RAW PCM · ${state.numFrames} SLICE TICKS`;
        } else {
          el.rawMonitorMeta.textContent = 'AWAITING SAMPLE';
        }
      }
    }

    views.rawSampleView.setState({
      mode: state.engineMode,
      pcm: runtime.lastNeuralAudio?.pcm || null,
      sr: runtime.lastNeuralAudio?.sr || 24000,
      numFrames: state.numFrames,
      phonemes: state.phonemes,
      wt: runtime.currentWt,
    });

    if (el.wtInputBadge) {
      if (state.engineMode === 'synth') {
        const info = ALGORITHMS.find((a) => a.id === state.algorithm);
        el.wtInputBadge.textContent = `INPUT: SYNTH · ${(info?.name || state.algorithm).toUpperCase()}`;
      } else {
        const activeSample = runtime.activeWavId
          ? runtime.wavBank.find((w) => w.id === runtime.activeWavId)
          : null;
        el.wtInputBadge.textContent = activeSample
          ? `INPUT: ${activeSample.displayLabel}`
          : (runtime.lastNeuralAudio ? 'INPUT: LIVE SAMPLE' : 'INPUT: NO SAMPLE YET');
      }
    }
  }

  function updatePatchCard() {
    updateSpeechAndWtMonitors();
    if (!runtime.currentWt) return;
    const totalSamples = runtime.currentWt.data.length;
    const durationMs = ((totalSamples / runtime.currentWt.sampleRate) * 1000).toFixed(0);
    const rootLbl = rootLabelFor(state.frameSize);
    const fname = buildExportFilename({
      text: state.text,
      algorithm: ctx.activeAlgoKey(),
      numFrames: state.numFrames,
      rootLabel: rootLbl,
      cyclesPerSlice: state.cyclesPerSlice,
    });

    const cycNote = state.cyclesPerSlice > 1 ? ` · ${state.cyclesPerSlice}× cycles/slice` : '';
    el.patchMeta.textContent = `${fname} · 48 kHz 16-bit Mono · ${totalSamples.toLocaleString()} smp (${durationMs} ms)${cycNote} · Filter/ADSR/LFOs are preview-only`;
    if (el.exportSpecBadge) {
      const cycShort = state.cyclesPerSlice > 1 ? `×${state.cyclesPerSlice}` : '';
      const rootDash = state.frameSize === 734 ? 'C-2' : state.frameSize === 367 ? 'C-3' : 'STD';
      el.exportSpecBadge.textContent = `${state.numFrames}×${state.frameSize}${cycShort} · ${rootDash}`;
    }

    const isOneShot = state.numFrames === 120;
    const kv = (parts) => parts.map((p) => `<span class="patch-kv">${p}</span>`).join(' · ');
    const items = isOneShot
      ? [
          ['SRC MACHINE', 'ONE SHOT'],
          ['PLAY MODE', 'FWD.L (Forward Loop)'],
          ['START / LEN', kv(['STA: 0.00', 'LEN: 1.00'])],
          ['LFO 1 (SPEECH SWEEP)', kv(['MODE: ONE', 'WAVE: RAMP', 'DEST: STA', 'DEP: +60'])],
          ['AMP PAGE', kv(['ATK: 2', 'HLD: match LFO', 'DEC: 20'])],
          ['TUNING', `${rootLbl} (${runtime.currentWt.rootHz.toFixed(1)} Hz) — plays in tune`],
        ]
      : [
          ['SRC MACHINE', 'GRID'],
          ['GRID SLICES', kv(['64 SLICES', 'LEN: 1', 'LOOP: ON'])],
          ['SLICE', 'SLC: 1 (base frame)'],
          ['LFO 1 (SPEECH SWEEP)', kv(['MODE: ONE', 'WAVE: RAMP', 'DEST: SLC', 'DEP: +63'])],
          ['AMP PAGE', kv(['ATK: 2', 'HLD: match LFO', 'DEC: 20'])],
          ['TUNING', `${rootLbl} (${runtime.currentWt.rootHz.toFixed(1)} Hz) — plays in tune`],
        ];

    el.patchGrid.innerHTML = items
      .map(([k, v]) => `<div class="patch-item"><span>${k}</span>${v}</div>`)
      .join('');
  }

  function rebuildWavetable() {
    if (state.engineMode === 'neural' || state.engineMode === 'file') {
      if (!runtime.lastNeuralAudio) {
        updatePatchCard();
        return;
      }
      runtime.currentWt = extractSpeechWavetable({
        pcm: runtime.lastNeuralAudio.pcm,
        sr: runtime.lastNeuralAudio.sr,
        numFrames: state.numFrames,
        frameSize: state.frameSize,
        cyclesPerSlice: state.cyclesPerSlice,
        mode: state.neuralMode,
        adaptiveFlux: state.adaptiveFlux,
        consonantBoost: state.consonantGrit,
        smoothing: state.smoothing,
        formantShift: state.formantShift,
      });
      engine.loadWavetable(runtime.currentWt);
      views.wtView.setWavetable(runtime.currentWt);
      views.scopeView.setWavetable(runtime.currentWt);
      updatePatchCard();
      return;
    }

    if (!state.manualPhonemes) {
      state.phonemes = textToPhonemes(state.text);
      el.phoneme.value = formatPhonemeString(state.phonemes);
    } else {
      state.phonemes = parsePhonemeString(el.phoneme.value);
    }

    runtime.currentWt = generateSpeechWavetable({
      phonemes: state.phonemes,
      algorithm: state.algorithm,
      numFrames: state.numFrames,
      frameSize: state.frameSize,
      cyclesPerSlice: state.cyclesPerSlice,
      formantShift: state.formantShift,
      brightness: state.brightness,
      consonantGrit: state.consonantGrit,
      smoothing: state.smoothing,
    });

    engine.loadWavetable(runtime.currentWt);
    views.wtView.setWavetable(runtime.currentWt);
    views.scopeView.setWavetable(runtime.currentWt);
    updatePatchCard();
  }

  function scheduleRebuild() {
    clearTimeout(rebuildTimer);
    rebuildTimer = setTimeout(rebuildWavetable, 25);
  }

  Object.assign(ctx.actions, {
    updateWavKnobVisibility,
    updateEmbedBannerVisibility,
    updateSpeechAndWtMonitors,
    updatePatchCard,
    rebuildWavetable,
    scheduleRebuild,
  });
}
