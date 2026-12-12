/**
 * Pure derived view-model selectors for the UI shell.
 * Single argument `(s)` — all state (including `currentWt`, `rawAudio`, `lastGenVec`) lives in `store`.
 */

import { ALGORITHMS } from '../speech-dsp.js';
import { computeEmbeddingPreview, compareEmbeddings } from '../neural-wt.js';
import { cosineAngleDeg } from '../math/linalg.js';
import { VOICE_SEMANTIC_META, VOICE_256_MAP } from '../voice-vectors.js';
import { memoizeLast } from './fp.js';
import {
  shortVoiceName,
  selectPatchCardModel,
  selectCurrentEmbedConfig,
} from './selectors.js';

export const selectRawMonitorMeta = (s) => {
  if (s.engineMode === 'synth') {
    const pCount = (s.phonemes || []).filter((p) => p !== '_').length;
    return `${pCount} PHONEMES · SYNTH DIRECT → 03:WAVETABLE`;
  }
  if (s.rawAudio?.pcm?.length) {
    const dur = (s.rawAudio.pcm.length / s.rawAudio.sr).toFixed(2);
    const khz = (s.rawAudio.sr / 1000).toFixed(1);
    return `${dur}s · ${khz} kHz RAW PCM · ${s.numFrames} SLICE TICKS`;
  }
  return 'AWAITING SAMPLE';
};

export const selectWtInputBadge = (s) => {
  if (s.engineMode === 'synth') {
    const info = ALGORITHMS.find((a) => a.id === s.algorithm);
    return `INPUT: SYNTH · ${(info?.name || s.algorithm).toUpperCase()}`;
  }
  const activeSample = s.activeWavId ? s.wavBank.find((w) => w.id === s.activeWavId) : null;
  if (activeSample) return `INPUT: ${activeSample.displayLabel}`;
  return s.rawAudio ? 'INPUT: LIVE SAMPLE' : 'INPUT: NO SAMPLE YET';
};

export const computeDriftModel = (s) => {
  const preview = computeEmbeddingPreview({
    voiceA: s.neuralVoice,
    embedConfig: selectCurrentEmbedConfig(s),
  });

  const vsBase = compareEmbeddings(preview.baseStyle, preview.style);
  const vsPrev = s.lastGenVec ? compareEmbeddings(s.lastGenVec, preview.style) : null;

  const usePrev = s.driftRefMode === 'prev' && Boolean(vsPrev);
  const active = usePrev ? vsPrev : vsBase;
  const activeRefVec = usePrev ? s.lastGenVec : preview.baseStyle;

  const e = s.embed;
  const ood = e.oodRadius || 0;
  const mutSigma = (e.mutateVec?.mag || 0) * (e.perturbScale || 0);
  const pScale = e.prosodyScale ?? 1.0;
  const mRing = e.metallicRing ?? 0.0;
  const slur = e.slurAmount ?? 1.0;

  let zoneText = 'IN-DIST (HUMAN)';
  let zoneCls = '';
  if (pScale < -0.05) {
    zoneText = 'PROSODY COLLAPSE'; zoneCls = 'mutant';
  } else if (mRing >= 1.5) {
    zoneText = `METALLIC DSP (+${mRing.toFixed(1)})`; zoneCls = 'mutant';
  } else if (slur >= 1.85) {
    zoneText = `SLUR MUMBLE (${slur.toFixed(1)}×)`; zoneCls = 'mutant';
  } else if (pScale <= 0.22) {
    zoneText = 'ROBOTIC MONOTONE'; zoneCls = 'distinct';
  } else if (!e.normLock && (ood >= 1.85 || mutSigma >= 1.8 || active.deltaSigma >= 1.9)) {
    zoneText = `EXTREME DISTORT (${Math.max(ood, 1 + mutSigma * 0.5).toFixed(1)}×)`; zoneCls = 'mutant';
  } else if (!e.normLock && (ood > 1.05 || mutSigma >= 0.85 || active.deltaSigma >= 1.15)) {
    zoneText = `OUT-OF-DIST (${Math.max(ood, 1.1).toFixed(2)}×)`; zoneCls = 'mutant';
  } else if ((e.voiceWeights?.length || 0) > 1 || active.deltaSigma >= 0.35) {
    zoneText = 'IN-DIST BLEND'; zoneCls = 'distinct';
  } else if (active.angleDeg >= 1.5 || active.deltaSigma >= 0.04) {
    zoneText = 'IN-DIST (HUMAN)'; zoneCls = 'natural';
  }

  const pool = e.includeWorld
    ? VOICE_SEMANTIC_META
    : VOICE_SEMANTIC_META.filter((m) => !m.world);
  let bestLabel = shortVoiceName(s.neuralVoice);
  let bestAngle = Infinity;

  for (const m of pool) {
    const v256 = VOICE_256_MAP.get(m.id);
    if (!v256) continue;
    const angle = cosineAngleDeg(v256, preview.style);
    if (angle < bestAngle) {
      bestAngle = angle;
      bestLabel = m.name;
    }
  }
  for (const cv of s.customVoices) {
    const angle = cosineAngleDeg(cv.vec, preview.style);
    if (angle < bestAngle) {
      bestAngle = angle;
      bestLabel = cv.shortPin;
    }
  }

  const nearMatch = bestAngle < 12;
  return {
    refLabel: usePrev ? 'REF: LAST GEN' : 'REF: BASE',
    zoneText,
    zoneCls,
    nearText: `${nearMatch ? '≈ ' : 'NEAR: '}${bestLabel} · ${bestAngle.toFixed(0)}°`,
    nearMatch,
    mainText: `Δ ${active.deltaSigma.toFixed(2)}σ · ${active.angleDeg.toFixed(1)}°`,
    splitText: `T ${active.timbreSigma.toFixed(2)}σ | P ${active.prosodySigma.toFixed(2)}σ`,
    prevText: vsPrev ? `VS PREV: ${vsPrev.deltaSigma.toFixed(2)}σ · ${vsPrev.angleDeg.toFixed(0)}°` : 'VS PREV: —',
    prevMoved: Boolean(vsPrev && vsPrev.deltaSigma > 0.02),
    canvasData: {
      refVec: activeRefVec,
      delta: active.delta,
      refSigma: active.refSigma,
      angleDeg: active.angleDeg,
    },
  };
};

export const selectDriftModel = memoizeLast(
  (s) => [s.embed, s.neuralVoice, s.driftRefMode, s.customVoices, s.lastGenVec],
  computeDriftModel
);

export const selectAppViewModel = (s) => ({
  patchModel: selectPatchCardModel(s, s.currentWt),
  rawMonitorMeta: selectRawMonitorMeta(s),
  wtInputBadge: selectWtInputBadge(s),
  drift: selectDriftModel(s),
});
