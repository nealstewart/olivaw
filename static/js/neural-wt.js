/**
 * Browser-native Neural TTS (Kokoro-82M) + Pitch-Synchronous Digitakt II Wavetable Extractor barrel.
 */

export {
  NEURAL_VOICES,
  WORLD_NEURAL_VOICES,
  DIALECT_OPTIONS,
  LOCAL_MODEL_OPTIONS,
  MODEL_OPTIONS,
} from './neural/config.js';

export {
  fetchVoiceBin,
  getCachedVoiceRow,
  computeEmbeddingPreview,
  compareEmbeddings,
  projectEmbeddings2D,
} from './neural/embedding.js';

export { extractSpeechWavetable } from './neural/wt-extractor.js';

export {
  probeLocalNeuralServer,
  isMobileOrIOS,
  resolveDeviceAndDtype,
  loadKokoroModel,
  synthesizeNeuralSpeech,
  synthesizeAndExtractInWorker,
} from './neural/kokoro-runtime.js';
