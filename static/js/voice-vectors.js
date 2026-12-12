/**
 * Loader for Kokoro-82M 256-D voice vectors, 5 orthogonal semantic axes,
 * and tail Timbre metallic singular vectors stored as clean files in `static/data/`:
 *   - `../data/voice-meta.json`         (human-readable 54-voice metadata & 5D coordinates)
 *   - `../data/voices-54x256.bin`       (54 x 256 little-endian Float32 mean voice vectors)
 *   - `../data/semantic-axes-5x256.bin` (5 x 256 little-endian Float32 semantic axes)
 *   - `../data/semantic-mean-256.bin`   (256 little-endian Float32 English voice centroid)
 *   - `../data/metallic-vec-128.bin`    (128 little-endian Float32 unit metallic comb vector)
 *   - `../data/timbre-tail-10x128.bin`  (10 x 128 little-endian Float32 tail singular vectors Vt[18..27])
 */

const IS_LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

async function fetchJson(relPath) {
  const url = new URL(relPath, import.meta.url);
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Failed to load ${url.pathname} (HTTP ${resp.status})`);
  return resp.json();
}

async function fetchFloat32Bin(relPath, expectedLen) {
  const url = new URL(relPath, import.meta.url);
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Failed to load ${url.pathname} (HTTP ${resp.status})`);
  const buf = await resp.arrayBuffer();
  if (buf.byteLength !== expectedLen * 4) {
    throw new Error(`Unexpected size for ${url.pathname}: got ${buf.byteLength} B, expected ${expectedLen * 4} B`);
  }
  if (IS_LITTLE_ENDIAN) {
    return new Float32Array(buf);
  }
  const dv = new DataView(buf);
  const out = new Float32Array(expectedLen);
  for (let i = 0; i < expectedLen; i++) out[i] = dv.getFloat32(i * 4, true);
  return out;
}

const [
  metaDoc,
  allVecs,
  semanticAxes5,
  semanticMean,
  metallicVec,
  timbreTail,
] = await Promise.all([
  fetchJson('../data/voice-meta.json'),
  fetchFloat32Bin('../data/voices-54x256.bin', 54 * 256),
  fetchFloat32Bin('../data/semantic-axes-5x256.bin', 5 * 256),
  fetchFloat32Bin('../data/semantic-mean-256.bin', 256),
  fetchFloat32Bin('../data/metallic-vec-128.bin', 128),
  fetchFloat32Bin('../data/timbre-tail-10x128.bin', 10 * 128),
]);

export const VOICE_SEMANTIC_META = metaDoc.voices;
export const SEMANTIC_MEAN_256 = semanticMean;
// [0]=Gender, [1]=Accent, [2]=Weight/Brightness, [3]=ProsodicEnergy, [4]=AcousticRhoticity(F3)
export const SEMANTIC_AXES_5X256 = semanticAxes5;
export const SEMANTIC_AXES_4X256 = semanticAxes5.subarray(0, 4 * 256);
export const METALLIC_VEC_128 = metallicVec;
export const TIMBRE_TAIL_10X128 = timbreTail;
export const VOICE_256_MAP = new Map(
  VOICE_SEMANTIC_META.map((m, idx) => [m.id, allVecs.subarray(idx * 256, (idx + 1) * 256)])
);
