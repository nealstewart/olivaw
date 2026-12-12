/**
 * Async Neural Synthesis & Raw PCM Playback I/O helpers (zero event bus, zero DOM listeners).
 * Invoked exclusively by `app/effects.js` (`runEffects`).
 */

import {
  probeLocalNeuralServer,
  resolveDeviceAndDtype,
  synthesizeAndExtractInWorker,
} from '../neural-wt.js';
import { drawRawSample } from '../visualizers.js';
import {
  selectIsEmbedModified,
  selectCurrentEmbedConfig,
} from '../core/selectors.js';

export function createNeuralEffects({ el, store, audio }) {
  let estInferSec = Number(localStorage.getItem('robotvoice_est_infer_sec')) || 3.4;
  let rawPlayRaf = 0;

  async function refreshAutoModelBadge() {
    const info = await resolveDeviceAndDtype(store.getState().neuralModel);
    if (info.device === 'local-py') {
      store.dispatch({ type: 'SET_STATUS', payload: { message: `LOCAL SERVER · ${info.dtype.toUpperCase()} / PYTHON ONNX`, busy: false } });
      return;
    }
    const tag = info.mobile ? 'iOS/MOBILE' : 'DESKTOP';
    const accel = info.device === 'webgpu' ? 'WEBGPU' : (info.mt ? `WASM·${info.threads}T` : 'WASM·1T');
    store.dispatch({ type: 'SET_STATUS', payload: { message: `${tag} · ${info.dtype.toUpperCase()} / ${accel}`, busy: false } });
  }

  function probeServer() {
    probeLocalNeuralServer().then((info) => {
      if (info?.available) {
        store.dispatch({ type: 'SET_LOCAL_SERVER', payload: true });
        if (store.getState().engineMode === 'neural') refreshAutoModelBadge();
      }
    });
  }

  async function runNeuralGenerate() {
    const s0 = store.getState();
    if (s0.isGeneratingNeural) return;

    const phrase = s0.text.trim() || 'robot voice';
    store.dispatch({ type: 'SET_GENERATING', payload: true });
    if (s0.engineMode !== 'neural') {
      store.dispatch({ type: 'SET_ENGINE_MODE', payload: 'neural' });
    }

    const t0 = performance.now();
    let curPhase = 'init';
    let inferStartMs = null;
    let barPct = 2;

    store.dispatch({
      type: 'SET_GEN_PROGRESS',
      payload: { pct: 2, mode: 'busy', timeText: '⏱ 0.0s', timeBusy: true, btnText: '⏳ GEN 2%' },
    });

    const tickId = setInterval(() => {
      const elapsed = (performance.now() - t0) / 1000;
      if (curPhase === 'infer' && inferStartMs !== null) {
        const inferElapsed = (performance.now() - inferStartMs) / 1000;
        const asym = 1 - Math.exp(-inferElapsed / Math.max(0.6, estInferSec * 0.72));
        barPct = Math.max(barPct, 16 + asym * 69);
      }
      store.dispatch({
        type: 'SET_GEN_PROGRESS',
        payload: {
          pct: barPct,
          mode: curPhase === 'infer' ? 'infer' : 'busy',
          timeText: `⏱ ${elapsed.toFixed(1)}s`,
          timeBusy: true,
          btnText: `⏳ GEN ${Math.round(barPct)}%`,
        },
      });
    }, 100);

    try {
      const s = store.getState();
      const embedConfig = selectIsEmbedModified(s) ? selectCurrentEmbedConfig(s) : null;

      const res = await synthesizeAndExtractInWorker({
        text: phrase,
        voice: s.neuralVoice,
        dialect: s.neuralDialect,
        modelSetting: s.neuralModel,
        speed: s.neuralSpeed,
        embedConfig,
        extractParams: {
          numFrames: s.numFrames,
          frameSize: s.frameSize,
          cyclesPerSlice: s.cyclesPerSlice,
          mode: s.neuralMode,
          adaptiveFlux: s.adaptiveFlux,
          consonantBoost: s.consonantGrit,
          smoothing: s.smoothing,
          formantShift: s.formantShift,
        },
        onStatus: ({ message, phase, pct }) => {
          store.dispatch({ type: 'SET_STATUS', payload: { message, busy: true } });
          if (phase === 'download') {
            curPhase = 'download';
            if (typeof pct === 'number') barPct = Math.max(barPct, 2 + (pct / 100) * 13);
            store.dispatch({ type: 'SET_GEN_PROGRESS', payload: { pct: barPct, mode: 'busy' } });
          } else if (phase === 'init') {
            curPhase = 'init';
            barPct = Math.max(barPct, 12);
            store.dispatch({ type: 'SET_GEN_PROGRESS', payload: { pct: barPct, mode: 'busy' } });
          } else if (phase === 'infer') {
            curPhase = 'infer';
            inferStartMs = performance.now();
            barPct = Math.max(15, Math.min(barPct, 25));
            store.dispatch({ type: 'SET_GEN_PROGRESS', payload: { pct: barPct, mode: 'infer' } });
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
            store.dispatch({ type: 'SET_GEN_PROGRESS', payload: { pct: barPct, mode: 'busy' } });
          }
        },
      });

      const elapsedSec = (performance.now() - t0) / 1000;
      const tInfo = res.embedTelemetry
        ? ` · Δ${res.embedTelemetry.deltaSigma.toFixed(2)}σ · ‖v‖ ${res.embedTelemetry.normL2.toFixed(2)}`
        : '';
      const accelTag = res.device === 'local-py'
        ? 'LOCAL-PY'
        : res.device === 'webgpu'
          ? 'WEBGPU'
          : (typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated ? 'WASM·MT' : 'WASM·1T');

      store.dispatch({
        type: 'COMPLETE_NEURAL_GEN',
        payload: {
          pcm: res.pcm,
          sr: res.sr,
          wt: res.wt,
          elapsedSec,
          statusMessage: `DONE · ${res.dtype.toUpperCase()}/${accelTag} · ${elapsedSec.toFixed(2)}s${tInfo}`,
        },
      });
      audio.trig({ midi: store.getState().lastMidi });
    } catch (err) {
      console.error(err);
      store.dispatch({
        type: 'SET_GEN_PROGRESS',
        payload: { pct: barPct, mode: 'err', timeText: '⏱ ERR', timeBusy: true, btnText: null },
      });
      store.dispatch({ type: 'SET_STATUS', payload: { message: `ERR: ${err.message || err}`, busy: true } });
      store.dispatch({ type: 'SET_GENERATING', payload: false });
    } finally {
      clearInterval(tickId);
    }
  }

  async function playRawTts() {
    const raw = store.getState().rawAudio;
    if (!raw) return;
    const audioCtx = await audio.ensureStarted();
    const buf = audioCtx.createBuffer(1, raw.pcm.length, raw.sr);
    buf.copyToChannel(raw.pcm, 0);
    const src = audioCtx.createBufferSource();
    src.buffer = buf;
    src.connect(audioCtx.destination);

    cancelAnimationFrame(rawPlayRaf);
    const startCtxTime = audioCtx.currentTime;
    const dur = Math.max(0.05, buf.duration);
    const drawPlayhead = (playFrac) => {
      const s = store.getState();
      drawRawSample(el.canvasRawWave, {
        mode: s.engineMode,
        pcm: s.rawAudio?.pcm || null,
        numFrames: s.numFrames,
        wt: s.currentWt,
        playFrac,
      });
    };
    const tick = () => {
      const frac = (audioCtx.currentTime - startCtxTime) / dur;
      if (frac <= 1.0) {
        drawPlayhead(frac);
        rawPlayRaf = requestAnimationFrame(tick);
      } else {
        drawPlayhead(-1);
      }
    };
    src.onended = () => {
      cancelAnimationFrame(rawPlayRaf);
      drawPlayhead(-1);
    };
    src.start();
    rawPlayRaf = requestAnimationFrame(tick);
  }

  return { probeServer, refreshAutoModelBadge, runNeuralGenerate, playRawTts };
}
