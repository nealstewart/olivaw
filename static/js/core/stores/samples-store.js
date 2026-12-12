/**
 * Stage-2 Sample Bank Store (`samples`):
 * Owns the 20-slot sample ring buffer (shared across Speech, Voice Lab, and Wavetable),
 * the active sample ID & derived `active` sample, the live raw PCM buffer feeding
 * `▶ RAW` and the wavetable extractor, and the isolated 60 Hz raw-sample playhead.
 */

import { signal, computed, batch } from '../signals.js';

export function createSamplesStore() {
  const bank = signal([]);
  const counter = signal(0);
  const activeId = signal(null);
  const rawAudio = signal(null);   // { pcm: Float32Array, sr: number } | null
  const playheadFrac = signal(-1); // -1 | 0..1 (isolated 60 Hz playhead)
  const lastGenVec = signal(null); // Float32Array(256) | null

  const active = computed(() => {
    const id = activeId.value;
    if (!id) return null;
    return bank.value.find((w) => w.id === id) || null;
  });

  const rawAvailable = computed(() => Boolean(rawAudio.value?.pcm?.length));

  const findById = (id) => (id ? bank.peek().find((w) => w.id === id) || null : null);

  const latestForCustomVoice = (voiceId) =>
    bank.peek().toReversed().find((w) => w.customVoiceId === voiceId) || null;

  const latestForStockVoice = (stockVoiceId) =>
    bank.peek().toReversed().find((w) => !w.customVoiceId && w.voiceSnap?.voiceA === stockVoiceId) || null;

  const activateEntry = (entry) => {
    if (!entry) return;
    batch(() => {
      activeId.value = entry.id;
      if (entry.pcm && entry.sr) {
        rawAudio.value = { pcm: entry.pcm, sr: entry.sr };
      }
      if (entry.vec) {
        lastGenVec.value = entry.vec;
      }
    });
  };

  const append = (p) =>
    batch(() => {
      const nextNum = counter.peek() + 1;
      const wavId = `wav-${nextNum}`;
      const phraseShort = (p.text || 'robot voice').trim().slice(0, 14);
      const entry = {
        id: wavId,
        displayLabel: `#${nextNum} "${phraseShort}" · ${p.voiceTag}`,
        text: p.text,
        voiceTag: p.voiceTag,
        isFile: Boolean(p.isFile),
        customVoiceId: p.customVoiceId ?? null,
        voiceSnap: p.voiceSnap ?? null,
        vec: p.vec ?? null,
        pcm: p.pcm ?? null,
        sr: p.sr ?? null,
        wt: p.wt ?? null,
      };
      counter.value = nextNum;
      bank.value = [...bank.peek(), entry].slice(-20);
      activeId.value = wavId;
      if (entry.pcm && entry.sr) {
        rawAudio.value = { pcm: entry.pcm, sr: entry.sr };
      }
      if (entry.vec) {
        lastGenVec.value = entry.vec;
      }
      return { entry, number: nextNum };
    });

  return {
    bank,
    counter,
    activeId,
    active,
    rawAudio,
    rawAvailable,
    playheadFrac,
    lastGenVec,

    findById,
    latestForCustomVoice,
    latestForStockVoice,
    activateEntry,
    append,

    clearActiveId() {
      activeId.value = null;
    },

    setRawAudio(audio) {
      rawAudio.value = audio?.pcm?.length ? audio : null;
    },

    setPlayhead(frac) {
      playheadFrac.value = frac;
    },
  };
}
