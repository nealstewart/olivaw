/**
 * Token-aware ARPAbet phoneme autocomplete popover for the manual phoneme input.
 */

import { PHONEMES } from '../phonemes.js';

const ALL_PHONEME_ITEMS = Object.entries(PHONEMES).map(([sym, info]) => ({
  sym,
  cat: info.cat,
  ex: info.ex || '',
}));

function getTokenAtCursor(input) {
  const val = input.value;
  const pos = input.selectionStart ?? val.length;
  let start = pos;
  while (start > 0 && !/[\s,]/.test(val[start - 1])) start--;
  let end = pos;
  while (end < val.length && !/[\s,]/.test(val[end])) end++;
  return { start, end, token: val.slice(start, pos) };
}

export function initPhonemeAutocomplete(ctx) {
  const { el, state, actions } = ctx;
  let acMatches = [];
  let acIndex = 0;

  function closePhonemeAc() {
    el.phonemeAcList.classList.add('hidden');
    el.phoneme.setAttribute('aria-expanded', 'false');
    acMatches = [];
  }

  function renderPhonemeAc() {
    const { token } = getTokenAtCursor(el.phoneme);
    const q = token.trim().toUpperCase();

    acMatches = ALL_PHONEME_ITEMS.filter((item) => {
      if (!q) return true;
      return (
        item.sym.startsWith(q) ||
        item.sym.includes(q) ||
        item.ex.toUpperCase().includes(q) ||
        item.cat.toUpperCase().startsWith(q)
      );
    }).sort((a, b) => {
      if (!q) return 0;
      const aExact = a.sym === q ? 0 : a.sym.startsWith(q) ? 1 : 2;
      const bExact = b.sym === q ? 0 : b.sym.startsWith(q) ? 1 : 2;
      return aExact - bExact;
    });

    if (!acMatches.length) {
      closePhonemeAc();
      return;
    }

    acIndex = Math.min(acIndex, acMatches.length - 1);
    el.phonemeAcList.innerHTML = acMatches
      .map(
        (item, idx) => `
      <li class="phoneme-ac-item${idx === acIndex ? ' active' : ''}" role="option" aria-selected="${idx === acIndex}" data-idx="${idx}">
        <span class="phoneme-ac-left">
          <span class="phoneme-ac-sym">${item.sym}</span>
          <span class="phoneme-ac-ex">${item.ex}</span>
        </span>
        <span class="phoneme-ac-cat ${item.cat}">${item.cat}</span>
      </li>`
      )
      .join('');

    el.phonemeAcList.classList.remove('hidden');
    el.phoneme.setAttribute('aria-expanded', 'true');
  }

  function acceptPhonemeAc(idx) {
    const chosen = acMatches[idx];
    if (!chosen) return;
    const { start, end } = getTokenAtCursor(el.phoneme);
    const val = el.phoneme.value;
    const before = val.slice(0, start);
    const after = val.slice(end).replace(/^\s+/, '');
    const inserted = chosen.sym + ' ';
    el.phoneme.value = before + inserted + after;
    const newPos = before.length + inserted.length;
    el.phoneme.setSelectionRange(newPos, newPos);

    state.manualPhonemes = true;
    actions.scheduleRebuild();
    acIndex = 0;
    renderPhonemeAc();
    el.phoneme.focus();
  }

  el.phoneme.addEventListener('focus', () => {
    acIndex = 0;
    renderPhonemeAc();
  });

  el.phoneme.addEventListener('click', () => {
    renderPhonemeAc();
  });

  el.phoneme.addEventListener('input', () => {
    state.manualPhonemes = true;
    acIndex = 0;
    renderPhonemeAc();
    actions.scheduleRebuild();
  });

  el.phoneme.addEventListener('keydown', (e) => {
    if (el.phonemeAcList.classList.contains('hidden') || !acMatches.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      acIndex = (acIndex + 1) % acMatches.length;
      renderPhonemeAc();
      el.phonemeAcList.children[acIndex]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      acIndex = (acIndex - 1 + acMatches.length) % acMatches.length;
      renderPhonemeAc();
      el.phonemeAcList.children[acIndex]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      acceptPhonemeAc(acIndex);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closePhonemeAc();
    }
  });

  el.phonemeAcList.addEventListener('mousedown', (e) => {
    e.preventDefault(); // keep focus in input
    const item = e.target.closest('.phoneme-ac-item');
    if (!item) return;
    acceptPhonemeAc(parseInt(item.dataset.idx, 10));
  });

  el.phoneme.addEventListener('blur', () => {
    setTimeout(closePhonemeAc, 120);
  });

  el.resetPhonemes.addEventListener('click', () => {
    state.manualPhonemes = false;
    closePhonemeAc();
    actions.rebuildWavetable();
  });
}
