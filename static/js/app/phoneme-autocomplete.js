/**
 * Token-aware ARPAbet phoneme autocomplete event dispatcher.
 * Rendering of the dropdown happens declaratively in `views/render.js`.
 */

import { selectPhonemeMatches } from '../core/selectors.js';

function getTokenAtCursor(input) {
  const val = input.value;
  const pos = input.selectionStart ?? val.length;
  let start = pos;
  while (start > 0 && !/[\s,]/.test(val[start - 1])) start--;
  let end = pos;
  while (end < val.length && !/[\s,]/.test(val[end])) end++;
  return { start, end, token: val.slice(start, pos) };
}

export function initPhonemeAutocomplete({ el, store }) {

  function updateMatches(resetIndex = false) {
    const { token } = getTokenAtCursor(el.phoneme);
    const matches = selectPhonemeMatches(token);
    if (!matches.length) {
      store.dispatch({ type: 'CLOSE_PHONEME_AC' });
      return;
    }
    const prevIdx = store.getState().phonemeAc.index;
    const index = resetIndex ? 0 : Math.min(prevIdx, matches.length - 1);
    store.dispatch({ type: 'SET_PHONEME_AC', payload: { open: true, matches, index } });
  }

  function acceptAt(idx) {
    const chosen = store.getState().phonemeAc.matches[idx];
    if (!chosen) return;
    const { start, end } = getTokenAtCursor(el.phoneme);
    const val = el.phoneme.value;
    const before = val.slice(0, start);
    const after = val.slice(end).replace(/^\s+/, '');
    const inserted = chosen.sym + ' ';
    el.phoneme.value = before + inserted + after;
    const newPos = before.length + inserted.length;
    el.phoneme.setSelectionRange(newPos, newPos);

    store.dispatch({ type: 'SET_PHONEMES_TEXT', payload: el.phoneme.value });
    updateMatches(true);
    el.phoneme.focus();
  }

  el.phoneme.addEventListener('focus', () => updateMatches(true));
  el.phoneme.addEventListener('click', () => updateMatches(false));
  el.phoneme.addEventListener('input', () => {
    store.dispatch({ type: 'SET_PHONEMES_TEXT', payload: el.phoneme.value });
    updateMatches(true);
  });

  el.phoneme.addEventListener('keydown', (e) => {
    const ac = store.getState().phonemeAc;
    if (!ac.open || !ac.matches.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const index = (ac.index + 1) % ac.matches.length;
      store.dispatch({ type: 'SET_PHONEME_AC', payload: { open: true, index } });
      el.phonemeAcList.children[index]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const index = (ac.index - 1 + ac.matches.length) % ac.matches.length;
      store.dispatch({ type: 'SET_PHONEME_AC', payload: { open: true, index } });
      el.phonemeAcList.children[index]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      acceptAt(ac.index);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      store.dispatch({ type: 'CLOSE_PHONEME_AC' });
    }
  });

  el.phonemeAcList.addEventListener('mousedown', (e) => {
    e.preventDefault();
    const item = e.target.closest('[data-action="ACCEPT_PHONEME"]');
    if (!item) return;
    acceptAt(parseInt(item.dataset.idx, 10));
  });

  el.phoneme.addEventListener('blur', () => {
    setTimeout(() => store.dispatch({ type: 'CLOSE_PHONEME_AC' }), 120);
  });
}
