/**
 * Custom Voice library (V1, V2, ...) & Sample WAV Bank (#1, #2, ...)
 * lifecycle management, snapshot capture/restore, and dropdown synchronization.
 */

import {
  NEURAL_VOICES,
  WORLD_NEURAL_VOICES,
  computeEmbeddingPreview,
  compareEmbeddings,
} from '../neural-wt.js';
import { shortVoiceName, updateBipolarSlider } from './context.js';

export function formatCustomVoiceLabel(num, snap, deltaSigma) {
  const top = (snap.voiceWeights || []).slice(0, 2).filter((vw, idx) => vw.weight >= 0.16 || idx === 0);
  const parts = top.length
    ? top.map((vw) => vw.name || shortVoiceName(vw.id))
    : [shortVoiceName(snap.voiceA)];
  const ood = snap.oodRadius || 0;
  const tag = ood > 1.05
    ? ` ${ood.toFixed(1)}×OOD`
    : (deltaSigma > 0.04 ? ` Δ${deltaSigma.toFixed(2)}σ` : '');
  return `V${num} · ${parts.join('+')}${tag}`;
}

export function initVoiceBank(ctx) {
  const { el, state, runtime, engine, views, actions } = ctx;

  function captureVoiceSnapshot() {
    const preview = computeEmbeddingPreview({
      voiceA: state.neuralVoice,
      embedConfig: actions.buildCurrentEmbedConfig(),
    });
    const vsBase = compareEmbeddings(preview.baseStyle, preview.style);
    return {
      vec: new Float32Array(preview.style),
      deltaSigma: vsBase.deltaSigma,
      snap: {
        voiceA: state.neuralVoice,
        dialect: state.neuralDialect,
        pos5d: [...state.embed.pos5d],
        charYMode: state.embed.charYMode,
        includeWorld: state.embed.includeWorld,
        voiceWeights: (state.embed.voiceWeights || []).map((vw) => ({ ...vw })),
        semanticExtrude: { ...state.embed.semanticExtrude },
        oodRadius: state.embed.oodRadius,
        mutateVec: { ...state.embed.mutateVec },
        seed: state.embed.seed,
        perturbScale: state.embed.perturbScale,
        prosodyScale: state.embed.prosodyScale,
        metallicRing: state.embed.metallicRing,
        slurAmount: state.embed.slurAmount,
        timbreProsodyBias: state.embed.timbreProsodyBias,
        normLock: state.embed.normLock,
        speed: state.neuralSpeed,
      },
    };
  }

  function saveCurrentCustomVoice() {
    const { vec, deltaSigma, snap } = captureVoiceSnapshot();
    runtime.customVoiceCounter += 1;
    const id = `v-${runtime.customVoiceCounter}`;
    const entry = {
      id,
      shortPin: `V${runtime.customVoiceCounter}`,
      label: formatCustomVoiceLabel(runtime.customVoiceCounter, snap, deltaSigma),
      vec,
      snap,
    };
    runtime.customVoices.push(entry);
    if (runtime.customVoices.length > 16) runtime.customVoices.shift();
    runtime.activeCustomVoiceId = id;
    actions.syncCustomPinsOnMap();
    syncVoiceAndWavDropdowns();
    actions.updateEmbedDrift();
    ctx.setNeuralStatus(`SAVED CUSTOM VOICE ${entry.label}`, false);
    return entry;
  }

  function syncVoiceAndWavDropdowns() {
    const showWorld = state.embed.includeWorld || WORLD_NEURAL_VOICES.some((v) => v.id === state.neuralVoice);

    if (el.neuralVoice) {
      el.neuralVoice.innerHTML = '';
      if (runtime.customVoices.length > 0) {
        const grpCustom = document.createElement('optgroup');
        grpCustom.label = '★ CUSTOM VOICES (02:VOICE LAB)';
        for (let i = runtime.customVoices.length - 1; i >= 0; i--) {
          const cv = runtime.customVoices[i];
          const opt = document.createElement('option');
          opt.value = `voice:${cv.id}`;
          opt.textContent = cv.label;
          grpCustom.appendChild(opt);
        }
        el.neuralVoice.appendChild(grpCustom);
      }

      const grpStock = document.createElement('optgroup');
      grpStock.label = 'STOCK KOKORO VOICES (US / UK)';
      NEURAL_VOICES.forEach((v) => {
        const opt = document.createElement('option');
        opt.value = v.id;
        opt.textContent = v.label;
        grpStock.appendChild(opt);
      });
      el.neuralVoice.appendChild(grpStock);

      if (showWorld) {
        const grpWorld = document.createElement('optgroup');
        grpWorld.label = 'WORLD ACCENT VOICES (26)';
        WORLD_NEURAL_VOICES.forEach((v) => {
          const opt = document.createElement('option');
          opt.value = v.id;
          opt.textContent = v.label;
          grpWorld.appendChild(opt);
        });
        el.neuralVoice.appendChild(grpWorld);
      }

      el.neuralVoice.value = runtime.activeCustomVoiceId ? `voice:${runtime.activeCustomVoiceId}` : state.neuralVoice;
    }

    if (el.embedVoiceA) {
      el.embedVoiceA.innerHTML = '';
      const grpEn = document.createElement('optgroup');
      grpEn.label = 'US / UK VOICES (28)';
      NEURAL_VOICES.forEach((v) => {
        const opt = document.createElement('option');
        opt.value = v.id;
        opt.textContent = v.label;
        grpEn.appendChild(opt);
      });
      el.embedVoiceA.appendChild(grpEn);

      if (showWorld) {
        const grpWorld = document.createElement('optgroup');
        grpWorld.label = 'WORLD ACCENT VOICES (26)';
        WORLD_NEURAL_VOICES.forEach((v) => {
          const opt = document.createElement('option');
          opt.value = v.id;
          opt.textContent = v.label;
          grpWorld.appendChild(opt);
        });
        el.embedVoiceA.appendChild(grpWorld);
      }
      el.embedVoiceA.value = state.neuralVoice;
    }

    if (el.embedCustomVoiceSelect) {
      el.embedCustomVoiceSelect.innerHTML = '';
      const liveOpt = document.createElement('option');
      liveOpt.value = '';
      liveOpt.textContent = runtime.customVoices.length ? '— LIVE / UNSAVED —' : 'NO CUSTOM VOICES';
      el.embedCustomVoiceSelect.appendChild(liveOpt);
      for (let i = runtime.customVoices.length - 1; i >= 0; i--) {
        const cv = runtime.customVoices[i];
        const opt = document.createElement('option');
        opt.value = cv.id;
        opt.textContent = cv.label;
        el.embedCustomVoiceSelect.appendChild(opt);
      }
      el.embedCustomVoiceSelect.value = runtime.activeCustomVoiceId || '';
    }
    const hasSelectedCv = Boolean(runtime.activeCustomVoiceId);
    if (el.btnEmbedUpdateVoice) el.btnEmbedUpdateVoice.disabled = !hasSelectedCv;
    if (el.btnEmbedRenameVoice) el.btnEmbedRenameVoice.disabled = !hasSelectedCv;
    if (el.btnEmbedDeleteVoice) el.btnEmbedDeleteVoice.disabled = !hasSelectedCv;

    [el.neuralWavSelect, el.embedBuildSelect, el.wtWavSelect].forEach((sel) => {
      if (!sel) return;
      sel.innerHTML = '';
      const emptyOpt = document.createElement('option');
      emptyOpt.value = '';
      emptyOpt.textContent = runtime.wavBank.length ? '— SELECT SAMPLE —' : 'NO SAMPLES YET';
      sel.appendChild(emptyOpt);

      for (let i = runtime.wavBank.length - 1; i >= 0; i--) {
        const w = runtime.wavBank[i];
        const opt = document.createElement('option');
        opt.value = w.id;
        opt.textContent = w.displayLabel;
        sel.appendChild(opt);
      }
      sel.value = runtime.activeWavId || '';
    });
  }

  function applyVoiceSnapshot(s) {
    state.neuralVoice = s.voiceA || 'am_adam';
    if (s.dialect) ctx.syncDialectInputs(s.dialect);
    state.embed.includeWorld = Boolean(s.includeWorld);
    if (el.ctlWorldVoices) el.ctlWorldVoices.checked = state.embed.includeWorld;

    state.embed.seed = s.seed ?? 1337;
    state.embed.perturbScale = s.perturbScale ?? 1.5;
    state.embed.prosodyScale = s.prosodyScale ?? 1.0;
    state.embed.metallicRing = s.metallicRing ?? 0.0;
    state.embed.slurAmount = s.slurAmount ?? 1.0;
    state.embed.timbreProsodyBias = s.timbreProsodyBias ?? 0;
    state.embed.normLock = Boolean(s.normLock);
    state.neuralSpeed = s.speed ?? 1.0;

    actions.syncVocoderSlidersFromState();
    el.ctlEmbedScale.value = String(state.embed.perturbScale);
    el.valEmbedScale.textContent = `${state.embed.perturbScale.toFixed(2)}σ`;
    el.ctlEmbedBias.value = String(state.embed.timbreProsodyBias);
    el.valEmbedBias.textContent = Math.abs(state.embed.timbreProsodyBias) < 0.05
      ? 'BALANCED'
      : (state.embed.timbreProsodyBias < 0
        ? `TIMBRE ${Math.round(-state.embed.timbreProsodyBias * 100)}%`
        : `PROSODY ${Math.round(state.embed.timbreProsodyBias * 100)}%`);
    updateBipolarSlider(el.ctlEmbedBias);
    ctx.syncSpeedInputs(state.neuralSpeed);
    el.ctlEmbedNorm.checked = state.embed.normLock;

    actions.setCharacterPlaneYMode(s.charYMode || state.embed.charYMode || 'energy');
    const p5 = Array.isArray(s.pos5d) ? s.pos5d : (Array.isArray(s.pos4d) ? [...s.pos4d, 0] : null);
    if (p5) {
      actions.applyPos5D(p5, false);
    } else {
      actions.snapToStockVoice5D(state.neuralVoice, false);
    }
    views.mutatePad2D.setVectorObj(s.mutateVec || { x: 0, y: 0, z: 0 }, true);
    actions.syncRangeButtons();
  }

  function findLatestSampleForCustomVoice(voiceId) {
    for (let i = runtime.wavBank.length - 1; i >= 0; i--) {
      if (runtime.wavBank[i].customVoiceId === voiceId) return runtime.wavBank[i];
    }
    return null;
  }

  function findLatestSampleForStockVoice(stockVoiceId) {
    for (let i = runtime.wavBank.length - 1; i >= 0; i--) {
      const w = runtime.wavBank[i];
      if (!w.customVoiceId && w.voiceSnap?.voiceA === stockVoiceId) return w;
    }
    return null;
  }

  function activateSampleAudio(entry, triggerAudition = true) {
    if (!entry) return;
    runtime.activeWavId = entry.id;
    if (entry.pcm && entry.sr) {
      runtime.lastNeuralAudio = { pcm: entry.pcm, sr: entry.sr };
      ctx.setRawButtonsEnabled(true);
    }
    if (entry.wt) {
      runtime.currentWt = entry.wt;
      engine.loadWavetable(runtime.currentWt);
      views.wtView.setWavetable(runtime.currentWt);
      views.scopeView.setWavetable(runtime.currentWt);
      actions.updatePatchCard();
      if (runtime.currentWt.durationSec) actions.autoFitNeuralTiming(runtime.currentWt.durationSec);
      if (triggerAudition) engine.trig({ midi: state.lastMidi });
    }
    if (entry.vec) runtime.lastGenVec = entry.vec;
  }

  function recallCustomVoiceById(voiceId) {
    const cv = runtime.customVoices.find((v) => v.id === voiceId);
    if (!cv) return;
    runtime.isRecallingVoice = true;
    try {
      if (state.engineMode !== 'neural') actions.setEngineMode('neural');
      applyVoiceSnapshot(cv.snap);
      runtime.activeCustomVoiceId = cv.id;
      const latest = findLatestSampleForCustomVoice(cv.id);
      if (latest) {
        activateSampleAudio(latest, true);
        if (latest.text === state.text) runtime.lastRenderedSig = ctx.computeNeuralSourceSig();
        syncVoiceAndWavDropdowns();
        actions.updateEmbedDrift();
        ctx.updateNeuralDirtyState();
        ctx.setNeuralStatus(`VOICE ${cv.shortPin} · LOADED ${latest.displayLabel}`, false);
      } else {
        runtime.activeWavId = null;
        syncVoiceAndWavDropdowns();
        actions.updateEmbedDrift();
        ctx.updateNeuralDirtyState();
        ctx.setNeuralStatus(`VOICE ${cv.label} SELECTED — CLICK GENERATE TO RENDER SAMPLE`, false);
      }
    } finally {
      runtime.isRecallingVoice = false;
    }
  }

  function recallWavById(wavId) {
    const entry = runtime.wavBank.find((w) => w.id === wavId);
    if (!entry) return;
    runtime.isRecallingVoice = true;
    try {
      if (entry.isFile) {
        if (state.engineMode !== 'file') actions.setEngineMode('file');
      } else if (state.engineMode !== 'neural') {
        actions.setEngineMode('neural');
      }
      if (entry.text) {
        ctx.syncPhraseInputs(entry.text);
      }
      if (entry.voiceSnap) {
        applyVoiceSnapshot(entry.voiceSnap);
      }
      runtime.activeCustomVoiceId = entry.customVoiceId || null;
      activateSampleAudio(entry, true);
      if (!entry.isFile) {
        runtime.lastRenderedSig = ctx.computeNeuralSourceSig();
      }
      syncVoiceAndWavDropdowns();
      ctx.updateNeuralDirtyState();
      actions.updateEmbedDrift();
      ctx.setNeuralStatus(`LOADED SAMPLE ${entry.displayLabel}`, false);
    } finally {
      runtime.isRecallingVoice = false;
    }
  }

  function recordGeneratedWav(audio = null) {
    let voiceTag = shortVoiceName(state.neuralVoice);
    let voiceSnap = null;
    let vecCopy = null;

    if (actions.isEmbedModified()) {
      let cv = runtime.activeCustomVoiceId
        ? runtime.customVoices.find((v) => v.id === runtime.activeCustomVoiceId)
        : null;
      if (!cv) {
        cv = saveCurrentCustomVoice();
      }
      voiceTag = cv.shortPin;
      voiceSnap = cv.snap;
      vecCopy = cv.vec;
    } else {
      const cap = captureVoiceSnapshot();
      voiceSnap = cap.snap;
      vecCopy = cap.vec;
    }

    runtime.lastGenVec = vecCopy;
    runtime.wavCounter += 1;
    const wavId = `wav-${runtime.wavCounter}`;
    const phraseShort = (state.text || 'robot voice').trim().slice(0, 14);
    const displayLabel = `#${runtime.wavCounter} "${phraseShort}" · ${voiceTag}`;

    runtime.wavBank.push({
      id: wavId,
      displayLabel,
      text: state.text,
      voiceTag,
      customVoiceId: runtime.activeCustomVoiceId,
      voiceSnap,
      vec: vecCopy,
      pcm: audio?.pcm || null,
      sr: audio?.sr || null,
      wt: audio?.wt || null,
    });
    if (runtime.wavBank.length > 20) runtime.wavBank.shift();
    runtime.activeWavId = wavId;
    syncVoiceAndWavDropdowns();
    actions.updateSpeechAndWtMonitors();
    actions.updateEmbedDrift();
  }

  // ---- Event Wiring: Sample Bank & Custom Voice Lifecycle ----
  [el.neuralWavSelect, el.embedBuildSelect, el.wtWavSelect].forEach((sel) => {
    if (!sel) return;
    sel.addEventListener('change', () => {
      const id = sel.value;
      if (id) recallWavById(id);
    });
  });

  if (el.embedCustomVoiceSelect) {
    el.embedCustomVoiceSelect.addEventListener('change', () => {
      const id = el.embedCustomVoiceSelect.value;
      if (id) {
        recallCustomVoiceById(id);
      } else {
        runtime.activeCustomVoiceId = null;
        syncVoiceAndWavDropdowns();
        ctx.updateNeuralDirtyState();
      }
    });
  }
  if (el.btnEmbedSaveVoice) {
    el.btnEmbedSaveVoice.addEventListener('click', () => {
      saveCurrentCustomVoice();
      ctx.updateNeuralDirtyState();
    });
  }
  if (el.btnEmbedUpdateVoice) {
    el.btnEmbedUpdateVoice.addEventListener('click', () => {
      const cv = runtime.customVoices.find((v) => v.id === runtime.activeCustomVoiceId);
      if (!cv) return;
      const { vec, deltaSigma, snap } = captureVoiceSnapshot();
      const idxNum = parseInt(cv.shortPin.replace(/\D+/g, ''), 10) || 1;
      cv.vec = vec;
      cv.snap = snap;
      if (!cv.customName) {
        cv.label = formatCustomVoiceLabel(idxNum, snap, deltaSigma);
      }
      actions.syncCustomPinsOnMap();
      syncVoiceAndWavDropdowns();
      actions.updateEmbedDrift();
      ctx.updateNeuralDirtyState();
      ctx.setNeuralStatus(`UPDATED ${cv.label}`, false);
    });
  }
  if (el.btnEmbedRenameVoice) {
    el.btnEmbedRenameVoice.addEventListener('click', () => {
      const cv = runtime.customVoices.find((v) => v.id === runtime.activeCustomVoiceId);
      if (!cv) return;
      const next = window.prompt(`Rename Custom Voice ${cv.shortPin}:`, cv.customName || cv.label);
      if (!next || !next.trim()) return;
      cv.customName = next.trim().slice(0, 28);
      cv.label = `${cv.shortPin} · ${cv.customName}`;
      syncVoiceAndWavDropdowns();
      ctx.setNeuralStatus(`RENAMED ${cv.label}`, false);
    });
  }
  if (el.btnEmbedDeleteVoice) {
    el.btnEmbedDeleteVoice.addEventListener('click', () => {
      if (!runtime.activeCustomVoiceId) return;
      const idx = runtime.customVoices.findIndex((v) => v.id === runtime.activeCustomVoiceId);
      if (idx < 0) return;
      const removed = runtime.customVoices.splice(idx, 1)[0];
      runtime.activeCustomVoiceId = null;
      actions.syncCustomPinsOnMap();
      syncVoiceAndWavDropdowns();
      actions.updateEmbedDrift();
      ctx.updateNeuralDirtyState();
      ctx.setNeuralStatus(`DELETED ${removed.label}`, false);
    });
  }

  Object.assign(ctx.actions, {
    saveCurrentCustomVoice,
    syncVoiceAndWavDropdowns,
    findLatestSampleForStockVoice,
    activateSampleAudio,
    recallCustomVoiceById,
    recallWavById,
    recordGeneratedWav,
  });
}
