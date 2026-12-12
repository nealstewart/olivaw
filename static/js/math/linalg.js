/**
 * Reusable N-dimensional vector and row-major matrix linear algebra utilities.
 * Designed for 256-D voice embeddings, semantic axis projections, and Gram-Schmidt bases.
 */

import { mulberry32 } from '../dsp/helpers.js';

/** Dot product over a slice [start, start + len) of two vectors. */
export function dot(a, b, start = 0, len = a.length - start) {
  let sum = 0;
  const end = start + len;
  for (let i = start; i < end; i++) sum += a[i] * b[i];
  return sum;
}

/** Squared L2 norm over a slice [start, start + len). */
export function normSq(v, start = 0, len = v.length - start) {
  let sum = 0;
  const end = start + len;
  for (let i = start; i < end; i++) sum += v[i] * v[i];
  return sum;
}

/** L2 norm over a slice [start, start + len). */
export function norm(v, start = 0, len = v.length - start) {
  return Math.sqrt(normSq(v, start, len));
}

/** Angular separation in degrees between two equal-length vectors (zero allocations). */
export function cosineAngleDeg(a, b, len = a.length) {
  let d = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    const ai = a[i];
    const bi = b[i];
    d += ai * bi;
    na += ai * ai;
    nb += bi * bi;
  }
  const cos = Math.max(-1, Math.min(1, d / (Math.sqrt(na * nb) || 1)));
  return (Math.acos(cos) * 180) / Math.PI;
}

/** Scale a slice [start, start + len) of `v` in-place by `scalar`. */
export function scaleInPlace(v, scalar, start = 0, len = v.length - start) {
  const end = start + len;
  for (let i = start; i < end; i++) v[i] *= scalar;
  return v;
}

/** Normalize a slice [start, start + len) of `v` in-place to unit L2 norm. */
export function normalizeInPlace(v, start = 0, len = v.length - start) {
  const n = norm(v, start, len) || 1;
  return scaleInPlace(v, 1 / n, start, len);
}

/**
 * Scaled vector accumulation: dst[dstOff + i] += alpha * src[srcOff + i]
 * for i in [0, len).
 */
export function axpy(dst, src, alpha, len = dst.length, dstOff = 0, srcOff = 0) {
  for (let i = 0; i < len; i++) {
    dst[dstOff + i] += alpha * src[srcOff + i];
  }
  return dst;
}

/**
 * In-place linear interpolation on slice [start, start + len):
 * dst[i] = dst[i] * (1 - t) + target[i] * t
 */
export function lerpInPlace(dst, target, t, start = 0, len = dst.length - start) {
  const inv = 1 - t;
  const end = start + len;
  for (let i = start; i < end; i++) {
    dst[i] = dst[i] * inv + target[i] * t;
  }
  return dst;
}

/**
 * Project `v` onto the hyperplane orthogonal to `ref` over slice [start, start + len),
 * then normalize that slice to unit L2 norm.
 */
export function projectTangentUnit(v, ref, start = 0, len = v.length - start) {
  const refNormSq = normSq(ref, start, len);
  if (refNormSq > 1e-8) {
    const coeff = dot(v, ref, start, len) / refNormSq;
    axpy(v, ref, -coeff, len, start, start);
  }
  return normalizeInPlace(v, start, len);
}

/**
 * Compute mean, standard deviation (sigma), and L2 norm of a vector slice.
 */
export function sliceStats(vec, start = 0, len = vec.length - start) {
  let mean = 0;
  const end = start + len;
  for (let i = start; i < end; i++) mean += vec[i];
  mean /= len;

  let varSum = 0;
  let sqSum = 0;
  for (let i = start; i < end; i++) {
    const x = vec[i];
    sqSum += x * x;
    const d = x - mean;
    varSum += d * d;
  }
  return {
    mean,
    sigma: Math.sqrt(varSum / len) || 0.08,
    norm: Math.sqrt(sqSum) || 1.0,
  };
}

/**
 * Compute squared L2 norms of each row in a flat row-major matrix (rows x cols).
 */
export function rowNormsSq(mat, rows, cols) {
  const out = new Array(rows);
  for (let r = 0; r < rows; r++) {
    out[r] = normSq(mat, r * cols, cols) || 1;
  }
  return out;
}

/**
 * Project `(vec - mean)` onto selected rows of a flat row-major axis matrix (rows x dim),
 * normalized by each row's squared L2 norm.
 */
export function projectOntoAxes(vec, mean, axesMat, dim, axisIndices, axisNormSq) {
  return axisIndices.map((axIdx) => {
    const off = axIdx * dim;
    let d = 0;
    for (let i = 0; i < dim; i++) {
      d += (vec[i] - mean[i]) * axesMat[off + i];
    }
    return d / axisNormSq[axIdx];
  });
}

/**
 * Generate `count` orthonormal basis vectors of length `dim` using a seeded
 * Box-Muller Gaussian generator followed by Gram-Schmidt orthogonalization.
 */
export function orthonormalBasis(count, dim, seed) {
  const rng = mulberry32(seed);
  const gauss = () => {
    const u1 = Math.max(1e-7, rng());
    const u2 = rng();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };

  const vecs = [];
  for (let b = 0; b < count; b++) {
    const v = new Float32Array(dim);
    for (let i = 0; i < dim; i++) v[i] = gauss();
    for (let prev = 0; prev < b; prev++) {
      const u = vecs[prev];
      const proj = dot(v, u, 0, dim);
      axpy(v, u, -proj, dim);
    }
    normalizeInPlace(v, 0, dim);
    vecs.push(v);
  }
  return vecs;
}
