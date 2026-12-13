/**
 * 256-D Kokoro Style Embedding Fetch, Blending, Semantic Extrapolation,
 * Differential Comparison, and 2D Tangent-Plane Projection.
 */

import {
  VOICE_256_MAP,
  SEMANTIC_AXES_5X256,
  METALLIC_VEC_128,
  TIMBRE_TAIL_10X128,
} from '../voice-vectors.js';
import {
  Vec,
  vec,
  mat,
  orthonormalBasis,
} from '../math/linalg.js';
import { MODEL_ID, STYLE_DIM } from './config.js';

const HALF_DIM = STYLE_DIM / 2; // 128: Timbre (0..127) | Prosody (128..255)
const SEMANTIC_AXES = mat(SEMANTIC_AXES_5X256, 5, STYLE_DIM);
const TIMBRE_TAIL = mat(TIMBRE_TAIL_10X128, 10, HALF_DIM);
const METALLIC_VEC = vec(METALLIC_VEC_128);
const VOICE_BIN_CACHE = new Map();

export async function fetchVoiceBin(voiceId) {
  if (VOICE_BIN_CACHE.has(voiceId)) return VOICE_BIN_CACHE.get(voiceId);
  const url = `https://huggingface.co/${MODEL_ID}/resolve/main/voices/${voiceId}.bin`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Failed to fetch voice embedding ${voiceId} (${resp.status})`);
  const arr = new Float32Array(await resp.arrayBuffer());
  VOICE_BIN_CACHE.set(voiceId, arr);
  return arr;
}

export function getCachedVoiceRow(voiceId, rowIdx = 20) {
  const bin = VOICE_BIN_CACHE.get(voiceId);
  if (!bin || bin.length < STYLE_DIM) return null;
  const maxRow = Math.floor(bin.length / STYLE_DIM) - 1;
  const off = Math.min(rowIdx, maxRow) * STYLE_DIM;
  return bin.subarray(off, off + STYLE_DIM);
}

function lookupVoiceRow(voiceId, rowIdx, binMap = null) {
  const bin = binMap?.get(voiceId) || VOICE_BIN_CACHE.get(voiceId);
  if (bin && bin.length >= STYLE_DIM) {
    const maxRow = Math.floor(bin.length / STYLE_DIM) - 1;
    const off = Math.min(rowIdx, maxRow) * STYLE_DIM;
    return bin.subarray(off, off + STYLE_DIM);
  }
  return VOICE_256_MAP.get(voiceId) || VOICE_256_MAP.get('am_adam');
}

/**
 * Unified 256-D Style Synthesizer:
 * 1. Blends N default voices from the Qualitative Constellation (`cfg.voiceWeights`).
 * 2. Adds UNCLAMPED Out-of-Distribution semantic extrapolation (`cfg.semanticExtrude`).
 * 3. Applies Timbre <-> Prosody split bias (`cfg.timbreProsodyBias`).
 * 4. Adds separate 2D Off-Manifold Alien Mutation (`cfg.mutateVec` * `cfg.perturbScale`).
 * 5. Direct vocoder distortion faders (`metallicRing`, `slurAmount`, `prosodyScale`).
 * 6. Optional Sphere Clamp (`cfg.normLock`).
 */
export function buildUnifiedStyleVector(primaryVoice, rowIdx, cfg = null, binMap = null) {
  const base = Vec.from(lookupVoiceRow(primaryVoice || 'am_adam', rowIdx, binMap));
  const baseT = base.slice(0, HALF_DIM);
  const baseP = base.slice(HALF_DIM, STYLE_DIM);

  if (!cfg) {
    const tS = baseT.stats();
    const pS = baseP.stats();
    const nL2 = Math.hypot(tS.norm, pS.norm);
    return {
      baseStyle: base.data,
      style: base.clone().data,
      telemetry: {
        sigmaTimbre: tS.sigma,
        sigmaProsody: pS.sigma,
        normL2: nL2,
        baseNormL2: nL2,
        deltaSigma: 0,
      },
    };
  }

  const out = Vec.zeros(STYLE_DIM);
  const outT = out.slice(0, HALF_DIM);
  const outP = out.slice(HALF_DIM, STYLE_DIM);

  const vwList = Array.isArray(cfg.voiceWeights) && cfg.voiceWeights.length
    ? cfg.voiceWeights
    : [{ id: primaryVoice || 'am_adam', weight: 1.0 }];

  let wTotal = 0;
  for (const vw of vwList) {
    const w = Number(vw.weight) || 0;
    if (w <= 0) continue;
    const row = lookupVoiceRow(vw.id, rowIdx, binMap);
    if (!row) continue;
    out.addScaled(row, w);
    wTotal += w;
  }
  if (wTotal > 0 && Math.abs(wTotal - 1) > 1e-4) {
    out.scale(1 / wTotal);
  } else if (wTotal <= 0) {
    out.set(base);
  }

  const hullStatsT = outT.stats();
  const hullStatsP = outP.stats();
  const baseNorm = Math.hypot(hullStatsT.norm, hullStatsP.norm);

  const bias = Number(cfg.timbreProsodyBias) || 0.0; // -1 (timbre focus) .. +1 (prosody focus)
  const tBiasMult = 1.0 - Math.max(0, bias) * 0.75;
  const pBiasMult = 1.0 - Math.max(0, -bias) * 0.75;

  // 1. 5-Axis Out-of-Distribution Semantic Extrapolation:
  //    [Gender, Accent, Weight/Brightness, Prosodic Energy, Acoustic Rhoticity (F3)]
  const ext = cfg.semanticExtrude || {};
  const extCoeffs = [
    Number(ext.gender) || 0,
    Number(ext.accent) || 0,
    Number(ext.weight) || 0,
    Number(ext.energy) || 0,
    Number(ext.rhotic) || 0,
  ];
  for (let ax = 0; ax < 5; ax++) {
    const c = extCoeffs[ax];
    if (Math.abs(c) < 1e-5) continue;
    const axis = SEMANTIC_AXES.row(ax);
    outT.addScaled(axis.slice(0, HALF_DIM), c * tBiasMult);
    outP.addScaled(axis.slice(HALF_DIM, STYLE_DIM), c * pBiasMult);
  }

  // Apply Timbre <-> Prosody split relative to primaryVoice even inside the hull when bias != 0
  if (Math.abs(bias) > 0.02) {
    if (bias < 0) {
      outP.lerp(baseP, Math.min(1, -bias * 0.85));
    } else {
      outT.lerp(baseT, Math.min(1, bias * 0.85));
    }
  }

  // 2. 2D Off-Manifold Alien Mutation (M1, M2):
  //    - Timbre (0..127) routed through tail singular vectors Vt[18..27] to preserve voicing!
  //    - Prosody (128..255) routed through seeded orthogonal basis.
  const mv = cfg.mutateVec || { x: 0, y: 0 };
  const mx = Number(mv.x) || 0;
  const my = Number(mv.y) || 0;
  const scaleSigma = Number(cfg.perturbScale ?? 1.5);
  if (scaleSigma > 0 && (Math.abs(mx) > 1e-4 || Math.abs(my) > 1e-4)) {
    const seed = cfg.seed ?? 1337;
    const wTail = orthonormalBasis(2, 10, seed + 303);
    const pBasis = orthonormalBasis(2, HALF_DIM, seed + 404);
    const tUnit = Math.sqrt(HALF_DIM) * hullStatsT.sigma * scaleSigma * tBiasMult;
    const pUnit = Math.sqrt(HALF_DIM) * hullStatsP.sigma * scaleSigma * pBiasMult;

    for (let k = 0; k < 10; k++) {
      const coeff = tUnit * (mx * wTail[0][k] + my * wTail[1][k]);
      outT.addScaled(TIMBRE_TAIL.row(k), coeff);
    }
    outP.addScaled(pBasis[0], pUnit * mx).addScaled(pBasis[1], pUnit * my);
  }

  // 3. Direct Empirical Vocoder Distortion Faders
  const metallicRing = Number(cfg.metallicRing) || 0;
  if (Math.abs(metallicRing) > 1e-4) {
    // Gently attenuate smooth human timbre carrier (up to 28%) as nullspace metallic comb dominates
    const humanKeep = 1.0 - 0.28 * Math.min(1.0, Math.abs(metallicRing) / 10.5);
    outT.scale(humanKeep).addScaled(METALLIC_VEC, metallicRing);
  }

  const slurAmount = Number(cfg.slurAmount ?? 1.0);
  if (Math.abs(slurAmount - 1.0) > 1e-4) {
    outT.scale(slurAmount);
  }

  const prosodyScale = Number(cfg.prosodyScale ?? 1.0);
  if (Math.abs(prosodyScale - 1.0) > 1e-4) {
    outP.scale(prosodyScale);
  }

  // 4. Optional Sphere Clamp (normLock === true): default OFF so OOD distortion actually overdrives!
  if (cfg.normLock === true) {
    const newT = outT.norm();
    const newP = outP.norm();
    if (newT > 1e-6) outT.scale(hullStatsT.norm / newT);
    if (newP > 1e-6) outP.scale(hullStatsP.norm / newP);
  }

  const avgSigma = (hullStatsT.sigma + hullStatsP.sigma) * 0.5;
  const deltaRms = out.rmsDist(base);

  return {
    baseStyle: base.data,
    style: out.data,
    telemetry: {
      sigmaTimbre: hullStatsT.sigma,
      sigmaProsody: hullStatsP.sigma,
      normL2: out.norm(),
      baseNormL2: baseNorm,
      deltaSigma: deltaRms / Math.max(1e-6, avgSigma),
    },
  };
}

/**
 * Compute live 256-D embedding preview instantaneously (zero network latency using voice-vectors.js).
 */
export function computeEmbeddingPreview({ voiceA = 'am_adam', embedConfig = null, rowIdx = 20 }) {
  const { baseStyle, style, telemetry } = buildUnifiedStyleVector(voiceA, rowIdx, embedConfig, null);
  return { baseStyle, style, telemetry, isReal: true };
}

/**
 * Compare two 256-D embeddings: empirical sigma shift (total, timbre 0..127, prosody 128..255),
 * L2 distance, cosine similarity, angular separation in degrees, and per-dim delta.
 */
export function compareEmbeddings(refVec, curVec) {
  const ref = vec(refVec);
  const cur = vec(curVec);
  const tRef = ref.slice(0, HALF_DIM).stats();
  const pRef = ref.slice(HALF_DIM, STYLE_DIM).stats();
  const avgSigma = Math.max(1e-6, (tRef.sigma + pRef.sigma) * 0.5);

  const delta = cur.clone().sub(ref);
  const deltaT = delta.slice(0, HALF_DIM);
  const deltaP = delta.slice(HALF_DIM, STYLE_DIM);

  const cosSim = ref.cosineSim(cur);
  const angleDeg = (Math.acos(cosSim) * 180) / Math.PI;

  return {
    delta: delta.data,
    refSigma: avgSigma,
    deltaSigma: delta.rms() / avgSigma,
    timbreSigma: deltaT.rms() / Math.max(1e-6, tRef.sigma),
    prosodySigma: deltaP.rms() / Math.max(1e-6, pRef.sigma),
    l2Dist: delta.norm(),
    cosSim,
    angleDeg,
  };
}

/**
 * Project a set of 256-D embeddings onto a symmetric 2D tangent plane at `originVec`
 * (X = Timbre 0..127 tangent axis, Y = Prosody 128..255 tangent axis).
 */
export function projectEmbeddings2D(originVec, items, seed = 1337) {
  const origin = vec(originVec);
  const tBasis = orthonormalBasis(3, HALF_DIM, seed + 101);
  const pBasis = orthonormalBasis(3, HALF_DIM, seed + 202);

  // Use only symmetric bipolar axes (0 and 1, excluding the one-sided z-pole axis 2)
  const u1 = Vec.zeros(STYLE_DIM);
  const u2 = Vec.zeros(STYLE_DIM);
  u1.slice(0, HALF_DIM)
    .addScaled(tBasis[0], 1.0)
    .addScaled(tBasis[1], 0.55)
    .projectTangentUnit(origin.slice(0, HALF_DIM));
  u2.slice(HALF_DIM, STYLE_DIM)
    .addScaled(pBasis[0], 1.0)
    .addScaled(pBasis[1], 0.55)
    .projectTangentUnit(origin.slice(HALF_DIM, STYLE_DIM));

  const diff = Vec.zeros(STYLE_DIM);
  return items.map((item) => {
    diff.set(item.vec).sub(origin);
    return { ...item, x: diff.dot(u1), y: diff.dot(u2) };
  });
}
