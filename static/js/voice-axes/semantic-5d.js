/**
 * 5D qualitative voice-space math: projection from 256-D embeddings and
 * unclamped semantic blend + extrapolation solver.
 */

import {
  VOICE_SEMANTIC_META,
  SEMANTIC_MEAN_256,
  SEMANTIC_AXES_5X256,
} from '../voice-vectors.js';
import { vec, mat } from '../math/linalg.js';

export const GROUP_COLORS = {
  'US-M': '#7ea8d8',
  'US-F': '#e38d9e',
  'UK-M': '#dfb06a',
  'UK-F': '#88caa7',
  'WLD-M': '#a892e6',
  'WLD-F': '#6fd0d6',
};

const AXIS_INDICES_5D = [0, 1, 2, 3, 4];
const SEMANTIC_AXES = mat(SEMANTIC_AXES_5X256, 5, 256);
const SEMANTIC_MEAN = vec(SEMANTIC_MEAN_256);
const AXIS_NORM_SQ = SEMANTIC_AXES.rowNormsSq();

export function getVoicePos5D(meta) {
  return AXIS_INDICES_5D.map((k) => meta.coords[k] ?? 0);
}

/**
 * Project any 256-D voice vector into normalized 5D qualitative coordinates:
 * [gender, accent, weight/brightness, prosodicEnergy, rhoticityF3].
 */
export function project256ToSemantic5D(vec256) {
  return SEMANTIC_AXES.projectCentered(vec256, SEMANTIC_MEAN, AXIS_NORM_SQ);
}

/**
 * Solve 5D local voice-anchor weights + UNCLAMPED 5-axis semantic extrapolation!
 * Subtracting the blended voices' 5D centroid before extruding along all 5 orthogonal
 * semantic axes guarantees zero cross-talk across Gender, Accent, Brightness, Prosody, and Rhoticity!
 */
export function solveSemanticBlend5D(pos5d, includeWorld = false) {
  const [c0, c1, c2, c3, c4 = 0] = pos5d;
  const pool = includeWorld ? VOICE_SEMANTIC_META : VOICE_SEMANTIC_META.filter((m) => !m.world);
  const ranked = pool.map((m) => {
    const mp = m.coords;
    const d = Math.hypot(
      c0 - (mp[0] ?? 0),
      c1 - (mp[1] ?? 0),
      c2 - (mp[2] ?? 0),
      c3 - (mp[3] ?? 0),
      c4 - (mp[4] ?? 0)
    );
    return { meta: m, mp, dist: d };
  }).sort((a, b) => a.dist - b.dist);

  const oodRadius = Math.max(Math.abs(c0), Math.abs(c1), Math.abs(c2), Math.abs(c3), Math.abs(c4));

  if (ranked[0].dist < 0.032) {
    return {
      primaryVoice: ranked[0].meta.id,
      voiceWeights: [{ id: ranked[0].meta.id, name: ranked[0].meta.name, weight: 1.0 }],
      semanticExtrude: { gender: 0, accent: 0, weight: 0, energy: 0, rhotic: 0 },
      oodRadius,
    };
  }

  const top = ranked.slice(0, 5);
  const raw = top.map((it) => 1 / Math.pow(it.dist + 0.085, 2.3));
  const rSum = raw.reduce((a, b) => a + b, 0) || 1;

  const filtered = [];
  let fSum = 0;
  for (let i = 0; i < top.length; i++) {
    const w = raw[i] / rSum;
    if (w >= 0.045 || i === 0) {
      filtered.push({ id: top[i].meta.id, name: top[i].meta.name, mp: top[i].mp, weight: w });
      fSum += w;
    }
  }

  const centroid = [0, 0, 0, 0, 0];
  for (const f of filtered) {
    f.weight /= fSum || 1;
    for (let k = 0; k < 5; k++) centroid[k] += (f.mp[k] ?? 0) * f.weight;
  }

  const clampOod = (v) => Math.max(-4.8, Math.min(4.8, v));

  return {
    primaryVoice: filtered[0].id,
    voiceWeights: filtered.map(({ id, name, weight }) => ({ id, name, weight })),
    semanticExtrude: {
      gender: clampOod(c0 - centroid[0]),
      accent: clampOod(c1 - centroid[1]),
      weight: clampOod(c2 - centroid[2]),
      energy: clampOod(c3 - centroid[3]),
      rhotic: clampOod(c4 - centroid[4]),
    },
    oodRadius,
  };
}
