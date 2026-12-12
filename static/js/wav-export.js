/**
 * Digitakt II-compatible 48 kHz 16-bit PCM Mono WAV encoder & browser download helper.
 */

export function encodeWav16BitMono(samples, sampleRate = 48000) {
  const numSamples = samples.length;
  const dataBytes = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, 'WAVE');

  // fmt chunk
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);           // PCM chunk size
  view.setUint16(20, 1, true);            // Format = 1 (PCM)
  view.setUint16(22, 1, true);            // Channels = 1 (Mono)
  view.setUint32(24, sampleRate, true);   // Sample rate = 48000
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true);            // Block align
  view.setUint16(34, 16, true);           // Bits per sample

  // data chunk
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    const int16 = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
    view.setInt16(offset, int16, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function writeAscii(view, offset, str) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

export function buildExportFilename({ text, algorithm, numFrames, rootLabel, cyclesPerSlice = 1 }) {
  const slug = (text || 'speech')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24) || 'speech';
  const algoTag = {
    formant_additive: 'klatt',
    fof_glottal: 'fof',
    retro_sam: 'sam',
    hardsync_fm: 'sync',
    filterbank_saw: 'fb',
    waldorf_ppg: 'ppg',
    kelly_lochbaum: 'kl',
    neural_world: 'world',
    neural_tdpsola: 'psola',
    neural_sinusoidal: 'sin',
    neural_sms: 'sms',
    neural_hnm: 'hnm',
    neural_schroeder: 'schr',
    neural_natural: 'neural',
    neural_spectral: 'lpc',
  }[algorithm] || 'wt';
  const cycTag = cyclesPerSlice > 1 ? `_${cyclesPerSlice}x` : '';
  return `DT2_${slug}_${algoTag}_${numFrames}f${cycTag}_${rootLabel}_48k.wav`;
}

export function downloadWavetable(wavetable, meta) {
  const blob = encodeWav16BitMono(wavetable.data, wavetable.sampleRate);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = buildExportFilename(meta);
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
