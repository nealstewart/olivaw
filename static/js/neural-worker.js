/**
 * Dedicated Module Web Worker for Kokoro-82M WASM inference,
 * 256-D voice embedding blending/perturbation, and Digitakt II wavetable extraction.
 * Keeps the main UI thread, 3D orbs, scopes, and sequencer 100% smooth during synthesis!
 */

import {
  loadKokoroModel,
  synthesizeNeuralSpeech,
  extractSpeechWavetable,
} from './neural-wt.js';

self.onmessage = async (e) => {
  const { id, type, payload } = e.data || {};
  if (!id || !type) return;

  const postProgress = (info) => {
    if (typeof info === 'string') {
      self.postMessage({ id, type: 'progress', message: info, phase: 'info', pct: null });
    } else if (info && typeof info === 'object') {
      self.postMessage({
        id,
        type: 'progress',
        message: info.message || '',
        phase: info.phase || 'info',
        pct: info.pct ?? null,
      });
    }
  };

  try {
    if (type === 'synthesize') {
      const res = await synthesizeNeuralSpeech({
        text: payload.text,
        voice: payload.voice,
        speed: payload.speed,
        model: payload.model,
        embedConfig: payload.embedConfig,
        onProgress: postProgress,
      });

      let wt = null;
      if (payload.extract) {
        postProgress({ phase: 'extract', pct: 0, message: 'EXTRACTING DIGITAKT II WAVETABLE...' });
        wt = extractSpeechWavetable({
          pcm: res.pcm,
          sr: res.sr,
          ...payload.extract,
          onProgress: (frac) => {
            postProgress({
              phase: 'extract',
              pct: Math.round(frac * 100),
              message: `EXTRACTING WAVETABLE (${Math.round(frac * 100)}%)...`,
            });
          },
        });
      }

      // Transfer Float32 buffers zero-copy back to main thread
      const transfer = [res.pcm.buffer];
      if (wt?.data?.buffer && wt.data.buffer !== res.pcm.buffer) {
        transfer.push(wt.data.buffer);
      }

      self.postMessage(
        {
          id,
          type: 'result',
          result: {
            pcm: res.pcm,
            sr: res.sr,
            dtype: res.dtype,
            device: res.device,
            embedTelemetry: res.embedTelemetry,
            wt,
          },
        },
        transfer
      );
    } else if (type === 'extract') {
      const wt = extractSpeechWavetable(payload);
      self.postMessage(
        { id, type: 'result', result: wt },
        [wt.data.buffer]
      );
    } else if (type === 'preload') {
      const info = await loadKokoroModel(payload.model, postProgress);
      self.postMessage({
        id,
        type: 'result',
        result: { dtype: info.dtype, device: info.device },
      });
    }
  } catch (err) {
    self.postMessage({
      id,
      type: 'error',
      error: err?.message || String(err),
    });
  }
};
