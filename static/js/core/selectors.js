/**
 * Pure stateless formatting, pitch/voice lookup, and ARPAbet query helpers.
 * All stateful derived projections live as `computed()` signals inside their domain stores.
 */

import { PHONEMES } from '../phonemes.js';
import { NEURAL_VOICES } from '../neural-wt.js';
import { VOICE_SEMANTIC_META } from '../voice-vectors.js';
import { midiToName } from '../audio-engine.js';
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
  if (m < 0.15) return '0.0 CLEAN';
  if (m < 3.2) return `+${m.toFixed(1)} METALLIC`;
  if (m < 6.8) return `+${m.toFixed(1)} DSP COMB`;
  return `+${m.toFixed(1)} CYBORG RING`;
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
