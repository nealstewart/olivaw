/**
 * Reusable 3D vector and 3x3 row-major matrix math utilities
 * for 3D trackball orbs and orbit cameras.
 */

export function vec3Dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function vec3Cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function vec3Norm(v) {
  return Math.hypot(v[0], v[1], v[2]);
}

export function vec3Normalize(v, fallback = [0, 0, 1]) {
  const len = vec3Norm(v);
  if (len < 1e-6) return fallback.slice();
  return [v[0] / len, v[1] / len, v[2] / len];
}

export function mat3Identity() {
  return [
    1, 0, 0,
    0, 1, 0,
    0, 0, 1,
  ];
}

export function mat3RotX(angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [
    1, 0, 0,
    0, c, -s,
    0, s, c,
  ];
}

export function mat3RotY(angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [
    c, 0, s,
    0, 1, 0,
    -s, 0, c,
  ];
}

/** Multiply two 3x3 row-major matrices: A * B. */
export function mat3Mul(A, B) {
  const out = new Array(9);
  for (let r = 0; r < 3; r++) {
    const r3 = r * 3;
    for (let c = 0; c < 3; c++) {
      out[r3 + c] =
        A[r3 + 0] * B[0 + c] +
        A[r3 + 1] * B[3 + c] +
        A[r3 + 2] * B[6 + c];
    }
  }
  return out;
}

/** Transform a 3D vector by a 3x3 row-major matrix: M * v. */
export function mat3MulVec(M, v) {
  return [
    M[0] * v[0] + M[1] * v[1] + M[2] * v[2],
    M[3] * v[0] + M[4] * v[1] + M[5] * v[2],
    M[6] * v[0] + M[7] * v[1] + M[8] * v[2],
  ];
}

/** Transform a 3D vector by the transpose of a 3x3 row-major matrix: M^T * v. */
export function mat3MulVecTranspose(M, v) {
  return [
    M[0] * v[0] + M[3] * v[1] + M[6] * v[2],
    M[1] * v[0] + M[4] * v[1] + M[7] * v[2],
    M[2] * v[0] + M[5] * v[1] + M[8] * v[2],
  ];
}

/** Construct a 3x3 row-major matrix from three column vectors [c0, c1, c2]. */
export function mat3FromColumns(c0, c1, c2) {
  return [
    c0[0], c1[0], c2[0],
    c0[1], c1[1], c2[1],
    c0[2], c1[2], c2[2],
  ];
}

/** Construct a 3x3 row-major matrix from three row vectors [r0, r1, r2]. */
export function mat3FromRows(r0, r1, r2) {
  return [
    r0[0], r0[1], r0[2],
    r1[0], r1[1], r1[2],
    r2[0], r2[1], r2[2],
  ];
}

/**
 * Build an orthonormal 3x3 matrix whose 3rd column is `zCol` (unit vector),
 * so M * (0, 0, 1) = zCol.
 */
export function mat3ColumnsWithZ(zCol) {
  const c2 = vec3Normalize(zCol);
  const c0 = vec3Normalize([1 - c2[0] * c2[0], -c2[0] * c2[1], -c2[0] * c2[2]], [0, 1, 0]);
  const c1 = vec3Cross(c2, c0);
  return mat3FromColumns(c0, c1, c2);
}

/**
 * Build an orthonormal 3x3 matrix whose 3rd row is `zRow` (unit vector),
 * so M * zRow = (0, 0, 1).
 */
export function mat3RowsWithZ(zRow) {
  const z = vec3Normalize(zRow);
  const xLen = Math.hypot(z[2], -z[0]);
  const x = xLen < 1e-4 ? [1, 0, 0] : [z[2] / xLen, 0, -z[0] / xLen];
  const y = vec3Cross(z, x);
  return mat3FromRows(x, y, z);
}

/**
 * Build an orbit-camera 3x3 basis matrix (rows = [right, up, fwd]) from yaw & pitch angles.
 */
export function mat3FromYawPitch(yaw, pitch) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  return mat3FromRows(
    [cy, 0, -sy],
    [sy * sp, cp, cy * sp],
    [sy * cp, -sp, cy * cp]
  );
}
