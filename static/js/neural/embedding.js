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
  dot,
  norm,
  normSq,
  scaleInPlace,
  axpy,
  lerpInPlace,
  projectTangentUnit,
  sliceStats,
  orthonormalBasis,
} from '../math/linalg.js';
import { MODEL_ID, STYLE_DIM } from './config.js';

const HALF_DIM = STYLE_DIM / 2; // 128: Timbre (0..127) | Prosody (128..255)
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
  const baseRef = new Float32Array(lookupVoiceRow(primaryVoice || 'am_adam', rowIdx, binMap));
  if (!cfg) {
    const tS = sliceStats(baseRef, 0, HALF_DIM);
    const pS = sliceStats(baseRef, HALF_DIM, HALF_DIM);
    const nL2 = Math.hypot(tS.norm, pS.norm);
    return {
      baseStyle: baseRef,
      style: new Float32Array(baseRef),
      telemetry: {
        sigmaTimbre: tS.sigma,
        sigmaProsody: pS.sigma,
        normL2: nL2,
        baseNormL2: nL2,
        deltaSigma: 0,
      },
    };
  }

  const out = new Float32Array(STYLE_DIM);
  const vwList = Array.isArray(cfg.voiceWeights) && cfg.voiceWeights.length
    ? cfg.voiceWeights
    : [{ id: primaryVoice || 'am_adam', weight: 1.0 }];

  let wTotal = 0;
  for (const vw of vwList) {
    const w = Number(vw.weight) || 0;
    if (w <= 0) continue;
    const row = lookupVoiceRow(vw.id, rowIdx, binMap);
    if (!row) continue;
    axpy(out, row, w, STYLE_DIM);
    wTotal += w;
  }
  if (wTotal > 0 && Math.abs(wTotal - 1) > 1e-4) {
    scaleInPlace(out, 1 / wTotal, 0, STYLE_DIM);
  } else if (wTotal <= 0) {
    out.set(baseRef);
  }

  const hullStatsT = sliceStats(out, 0, HALF_DIM);
  const hullStatsP = sliceStats(out, HALF_DIM, HALF_DIM);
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
    const off = ax * STYLE_DIM;
    axpy(out, SEMANTIC_AXES_5X256, c * tBiasMult, HALF_DIM, 0, off);
    axpy(out, SEMANTIC_AXES_5X256, c * pBiasMult, HALF_DIM, HALF_DIM, off + HALF_DIM);
  }

  // Apply Timbre <-> Prosody split relative to primaryVoice even inside the hull when bias != 0
  if (Math.abs(bias) > 0.02) {
    if (bias < 0) {
      lerpInPlace(out, baseRef, Math.min(1, -bias * 0.85), HALF_DIM, HALF_DIM);
    } else {
      lerpInPlace(out, baseRef, Math.min(1, bias * 0.85), 0, HALF_DIM);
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
      axpy(out, TIMBRE_TAIL_10X128, coeff, HALF_DIM, 0, k * HALF_DIM);
    }
    axpy(out, pBasis[0], pUnit * mx, HALF_DIM, HALF_DIM, 0);
    axpy(out, pBasis[1], pUnit * my, HALF_DIM, HALF_DIM, 0);
  }

  // 3. Direct Empirical Vocoder Distortion Faders
  const metallicRing = Number(cfg.metallicRing) || 0;
  if (Math.abs(metallicRing) > 1e-4) {
    // Gently attenuate smooth human timbre carrier (up to 28%) as nullspace metallic comb dominates
    const humanKeep = 1.0 - 0.28 * Math.min(1.0, Math.abs(metallicRing) / 10.5);
    scaleInPlace(out, humanKeep, 0, HALF_DIM);
    axpy(out, METALLIC_VEC_128, metallicRing, HALF_DIM, 0, 0);
  }

  const slurAmount = Number(cfg.slurAmount ?? 1.0);
  if (Math.abs(slurAmount - 1.0) > 1e-4) {
    scaleInPlace(out, slurAmount, 0, HALF_DIM);
  }

  const prosodyScale = Number(cfg.prosodyScale ?? 1.0);
  if (Math.abs(prosodyScale - 1.0) > 1e-4) {
    scaleInPlace(out, prosodyScale, HALF_DIM, HALF_DIM);
  }

  // 4. Optional Sphere Clamp (normLock === true): default OFF so OOD distortion actually overdrives!
  if (cfg.normLock === true) {
    const newT = sliceStats(out, 0, HALF_DIM).norm;
    const newP = sliceStats(out, HALF_DIM, HALF_DIM).norm;
    if (newT > 1e-6) scaleInPlace(out, hullStatsT.norm / newT, 0, HALF_DIM);
    if (newP > 1e-6) scaleInPlace(out, hullStatsP.norm / newP, HALF_DIM, HALF_DIM);
  }

  let deltaSq = 0;
  for (let i = 0; i < STYLE_DIM; i++) {
    const d = out[i] - baseRef[i];
    deltaSq += d * d;
  }
  const avgSigma = (hullStatsT.sigma + hullStatsP.sigma) * 0.5;
  const deltaRms = Math.sqrt(deltaSq / STYLE_DIM);

  return {
    baseStyle: baseRef,
    style: out,
    telemetry: {
      sigmaTimbre: hullStatsT.sigma,
      sigmaProsody: hullStatsP.sigma,
      normL2: norm(out, 0, STYLE_DIM),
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
  const delta = new Float32Array(STYLE_DIM);
  const tRef = sliceStats(refVec, 0, HALF_DIM);
  const pRef = sliceStats(refVec, HALF_DIM, HALF_DIM);
  const avgSigma = Math.max(1e-6, (tRef.sigma + pRef.sigma) * 0.5);

  for (let i = 0; i < STYLE_DIM; i++) {
    delta[i] = curVec[i] - refVec[i];
  }

  const sumSqT = normSq(delta, 0, HALF_DIM);
  const sumSqP = normSq(delta, HALF_DIM, HALF_DIM);
  const l2Dist = Math.sqrt(sumSqT + sumSqP);
  const rmsTotal = Math.sqrt((sumSqT + sumSqP) / STYLE_DIM);
  const rmsT = Math.sqrt(sumSqT / HALF_DIM);
  const rmsP = Math.sqrt(sumSqP / HALF_DIM);

  const denom = Math.sqrt(normSq(refVec, 0, STYLE_DIM) * normSq(curVec, 0, STYLE_DIM)) || 1;
  const cosSim = Math.max(-1, Math.min(1, dot(refVec, curVec, 0, STYLE_DIM) / denom));
  const angleDeg = (Math.acos(cosSim) * 180) / Math.PI;

  return {
    delta,
    refSigma: avgSigma,
    deltaSigma: rmsTotal / avgSigma,
    timbreSigma: rmsT / Math.max(1e-6, tRef.sigma),
    prosodySigma: rmsP / Math.max(1e-6, pRef.sigma),
    l2Dist,
    cosSim,
    angleDeg,
  };
}

/**
 * Project a set of 256-D embeddings onto a symmetric 2D tangent plane at `originVec`
 * (X = Timbre 0..127 tangent axis, Y = Prosody 128..255 tangent axis).
 */
export function projectEmbeddings2D(originVec, items, seed = 1337) {
  const tBasis = orthonormalBasis(3, HALF_DIM, seed + 101);
  const pBasis = orthonormalBasis(3, HALF_DIM, seed + 202);

  const u1 = new Float32Array(STYLE_DIM);
  const u2 = new Float32Array(STYLE_DIM);
  // Use only symmetric bipolar axes (0 and 1, excluding the one-sided z-pole axis 2)
  axpy(u1, tBasis[0], 1.0, HALF_DIM, 0, 0);
  axpy(u1, tBasis[1], 0.55, HALF_DIM, 0, 0);
  axpy(u2, pBasis[0], 1.0, HALF_DIM, HALF_DIM, 0);
  axpy(u2, pBasis[1], 0.55, HALF_DIM, HALF_DIM, 0);

  projectTangentUnit(u1, originVec, 0, HALF_DIM);
  projectTangentUnit(u2, originVec, HALF_DIM, HALF_DIM);

  return items.map((item) => {
    const v = item.vec;
    let x = 0;
    let y = 0;
    for (let i = 0; i < STYLE_DIM; i++) {
      const d = v[i] - originVec[i];
      x += d * u1[i];
      y += d * u2[i];
    }
    return { ...item, x, y };
  });
}
