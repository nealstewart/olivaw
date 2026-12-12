/**
 * Pure derived selectors and formatting helpers built with `pipe` and non-mutating transforms.
 */

import { PHONEMES } from '../phonemes.js';
import { NEURAL_VOICES, WORLD_NEURAL_VOICES } from '../neural-wt.js';
import { VOICE_SEMANTIC_META } from '../voice-vectors.js';
import { midiToName } from '../audio-engine.js';
import { buildExportFilename } from '../wav-export.js';
import { pipe } from './fp.js';

const ALL_PHONEME_ITEMS = Object.entries(PHONEMES).map(([sym, info]) => ({
  sym,
  cat: info.cat,
  ex: info.ex || '',
}));

export const fmtSigned = (n) => `${n >= 0 ? '+' : ''}${Number(n || 0).toFixed(2)}`;

export const trackerNoteName = (midi) => {
  const raw = midiToName(midi);
  return raw.length === 2 ? `${raw[0]}-${raw[1]}` : raw;
};

export const rootLabelFor = (frameSize) => {
  if (frameSize === 367) return 'C3';
  if (frameSize === 734) return 'C2';
  return `${frameSize}smp`;
};

export const shortVoiceName = (voiceId) => {
  const meta = VOICE_SEMANTIC_META.find((m) => m.id === voiceId);
  if (meta) return meta.name;
  const found = NEURAL_VOICES.find((v) => v.id === voiceId);
  return found ? found.label.split(' ')[0] : voiceId;
};

export const selectActiveAlgoKey = (state) => {
  if (state.engineMode === 'file') return `file_${state.neuralMode}`;
  return state.engineMode === 'neural' ? `neural_${state.neuralMode}` : state.algorithm;
};

export const selectNeuralSourceSig = (state) => {
  const e = state.embed;
  const r = (n) => Number(n || 0).toFixed(2);
  return [
    (state.text || '').trim().toLowerCase(),
    state.neuralDialect,
    r(state.neuralSpeed),
    state.neuralVoice,
    ...e.pos5d.map(r),
    r(e.mutateVec.x), r(e.mutateVec.y),
    r(e.perturbScale),
    r(e.prosodyScale), r(e.metallicRing), r(e.slurAmount),
    r(e.timbreProsodyBias),
    e.normLock ? '1' : '0',
    String(e.seed),
  ].join('|');
};

export const selectIsNeuralDirty = (state) =>
  state.engineMode === 'neural' &&
  state.lastRenderedSig !== null &&
  selectNeuralSourceSig(state) !== state.lastRenderedSig;

export const selectIsEmbedModified = (state) => {
  const e = state.embed;
  const ext = e.semanticExtrude || {};
  const isMulti = (e.voiceWeights?.length || 0) > 1;
  const isMismatch = (e.voiceWeights?.[0]?.id || state.neuralVoice) !== state.neuralVoice;
  const hasExtrude = Object.values(ext).some((v) => Math.abs(v || 0) > 0.015);
  const hasMutate = (e.mutateVec?.mag || 0) > 0.01 && (e.perturbScale || 0) > 0.01;
  const hasVocoderDistort =
    Math.abs((e.prosodyScale ?? 1.0) - 1.0) > 0.02 ||
    Math.abs(e.metallicRing || 0) > 0.02 ||
    Math.abs((e.slurAmount ?? 1.0) - 1.0) > 0.02;
  return isMulti || isMismatch || hasExtrude || hasMutate || hasVocoderDistort;
};

export const selectCurrentEmbedConfig = (state) => ({
  dialect: state.neuralDialect,
  voiceWeights: state.embed.voiceWeights,
  semanticExtrude: state.embed.semanticExtrude,
  mutateVec: state.embed.mutateVec,
  perturbScale: state.embed.perturbScale,
  prosodyScale: state.embed.prosodyScale,
  metallicRing: state.embed.metallicRing,
  slurAmount: state.embed.slurAmount,
  timbreProsodyBias: state.embed.timbreProsodyBias,
  normLock: state.embed.normLock,
  seed: state.embed.seed,
});

export const selectShowWorldVoices = (state) =>
  state.embed.includeWorld || WORLD_NEURAL_VOICES.some((v) => v.id === state.neuralVoice);

export const selectCustomPins = (state) =>
  state.customVoices.map((cv) => ({
    id: cv.id,
    label: `◆ ${cv.shortPin}`,
    vec256: cv.vec,
  }));

export const selectLatestSampleForCustomVoice = (state, voiceId) =>
  state.wavBank.toReversed().find((w) => w.customVoiceId === voiceId) || null;

export const selectLatestSampleForStockVoice = (state, stockVoiceId) =>
  state.wavBank.toReversed().find((w) => !w.customVoiceId && w.voiceSnap?.voiceA === stockVoiceId) || null;

export const selectPhonemeMatches = (rawQuery) => {
  const q = (rawQuery || '').trim().toUpperCase();
  if (!q) return ALL_PHONEME_ITEMS;
  const rank = (item) => (item.sym === q ? 0 : item.sym.startsWith(q) ? 1 : 2);
  return pipe(
    (items) => items.filter((item) =>
      item.sym.startsWith(q) ||
      item.sym.includes(q) ||
      item.ex.toUpperCase().includes(q) ||
      item.cat.toUpperCase().startsWith(q)
    ),
    (items) => items.toSorted((a, b) => rank(a) - rank(b))
  )(ALL_PHONEME_ITEMS);
};

export const formatProsodyCarrierReadout = (alpha) => {
  if (alpha < -0.05) return `${alpha.toFixed(2)}× COLLAPSE`;
  if (alpha <= 0.18) return `${alpha.toFixed(2)}× ROBOTIC`;
  if (alpha < 0.75) return `${alpha.toFixed(2)}× FLAT`;
  if (alpha <= 1.25) return `${alpha.toFixed(2)}× HUMAN`;
  if (alpha <= 1.80) return `${alpha.toFixed(2)}× DRAMATIC`;
  return `${alpha.toFixed(2)}× STRETCH`;
};

export const formatMetallicReadout = (m) => {
  if (m < 0.08) return '0.00 CLEAN';
  if (m < 1.4) return `+${m.toFixed(2)} METALLIC`;
  if (m < 2.6) return `+${m.toFixed(2)} DSP COMB`;
  return `+${m.toFixed(2)} RINGING`;
};

export const formatSlurReadout = (beta) => {
  if (beta < 1.08) return `${beta.toFixed(2)}× CRISP`;
  if (beta < 1.75) return `${beta.toFixed(2)}× SOFT`;
  if (beta < 2.25) return `${beta.toFixed(2)}× SLURRED`;
  return `${beta.toFixed(2)}× MUMBLE`;
};

export const formatConstellationReadout = (blend) => {
  if (!blend) return 'Adam 100%';
  const parts = (blend.voiceWeights || [])
    .slice(0, 3)
    .filter((vw, idx) => vw.weight >= 0.08 || idx === 0)
    .map((vw) => `${vw.name} ${Math.round(vw.weight * 100)}%`);
  const ood = blend.oodRadius > 1.05 ? ` · ${blend.oodRadius.toFixed(2)}× OOD` : '';
  return `${parts.join(' + ')}${ood}`;
};

export const formatCustomVoiceLabel = (num, snap, deltaSigma) => {
  const top = (snap.voiceWeights || []).slice(0, 2).filter((vw, idx) => vw.weight >= 0.16 || idx === 0);
  const parts = top.length
    ? top.map((vw) => vw.name || shortVoiceName(vw.id))
    : [shortVoiceName(snap.voiceA)];
  const ood = snap.oodRadius || 0;
  const tag = ood > 1.05
    ? ` ${ood.toFixed(1)}×OOD`
    : (deltaSigma > 0.04 ? ` Δ${deltaSigma.toFixed(2)}σ` : '');
  return `V${num} · ${parts.join('+')}${tag}`;
};

export const selectPatchCardModel = (state, currentWt) => {
  if (!currentWt) return null;
  const totalSamples = currentWt.data.length;
  const durationMs = ((totalSamples / currentWt.sampleRate) * 1000).toFixed(0);
  const rootLbl = rootLabelFor(state.frameSize);
  const fname = buildExportFilename({
    text: state.text,
    algorithm: selectActiveAlgoKey(state),
    numFrames: state.numFrames,
    rootLabel: rootLbl,
    cyclesPerSlice: state.cyclesPerSlice,
  });
  const cycNote = state.cyclesPerSlice > 1 ? ` · ${state.cyclesPerSlice}× cycles/slice` : '';
  const cycShort = state.cyclesPerSlice > 1 ? `×${state.cyclesPerSlice}` : '';
  const rootDash = state.frameSize === 734 ? 'C-2' : state.frameSize === 367 ? 'C-3' : 'STD';

  const isOneShot = state.numFrames === 120;
  const items = isOneShot
    ? [
        ['SRC MACHINE', ['ONE SHOT']],
        ['PLAY MODE', ['FWD.L (Forward Loop)']],
        ['START / LEN', ['STA: 0.00', 'LEN: 1.00']],
        ['LFO 1 (SPEECH SWEEP)', ['MODE: ONE', 'WAVE: RAMP', 'DEST: STA', 'DEP: +60']],
        ['AMP PAGE', ['ATK: 2', 'HLD: match LFO', 'DEC: 20']],
        ['TUNING', [`${rootLbl} (${currentWt.rootHz.toFixed(1)} Hz) — plays in tune`]],
      ]
    : [
        ['SRC MACHINE', ['GRID']],
        ['GRID SLICES', ['64 SLICES', 'LEN: 1', 'LOOP: ON']],
        ['SLICE', ['SLC: 1 (base frame)']],
        ['LFO 1 (SPEECH SWEEP)', ['MODE: ONE', 'WAVE: RAMP', 'DEST: SLC', 'DEP: +63']],
        ['AMP PAGE', ['ATK: 2', 'HLD: match LFO', 'DEC: 20']],
        ['TUNING', [`${rootLbl} (${currentWt.rootHz.toFixed(1)} Hz) — plays in tune`]],
      ];

  return {
    metaText: `${fname} · 48 kHz 16-bit Mono · ${totalSamples.toLocaleString()} smp (${durationMs} ms)${cycNote} · Filter/ADSR/LFOs are preview-only`,
    badgeText: `${state.numFrames}×${state.frameSize}${cycShort} · ${rootDash}`,
    items,
  };
};
