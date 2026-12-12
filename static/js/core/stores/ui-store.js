/**
 * UI Chrome Store: active studio tab, Digitakt II patch card toggle,
 * global status banner, floating Piano Note Picker modal, and ARPAbet autocomplete popup.
 */

import { clamp } from '../fp.js';
import { signal } from '../signals.js';

export function createUiStore() {
  const activeTab = signal('speech');
  const patchCardOpen = signal(false);
  const status = signal({ message: 'SYNTH DSP · LIVE', busy: false });
  const notePicker = signal({ stepIdx: -1, octave: 3 });
  const phonemeAc = signal({ open: false, matches: [], index: 0 });

  return {
    activeTab,
    patchCardOpen,
    status,
    notePicker,
    phonemeAc,

    setTab(id) {
      activeTab.value = id;
    },

    togglePatchCard() {
      patchCardOpen.value = !patchCardOpen.peek();
    },

    setStatus(message, busy = false) {
      const cur = status.peek();
      const nextBusy = Boolean(busy);
      if (cur.message === message && cur.busy === nextBusy) return;
      status.value = { message, busy: nextBusy };
    },

    openNotePicker(stepIdx, midi) {
      notePicker.value = {
        stepIdx,
        octave: clamp(1, 5, Math.floor(midi / 12) - 1),
      };
    },

    closeNotePicker() {
      const cur = notePicker.peek();
      if (cur.stepIdx === -1) return;
      notePicker.value = { ...cur, stepIdx: -1 };
    },

    shiftPickerOctave(delta) {
      const cur = notePicker.peek();
      const nextOct = clamp(1, 5, cur.octave + delta);
      if (nextOct === cur.octave) return;
      notePicker.value = { ...cur, octave: nextOct };
    },

    setPhonemeAc(patch) {
      const cur = phonemeAc.peek();
      phonemeAc.value = {
        open: Boolean(patch.open),
        matches: patch.matches ?? cur.matches,
        index: patch.index ?? 0,
      };
    },

    closePhonemeAc() {
      const cur = phonemeAc.peek();
      if (!cur.open && cur.matches.length === 0 && cur.index === 0) return;
      phonemeAc.value = { open: false, matches: [], index: 0 };
    },
  };
}
