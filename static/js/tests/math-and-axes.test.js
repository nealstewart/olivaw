/**
 * Unit tests for reusable N-D & 3D linear algebra (`math/linalg.js`, `math/mat3.js`)
 * and 5D Qualitative Voice Space / Mutate math (`voice-axes/`).
 */

import {
  assert,
  assertEqual,
  assertApprox,
  describe,
  it,
} from './test-harness.js';
import {
  dot,
  normSq,
  norm,
  cosineAngleDeg,
  scaleInPlace,
  normalizeInPlace,
  axpy,
  lerpInPlace,
  projectTangentUnit,
  sliceStats,
  rowNormsSq,
  projectOntoAxes,
  orthonormalBasis,
  Vec,
  Mat,
  vec,
  mat,
} from '../math/linalg.js';
import {
  vec3Dot,
  vec3Cross,
  vec3Norm,
  vec3Normalize,
  mat3Identity,
  mat3RotX,
  mat3RotY,
  mat3Mul,
  mat3MulVec,
  mat3MulVecTranspose,
  mat3ColumnsWithZ,
  mat3RowsWithZ,
  mat3FromYawPitch,
} from '../math/mat3.js';
import { VOICE_SEMANTIC_META, VOICE_256_MAP } from '../voice-vectors.js';
import {
  getVoicePos5D,
  project256ToSemantic5D,
  solveSemanticBlend5D,
  clampMutateVec,
} from '../voice-axes-2d.js';

describe('math/linalg N-D vector & matrix primitives', () => {
  it('computes dot, normSq, norm, and cosineAngleDeg over full vectors and slices', () => {
    const a = new Float32Array([0, 3, 4, 10]);
    const b = new Float32Array([9, 4, -3, 10]);
    assertApprox(dot(a, b, 1, 2), 0, 1e-5, 'orthogonal slice dot product');
    assertApprox(normSq(a, 1, 2), 25, 1e-5);
    assertApprox(norm(a, 1, 2), 5, 1e-5);

    assertApprox(cosineAngleDeg([1, 0, 0], [1, 0, 0]), 0, 1e-4);
    assertApprox(cosineAngleDeg([1, 0, 0], [0, 1, 0]), 90, 1e-4);
    assertApprox(cosineAngleDeg([1, 0, 0], [-1, 0, 0]), 180, 1e-4);
  });

  it('performs scaleInPlace, normalizeInPlace, axpy, lerpInPlace, and projectTangentUnit', () => {
    const v = new Float32Array([1, 3, 4, 2]);
    normalizeInPlace(v, 1, 2);
    assertApprox(v[0], 1, 1e-5, 'outside slice untouched');
    assertApprox(v[1], 0.6, 1e-5);
    assertApprox(v[2], 0.8, 1e-5);
    assertApprox(v[3], 2, 1e-5, 'outside slice untouched');

    scaleInPlace(v, 10, 1, 2);
    assertApprox(v[1], 6, 1e-5);
    assertApprox(v[2], 8, 1e-5);

    const dst = new Float32Array([1, 2, 3]);
    axpy(dst, new Float32Array([10, 20, 30]), 0.5);
    assertApprox(dst[0], 6, 1e-5);
    assertApprox(dst[1], 12, 1e-5);
    assertApprox(dst[2], 18, 1e-5);

    lerpInPlace(dst, new Float32Array([0, 0, 0]), 0.25);
    assertApprox(dst[0], 4.5, 1e-5);

    const t = new Float32Array([3, 5, 0]);
    const ref = new Float32Array([1, 0, 0]);
    projectTangentUnit(t, ref);
    assertApprox(dot(t, ref), 0, 1e-5, 'tangent projection must be orthogonal to ref');
    assertApprox(norm(t), 1, 1e-5, 'tangent projection must have unit norm');
  });

  it('computes sliceStats, rowNormsSq, projectOntoAxes, and seeded Gram-Schmidt orthonormalBasis', () => {
    const stats = sliceStats(new Float32Array([2, 4, 4, 4, 5, 5, 7, 9]));
    assertApprox(stats.mean, 5, 1e-5);
    assertApprox(stats.sigma, 2, 1e-5);

    const mat = new Float32Array([
      2, 0, 0,
      0, 3, 4,
    ]);
    const rns = rowNormsSq(mat, 2, 3);
    assertApprox(rns[0], 4, 1e-5);
    assertApprox(rns[1], 25, 1e-5);

    const coords = projectOntoAxes(new Float32Array([5, 3, 4]), new Float32Array([1, 0, 0]), mat, 3, [0, 1], rns);
    assertApprox(coords[0], 2.0, 1e-5); // (4*2)/4
    assertApprox(coords[1], 1.0, 1e-5); // (3*3 + 4*4)/25

    const basis = orthonormalBasis(4, 64, 1337);
    assertEqual(basis.length, 4);
    for (let i = 0; i < basis.length; i++) {
      assertApprox(norm(basis[i]), 1, 1e-4, `basis[${i}] must be unit length`);
      for (let j = i + 1; j < basis.length; j++) {
        assertApprox(dot(basis[i], basis[j]), 0, 1e-4, `basis[${i}] ⊥ basis[${j}]`);
      }
    }
  });

  it('supports zero-copy Vec and Mat views with chained operations', () => {
    const v = Vec.zeros(6);
    const left = v.slice(0, 3);
    const right = v.slice(3, 6);

    left.set([1, 2, 3]).scale(2);
    right.addScaled([10, 20, 30], 0.5);

    // Zero-copy guarantee: mutating sub-views updates the parent buffer directly
    assertApprox(v.data[0], 2, 1e-5);
    assertApprox(v.data[2], 6, 1e-5);
    assertApprox(v.data[3], 5, 1e-5);
    assertApprox(v.data[5], 15, 1e-5);

    const cloned = left.clone().sub([2, 4, 6]);
    assertApprox(cloned.norm(), 0, 1e-5, 'clone must not alias parent buffer');
    assertApprox(left.norm(), Math.hypot(2, 4, 6), 1e-5);
    assertApprox(left.dist([2, 4, 3]), 3, 1e-5);
    assertApprox(left.rmsDist([2, 4, 3]), Math.sqrt(9 / 3), 1e-5);
    assertApprox(vec([1, 0, 0]).cosineSim([0, 1, 0]), 0, 1e-5);
    assertApprox(vec([1, 0, 0]).cosineAngleDeg([0, 1, 0]), 90, 1e-4);

    const M = mat([
      2, 0, 0,
      0, 3, 4,
    ], 2, 3);
    assert(M instanceof Mat);
    assertApprox(M.row(1).norm(), 5, 1e-5);
    const mv = M.matVec([3, 1, 2]);
    assertApprox(mv[0], 6, 1e-5);
    assertApprox(mv[1], 11, 1e-5);

    const proj = M.projectCentered([5, 3, 4], [1, 0, 0]);
    assertApprox(proj[0], 2.0, 1e-5);
    assertApprox(proj[1], 1.0, 1e-5);
  });
});

describe('math/mat3 3D vector & 3x3 matrix operations', () => {
  it('preserves orthogonality across rotations, transposes, and basis constructors', () => {
    const x = [1, 0, 0];
    const y = [0, 1, 0];
    const z = vec3Cross(x, y);
    assertApprox(vec3Dot(z, [0, 0, 1]), 1, 1e-6);
    assertApprox(vec3Norm([3, 4, 12]), 13, 1e-6);
    assertApprox(vec3Norm(vec3Normalize([0, 0, 0], [0, 1, 0])), 1, 1e-6);

    const R = mat3Mul(mat3RotY(0.7), mat3RotX(-0.4));
    const v = [1.5, -2.0, 0.5];
    const rv = mat3MulVec(R, v);
    assertApprox(vec3Norm(rv), vec3Norm(v), 1e-5, 'rotation preserves Euclidean length');

    const back = mat3MulVecTranspose(R, rv);
    assertApprox(back[0], v[0], 1e-5, 'R^T * (R * v) === v');
    assertApprox(back[1], v[1], 1e-5);
    assertApprox(back[2], v[2], 1e-5);

    const I = mat3Identity();
    assertApprox(mat3MulVec(I, v)[1], v[1], 1e-6);

    const colM = mat3ColumnsWithZ([1, 2, 2]);
    const ez = mat3MulVec(colM, [0, 0, 1]);
    assertApprox(ez[0], 1 / 3, 1e-5);
    assertApprox(ez[1], 2 / 3, 1e-5);
    assertApprox(ez[2], 2 / 3, 1e-5);

    const rowM = mat3RowsWithZ([0, 3, 4]);
    const projZ = mat3MulVec(rowM, [0, 0.6, 0.8]);
    assertApprox(projZ[0], 0, 1e-5);
    assertApprox(projZ[1], 0, 1e-5);
    assertApprox(projZ[2], 1, 1e-5);

    const cam = mat3FromYawPitch(0.3, -0.2);
    assertApprox(vec3Norm(mat3MulVec(cam, [1, 0, 0])), 1, 1e-5);
  });
});

describe('voice-axes 5D semantic projection, blend solver & mutate clamping', () => {
  it('projects stock 256-D embeddings to 5D and solves convex voice weights + OOD extrusion', () => {
    const adamMeta = VOICE_SEMANTIC_META.find((m) => m.id === 'am_adam');
    const adamPos = getVoicePos5D(adamMeta);
    assertEqual(adamPos.length, 5);

    const blend = solveSemanticBlend5D(adamPos, false);
    assertEqual(blend.primaryVoice, 'am_adam');
    const sumW = blend.voiceWeights.reduce((acc, vw) => acc + vw.weight, 0);
    assertApprox(sumW, 1.0, 1e-4, 'blend weights must sum to 1.0');
    assert(blend.voiceWeights[0].weight > 0.85, 'exact anchor should dominate blend');

    // Out-of-distribution point produces oodRadius > 1.05 and non-zero semanticExtrude
    const oodBlend = solveSemanticBlend5D([2.4, -2.0, 1.8, 0, 0], false);
    assert(oodBlend.oodRadius > 2.0);
    const extrudeMag = Object.values(oodBlend.semanticExtrude).reduce((a, b) => a + Math.abs(b), 0);
    assert(extrudeMag > 0.1, 'OOD coordinates must activate semanticExtrude');

    const adamVec = VOICE_256_MAP.get('am_adam');
    const p5 = project256ToSemantic5D(adamVec);
    assertEqual(p5.length, 5);
    assert(p5.every((c) => Number.isFinite(c)));

    const clamped = clampMutateVec(9.9, -9.9);
    assertApprox(clamped.x, 1.45, 1e-5);
    assertApprox(clamped.y, -1.45, 1e-5);
    assertApprox(clamped.mag, Math.hypot(1.45, -1.45), 1e-5);
  });
});
