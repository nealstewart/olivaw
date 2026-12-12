/**
 * Declarative `lit-html` view for Tab 05:PATTERN (Touch-First XY Trig Sequencer & 2-Octave Keyboard).
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { DEFAULT_SEQ_HINT } from '../core/state.js';
import { trackerNoteName } from '../core/selectors.js';
import { sequencerGridView, miniKbdView, stepDisplayMetrics } from './templates.js';

export const LOWER_OCT_KEYS = [
  { midi: 36, key: 'z' }, { midi: 37, key: 's' }, { midi: 38, key: 'x' },
  { midi: 39, key: 'd' }, { midi: 40, key: 'c' }, { midi: 41, key: 'v' },
  { midi: 42, key: 'g' }, { midi: 43, key: 'b' }, { midi: 44, key: 'h' },
  { midi: 45, key: 'n' }, { midi: 46, key: 'j' }, { midi: 47, key: 'm' },
  { midi: 48, key: ',' },
];

export const UPPER_OCT_KEYS = [
  { midi: 48, key: 'q' }, { midi: 49, key: '2' }, { midi: 50, key: 'w' },
  { midi: 51, key: '3' }, { midi: 52, key: 'e' }, { midi: 53, key: 'r' },
  { midi: 54, key: '5' }, { midi: 55, key: 't' }, { midi: 56, key: '6' },
  { midi: 57, key: 'y' }, { midi: 58, key: '7' }, { midi: 59, key: 'u' },
  { midi: 60, key: 'i' }, { midi: 61, key: '9' }, { midi: 62, key: 'o' },
  { midi: 63, key: '0' }, { midi: 64, key: 'p' },
];

export const DISPLAY_KEYS = [
  ...LOWER_OCT_KEYS.slice(0, 12), // C-2..B-2
  ...UPPER_OCT_KEYS.slice(0, 13), // C-3..C-4
];

const PATTERN_LENGTHS = [8, 16, 32];
const seqGestureMap = new WeakMap();

const getGestureBag = (gridEl) => {
  let bag = seqGestureMap.get(gridEl);
  if (!bag) {
    bag = { noteDrag: null, padDrag: null, lastTapByStep: new Map() };
    seqGestureMap.set(gridEl, bag);
  }
  return bag;
};

export const patternView = (studio) => {
  const { ui, wt, synth, seq } = studio;

  const onGridPointerDown = (e) => {
    const bag = getGestureBag(e.currentTarget);
    const steps = seq.steps.peek();
    const noteBtn = e.target.closest('.pad-note-btn');
    if (noteBtn) {
      e.preventDefault();
      const idx = parseInt(noteBtn.dataset.step, 10);
      const step = steps[idx];
      try { noteBtn.setPointerCapture(e.pointerId); } catch {}
      bag.noteDrag = { pointerId: e.pointerId, idx, startY: e.clientY, initMidi: step.midi, moved: false };
      return;
    }

    const pad = e.target.closest('.xy-pad');
    if (pad) {
      e.preventDefault();
      const idx = parseInt(pad.dataset.step, 10);
      const step = steps[idx];
      try { pad.setPointerCapture(e.pointerId); } catch {}
      bag.padDrag = {
        pointerId: e.pointerId,
        idx,
        startX: e.clientX,
        startY: e.clientY,
        initVel: step.velocity ?? 1.0,
        initOffs: step.startOffset ?? 0.0,
        xEngaged: false,
        yEngaged: false,
        moved: false,
      };
      seq.setDragState({ draggingPadIdx: idx });
    }
  };

  const onGridPointerMove = (e) => {
    const bag = getGestureBag(e.currentTarget);
    const { noteDrag, padDrag } = bag;

    if (noteDrag && e.pointerId === noteDrag.pointerId) {
      const dy = e.clientY - noteDrag.startY;
      if (!noteDrag.moved && Math.abs(dy) > 10) {
        noteDrag.moved = true;
        seq.setDragState({ scrubbingNoteIdx: noteDrag.idx });
      }
      if (!noteDrag.moved) return;
      const deltaSemis = Math.round(-(dy - Math.sign(dy) * 10) / 14);
      const nextMidi = Math.max(24, Math.min(72, noteDrag.initMidi + deltaSemis));
      const curMidi = seq.steps.peek()[noteDrag.idx].midi;
      if (nextMidi !== curMidi) {
        seq.patchStep(noteDrag.idx, { midi: nextMidi, active: true });
        seq.setStatus(`TRIG ${String(noteDrag.idx + 1).padStart(2, '0')} · NOTE ${trackerNoteName(nextMidi)}`, true);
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

      const numFrames = wt.numFrames.peek();
      const patch = { active: true };
      if (padDrag.yEngaged) {
        const effDy = dy - Math.sign(dy) * THRESH;
        patch.velocity = Math.round(Math.max(0.1, Math.min(1.0, padDrag.initVel - effDy / 95)) * 100) / 100;
      }
      if (padDrag.xEngaged) {
        const effDx = dx - Math.sign(dx) * THRESH;
        const maxFrame = Math.max(1, numFrames - 1);
        const nextNorm = Math.max(0, Math.min(1, padDrag.initOffs + effDx / 110));
        patch.startOffset = Math.round(nextNorm * maxFrame) / maxFrame;
      }

      const updated = { ...seq.steps.peek()[padDrag.idx], ...patch };
      seq.patchStep(padDrag.idx, patch);
      const hexRow = padDrag.idx.toString(16).toUpperCase().padStart(2, '0');
      const { frameTag } = stepDisplayMetrics(updated, numFrames);
      seq.setStatus(
        `PAD ${hexRow} · ${trackerNoteName(updated.midi)} · VEL ${Math.round(updated.velocity * 100)}% · ${frameTag}`,
        true
      );
    }
  };

  const onGridPointerEnd = (e) => {
    const bag = getGestureBag(e.currentTarget);
    if (bag.noteDrag && e.pointerId === bag.noteDrag.pointerId) {
      const { moved, idx } = bag.noteDrag;
      bag.noteDrag = null;
      seq.setDragState({ scrubbingNoteIdx: -1 });
      seq.setStatus(DEFAULT_SEQ_HINT, false);
      if (!moved) ui.openNotePicker(idx, seq.steps.peek()[idx].midi);
      return;
    }

    if (bag.padDrag && e.pointerId === bag.padDrag.pointerId) {
      const { moved, idx } = bag.padDrag;
      bag.padDrag = null;
      seq.setDragState({ draggingPadIdx: -1 });
      seq.setStatus(DEFAULT_SEQ_HINT, false);
      if (!moved) {
        const now = performance.now();
        const prevTap = bag.lastTapByStep.get(idx) || 0;
        if (now - prevTap < 280) {
          seq.resetStep(idx);
          bag.lastTapByStep.set(idx, 0);
        } else {
          seq.toggleStep(idx);
          bag.lastTapByStep.set(idx, now);
        }
      }
    }
  };

  const onGridKeydown = (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const pad = e.target.closest('.xy-pad');
    if (!pad) return;
    e.preventDefault();
    seq.toggleStep(parseInt(pad.dataset.step, 10));
  };

  const patternLen = seq.patternLength.value;

  return html`
    <section class="panel tab-pane page-seq${ui.activeTab.value === 'seq' ? ' active' : ''}" data-pane="seq">
      <div class="seq-toolbar">
        <div class="seq-transport">
          <div class="len-group" role="group" aria-label="Pattern Length">
            ${PATTERN_LENGTHS.map((len) => html`
              <button
                class="btn btn-xs len-btn${patternLen === len ? ' active' : ''}"
                type="button"
                data-len=${String(len)}
                @click=${() => seq.setLength(len)}
              >${len}</button>
            `)}
          </div>
          <button id="btn-seq-groove" class="btn btn-xs btn-ghost" type="button" @click=${() => seq.applyGroove()}>GROOVE</button>
          <button id="btn-seq-rand" class="btn btn-xs btn-ghost" type="button" @click=${() => studio.randomizeSeq()}>RAND</button>
          <button id="btn-seq-clear" class="btn btn-xs btn-ghost" type="button" @click=${() => seq.clear()}>CLR</button>
        </div>
        <div id="seq-status" class="seq-hint${seq.statusLive.value ? ' live' : ''}">
          ${seq.statusText.value}
        </div>
      </div>

      <div
        id="seq-grid"
        class="seq-grid"
        @pointerdown=${onGridPointerDown}
        @pointermove=${onGridPointerMove}
        @pointerup=${onGridPointerEnd}
        @pointercancel=${onGridPointerEnd}
        @keydown=${onGridKeydown}
      >${sequencerGridView(seq, wt.numFrames.value)}</div>

      <div class="kbd-row">
        <span class="row-tag">KEYS (Z–M: C-2 · Q–P: C-3–E-4)</span>
        <div
          id="mini-kbd"
          class="mini-kbd"
          @pointerdown=${(e) => {
            const btn = e.target.closest('.kbd-key');
            if (btn) studio.pressNote(parseInt(btn.dataset.midi, 10));
          }}
          @pointerup=${() => studio.releaseNote()}
          @pointerleave=${() => studio.releaseNote()}
        >${miniKbdView(DISPLAY_KEYS, synth.heldMidi.value)}</div>
      </div>
    </section>
  `;
};
