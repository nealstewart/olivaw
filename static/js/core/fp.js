/**
 * Zero-dependency functional primitives:
 *  - pipe: left-to-right function composition
 *  - clamp: numeric clamping
 */

export const pipe = (...fns) => (initialValue) =>
  fns.reduce((acc, fn) => fn(acc), initialValue);

export const clamp = (min, max, val) => Math.max(min, Math.min(max, val));
