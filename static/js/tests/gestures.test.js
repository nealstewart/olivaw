/**
 * Interactive DOM gesture unit tests across signal-driven `lit-html` views:
 *  - `views/pattern-view.js` (XY pad tap, <280ms double-tap reset, 14px deadzone 2D drag,
 *    note-button tap vs vertical pitch-scrub, and `#mini-kbd` pointer press/release)
 *  - `views/voice-lab-view.js` (2D semantic plane drag, Shift-key dominant-axis lock,
 *    wheel OOD range zoom, double-click Custom Voice creation, and Alien Mutate pad gestures)
 *  - `views/wavetable-view.js` (`#canvas-wt` normalized pointer scrubbing)
 *  - `views/speech-view.js` (`#phoneme-input` ARPAbet autocomplete ArrowDown/Enter/Escape flow)
 */

import {
  assert,
  assertEqual,
  assertApprox,
  describe,
  it,
} from './test-harness.js';
import { createStudioStores } from '../core/stores.js';
import { createStudioController } from '../app/effects.js';
import { mountStudioDom } from '../views/render.js';

async function withMountedApp(fn) {
  const host = document.createElement('div');
  host.className = 'gesture-test-host';
  host.style.cssText = 'position:fixed;left:0;top:0;width:1200px;height:800px;visibility:hidden;pointer-events:none;';

  const style = document.createElement('style');
  style.textContent = '.gesture-test-host canvas { width: 320px; height: 240px; display: block; }';
  const root = document.createElement('div');
  host.append(style, root);
  document.body.appendChild(host);

  const stores = createStudioStores();
  const silentAudio = {
    ensureStarted: async () => ({}),
    trig: () => {},
    release: () => {},
    scrub: () => {},
    startSequencer: async () => {},
    stopSequencer: () => {},
  };
  const silentNeural = {
    probeServer: () => {},
    refreshAutoModelBadge: async () => {},
    runNeuralGenerate: async () => {},
    playRawTts: async () => {},
  };
  const studio = createStudioController({ stores, audio: silentAudio, wtSync: null }, { neural: silentNeural });
  const dispose = mountStudioDom(root, studio);

  try {
    await fn({ root, stores, studio });
  } finally {
    dispose();
    host.remove();
  }
}

function firePointer(target, type, init = {}) {
  const ev = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    button: 0,
    clientX: 0,
    clientY: 0,
    ...init,
  });
  target.dispatchEvent(ev);
  return ev;
}

describe('views/pattern-view — XY pad tap, double-tap, 2D drag, note-scrub, and mini-kbd gestures', () => {
  it('toggles step active on tap, resets velocity/offset on double-tap (<280ms), and toggles via keyboard Enter', async () => {
    await withMountedApp(({ root, stores }) => {
      stores.ui.setTab('seq');
      const pad1 = root.querySelector('.xy-pad[data-step="1"]');
      assert(Boolean(pad1), 'expected step 1 xy-pad');
      assertEqual(stores.seq.steps.value[1].active, false);

      firePointer(pad1, 'pointerdown', { clientX: 120, clientY: 120 });
      firePointer(pad1, 'pointerup', { clientX: 120, clientY: 120 });
      assertEqual(stores.seq.steps.value[1].active, true);

      stores.seq.patchStep(1, { velocity: 0.42, startOffset: 0.65 });
      firePointer(pad1, 'pointerdown', { clientX: 120, clientY: 120 });
      firePointer(pad1, 'pointerup', { clientX: 120, clientY: 120 });
      assertEqual(stores.seq.steps.value[1].active, true);
      assertEqual(stores.seq.steps.value[1].velocity, 1.0);
      assertEqual(stores.seq.steps.value[1].startOffset, 0);

      pad1.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      assertEqual(stores.seq.steps.value[1].active, false);
    });
  });

  it('drags .xy-pad past 14px deadzone to scrub velocity (Y) and frame startOffset (X) with live status readout', async () => {
    await withMountedApp(({ root, stores }) => {
      stores.ui.setTab('seq');
      const grid = root.querySelector('#seq-grid');
      const pad2 = root.querySelector('.xy-pad[data-step="2"]');

      firePointer(pad2, 'pointerdown', { clientX: 100, clientY: 200 });
      assertEqual(stores.seq.draggingPadIdx.value, 2);
      assert(pad2.matches('.dragging'));

      firePointer(grid, 'pointermove', { clientX: 108, clientY: 194 });
      assertEqual(stores.seq.steps.value[2].startOffset, 0);
      assertEqual(stores.seq.steps.value[2].velocity, 1.0);

      firePointer(grid, 'pointermove', { clientX: 169, clientY: 262 });
      const step2 = stores.seq.steps.value[2];
      assertEqual(step2.active, true);
      assert(step2.startOffset > 0.4);
      assert(step2.velocity < 0.6);
      assertEqual(stores.seq.statusLive.value, true);
      assert(root.querySelector('#seq-status').textContent.trim().startsWith('PAD 02 ·'));

      firePointer(grid, 'pointerup', { clientX: 169, clientY: 262 });
      assertEqual(stores.seq.draggingPadIdx.value, -1);
      assertEqual(stores.seq.statusLive.value, false);
      assertEqual(stores.seq.steps.value[2].active, true);
    });
  });

  it('opens note picker on .pad-note-btn tap vs scrubs semitones on vertical drag without opening picker', async () => {
    await withMountedApp(({ root, stores }) => {
      stores.ui.setTab('seq');
      const grid = root.querySelector('#seq-grid');
      const noteBtn0 = root.querySelector('.pad-note-btn[data-step="0"]');
      const initMidi = stores.seq.steps.value[0].midi;

      firePointer(noteBtn0, 'pointerdown', { clientX: 60, clientY: 200 });
      firePointer(grid, 'pointerup', { clientX: 60, clientY: 200 });
      assertEqual(stores.ui.notePicker.value.stepIdx, 0);
      assert(!root.querySelector('#note-picker-backdrop').matches('.hidden'));
      stores.ui.closeNotePicker();
      assertEqual(stores.ui.notePicker.value.stepIdx, -1);

      firePointer(noteBtn0, 'pointerdown', { clientX: 60, clientY: 200 });
      firePointer(grid, 'pointermove', { clientX: 60, clientY: 162 });
      assertEqual(stores.seq.scrubbingNoteIdx.value, 0);
      assertEqual(stores.seq.steps.value[0].midi, initMidi + 2);

      firePointer(grid, 'pointerup', { clientX: 60, clientY: 162 });
      assertEqual(stores.seq.scrubbingNoteIdx.value, -1);
      assertEqual(stores.ui.notePicker.value.stepIdx, -1);
      assertEqual(stores.seq.steps.value[0].midi, initMidi + 2);
    });
  });

  it('presses and releases #mini-kbd keys via pointerdown and pointerup', async () => {
    await withMountedApp(({ root, stores }) => {
      stores.ui.setTab('seq');
      const kbd = root.querySelector('#mini-kbd');
      const key60 = root.querySelector('.kbd-key[data-midi="60"]');
      assert(Boolean(key60));

      firePointer(key60, 'pointerdown', { clientX: 150, clientY: 20 });
      assertEqual(stores.synth.heldMidi.value, 60);
      assertEqual(stores.synth.lastMidi.value, 60);
      assert(key60.matches('.down'));

      firePointer(kbd, 'pointerup', { clientX: 150, clientY: 20 });
      assertEqual(stores.synth.heldMidi.value, null);
      assert(!key60.matches('.down'));
    });
  });
});

describe('views/voice-lab-view — 2D semantic planes, Shift-axis lock, wheel zoom, dblclick pin, and Alien Mutate pad', () => {
  it('drags #canvas-xy-identity in 2D, locks dominant axis on Shift-drag, zooms range on wheel, and saves V1 on dblclick', async () => {
    await withMountedApp(({ root, stores }) => {
      stores.ui.setTab('embed');
      const canvas = root.querySelector('#canvas-xy-identity');
      const rect = canvas.getBoundingClientRect();
      assert(rect.width >= 200 && rect.height >= 150);

      const initPos5d = [...stores.voiceLab.pos5d.value];

      firePointer(canvas, 'pointerdown', { clientX: rect.left + 20, clientY: rect.top + 24 });
      const [startX, startY] = stores.voiceLab.pos5d.value;
      assert(startX < -1.8 && startY > 1.8);

      firePointer(canvas, 'pointermove', { clientX: rect.left + 290, clientY: rect.top + 210 });
      const [freeX, freeY, b2, e3, r4] = stores.voiceLab.pos5d.value;
      assert(freeX > 1.8 && freeY < -1.6);
      assertEqual(b2, initPos5d[2]);
      assertEqual(e3, initPos5d[3]);
      assertEqual(r4, initPos5d[4]);
      firePointer(canvas, 'pointerup', { clientX: rect.left + 290, clientY: rect.top + 210 });

      firePointer(canvas, 'pointerdown', { clientX: rect.left + 22, clientY: rect.top + 26 });
      const [, lockedY0] = stores.voiceLab.pos5d.value;
      firePointer(canvas, 'pointermove', {
        clientX: rect.left + 275,
        clientY: rect.top + 31,
        shiftKey: true,
      });
      const [shiftX, shiftY] = stores.voiceLab.pos5d.value;
      assert(shiftX > 1.6);
      assertApprox(shiftY, lockedY0, 1e-6);
      firePointer(canvas, 'pointerup', { clientX: rect.left + 275, clientY: rect.top + 31 });

      firePointer(canvas, 'pointerdown', { clientX: rect.left + 24, clientY: rect.top + 26 });
      const [lockedX0] = stores.voiceLab.pos5d.value;
      firePointer(canvas, 'pointermove', {
        clientX: rect.left + 28,
        clientY: rect.top + 212,
        shiftKey: true,
      });
      const [shiftX2, shiftY2] = stores.voiceLab.pos5d.value;
      assertApprox(shiftX2, lockedX0, 1e-6);
      assert(shiftY2 < -1.6);
      firePointer(canvas, 'pointerup', { clientX: rect.left + 28, clientY: rect.top + 212 });

      const range0 = stores.voiceLab.maxRange.value;
      canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 120 }));
      assertApprox(stores.voiceLab.maxRange.value, range0 + 0.22, 1e-6);

      canvas.dispatchEvent(new MouseEvent('dblclick', {
        bubbles: true,
        cancelable: true,
        clientX: rect.left + 20,
        clientY: rect.top + 24,
      }));
      assertEqual(stores.voiceLab.customVoices.value.length, 1);
      assertEqual(stores.voiceLab.activeCustomVoiceId.value, 'v-1');
    });
  });

  it('drags #canvas-xy-mutate with Shift-axis lock and resets vector to (0, 0) on dblclick', async () => {
    await withMountedApp(({ root, stores }) => {
      stores.ui.setTab('embed');
      const canvas = root.querySelector('#canvas-xy-mutate');
      const rect = canvas.getBoundingClientRect();

      firePointer(canvas, 'pointerdown', { clientX: rect.left + 36, clientY: rect.top + 40 });
      const y0 = stores.voiceLab.mutateVec.value.y;
      assert(stores.voiceLab.mutateVec.value.x < -0.5 && y0 > 0.5);

      firePointer(canvas, 'pointermove', {
        clientX: rect.left + 280,
        clientY: rect.top + 44,
        shiftKey: true,
      });
      assert(stores.voiceLab.mutateVec.value.x > 0.8);
      assertApprox(stores.voiceLab.mutateVec.value.y, y0, 1e-6);
      firePointer(canvas, 'pointerup', { clientX: rect.left + 280, clientY: rect.top + 44 });

      canvas.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
      assertEqual(stores.voiceLab.mutateVec.value.x, 0);
      assertEqual(stores.voiceLab.mutateVec.value.y, 0);
      assertEqual(stores.voiceLab.mutateVec.value.mag, 0);
    });
  });
});

describe('views/wavetable-view & speech-view — wavetable pointer scrub and ARPAbet autocomplete keyboard flow', () => {
  it('scrubs #canvas-wt normalized playhead position across pointerdown -> pointermove -> pointerup', async () => {
    await withMountedApp(({ root, stores }) => {
      stores.ui.setTab('wt');
      const canvas = root.querySelector('#canvas-wt');
      const rect = canvas.getBoundingClientRect();

      assertEqual(stores.wt.scrubbingPos.value, null);
      firePointer(canvas, 'pointerdown', { clientX: rect.left + rect.width * 0.25, clientY: rect.top + 40 });
      assertApprox(stores.wt.scrubbingPos.value, 0.25, 1e-3);

      firePointer(canvas, 'pointermove', { clientX: rect.left + rect.width * 0.75, clientY: rect.top + 40 });
      assertApprox(stores.wt.scrubbingPos.value, 0.75, 1e-3);

      firePointer(canvas, 'pointerup', { clientX: rect.left + rect.width * 0.75, clientY: rect.top + 40 });
      assertEqual(stores.wt.scrubbingPos.value, null);
    });
  });

  it('opens #phoneme-ac-list on input, navigates with ArrowDown, inserts ARPAbet symbol on Enter, and closes on Escape', async () => {
    await withMountedApp(({ root, stores }) => {
      const input = root.querySelector('#phoneme-input');
      const list = root.querySelector('#phoneme-ac-list');
      assert(Boolean(input) && Boolean(list));

      input.focus();
      input.value = 'A';
      input.setSelectionRange(1, 1);
      input.dispatchEvent(new Event('input', { bubbles: true }));

      const ac0 = stores.ui.phonemeAc.value;
      assertEqual(ac0.open, true);
      assert(ac0.matches.length >= 2);
      assertEqual(ac0.index, 0);
      assert(!list.matches('.hidden'));

      const secondSym = ac0.matches[1].sym;

      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      assertEqual(stores.ui.phonemeAc.value.index, 1);

      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      assertEqual(input.value, `${secondSym} `);
      assertEqual(stores.speech.phonemeText.value, `${secondSym} `);

      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      assertEqual(stores.ui.phonemeAc.value.open, false);
      assert(list.matches('.hidden'));
    });
  });
});
