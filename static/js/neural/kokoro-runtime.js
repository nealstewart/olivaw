/**
 * Kokoro-82M runtime management: local Python server probing, browser WASM/WebGPU
 * loading, synthesis with dialect/style interception, and Web Worker client.
 */

import { MODEL_ID, KOKORO_CDN_URL, STYLE_DIM, NEURAL_VOICES } from './config.js';
import { fetchVoiceBin, buildUnifiedStyleVector } from './embedding.js';
import { extractSpeechWavetable } from '../wavetable/extractor.js';

let localServerProbePromise = null;
let localServerInfo = null;

/**
 * Probe once whether we are running against the local Python `server.py` (with kokoro-onnx).
 * On static hosting (e.g. GitHub Pages), returns null silently so the app runs 100% in browser WASM.
 */
export async function probeLocalNeuralServer() {
  if (localServerInfo !== null) return localServerInfo || null;
  if (localServerProbePromise) return localServerProbePromise;

  localServerProbePromise = (async () => {
    try {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 700) : null;
      const resp = await fetch('/api/neural/health', {
        method: 'GET',
        cache: 'no-store',
        signal: ctrl?.signal,
      });
      if (timer) clearTimeout(timer);
      if (!resp.ok) {
        localServerInfo = false;
        return null;
      }
      const ct = resp.headers.get('content-type') || '';
      if (!ct.includes('application/json')) {
        localServerInfo = false;
        return null;
      }
      const data = await resp.json();
      if (data && data.available) {
        localServerInfo = data;
        return data;
      }
      localServerInfo = false;
      return null;
    } catch {
      localServerInfo = false;
      return null;
    }
  })();

  return localServerProbePromise;
}

export function isMobileOrIOS() {
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  const ua = nav.userAgent || '';
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (nav.platform === 'MacIntel' && (nav.maxTouchPoints || 0) > 1);
  const isMobile = /Android|webOS|Mobile/i.test(ua);
  return isIOS || isMobile;
}

export async function resolveDeviceAndDtype(requestedModel = 'auto') {
  const mobile = isMobileOrIOS();
  const hasGpu = typeof navigator !== 'undefined' && !!navigator.gpu;
  const hasMtWasm = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated;
  const threads = hasMtWasm ? Math.min(8, (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4) : 1;

  // Prefer native local Python ONNX server when available (not on static GitHub Pages)
  if (requestedModel === 'auto' || requestedModel === 'local-int8' || requestedModel === 'local-fp32') {
    const localInfo = await probeLocalNeuralServer();
    if (localInfo && localInfo.available) {
      const dtype = requestedModel === 'local-fp32' ? 'fp32' : 'int8';
      return { dtype, device: 'local-py', mobile, threads: 0, mt: true };
    }
  }

  if (requestedModel === 'fp32-webgpu') {
    if (hasGpu) {
      return { dtype: 'fp32', device: 'webgpu', mobile, threads: 1, mt: false };
    }
    return { dtype: 'q8', device: 'wasm', mobile, threads, mt: hasMtWasm };
  }

  let dtype = requestedModel;
  if (requestedModel === 'auto' || requestedModel === 'local-int8' || requestedModel === 'local-fp32') {
    dtype = 'q8';
  }
  return { dtype, device: 'wasm', mobile, threads, mt: hasMtWasm };
}

// Lazy singleton cache keyed by `${dtype}:${device}`
let cachedKey = null;
let cachedTts = null;
let loadingPromise = null;

export async function loadKokoroModel(requestedModel = 'auto', onProgress = null) {
  const { dtype, device, mobile, threads, mt } = await resolveDeviceAndDtype(requestedModel);
  const key = `${dtype}:${device}`;
  if (cachedTts && cachedKey === key) {
    return { tts: cachedTts, dtype, device, mobile, threads, mt };
  }
  if (loadingPromise && cachedKey === key) {
    const tts = await loadingPromise;
    return { tts, dtype, device, mobile, threads, mt };
  }

  cachedKey = key;
  loadingPromise = (async () => {
    const modeTag = device === 'webgpu' ? 'WEBGPU' : (mt ? `WASM·${threads}T` : 'WASM·1T');
    onProgress?.({ phase: 'download', pct: 2, message: `LOADING KOKORO-JS (${dtype.toUpperCase()} / ${modeTag})...` });
    const mod = await import(KOKORO_CDN_URL);
    const KokoroTTS = mod.KokoroTTS;
    if (!KokoroTTS) throw new Error('Failed to load KokoroTTS module from CDN');

    // Point onnxruntime-web to same-origin /ort/ runtime when available so Chrome/Edge/Firefox
    // can spawn real multi-threaded WASM SIMD sub-workers under COOP/COEP!
    if (mod.env) {
      try {
        const localOrtBase = new URL('../../ort/', import.meta.url).href;
        const probe = await fetch(`${localOrtBase}ort-wasm-simd-threaded.jsep.mjs`, { method: 'HEAD' });
        if (probe.ok) {
          mod.env.wasmPaths = localOrtBase;
        }
      } catch {
        // Fall back to default CDN wasmPaths if local /ort/ is absent
      }
    }

    const tts = await KokoroTTS.from_pretrained(MODEL_ID, {
      dtype,
      device,
      progress_callback: (info) => {
        if (!info) return;
        if (info.status === 'progress' && typeof info.progress === 'number') {
          const fname = info.file ? info.file.split('/').pop() : 'model';
          const pct = Math.max(0, Math.min(100, info.progress));
          onProgress?.({ phase: 'download', pct, message: `DOWNLOADING ${fname} (${Math.round(pct)}%)...` });
        } else if (info.status === 'ready') {
          onProgress?.({ phase: 'ready', pct: 100, message: `KOKORO READY (${dtype.toUpperCase()} · ${modeTag})` });
        }
      },
    });
    cachedTts = tts;
    return tts;
  })();

  try {
    const tts = await loadingPromise;
    return { tts, dtype, device, mobile, threads, mt };
  } catch (err) {
    cachedKey = null;
    cachedTts = null;
    throw err;
  } finally {
    loadingPromise = null;
  }
}

export async function synthesizeNeuralSpeech({
  text,
  voice = 'am_adam',
  speed = 1.0,
  model = 'auto',
  embedConfig = null,
  onProgress = null,
}) {
  const { tts, dtype, device } = await loadKokoroModel(model, onProgress);
  const cleanText = (text || '').trim() || 'robot voice';
  const isBuiltinEn = NEURAL_VOICES.some((v) => v.id === voice);

  // Pre-fetch full 510x256 .bin tables for all contributing voices (including World voices!)
  const neededVoices = new Set([voice]);
  if (embedConfig?.voiceWeights) {
    for (const vw of embedConfig.voiceWeights) {
      if ((Number(vw.weight) || 0) > 0.01 && vw.id) neededVoices.add(vw.id);
    }
  }
  const binMap = new Map();
  if (embedConfig || !isBuiltinEn) {
    for (const vid of neededVoices) {
      onProgress?.({ phase: 'embed', pct: 10, message: `LOADING VOICE ${vid}...` });
      binMap.set(vid, await fetchVoiceBin(vid));
    }
  }

  onProgress?.({ phase: 'infer', pct: null, message: `SYNTHESIZING "${cleanText.slice(0, 24)}"...` });

  let embedTelemetry = null;
  const dialect = (embedConfig?.dialect || 'auto').toLowerCase();
  const needsIntercept = Boolean(embedConfig) || !isBuiltinEn || dialect !== 'auto';
  const origModel = tts.model;

  if (needsIntercept && typeof origModel === 'function') {
    tts.model = async (inputs) => {
      // Optional IPA R-token remap in Browser WASM (123='ɹ', 60='r', 125='ɾ', 128='ʁ')
      if (inputs?.input_ids?.data && (dialect === 'scot-tap' || dialect === 'scot-roll' || dialect === 'uvular')) {
        const src = inputs.input_ids.data;
        const isBig = typeof src[0] === 'bigint';
        const toVal = (n) => (isBig ? BigInt(n) : n);
        if (dialect === 'scot-tap' || dialect === 'uvular') {
          const targetTok = toVal(dialect === 'scot-tap' ? 125 : 128);
          for (let i = 0; i < src.length; i++) {
            const code = Number(src[i]);
            if (code === 123 || code === 60) src[i] = targetTok;
          }
        } else if (dialect === 'scot-roll') {
          const outIds = [];
          for (let i = 0; i < src.length; i++) {
            const code = Number(src[i]);
            if (code === 123 || code === 60) {
              outIds.push(toVal(125), toVal(60));
            } else {
              outIds.push(src[i]);
            }
          }
          try {
            const TensorCtor = inputs.input_ids.constructor;
            const ArrCtor = src.constructor;
            inputs.input_ids = new TensorCtor(inputs.input_ids.type, new ArrCtor(outIds), [1, outIds.length]);
          } catch {
            for (let i = 0; i < src.length; i++) {
              if (Number(src[i]) === 123) src[i] = toVal(60);
            }
          }
        }
      }

      if (inputs?.style?.data && inputs.style.data.length === STYLE_DIM) {
        const tokenLen = inputs.input_ids?.dims?.[1] ? Math.max(0, inputs.input_ids.dims[1] - 2) : 20;
        const { style, telemetry } = buildUnifiedStyleVector(voice, tokenLen, embedConfig, binMap);
        inputs.style.data.set(style);
        embedTelemetry = telemetry;
      }
      return origModel(inputs);
    };
  }

  // Choose phonemizer base voice according to dialect so US/Scottish keep post-vocalic R and UK drops it
  let phonemizerVoice;
  if (dialect === 'en-us' || dialect === 'scot-tap' || dialect === 'scot-roll' || dialect === 'uvular') {
    phonemizerVoice = 'am_adam';
  } else if (dialect === 'en-gb') {
    phonemizerVoice = 'bm_george';
  } else {
    phonemizerVoice = isBuiltinEn ? voice : (voice.startsWith('b') ? 'bm_george' : 'am_adam');
  }
  let result;
  try {
    result = await tts.generate(cleanText, { voice: phonemizerVoice, speed });
  } finally {
    tts.model = origModel;
  }

  const pcm = result.audio instanceof Float32Array ? result.audio : new Float32Array(result.audio);
  if (pcm.length > 0) {
    let pk = 0;
    for (let i = 0; i < pcm.length; i++) {
      const a = Math.abs(pcm[i]);
      if (a > pk) pk = a;
    }
    const mRing = embedConfig ? Math.abs(Number(embedConfig.metallicRing) || 0) : 0;
    const pct985 = () => {
      const absSorted = new Float32Array(pcm.length);
      for (let i = 0; i < pcm.length; i++) absSorted[i] = Math.abs(pcm[i]);
      absSorted.sort();
      return absSorted[Math.min(absSorted.length - 1, Math.floor(absSorted.length * 0.985))];
    };
    if (mRing > 0.1 && pk > 1e-4) {
      // High-Q nullspace metallic comb creates high crest factor & lower raw body level;
      // drive 98.5th-percentile speech body to full loudness and soft-clip spikes via tanh
      const p98 = Math.max(1e-3, pct985());
      const targetP98 = 0.48 + 0.08 * Math.min(1.0, mRing / 8.8);
      const g = Math.min(10.5, Math.max(1.0, targetP98 / p98));
      const scale = g / 0.95;
      for (let i = 0; i < pcm.length; i++) {
        pcm[i] = 0.95 * Math.tanh(pcm[i] * scale);
      }
    } else if (pk > 0.98) {
      // 98.5th-percentile tanh soft-saturator prevents isolated OOD filter spikes
      // from ducking the entire utterance while adding crisp hardware saturation
      const p98 = Math.max(0.18, pct985());
      const invDrive = 1.0 / (p98 * 1.15);
      for (let i = 0; i < pcm.length; i++) {
        pcm[i] = 0.95 * Math.tanh(pcm[i] * invDrive);
      }
    } else if (embedConfig && pk > 0.02 && pk < 0.72) {
      const g = Math.min(3.5, 0.86 / pk);
      for (let i = 0; i < pcm.length; i++) pcm[i] *= g;
    }
  }
  const sr = result.sampling_rate || 24000;
  return { pcm, sr, dtype, device, embedTelemetry };
}

// ============================================================================
// Main-Thread Worker Client (offloads Kokoro WASM + extraction off UI thread)
// ============================================================================
let neuralWorker = null;
let workerJobId = 0;
const pendingJobs = new Map();

function getNeuralWorker() {
  if (typeof Worker === 'undefined') return null;
  if (neuralWorker) return neuralWorker;
  try {
    neuralWorker = new Worker(new URL('../neural-worker.js', import.meta.url), { type: 'module' });
    neuralWorker.onmessage = (e) => {
      const { id, type, message, phase, pct, result, error } = e.data || {};
      const job = pendingJobs.get(id);
      if (!job) return;
      if (type === 'progress') {
        job.onProgress?.({ message, phase: phase || 'info', pct: pct ?? null });
      } else if (type === 'result') {
        pendingJobs.delete(id);
        job.resolve(result);
      } else if (type === 'error') {
        pendingJobs.delete(id);
        job.reject(new Error(error || 'Neural worker error'));
      }
    };
    neuralWorker.onerror = (err) => {
      for (const [, job] of pendingJobs) {
        job.reject(new Error(err.message || 'Neural worker crashed'));
      }
      pendingJobs.clear();
      neuralWorker = null;
    };
    return neuralWorker;
  } catch {
    return null;
  }
}

async function synthesizeViaLocalPython({
  text,
  voice = 'am_adam',
  speed = 1.0,
  variant = 'int8',
  embedConfig = null,
  extract = null,
  onProgress = null,
}) {
  const cleanText = (text || '').trim() || 'robot voice';
  onProgress?.({
    phase: 'infer',
    pct: 22,
    message: `PYTHON ONNX (${variant.toUpperCase()}) "${cleanText.slice(0, 22)}"...`,
  });

  const resp = await fetch('/api/neural/synthesize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: cleanText,
      voice,
      speed,
      variant,
      embedConfig,
    }),
  });
  if (!resp.ok) {
    let errText = `Local Python neural error (${resp.status})`;
    try {
      const j = await resp.json();
      if (j?.error) errText = j.error;
    } catch {}
    throw new Error(errText);
  }

  const sr = parseInt(resp.headers.get('X-Sample-Rate') || '24000', 10) || 24000;
  const usedVariant = resp.headers.get('X-Variant') || variant;
  const deltaSigHdr = resp.headers.get('X-Embed-Delta-Sigma');
  const normHdr = resp.headers.get('X-Embed-Norm');
  const embedTelemetry =
    deltaSigHdr !== null && normHdr !== null
      ? { deltaSigma: parseFloat(deltaSigHdr), normL2: parseFloat(normHdr) }
      : null;

  const buf = await resp.arrayBuffer();
  const pcm = new Float32Array(buf);

  let wt = null;
  if (extract) {
    onProgress?.({ phase: 'extract', pct: 35, message: 'EXTRACTING DIGITAKT II WAVETABLE...' });
    wt = extractSpeechWavetable({
      pcm,
      sr,
      ...extract,
      onProgress: (frac) => {
        onProgress?.({
          phase: 'extract',
          pct: Math.round(frac * 100),
          message: `EXTRACTING WAVETABLE (${Math.round(frac * 100)}%)...`,
        });
      },
    });
  }

  return { pcm, sr, dtype: usedVariant, device: 'local-py', embedTelemetry, wt };
}

export async function synthesizeAndExtractInWorker({
  text,
  voice = 'am_adam',
  speed = 1.0,
  model = 'auto',
  embedConfig = null,
  extract = null,
  onProgress = null,
}) {
  const resolved = await resolveDeviceAndDtype(model);
  if (resolved.device === 'local-py') {
    return synthesizeViaLocalPython({
      text,
      voice,
      speed,
      variant: resolved.dtype,
      embedConfig,
      extract,
      onProgress,
    });
  }

  const worker = getNeuralWorker();
  if (!worker) {
    const res = await synthesizeNeuralSpeech({ text, voice, speed, model, embedConfig, onProgress });
    const wt = extract ? extractSpeechWavetable({ pcm: res.pcm, sr: res.sr, ...extract }) : null;
    return { ...res, wt };
  }

  const id = ++workerJobId;
  return new Promise((resolve, reject) => {
    pendingJobs.set(id, { resolve, reject, onProgress });
    worker.postMessage({
      id,
      type: 'synthesize',
      payload: { text, voice, speed, model, embedConfig, extract },
    });
  });
}
