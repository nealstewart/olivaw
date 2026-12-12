/**
 * Async Neural Synthesis & Raw PCM Playback controller (`createNeuralController`).
 * Reads and mutates domain signal stores (`ui`, `samples`, `speech`, `voiceLab`, `wt`, `synth`)
 * directly without string action dispatching.
 */

import {
  probeLocalNeuralServer,
  resolveDeviceAndDtype,
  synthesizeAndExtractInWorker,
} from '../neural-wt.js';
import { batch } from '../core/signals.js';

export function createNeuralController({ stores, audio }, deps = {}) {
  const { ui, samples, speech, voiceLab, wt, synth } = stores;
  const {
    synthesizeFn = synthesizeAndExtractInWorker,
    probeFn = probeLocalNeuralServer,
    resolveFn = resolveDeviceAndDtype,
  } = deps;

  const savedEst = typeof localStorage !== 'undefined'
    ? localStorage.getItem('robotvoice_est_infer_sec')
    : null;
  let estInferSec = Number(savedEst) || 3.4;
  let rawPlayRaf = 0;

  async function refreshAutoModelBadge() {
    const info = await resolveFn(speech.neuralModel.peek());
    if (info.device === 'local-py') {
      ui.setStatus(`LOCAL SERVER · ${info.dtype.toUpperCase()} / PYTHON ONNX`, false);
      return;
    }
    const tag = info.mobile ? 'iOS/MOBILE' : 'DESKTOP';
    const accel = info.device === 'webgpu' ? 'WEBGPU' : (info.mt ? `WASM·${info.threads}T` : 'WASM·1T');
    ui.setStatus(`${tag} · ${info.dtype.toUpperCase()} / ${accel}`, false);
  }

  async function probeServer() {
    const info = await probeFn();
    if (info?.available) {
      speech.setLocalServer(true);
      if (speech.engineMode.peek() === 'neural') {
        await refreshAutoModelBadge();
      }
    }
  }

  async function runNeuralGenerate() {
    if (speech.isGenerating.peek()) return;

    const phrase = speech.text.peek().trim() || 'robot voice';
    batch(() => {
      speech.setGenerating(true);
      if (speech.engineMode.peek() !== 'neural') {
        speech.setEngineMode('neural');
      }
      speech.patchGenProgress({
        pct: 2,
        mode: 'busy',
        timeText: '⏱ 0.0s',
        timeBusy: true,
        btnText: '⏳ GEN 2%',
      });
    });

    const t0 = performance.now();
    let curPhase = 'init';
    let inferStartMs = null;
    let barPct = 2;

    const tickId = setInterval(() => {
      const elapsed = (performance.now() - t0) / 1000;
      if (curPhase === 'infer' && inferStartMs !== null) {
        const inferElapsed = (performance.now() - inferStartMs) / 1000;
        const asym = 1 - Math.exp(-inferElapsed / Math.max(0.6, estInferSec * 0.72));
        barPct = Math.max(barPct, 16 + asym * 69);
      }
      speech.patchGenProgress({
        pct: barPct,
        mode: curPhase === 'infer' ? 'infer' : 'busy',
        timeText: `⏱ ${elapsed.toFixed(1)}s`,
        timeBusy: true,
        btnText: `⏳ GEN ${Math.round(barPct)}%`,
      });
    }, 100);

    try {
      const embedConfig = (voiceLab.isModified.peek() || speech.neuralDialect.peek() !== 'auto')
        ? voiceLab.embedConfig.peek()
        : null;
      const extract = {
        numFrames: wt.numFrames.peek(),
        frameSize: wt.frameSize.peek(),
        cyclesPerSlice: wt.cyclesPerSlice.peek(),
        mode: wt.neuralMode.peek(),
        adaptiveFlux: wt.adaptiveFlux.peek(),
        consonantBoost: wt.consonantGrit.peek(),
        smoothing: wt.smoothing.peek(),
        formantShift: wt.formantShift.peek(),
      };

      const res = await synthesizeFn({
        text: phrase,
        voice: speech.neuralVoice.peek(),
        model: speech.neuralModel.peek(),
        speed: speech.neuralSpeed.peek(),
        embedConfig,
        extract,
        onProgress: ({ message, phase, pct }) => {
          batch(() => {
            ui.setStatus(message, true);
            if (phase === 'download') {
              curPhase = 'download';
              if (typeof pct === 'number') barPct = Math.max(barPct, 2 + (pct / 100) * 13);
              speech.patchGenProgress({ pct: barPct, mode: 'busy' });
            } else if (phase === 'init') {
              curPhase = 'init';
              barPct = Math.max(barPct, 12);
              speech.patchGenProgress({ pct: barPct, mode: 'busy' });
            } else if (phase === 'infer') {
              curPhase = 'infer';
              inferStartMs = performance.now();
              barPct = Math.max(15, Math.min(barPct, 25));
              speech.patchGenProgress({ pct: barPct, mode: 'infer' });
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
              speech.patchGenProgress({ pct: barPct, mode: 'busy' });
            }
          });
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

      stores.completeNeuralGen({
        pcm: res.pcm,
        sr: res.sr,
        wt: res.wt,
        elapsedSec,
        statusMessage: `DONE · ${res.dtype.toUpperCase()}/${accelTag} · ${elapsedSec.toFixed(2)}s${tInfo}`,
      });
      audio.trig({ midi: synth.lastMidi.peek() });
    } catch (err) {
      console.error(err);
      batch(() => {
        speech.patchGenProgress({
          pct: barPct,
          mode: 'err',
          timeText: '⏱ ERR',
          timeBusy: false,
          btnText: null,
        });
        ui.setStatus(`ERR: ${err.message || err}`, false);
        speech.setGenerating(false);
      });
    } finally {
      clearInterval(tickId);
    }
  }

  async function playRawTts() {
    const raw = samples.rawAudio.peek();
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
    const tick = () => {
      const frac = (audioCtx.currentTime - startCtxTime) / dur;
      if (frac <= 1.0) {
        samples.setPlayhead(frac);
        rawPlayRaf = requestAnimationFrame(tick);
      } else {
        samples.setPlayhead(-1);
      }
    };
    src.onended = () => {
      cancelAnimationFrame(rawPlayRaf);
      samples.setPlayhead(-1);
    };
    src.start();
    rawPlayRaf = requestAnimationFrame(tick);
  }

  return { probeServer, refreshAutoModelBadge, runNeuralGenerate, playRawTts };
}
