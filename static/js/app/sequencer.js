/**
 * 05:PATTERN Touch-First XY Pad Sequencer, Floating Piano Note Picker,
 * Pattern Generators, and 2-Octave Audition Keyboard.
 * Pure event delegation & store dispatches — zero `document.createElement` or direct step/DOM mutation.
 */

import { DEFAULT_SEQ_HINT } from '../core/state.js';
import { trackerNoteName } from '../core/selectors.js';
import { stepDisplayMetrics } from '../views/templates.js';
import { LOWER_OCT_KEYS, UPPER_OCT_KEYS } from '../views/pattern-view.js';

export function initSequencer(ctx) {
  const { el, store, audio } = ctx;

  const openNotePicker = (stepIdx) => {
    const s = store.getState();
    const midi = stepIdx === 'global' ? s.lastMidi : s.seq.steps[stepIdx].midi;
    store.dispatch({ type: 'OPEN_NOTE_PICKER', payload: { stepIdx, midi } });
  };

  // ---- Delegated Pointer Gestures on the Pure Sequencer Grid ----
  let noteDrag = null;
  let padDrag = null;
  const lastTapByStep = new Map();

  el.seqGrid.addEventListener('pointerdown', (e) => {
    const noteBtn = e.target.closest('.pad-note-btn');
    if (noteBtn) {
      e.preventDefault();
      const idx = parseInt(noteBtn.dataset.step, 10);
      const step = store.getState().seq.steps[idx];
      noteBtn.setPointerCapture(e.pointerId);
      noteDrag = { pointerId: e.pointerId, btn: noteBtn, idx, startY: e.clientY, initMidi: step.midi, moved: false };
      return;
    }

    const pad = e.target.closest('.xy-pad');
    if (pad) {
      e.preventDefault();
      const idx = parseInt(pad.dataset.step, 10);
      const step = store.getState().seq.steps[idx];
      pad.setPointerCapture(e.pointerId);
      padDrag = {
        pointerId: e.pointerId,
        pad,
        idx,
        startX: e.clientX,
        startY: e.clientY,
        initVel: step.velocity ?? 1.0,
        initOffs: step.startOffset ?? 0.0,
        xEngaged: false,
        yEngaged: false,
        moved: false,
      };
      pad.classList.add('dragging');
    }
  });

  el.seqGrid.addEventListener('pointermove', (e) => {
    if (noteDrag && e.pointerId === noteDrag.pointerId) {
      const dy = e.clientY - noteDrag.startY;
      if (!noteDrag.moved && Math.abs(dy) > 10) {
        noteDrag.moved = true;
        noteDrag.btn.classList.add('scrubbing');
      }
      if (!noteDrag.moved) return;
      const deltaSemis = Math.round(-(dy - Math.sign(dy) * 10) / 14);
      const nextMidi = Math.max(24, Math.min(72, noteDrag.initMidi + deltaSemis));
      const curMidi = store.getState().seq.steps[noteDrag.idx].midi;
      if (nextMidi !== curMidi) {
        store.dispatch({ type: 'SEQ_PATCH_STEP', payload: { idx: noteDrag.idx, patch: { midi: nextMidi, active: true } } });
        store.dispatch({
          type: 'SEQ_SET_STATUS',
          payload: { text: `TRIG ${String(noteDrag.idx + 1).padStart(2, '0')} · NOTE ${trackerNoteName(nextMidi)}`, isLive: true },
        });
      }
      return;
    }

    if (padDrag && e.pointerId === padDrag.pointerId) {
      const dx = e.clientX - padDrag.startX;
      const dy = e.clientY - padDrag.startY;
      const THRESH = 14;
      if (!padDrag.xEngaged && Math.abs(dx) > THRESH) { padDrag.xEngaged = true; padDrag.moved = true; }
      if (!padDrag.yEngaged && Math.abs(dy) > THRESH) { padDrag.yEngaged = true; padDrag.moved = true; }
      if (!padDrag.moved) return;

      const s = store.getState();
      const patch = { active: true };
      if (padDrag.yEngaged) {
        const effDy = dy - Math.sign(dy) * THRESH;
        patch.velocity = Math.round(Math.max(0.1, Math.min(1.0, padDrag.initVel - effDy / 95)) * 100) / 100;
      }
      if (padDrag.xEngaged) {
        const effDx = dx - Math.sign(dx) * THRESH;
        const maxFrame = Math.max(1, s.numFrames - 1);
        const nextNorm = Math.max(0, Math.min(1, padDrag.initOffs + effDx / 110));
        patch.startOffset = Math.round(nextNorm * maxFrame) / maxFrame;
      }

      const nextState = store.dispatch({ type: 'SEQ_PATCH_STEP', payload: { idx: padDrag.idx, patch } });
      const updated = nextState.seq.steps[padDrag.idx];
      const hexRow = padDrag.idx.toString(16).toUpperCase().padStart(2, '0');
      const { frameTag } = stepDisplayMetrics(updated, nextState.numFrames);
      store.dispatch({
        type: 'SEQ_SET_STATUS',
        payload: {
          text: `PAD ${hexRow} · ${trackerNoteName(updated.midi)} · VEL ${Math.round(updated.velocity * 100)}% · ${frameTag}`,
          isLive: true,
        },
      });
    }
  });

  const endPointer = (e) => {
    if (noteDrag && e.pointerId === noteDrag.pointerId) {
      const { moved, idx, btn } = noteDrag;
      noteDrag = null;
      btn.classList.remove('scrubbing');
      store.dispatch({ type: 'SEQ_SET_STATUS', payload: { text: DEFAULT_SEQ_HINT, isLive: false } });
      if (!moved) openNotePicker(idx);
      return;
    }

    if (padDrag && e.pointerId === padDrag.pointerId) {
      const { moved, idx, pad } = padDrag;
      padDrag = null;
      pad.classList.remove('dragging');
      store.dispatch({ type: 'SEQ_SET_STATUS', payload: { text: DEFAULT_SEQ_HINT, isLive: false } });
      if (!moved) {
        const now = performance.now();
        const prevTap = lastTapByStep.get(idx) || 0;
        if (now - prevTap < 280) {
          store.dispatch({ type: 'SEQ_RESET_STEP', payload: idx });
          lastTapByStep.set(idx, 0);
        } else {
          store.dispatch({ type: 'SEQ_TOGGLE_STEP', payload: idx });
          lastTapByStep.set(idx, now);
        }
      }
    }
  };
  el.seqGrid.addEventListener('pointerup', endPointer);
  el.seqGrid.addEventListener('pointercancel', endPointer);

  el.seqGrid.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const pad = e.target.closest('.xy-pad');
    if (!pad) return;
    e.preventDefault();
    store.dispatch({ type: 'SEQ_TOGGLE_STEP', payload: parseInt(pad.dataset.step, 10) });
  });

  // ---- Delegated Pointer Events on Mini-Keyboard (rendered declaratively by patternView) ----
  const midiBtnMap = new Map(
    Array.from(el.miniKbd.querySelectorAll('.kbd-key')).map((btn) => [parseInt(btn.dataset.midi, 10), btn])
  );
  const keyMap = new Map(
    [...LOWER_OCT_KEYS, ...UPPER_OCT_KEYS].map(({ midi, key }) => [key, { midi, btn: midiBtnMap.get(midi) || null }])
  );

  el.miniKbd.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest('.kbd-key');
    if (!btn) return;
    const midi = parseInt(btn.dataset.midi, 10);
    store.dispatch({ type: 'SET_LAST_MIDI', payload: midi });
    btn.classList.add('down');
    audio.trig({ midi, held: false });
  });
  const clearKbdDown = () => midiBtnMap.forEach((btn) => btn.classList.remove('down'));
  el.miniKbd.addEventListener('pointerup', clearKbdDown);
  el.miniKbd.addEventListener('pointerleave', clearKbdDown);

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (e.code === 'Space') {
      e.preventDefault();
      audio.trig({ midi: store.getState().lastMidi });
      return;
    }
    const hit = keyMap.get(e.key.toLowerCase());
    if (hit) {
      store.dispatch({ type: 'SET_LAST_MIDI', payload: hit.midi });
      hit.btn?.classList.add('down');
      audio.trig({ midi: hit.midi });
    }
  });

  window.addEventListener('keyup', (e) => {
    const hit = keyMap.get(e.key.toLowerCase());
    if (hit) hit.btn?.classList.remove('down');
  });
}
