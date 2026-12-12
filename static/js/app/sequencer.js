/**
 * 05:PATTERN Touch-First XY Pad Sequencer, Floating Piano Note Picker,
 * Pattern Generators, and Renoise-Style 2-Octave Audition Keyboard.
 */

import { trackerNoteName } from './context.js';

const DEFAULT_SEQ_HINT = 'TAP: ON/OFF · DRAG ↕: VEL · DRAG ↔: FRAME · DBL-TAP: RESET';

const LOWER_OCT_KEYS = [
  { midi: 36, key: 'z' }, { midi: 37, key: 's' }, { midi: 38, key: 'x' },
  { midi: 39, key: 'd' }, { midi: 40, key: 'c' }, { midi: 41, key: 'v' },
  { midi: 42, key: 'g' }, { midi: 43, key: 'b' }, { midi: 44, key: 'h' },
  { midi: 45, key: 'n' }, { midi: 46, key: 'j' }, { midi: 47, key: 'm' },
  { midi: 48, key: ',' },
];

const UPPER_OCT_KEYS = [
  { midi: 48, key: 'q' }, { midi: 49, key: '2' }, { midi: 50, key: 'w' },
  { midi: 51, key: '3' }, { midi: 52, key: 'e' }, { midi: 53, key: 'r' },
  { midi: 54, key: '5' }, { midi: 55, key: 't' }, { midi: 56, key: '6' },
  { midi: 57, key: 'y' }, { midi: 58, key: '7' }, { midi: 59, key: 'u' },
  { midi: 60, key: 'i' }, { midi: 61, key: '9' }, { midi: 62, key: 'o' },
  { midi: 63, key: '0' }, { midi: 64, key: 'p' },
];

const DISPLAY_KEYS = [
  ...LOWER_OCT_KEYS.slice(0, 12), // C-2..B-2
  ...UPPER_OCT_KEYS.slice(0, 13), // C-3..C-4
];

export function initSequencer(ctx) {
  const { el, state, engine } = ctx;
  const stepEls = [];

  function frameIdxFromOffset(offsetNorm) {
    const maxFrame = Math.max(1, state.numFrames - 1);
    return Math.max(0, Math.min(maxFrame, Math.round(Math.max(0, offsetNorm) * maxFrame)));
  }

  function formatFrameTag(frameIdx) {
    const digits = state.numFrames >= 100 ? 3 : 2;
    return `F${String(frameIdx).padStart(digits, '0')}`;
  }

  function renderPad(item, stepIdx) {
    const step = engine.steps[stepIdx];
    const velPct = Math.round((step.velocity ?? 1.0) * 100);
    const startNorm = Math.max(0, Math.min(1, step.startOffset ?? 0));
    const frameIdx = frameIdxFromOffset(startNorm);
    const noteTxt = trackerNoteName(step.midi);

    item.col.classList.toggle('active', step.active);
    item.pad.classList.toggle('active', step.active);
    item.velFill.style.height = `${velPct}%`;
    item.velTxt.textContent = step.active ? `V${velPct}` : '--';
    item.midTxt.textContent = step.active ? noteTxt : '---';
    item.noteBtn.textContent = noteTxt;
    item.noteBtn.classList.toggle('muted', !step.active);

    item.offsTxt.textContent = formatFrameTag(frameIdx);
    item.offsTxt.classList.toggle('locked', frameIdx > 0);

    const maxFrame = Math.max(1, state.numFrames - 1);
    const frac = frameIdx / maxFrame;
    item.offsFill.style.left = '0%';
    item.offsFill.style.width = `${(frac * 100).toFixed(1)}%`;

    const xPct = 8 + frac * 84;
    const yPct = 88 - ((velPct - 10) / 90) * 76;
    item.xyPuck.style.left = `${xPct.toFixed(1)}%`;
    item.xyPuck.style.top = `${yPct.toFixed(1)}%`;
  }

  function setSeqStatus(text, isLive = false) {
    if (!el.seqStatus) return;
    el.seqStatus.textContent = text;
    el.seqStatus.classList.toggle('live', isLive);
  }

  // ---- Floating Touch Piano Note Picker ----
  let activePickerStep = -1; // -1 = closed, 'global' = topbar audition note, 0..31 = sequencer step
  let pickerOctave = 3; // C3 = MIDI 48

  function closeNotePicker() {
    activePickerStep = -1;
    el.npBackdrop.classList.add('hidden');
    el.npBackdrop.setAttribute('aria-hidden', 'true');
  }

  function renderNotePicker() {
    if (activePickerStep === -1) return;
    const isGlobal = activePickerStep === 'global';
    const curMidi = isGlobal ? state.lastMidi : engine.steps[activePickerStep].midi;
    if (isGlobal) {
      el.npTitle.textContent = `AUDITION NOTE · ${trackerNoteName(curMidi)}`;
    } else {
      const numStr = String(activePickerStep + 1).padStart(2, '0');
      el.npTitle.textContent = `TRIG ${numStr} · ${trackerNoteName(curMidi)}`;
    }
    el.npOctLabel.textContent = `OCT ${pickerOctave}`;

    const baseMidi = (pickerOctave + 1) * 12;
    el.npKeys.innerHTML = '';
    for (let sem = 0; sem < 12; sem++) {
      const midi = baseMidi + sem;
      const name = trackerNoteName(midi);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `np-key${name.includes('#') ? ' sharp' : ''}${curMidi === midi ? ' selected' : ''}`;
      btn.textContent = name;
      btn.addEventListener('click', () => {
        ctx.syncLastMidi(midi);
        if (isGlobal) {
          engine.trig({ midi });
        } else {
          const step = engine.steps[activePickerStep];
          step.midi = midi;
          step.active = true;
          renderPad(stepEls[activePickerStep], activePickerStep);
          engine.trig({ midi, startOffset: step.startOffset });
        }
        closeNotePicker();
      });
      el.npKeys.appendChild(btn);
    }
  }

  function openNotePicker(stepIdx) {
    activePickerStep = stepIdx;
    const midi = stepIdx === 'global' ? state.lastMidi : engine.steps[stepIdx].midi;
    pickerOctave = Math.max(1, Math.min(5, Math.floor(midi / 12) - 1));
    renderNotePicker();
    el.npBackdrop.classList.remove('hidden');
    el.npBackdrop.setAttribute('aria-hidden', 'false');
  }

  if (el.btnTopPitch) {
    el.btnTopPitch.addEventListener('click', () => openNotePicker('global'));
  }

  el.npOctDown.addEventListener('click', () => {
    pickerOctave = Math.max(1, pickerOctave - 1);
    renderNotePicker();
  });
  el.npOctUp.addEventListener('click', () => {
    pickerOctave = Math.min(5, pickerOctave + 1);
    renderNotePicker();
  });
  el.npClose.addEventListener('click', closeNotePicker);
  el.npBackdrop.addEventListener('click', (e) => {
    if (e.target === el.npBackdrop) closeNotePicker();
  });

  function buildSequencerGrid() {
    el.seqGrid.innerHTML = '';
    el.seqGrid.classList.remove('len-8', 'len-16', 'len-32');
    el.seqGrid.classList.add(`len-${engine.patternLength}`);
    stepEls.length = 0;

    for (let i = 0; i < engine.patternLength; i++) {
      const step = engine.steps[i];
      const hexRow = i.toString(16).toUpperCase().padStart(2, '0');

      const cell = document.createElement('div');
      cell.className = `pad-cell${i % 4 === 0 ? ' beat-start' : ''}`;

      const well = document.createElement('div');
      well.className = 'trig-well';

      const pad = document.createElement('div');
      pad.className = 'xy-pad';
      pad.setAttribute('role', 'button');
      pad.setAttribute('tabindex', '0');
      pad.setAttribute('aria-label', `Trig ${i + 1}: tap to toggle, drag up/down for velocity, left/right for offset`);

      const velFill = document.createElement('div');
      velFill.className = 'pad-vel-fill';

      const xyAxes = document.createElement('div');
      xyAxes.className = 'pad-xy-axes';
      const xyPuck = document.createElement('div');
      xyPuck.className = 'pad-xy-puck';

      const top = document.createElement('div');
      top.className = 'pad-top';
      const idxTxt = document.createElement('span');
      idxTxt.textContent = hexRow;
      const velTxt = document.createElement('span');
      velTxt.className = 'pad-vel-txt';
      top.append(idxTxt, velTxt);

      const midTxt = document.createElement('div');
      midTxt.className = 'pad-mid';

      const bottom = document.createElement('div');
      bottom.className = 'pad-bottom';
      const offsTxt = document.createElement('div');
      offsTxt.className = 'pad-offs-txt';
      const offsBar = document.createElement('div');
      offsBar.className = 'pad-offs-bar';
      const offsFill = document.createElement('div');
      offsFill.className = 'pad-offs-fill';
      offsBar.appendChild(offsFill);
      bottom.append(offsTxt, offsBar);

      pad.append(velFill, xyAxes, xyPuck, top, midTxt, bottom);
      well.appendChild(pad);

      const noteBtn = document.createElement('button');
      noteBtn.type = 'button';
      noteBtn.className = 'pad-note-btn';
      noteBtn.title = `Trig ${i + 1} Note: tap to pick, drag up/down to shift semitones`;

      const item = { col: cell, pad, velFill, xyPuck, velTxt, midTxt, offsTxt, offsFill, noteBtn };

      let noteDrag = null;
      noteBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        noteBtn.setPointerCapture(e.pointerId);
        noteDrag = { pointerId: e.pointerId, startY: e.clientY, initMidi: step.midi, moved: false };
      });
      noteBtn.addEventListener('pointermove', (e) => {
        if (!noteDrag || e.pointerId !== noteDrag.pointerId) return;
        const dy = e.clientY - noteDrag.startY;
        if (!noteDrag.moved && Math.abs(dy) > 10) {
          noteDrag.moved = true;
          noteBtn.classList.add('scrubbing');
        }
        if (!noteDrag.moved) return;
        const deltaSemis = Math.round(-(dy - Math.sign(dy) * 10) / 14);
        const nextMidi = Math.max(24, Math.min(72, noteDrag.initMidi + deltaSemis));
        if (nextMidi !== step.midi) {
          step.midi = nextMidi;
          if (!step.active) step.active = true;
          renderPad(item, i);
          setSeqStatus(`TRIG ${String(i + 1).padStart(2, '0')} · NOTE ${trackerNoteName(step.midi)}`, true);
        }
      });
      const endNoteDrag = (e) => {
        if (!noteDrag || e.pointerId !== noteDrag.pointerId) return;
        const wasDrag = noteDrag.moved;
        noteDrag = null;
        noteBtn.classList.remove('scrubbing');
        setSeqStatus(DEFAULT_SEQ_HINT, false);
        if (!wasDrag) {
          openNotePicker(i);
        }
      };
      noteBtn.addEventListener('pointerup', endNoteDrag);
      noteBtn.addEventListener('pointercancel', endNoteDrag);

      let dragState = null;
      let lastTapAt = 0;

      pad.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        pad.setPointerCapture(e.pointerId);
        dragState = {
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          initVel: step.velocity ?? 1.0,
          initOffs: step.startOffset ?? 0.0,
          moved: false,
        };
        pad.classList.add('dragging');
      });

      pad.addEventListener('pointermove', (e) => {
        if (!dragState || e.pointerId !== dragState.pointerId) return;
        const dx = e.clientX - dragState.startX;
        const dy = e.clientY - dragState.startY;
        const THRESH = 14;

        if (!dragState.xEngaged && Math.abs(dx) > THRESH) {
          dragState.xEngaged = true;
          dragState.moved = true;
          if (!step.active) step.active = true;
        }
        if (!dragState.yEngaged && Math.abs(dy) > THRESH) {
          dragState.yEngaged = true;
          dragState.moved = true;
          if (!step.active) step.active = true;
        }
        if (!dragState.moved) return;

        if (dragState.yEngaged) {
          const effDy = dy - Math.sign(dy) * THRESH;
          const nextVel = Math.max(0.1, Math.min(1.0, dragState.initVel - effDy / 95));
          step.velocity = Math.round(nextVel * 100) / 100;
        }
        if (dragState.xEngaged) {
          const effDx = dx - Math.sign(dx) * THRESH;
          const maxFrame = Math.max(1, state.numFrames - 1);
          const nextNorm = Math.max(0, Math.min(1, dragState.initOffs + effDx / 110));
          const snappedFrame = Math.round(nextNorm * maxFrame);
          step.startOffset = snappedFrame / maxFrame;
        }

        renderPad(item, i);
        const fTag = formatFrameTag(frameIdxFromOffset(step.startOffset));
        setSeqStatus(
          `PAD ${hexRow} · ${trackerNoteName(step.midi)} · VEL ${Math.round(step.velocity * 100)}% · ${fTag}`,
          true
        );
      });

      const finishDrag = (e) => {
        if (!dragState || e.pointerId !== dragState.pointerId) return;
        const wasDrag = dragState.moved;
        dragState = null;
        pad.classList.remove('dragging');
        setSeqStatus(DEFAULT_SEQ_HINT, false);

        if (!wasDrag) {
          const now = performance.now();
          if (now - lastTapAt < 280) {
            step.startOffset = 0;
            step.velocity = 1.0;
            step.active = true;
            lastTapAt = 0;
          } else {
            step.active = !step.active;
            lastTapAt = now;
          }
          renderPad(item, i);
        }
      };

      pad.addEventListener('pointerup', finishDrag);
      pad.addEventListener('pointercancel', finishDrag);

      pad.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          step.active = !step.active;
          renderPad(item, i);
        }
      });

      renderPad(item, i);
      cell.append(well, noteBtn);
      el.seqGrid.appendChild(cell);
      stepEls.push(item);
    }
  }

  buildSequencerGrid();

  el.btnPlay.addEventListener('click', async () => {
    if (engine.playing) {
      engine.stopSequencer();
      el.btnPlay.textContent = '▶ PLAY';
      el.btnPlay.classList.remove('playing');
    } else {
      await engine.startSequencer();
      el.btnPlay.textContent = '■ STOP';
      el.btnPlay.classList.add('playing');
    }
  });

  el.bpm.addEventListener('change', () => {
    engine.setBpm(parseFloat(el.bpm.value) || 118);
  });

  const lenBtns = Array.from(document.querySelectorAll('.len-btn'));
  lenBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      engine.patternLength = parseInt(btn.dataset.len, 10);
      lenBtns.forEach((b) => b.classList.toggle('active', b === btn));
      buildSequencerGrid();
    });
  });

  el.btnClear.addEventListener('click', () => {
    engine.steps.forEach((s, idx) => {
      s.active = false;
      s.startOffset = 0;
      s.velocity = 1.0;
      if (stepEls[idx]) renderPad(stepEls[idx], idx);
    });
  });

  el.btnRand.addEventListener('click', () => {
    const minorScale = [43, 46, 48, 50, 51, 53, 55, 58, 60];
    for (let i = 0; i < engine.patternLength; i++) {
      const s = engine.steps[i];
      const isDownbeat = i % 4 === 0;
      s.active = isDownbeat ? Math.random() < 0.75 : Math.random() < 0.28;
      s.midi = minorScale[Math.floor(Math.random() * minorScale.length)];
      s.velocity = Math.round((0.55 + Math.random() * 0.45) * 100) / 100;
      const maxFrame = Math.max(1, state.numFrames - 1);
      const randFrame = Math.random() < 0.45 ? Math.floor(Math.random() * maxFrame * 0.75) : 0;
      s.startOffset = randFrame / maxFrame;
      if (stepEls[i]) renderPad(stepEls[i], i);
    }
  });

  el.btnGroove.addEventListener('click', () => {
    const pattern = [
      { a: true,  m: 48, o: 0.00, v: 1.00 },
      { a: false, m: 48, o: 0.00, v: 0.80 },
      { a: false, m: 48, o: 0.00, v: 0.80 },
      { a: false, m: 48, o: 0.00, v: 0.80 },
      { a: false, m: 48, o: 0.00, v: 0.80 },
      { a: false, m: 48, o: 0.00, v: 0.80 },
      { a: true,  m: 43, o: 0.45, v: 0.72 },
      { a: false, m: 48, o: 0.00, v: 0.80 },
      { a: true,  m: 51, o: 0.00, v: 0.96 },
      { a: false, m: 51, o: 0.00, v: 0.80 },
      { a: false, m: 51, o: 0.00, v: 0.80 },
      { a: false, m: 51, o: 0.00, v: 0.80 },
      { a: true,  m: 46, o: 0.25, v: 0.65 },
      { a: false, m: 46, o: 0.00, v: 0.80 },
      { a: true,  m: 50, o: 0.60, v: 0.82 },
      { a: false, m: 48, o: 0.00, v: 0.80 },
    ];
    for (let idx = 0; idx < engine.steps.length; idx++) {
      const p = pattern[idx % pattern.length];
      const s = engine.steps[idx];
      s.active = p.a;
      s.midi = p.m;
      s.startOffset = p.o;
      s.velocity = p.v;
      if (stepEls[idx]) renderPad(stepEls[idx], idx);
    }
  });

  // ---- Renoise-Style 2-Octave Audition Keyboard ----
  const keyMap = new Map();
  const midiBtnMap = new Map();

  DISPLAY_KEYS.forEach(({ midi, key }) => {
    const name = trackerNoteName(midi);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `kbd-key${name.includes('#') ? ' sharp' : ''}`;
    btn.textContent = name;
    btn.title = `${name} — Key "${key.toUpperCase()}"`;
    btn.addEventListener('pointerdown', () => {
      ctx.syncLastMidi(midi);
      btn.classList.add('down');
      engine.trig({ midi, held: false });
    });
    const clearDown = () => btn.classList.remove('down');
    btn.addEventListener('pointerup', clearDown);
    btn.addEventListener('pointerleave', clearDown);
    el.miniKbd.appendChild(btn);
    midiBtnMap.set(midi, btn);
  });

  [...LOWER_OCT_KEYS, ...UPPER_OCT_KEYS].forEach(({ midi, key }) => {
    keyMap.set(key, { midi, btn: midiBtnMap.get(midi) || null });
  });

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (e.code === 'Space') {
      e.preventDefault();
      engine.trig({ midi: state.lastMidi });
      return;
    }
    const hit = keyMap.get(e.key.toLowerCase());
    if (hit) {
      ctx.syncLastMidi(hit.midi);
      hit.btn?.classList.add('down');
      engine.trig({ midi: hit.midi });
    }
  });

  window.addEventListener('keyup', (e) => {
    const hit = keyMap.get(e.key.toLowerCase());
    if (hit) hit.btn?.classList.remove('down');
  });

  // Step highlight hook
  engine.onStep = (stepIdx) => {
    stepEls.forEach((item, i) => {
      item.col.classList.toggle('playing', i === stepIdx);
    });
  };

  ctx.actions.rerenderSequencerPads = () => {
    stepEls.forEach((item, idx) => renderPad(item, idx));
  };
}
