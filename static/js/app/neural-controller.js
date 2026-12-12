/**
 * Neural Browser WASM / Local Python Engine controller:
 * model & dialect selectors, engine mode switching, synthesis & extraction runner,
 * raw TTS playback, and LFO auto-fit timing.
 */

import { ALGORITHMS } from '../speech-dsp.js';
import {
  NEURAL_VOICES,
  WORLD_NEURAL_VOICES,
  DIALECT_OPTIONS,
  MODEL_OPTIONS,
  LOCAL_MODEL_OPTIONS,
  probeLocalNeuralServer,
  resolveDeviceAndDtype,
  synthesizeAndExtractInWorker,
} from '../neural-wt.js';
import { shortVoiceName } from './context.js';

export function initNeuralController(ctx) {
  const { el, state, runtime, engine, views, actions } = ctx;

  // Populate initial neural voice options
  NEURAL_VOICES.forEach((v) => {
    const opt = document.createElement('option');
    opt.value = v.id;
    opt.textContent = v.label;
    el.neuralVoice.appendChild(opt);
  });

  function populateModelSelects(includeLocal = false) {
    const opts = includeLocal
      ? [MODEL_OPTIONS[0], ...LOCAL_MODEL_OPTIONS, ...MODEL_OPTIONS.slice(1)]
      : MODEL_OPTIONS;
    [el.neuralModel, el.embedModelSelect].forEach((sel) => {
      if (!sel) return;
      const prev = sel.value || state.neuralModel;
      sel.innerHTML = '';
      opts.forEach((m) => {
        const opt = document.createElement('option');
        opt.value = m.id;
        opt.textContent = m.label;
        sel.appendChild(opt);
      });
      sel.value = opts.some((m) => m.id === prev) ? prev : 'auto';
    });
  }

  function populateDialectSelects() {
    [el.neuralDialect, el.embedDialect].forEach((sel) => {
      if (!sel) return;
      sel.innerHTML = '';
      DIALECT_OPTIONS.forEach((d) => {
        const opt = document.createElement('option');
        opt.value = d.id;
        opt.textContent = d.label;
        sel.appendChild(opt);
      });
      sel.value = state.neuralDialect;
    });
  }

  async function refreshAutoModelBadge() {
    const info = await resolveDeviceAndDtype(state.neuralModel);
    if (info.device === 'local-py') {
      ctx.setNeuralStatus(`LOCAL SERVER · ${info.dtype.toUpperCase()} / PYTHON ONNX`, false);
      return;
    }
    const tag = info.mobile ? 'iOS/MOBILE' : 'DESKTOP';
    const accel = info.device === 'webgpu' ? 'WEBGPU' : (info.mt ? `WASM·${info.threads}T` : 'WASM·1T');
    ctx.setNeuralStatus(`${tag} · ${info.dtype.toUpperCase()} / ${accel}`, false);
  }

  populateDialectSelects();

  if (el.neuralDialect) {
    el.neuralDialect.addEventListener('change', () => {
      ctx.syncDialectInputs(el.neuralDialect.value);
      const lbl = DIALECT_OPTIONS.find((d) => d.id === state.neuralDialect)?.label || state.neuralDialect;
      ctx.setNeuralStatus(`DIALECT: ${lbl.toUpperCase()}`, false);
    });
  }
  if (el.embedDialect) {
    el.embedDialect.addEventListener('change', () => {
      ctx.syncDialectInputs(el.embedDialect.value);
      const lbl = DIALECT_OPTIONS.find((d) => d.id === state.neuralDialect)?.label || state.neuralDialect;
      ctx.setNeuralStatus(`DIALECT: ${lbl.toUpperCase()}`, false);
    });
  }

  populateModelSelects(false);
  probeLocalNeuralServer().then((info) => {
    if (info && info.available) {
      populateModelSelects(true);
      refreshAutoModelBadge();
    }
  });

  const engineBtns = Array.from(document.querySelectorAll('.engine-btn'));
  const synthOnlyEls = Array.from(document.querySelectorAll('.synth-only'));
  const neuralOnlyEls = Array.from(document.querySelectorAll('.neural-only'));
  const sampleSourceOnlyEls = Array.from(document.querySelectorAll('.sample-source-only'));
  const notFileOnlyEls = Array.from(document.querySelectorAll('.not-file-only'));

  function setEngineMode(mode) {
    state.engineMode = mode;
    const isSampleMode = mode === 'neural' || mode === 'file';
    engineBtns.forEach((b) => b.classList.toggle('active', b.dataset.engine === mode));
    synthOnlyEls.forEach((node) => node.classList.toggle('hidden', mode !== 'synth'));
    neuralOnlyEls.forEach((node) => node.classList.toggle('hidden', mode !== 'neural'));
    sampleSourceOnlyEls.forEach((node) => node.classList.toggle('hidden', !isSampleMode));
    notFileOnlyEls.forEach((node) => node.classList.toggle('hidden', mode === 'file'));
    actions.updateWavKnobVisibility();
    actions.updateEmbedBannerVisibility();
    ctx.updateNeuralDirtyState();

    if (mode === 'neural') {
      el.algoDesc.textContent = 'Pitch-synchronous extractor converts cached speech samples into 48 kHz Digitakt II slices.';
      refreshAutoModelBadge();
      if (runtime.lastNeuralAudio) actions.rebuildWavetable();
    } else if (mode === 'file') {
      el.algoDesc.textContent = 'External audio sample → pitch-synchronous Digitakt II wavetable extractor.';
      ctx.setNeuralStatus(runtime.lastNeuralAudio ? 'AUDIO SAMPLE READY · TWEAK EXTRACTOR LIVE' : 'CLICK ↑ LOAD AUDIO FILE TO IMPORT WAV/MP3', false);
      if (runtime.lastNeuralAudio) actions.rebuildWavetable();
    } else {
      const info = ALGORITHMS.find((a) => a.id === state.algorithm);
      el.algoDesc.textContent = info ? info.desc : '';
      ctx.setNeuralStatus('SYNTH DSP · LIVE', false);
      actions.rebuildWavetable();
    }
    views.wtView.render();
    views.scopeView.render();
    actions.updateSpeechAndWtMonitors();
  }

  if (el.btnActivateNeural) {
    el.btnActivateNeural.addEventListener('click', () => setEngineMode('neural'));
  }

  engineBtns.forEach((btn) => {
    btn.addEventListener('click', () => setEngineMode(btn.dataset.engine));
  });

  el.neuralVoice.addEventListener('change', () => {
    const val = el.neuralVoice.value;
    if (val.startsWith('voice:')) {
      actions.recallCustomVoiceById(val.slice(6));
      return;
    }
    runtime.activeCustomVoiceId = null;
    state.neuralVoice = val;
    if (el.embedVoiceA) el.embedVoiceA.value = state.neuralVoice;
    runtime.isRecallingVoice = true;
    try {
      actions.snapToStockVoice5D(state.neuralVoice, false);
      views.mutatePad2D.reset(true);
    } finally {
      runtime.isRecallingVoice = false;
    }
    const latest = actions.findLatestSampleForStockVoice(state.neuralVoice);
    if (latest) {
      actions.activateSampleAudio(latest, true);
      if (latest.text === state.text) runtime.lastRenderedSig = ctx.computeNeuralSourceSig();
      actions.syncVoiceAndWavDropdowns();
      actions.updateEmbedDrift();
      ctx.updateNeuralDirtyState();
      ctx.setNeuralStatus(`VOICE: ${shortVoiceName(state.neuralVoice)} · LOADED ${latest.displayLabel}`, false);
    } else {
      runtime.activeWavId = null;
      actions.syncVoiceAndWavDropdowns();
      actions.updateEmbedDrift();
      ctx.updateNeuralDirtyState();
      ctx.setNeuralStatus(`VOICE: ${shortVoiceName(state.neuralVoice)} — CLICK GENERATE TO RENDER SAMPLE`, false);
    }
  });

  el.neuralMode.addEventListener('change', () => {
    state.neuralMode = el.neuralMode.value;
    actions.updateWavKnobVisibility();
    if (runtime.lastNeuralAudio) actions.rebuildWavetable();
  });
  el.neuralFlux.addEventListener('change', () => {
    state.adaptiveFlux = el.neuralFlux.checked;
    if (runtime.lastNeuralAudio) actions.rebuildWavetable();
  });
  el.neuralModel.addEventListener('change', () => {
    state.neuralModel = el.neuralModel.value;
    if (el.embedModelSelect) el.embedModelSelect.value = state.neuralModel;
    refreshAutoModelBadge();
  });
  if (el.embedModelSelect) {
    el.embedModelSelect.addEventListener('change', () => {
      state.neuralModel = el.embedModelSelect.value;
      if (el.neuralModel) el.neuralModel.value = state.neuralModel;
      refreshAutoModelBadge();
    });
  }

  function autoFitNeuralTiming(durationSec) {
    if (!state.autoFitLfo) return;
    if (!durationSec || durationSec < 0.15) return;
    const clampedSec = Math.max(0.25, Math.min(3.0, durationSec));
    const hz = Math.max(0.2, Math.min(8.0, 1.0 / clampedSec));
    if (engine.lfoConfigs[0].mode === 'ONE' && engine.lfoConfigs[0].dest === 'POS') {
      const syncEl = document.getElementById('lfo0-sync');
      const hzEl = document.getElementById('lfo0-hz');
      const valHzEl = document.getElementById('val-lfo0-hz');
      const wrapHz = document.getElementById('wrap-lfo0-hz');
      syncEl.value = 'free';
      hzEl.value = hz.toFixed(2);
      valHzEl.textContent = `${hz.toFixed(1)} Hz`;
      wrapHz.classList.remove('hidden');
      engine.setLfo(0, { sync: 'free', freeHz: hz });
      views.lfoViews[0].setConfig(engine.lfoConfigs[0]);
    }
    el.gate.value = clampedSec.toFixed(2);
    el.valGate.textContent = `${clampedSec.toFixed(2)} s`;
    engine.setParam({ gateSec: clampedSec });
    actions.drawAdsrPreview?.();
  }

  if (el.ctlAutoFitLfo) {
    el.ctlAutoFitLfo.addEventListener('change', () => {
      state.autoFitLfo = el.ctlAutoFitLfo.checked;
    });
  }

  function isEmbedModified() {
    const e = state.embed;
    const ext = e.semanticExtrude || {};
    const isMulti = (e.voiceWeights?.length || 0) > 1;
    const isMismatch = (e.voiceWeights?.[0]?.id || state.neuralVoice) !== state.neuralVoice;
    const hasExtrude =
      Math.abs(ext.gender || 0) > 0.015 ||
      Math.abs(ext.accent || 0) > 0.015 ||
      Math.abs(ext.weight || 0) > 0.015 ||
      Math.abs(ext.energy || 0) > 0.015 ||
      Math.abs(ext.rhotic || 0) > 0.015;
    const hasMutate = (e.mutateVec?.mag || 0) > 0.01 && (e.perturbScale || 0) > 0.01;
    const hasVocoderDistort =
      Math.abs((e.prosodyScale ?? 1.0) - 1.0) > 0.02 ||
      Math.abs(e.metallicRing || 0) > 0.02 ||
      Math.abs((e.slurAmount ?? 1.0) - 1.0) > 0.02;
    return isMulti || isMismatch || hasExtrude || hasMutate || hasVocoderDistort;
  }

  function setGenTimeBadge(text, busy = false) {
    [el.neuralTime, el.embedTime].forEach((badge) => {
      if (!badge) return;
      badge.textContent = text;
      badge.classList.toggle('busy', busy);
    });
  }

  function setGenProgress(pct, mode = 'idle') {
    const clamped = Math.max(0, Math.min(100, pct));
    const rounded = Math.round(clamped);
    const pairs = [
      [el.neuralProgressWrap, el.neuralProgressFill, el.neuralProgressPct],
      [el.embedProgressWrap, el.embedProgressFill, el.embedProgressPct],
    ];
    pairs.forEach(([wrap, fill, label]) => {
      if (!wrap || !fill || !label) return;
      wrap.setAttribute('aria-valuenow', String(rounded));
      wrap.classList.toggle('busy', mode === 'busy' || mode === 'infer');
      fill.style.width = `${clamped.toFixed(1)}%`;
      fill.classList.toggle('infer', mode === 'infer');
      fill.classList.toggle('done', mode === 'done');
      fill.classList.toggle('err', mode === 'err');
      label.textContent = mode === 'err' ? 'ERR' : `${rounded}%`;
    });
  }

  let estInferSec = (() => {
    try {
      const saved = parseFloat(localStorage.getItem('robotvoice_est_infer_sec'));
      return Number.isFinite(saved) && saved > 0.5 && saved < 60 ? saved : 4.5;
    } catch {
      return 4.5;
    }
  })();

  async function runNeuralGenerate() {
    if (state.engineMode !== 'neural') {
      setEngineMode('neural');
    }
    runtime.isGeneratingNeural = true;
    el.btnNeuralGen.disabled = true;
    if (el.btnEmbedGen) el.btnEmbedGen.disabled = true;
    el.btnNeuralGen.classList.remove('needs-render');
    if (el.btnEmbedGen) el.btnEmbedGen.classList.remove('needs-render');
    if (el.sourceDirtyPill) el.sourceDirtyPill.classList.add('hidden');
    const t0 = performance.now();
    let curPhase = 'init';
    let inferStartMs = null;
    let barPct = 4;

    setGenTimeBadge('⏱ 0.0s', true);
    setGenProgress(barPct, 'busy');
    el.btnNeuralGen.textContent = '⏳ GEN 0.0s';
    if (el.btnEmbedGen) el.btnEmbedGen.textContent = '⏳ 0.0s';

    const tickId = setInterval(() => {
      const now = performance.now();
      const sec = ((now - t0) / 1000).toFixed(1);
      setGenTimeBadge(`⏱ ${sec}s`, true);
      el.btnNeuralGen.textContent = `⏳ GEN ${sec}s`;
      if (el.btnEmbedGen) el.btnEmbedGen.textContent = `⏳ ${sec}s`;

      if (curPhase === 'infer' && inferStartMs !== null) {
        const inferSec = (now - inferStartMs) / 1000;
        const ratio = inferSec / Math.max(1.0, estInferSec);
        const targetPct = 15 + 71 * (1 - Math.exp(-1.75 * ratio));
        barPct = Math.max(barPct, Math.min(86, targetPct));
        setGenProgress(barPct, 'infer');
      }
    }, 100);

    try {
      const isWorldStock = WORLD_NEURAL_VOICES.some((v) => v.id === state.neuralVoice);
      const embedConfig = (isEmbedModified() || isWorldStock || state.neuralDialect !== 'auto')
        ? actions.buildCurrentEmbedConfig()
        : null;

      const res = await synthesizeAndExtractInWorker({
        text: state.text,
        voice: state.neuralVoice,
        speed: state.neuralSpeed,
        model: state.neuralModel,
        embedConfig,
        extract: {
          numFrames: state.numFrames,
          frameSize: state.frameSize,
          cyclesPerSlice: state.cyclesPerSlice,
          mode: state.neuralMode,
          adaptiveFlux: state.adaptiveFlux,
          consonantBoost: state.consonantGrit,
          smoothing: state.smoothing,
          formantShift: state.formantShift,
        },
        onProgress: (info) => {
          const msg = typeof info === 'string' ? info : (info?.message || '');
          const phase = typeof info === 'object' ? (info?.phase || 'info') : 'info';
          const pct = typeof info === 'object' ? info?.pct : null;
          if (msg) ctx.setNeuralStatus(msg, true);

          if (phase === 'download' && typeof pct === 'number') {
            curPhase = 'download';
            barPct = Math.max(2, Math.min(98, pct));
            setGenProgress(barPct, 'busy');
          } else if (phase === 'ready') {
            curPhase = 'ready';
            barPct = 12;
            setGenProgress(barPct, 'busy');
          } else if (phase === 'embed' && typeof pct === 'number') {
            curPhase = 'embed';
            barPct = Math.max(barPct, pct);
            setGenProgress(barPct, 'busy');
          } else if (phase === 'infer') {
            curPhase = 'infer';
            inferStartMs = performance.now();
            barPct = Math.max(15, Math.min(barPct, 25));
            setGenProgress(barPct, 'infer');
          } else if (phase === 'extract') {
            if (curPhase === 'infer' && inferStartMs !== null) {
              const measured = (performance.now() - inferStartMs) / 1000;
              if (measured > 0.3 && measured < 60) {
                estInferSec = estInferSec * 0.4 + measured * 0.6;
                try { localStorage.setItem('robotvoice_est_infer_sec', estInferSec.toFixed(2)); } catch {}
              }
            }
            curPhase = 'extract';
            const extPct = typeof pct === 'number' ? pct : 0;
            barPct = 86 + (extPct / 100) * 13;
            setGenProgress(barPct, 'busy');
          }
        },
      });
      runtime.lastNeuralAudio = { pcm: res.pcm, sr: res.sr };
      ctx.setRawButtonsEnabled(true);
      if (res.wt) {
        runtime.currentWt = res.wt;
        engine.loadWavetable(runtime.currentWt);
        views.wtView.setWavetable(runtime.currentWt);
        views.scopeView.setWavetable(runtime.currentWt);
        actions.updatePatchCard();
      } else {
        actions.rebuildWavetable();
      }
      if (runtime.currentWt?.durationSec) autoFitNeuralTiming(runtime.currentWt.durationSec);
      const elapsedSec = (performance.now() - t0) / 1000;
      setGenTimeBadge(`⏱ ${elapsedSec.toFixed(2)}s`, false);
      setGenProgress(100, 'done');
      actions.recordGeneratedWav({ pcm: res.pcm, sr: res.sr, wt: runtime.currentWt });
      runtime.lastRenderedSig = ctx.computeNeuralSourceSig();
      const tInfo = res.embedTelemetry
        ? ` · Δ${res.embedTelemetry.deltaSigma.toFixed(2)}σ · ‖v‖ ${res.embedTelemetry.normL2.toFixed(2)}`
        : '';
      const accelTag = res.device === 'local-py'
        ? 'LOCAL-PY'
        : res.device === 'webgpu'
          ? 'WEBGPU'
          : (typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated ? 'WASM·MT' : 'WASM·1T');
      ctx.setNeuralStatus(`DONE · ${res.dtype.toUpperCase()}/${accelTag} · ${elapsedSec.toFixed(2)}s${tInfo}`, false);
      engine.trig({ midi: state.lastMidi });
    } catch (err) {
      console.error(err);
      setGenTimeBadge('⏱ ERR', true);
      setGenProgress(barPct, 'err');
      ctx.setNeuralStatus(`ERR: ${err.message || err}`, true);
    } finally {
      clearInterval(tickId);
      runtime.isGeneratingNeural = false;
      el.btnNeuralGen.disabled = false;
      if (el.btnEmbedGen) el.btnEmbedGen.disabled = false;
      ctx.updateNeuralDirtyState();
    }
  }

  el.btnNeuralGen.addEventListener('click', runNeuralGenerate);

  let rawPlayRaf = 0;
  async function playRawTts() {
    if (!runtime.lastNeuralAudio) return;
    await engine.ensureStarted();
    const audioCtx = engine.ctx;
    const buf = audioCtx.createBuffer(1, runtime.lastNeuralAudio.pcm.length, runtime.lastNeuralAudio.sr);
    buf.copyToChannel(runtime.lastNeuralAudio.pcm, 0);
    const src = audioCtx.createBufferSource();
    src.buffer = buf;
    src.connect(audioCtx.destination);

    cancelAnimationFrame(rawPlayRaf);
    const startCtxTime = audioCtx.currentTime;
    const dur = Math.max(0.05, buf.duration);
    const tick = () => {
      const frac = (audioCtx.currentTime - startCtxTime) / dur;
      if (frac <= 1.0) {
        views.rawSampleView.setPlayhead(frac);
        rawPlayRaf = requestAnimationFrame(tick);
      } else {
        views.rawSampleView.setPlayhead(-1);
      }
    };
    src.onended = () => {
      cancelAnimationFrame(rawPlayRaf);
      views.rawSampleView.setPlayhead(-1);
    };
    src.start();
    rawPlayRaf = requestAnimationFrame(tick);
  }

  el.btnNeuralRaw.addEventListener('click', playRawTts);
  if (el.btnTopRaw) el.btnTopRaw.addEventListener('click', playRawTts);

  Object.assign(ctx.actions, {
    setEngineMode,
    autoFitNeuralTiming,
    isEmbedModified,
    runNeuralGenerate,
    playRawTts,
  });
}
