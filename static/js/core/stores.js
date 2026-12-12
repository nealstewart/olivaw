/**
 * Pure Studio Signal Store Factory (`createStudioStores`):
 * Composes the 7 domain stores (`ui`, `samples`, `speech`, `voiceLab`, `wt`, `synth`, `seq`)
 * and provides atomic `batch()` cross-store workflows (voice recall, WAV bank recall,
 * neural/file generation commit, root pitch snap, and note-picker assignment).
 *
 * Zero DOM, zero WebAudio, zero Worker coupling — 100% deterministic and unit-testable.
 */

import { batch } from './signals.js';
import { shortVoiceName } from './selectors.js';
import { createUiStore } from './stores/ui-store.js';
import { createSamplesStore } from './stores/samples-store.js';
import { createSpeechStore } from './stores/speech-store.js';
import { createVoiceLabStore } from './stores/voice-lab-store.js';
import { createWtStore } from './stores/wt-store.js';
import { createSynthStore } from './stores/synth-store.js';
import { createSeqStore } from './stores/seq-store.js';

export function createStudioStores() {
  const ui = createUiStore();
  const samples = createSamplesStore();
  const speech = createSpeechStore({ ui, samples });
  const voiceLab = createVoiceLabStore({ ui, speech, samples });
  const wt = createWtStore({ speech, samples });
  const synth = createSynthStore({ ui });
  const seq = createSeqStore();

  function activateCachedSample(entry) {
    const prevWt = wt.currentWt.peek();
    samples.activateEntry(entry);
    if (entry.wt) {
      wt.setWavetable(entry.wt);
      if (entry.wt.durationSec) {
        synth.autoFitDuration(entry.wt.durationSec);
      }
    }
    return Boolean(samples.activeId.peek() && wt.currentWt.peek() && wt.currentWt.peek() !== prevWt);
  }

  function setRoot(frameSize) {
    batch(() => {
      wt.setFrameSize(frameSize);
      if (frameSize === 734) synth.setLastMidi(36);
      else if (frameSize === 367) synth.setLastMidi(48);
    });
  }

  function pickNote(midi) {
    return batch(() => {
      const { stepIdx } = ui.notePicker.peek();
      let startOffset = 0;
      if (typeof stepIdx === 'number' && stepIdx >= 0) {
        const curStep = seq.steps.peek()[stepIdx];
        if (curStep) {
          startOffset = curStep.startOffset ?? 0;
          seq.patchStep(stepIdx, { midi, active: true });
        }
      }
      synth.setLastMidi(midi);
      ui.closeNotePicker();
      return { stepIdx, startOffset };
    });
  }

  function selectCustomVoice(voiceId) {
    return batch(() => {
      if (!voiceId) {
        voiceLab.activeCustomVoiceId.value = null;
        return { wtChanged: false };
      }
      const cv = voiceLab.customVoices.peek().find((v) => v.id === voiceId);
      if (!cv) return { wtChanged: false };

      speech.engineMode.value = 'neural';
      voiceLab.applySnapshot(cv.snap);
      voiceLab.activeCustomVoiceId.value = cv.id;

      const latest = samples.latestForCustomVoice(cv.id);
      if (latest) {
        const wtChanged = activateCachedSample(latest);
        if (latest.text === speech.text.peek()) {
          speech.lastRenderedSig.value = voiceLab.sourceSig.peek();
        }
        ui.setStatus(`VOICE ${cv.shortPin} · LOADED ${latest.displayLabel}`, false);
        return { wtChanged };
      }

      samples.clearActiveId();
      ui.setStatus(`VOICE ${cv.label} SELECTED — CLICK GENERATE TO RENDER SAMPLE`, false);
      return { wtChanged: false };
    });
  }

  function snapToVoice(voiceId, source = 'lab') {
    return batch(() => {
      if (source === 'lab' && speech.engineMode.peek() !== 'neural') {
        speech.engineMode.value = 'neural';
      }
      voiceLab.snapGeometryToStockVoice(voiceId);
      voiceLab.activeCustomVoiceId.value = null;
      voiceLab.mutateVec.value = { x: 0, y: 0, z: 0, mag: 0 };

      const latest = samples.latestForStockVoice(voiceId);
      if (latest) {
        const wtChanged = activateCachedSample(latest);
        if (latest.text === speech.text.peek()) {
          speech.lastRenderedSig.value = voiceLab.sourceSig.peek();
        }
        ui.setStatus(`VOICE: ${shortVoiceName(voiceId)} · LOADED ${latest.displayLabel}`, false);
        return { wtChanged };
      }

      samples.clearActiveId();
      const message = source === 'speech'
        ? `VOICE: ${shortVoiceName(voiceId)} — CLICK GENERATE TO RENDER SAMPLE`
        : `SNAP TO VOICE: ${shortVoiceName(voiceId)}`;
      ui.setStatus(message, false);
      return { wtChanged: false };
    });
  }

  function selectSpeechVoice(val) {
    return typeof val === 'string' && val.startsWith('voice:')
      ? selectCustomVoice(val.slice(6))
      : snapToVoice(val, 'speech');
  }

  function recallWav(wavId) {
    return batch(() => {
      const entry = samples.findById(wavId);
      if (!entry) return { wtChanged: false };

      speech.engineMode.value = entry.isFile ? 'file' : 'neural';
      if (entry.text) {
        speech.setText(entry.text);
      } else {
        speech.manualPhonemes.value = false;
      }
      if (entry.voiceSnap) {
        voiceLab.applySnapshot(entry.voiceSnap);
      }
      voiceLab.activeCustomVoiceId.value = entry.customVoiceId || null;
      const wtChanged = activateCachedSample(entry);
      if (!entry.isFile) {
        speech.lastRenderedSig.value = voiceLab.sourceSig.peek();
      }
      ui.setStatus(`LOADED SAMPLE ${entry.displayLabel}`, false);
      return { wtChanged };
    });
  }

  function completeNeuralGen(p) {
    return batch(() => {
      samples.setRawAudio({ pcm: p.pcm, sr: p.sr });
      if (p.wt) {
        wt.setWavetable(p.wt);
      }
      speech.setGenerating(false);
      speech.patchGenProgress({
        pct: 100,
        mode: 'done',
        timeText: `⏱ ${p.elapsedSec.toFixed(2)}s`,
        timeBusy: false,
        btnText: null,
      });

      const activeWt = wt.currentWt.peek();
      if (activeWt?.durationSec) {
        synth.autoFitDuration(activeWt.durationSec);
      }

      let voiceTag = shortVoiceName(speech.neuralVoice.peek());
      const liveCap = voiceLab.captureSnapshot();

      if (voiceLab.isModified.peek()) {
        const curCvId = voiceLab.activeCustomVoiceId.peek();
        let cv = curCvId ? voiceLab.customVoices.peek().find((v) => v.id === curCvId) : null;
        if (!cv) {
          cv = voiceLab.saveCustomVoice({ quiet: true });
        }
        voiceTag = cv.shortPin;
      }

      samples.append({
        text: speech.text.peek(),
        voiceTag,
        customVoiceId: voiceLab.activeCustomVoiceId.peek(),
        voiceSnap: liveCap.snap,
        vec: liveCap.vec,
        pcm: p.pcm,
        sr: p.sr,
        wt: activeWt,
      });

      speech.lastRenderedSig.value = voiceLab.sourceSig.peek();
      ui.setStatus(p.statusMessage, false);
    });
  }

  function completeFileImport(p) {
    return batch(() => {
      speech.engineMode.value = 'file';
      wt.setWavetable(p.wt);
      if (p.wt?.durationSec) {
        synth.autoFitDuration(p.wt.durationSec);
      }
      const { number } = samples.append({
        text: p.baseName,
        voiceTag: 'FILE',
        isFile: true,
        pcm: p.pcm,
        sr: p.sr,
        wt: p.wt,
      });
      ui.setStatus(
        `LOADED ${p.fileName} (${p.durationSec.toFixed(2)}s) · BANKED AS #${number}`,
        false
      );
    });
  }

  return {
    ui,
    samples,
    speech,
    voiceLab,
    wt,
    synth,
    seq,

    setRoot,
    pickNote,
    selectCustomVoice,
    snapToVoice,
    selectSpeechVoice,
    recallWav,
    completeNeuralGen,
    completeFileImport,
  };
}
