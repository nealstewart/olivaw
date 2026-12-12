/**
 * Constants and option catalogs for the Kokoro-82M neural TTS & voice space engine.
 */

import { VOICE_SEMANTIC_META } from '../voice-vectors.js';

export const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
export const KOKORO_CDN_URL = 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js';
export const STYLE_DIM = 256;

export const NEURAL_VOICES = [
  // US Male
  { id: 'am_adam',     label: 'Adam (US Male)' },
  { id: 'am_michael',  label: 'Michael (US Male)' },
  { id: 'am_fenrir',   label: 'Fenrir (US Deep)' },
  { id: 'am_onyx',     label: 'Onyx (US Rich)' },
  { id: 'am_echo',     label: 'Echo (US Male)' },
  { id: 'am_eric',     label: 'Eric (US Male)' },
  { id: 'am_liam',     label: 'Liam (US Male)' },
  { id: 'am_puck',     label: 'Puck (US Bright)' },
  { id: 'am_santa',    label: 'Santa (US Warm)' },
  // US Female
  { id: 'af_heart',    label: 'Heart (US Female)' },
  { id: 'af_sarah',    label: 'Sarah (US Female)' },
  { id: 'af_bella',    label: 'Bella (US Female)' },
  { id: 'af_sky',      label: 'Sky (US Airy)' },
  { id: 'af_alloy',    label: 'Alloy (US Neutral)' },
  { id: 'af_aoede',    label: 'Aoede (US Female)' },
  { id: 'af_jessica',  label: 'Jessica (US Female)' },
  { id: 'af_kore',     label: 'Kore (US Female)' },
  { id: 'af_nicole',   label: 'Nicole (US Soft)' },
  { id: 'af_nova',     label: 'Nova (US Crisp)' },
  { id: 'af_river',    label: 'River (US Calm)' },
  // UK Male
  { id: 'bm_george',   label: 'George (UK Male)' },
  { id: 'bm_lewis',    label: 'Lewis (UK Male)' },
  { id: 'bm_daniel',   label: 'Daniel (UK Male)' },
  { id: 'bm_fable',    label: 'Fable (UK Male)' },
  // UK Female
  { id: 'bf_emma',     label: 'Emma (UK Female)' },
  { id: 'bf_alice',    label: 'Alice (UK Female)' },
  { id: 'bf_isabella', label: 'Isabella (UK Female)' },
  { id: 'bf_lily',     label: 'Lily (UK Female)' },
];

export const WORLD_NEURAL_VOICES = VOICE_SEMANTIC_META
  .filter((m) => m.world)
  .map((m) => ({ id: m.id, label: `${m.name} · ${m.group === 'WLD-F' ? 'Female' : 'Male'}` }));

export const DIALECT_OPTIONS = [
  { id: 'auto',      label: 'AUTO (Voice US / UK)' },
  { id: 'en-us',     label: 'US RHOTIC [ɹ]' },
  { id: 'en-gb',     label: 'UK NON-RHOTIC' },
  { id: 'scot-tap',  label: 'SCOTTISH TAPPED [ɾ]' },
  { id: 'scot-roll', label: 'SCOTTISH ROLLED [ɾr]' },
  { id: 'uvular',    label: 'FRENCH UVULAR [ʁ]' },
];

export const LOCAL_MODEL_OPTIONS = [
  { id: 'local-int8', label: 'LOCAL · Python INT8 (Fastest)' },
  { id: 'local-fp32', label: 'LOCAL · Python FP32 (Studio)' },
];

export const MODEL_OPTIONS = [
  { id: 'auto',        label: 'AUTO (Local Py / WASM)' },
  { id: 'q8',          label: 'Q8 · ~92 MB (Fast WASM)' },
  { id: 'q4',          label: 'Q4 · ~90 MB (Ultra-Light)' },
  { id: 'fp16',        label: 'FP16 · ~163 MB (WASM)' },
  { id: 'fp32',        label: 'FP32 · ~326 MB (Full WASM)' },
  { id: 'fp32-webgpu', label: 'FP32 · WebGPU (Exp. / Buggy)' },
];
