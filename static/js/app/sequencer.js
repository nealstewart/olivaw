/**
 * Global computer-keyboard musical typing & Spacebar audition hook (`window.onkeydown` / `onkeyup`).
 */

import { LOWER_OCT_KEYS, UPPER_OCT_KEYS } from '../views/pattern-view.js';

const KEY_TO_MIDI = new Map(
  [...LOWER_OCT_KEYS, ...UPPER_OCT_KEYS].map(({ midi, key }) => [key, midi])
);

export function initGlobalKeys(studio) {
  window.onkeydown = (e) => {
    if (e.repeat) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (e.code === 'Space') {
      e.preventDefault();
      studio.trig();
      return;
    }
    const midi = KEY_TO_MIDI.get(e.key.toLowerCase());
    if (midi !== undefined) {
      studio.pressNote(midi);
    }
  };

  window.onkeyup = (e) => {
    if (KEY_TO_MIDI.has(e.key.toLowerCase())) {
      studio.releaseNote();
    }
  };
}
