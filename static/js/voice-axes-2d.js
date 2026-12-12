/**
 * Stateless pure functions for Multi-2D Qualitative Voice Axis Maps + 2D Alien Mutate Pad
 * (zero addEventListener).
 */

export {
  getVoicePos5D,
  project256ToSemantic5D,
  solveSemanticBlend5D,
} from './voice-axes/semantic-5d.js';
export {
  IDENTITY_PLANE_SPEC,
  CHARACTER_ENERGY_SPEC,
  CHARACTER_RHOTIC_SPEC,
  drawQualitativePlane,
  planeClientToVal,
  planeHitTest,
} from './voice-axes/qualitative-plane.js';
export {
  drawMutatePad,
  clampMutateVec,
  mutatePadClientToVal,
} from './voice-axes/mutate-pad.js';
