/**
 * Pure declarative `lit-html` sub-views reading signals from domain stores.
 */

import { html, nothing } from '../../vendor/lit-html/lit-html.js';
import { repeat } from '../../vendor/lit-html/directives/repeat.js';
import { ALGORITHMS } from '../speech-dsp.js';
import {
  NEURAL_VOICES,
  WORLD_NEURAL_VOICES,
  DIALECT_OPTIONS,
  MODEL_OPTIONS,
  LOCAL_MODEL_OPTIONS,
} from '../neural-wt.js';
import { trackerNoteName } from '../core/selectors.js';

const optionList = (list, selectedVal = undefined, valuePrefix = '') =>
  repeat(
    list,
    (item) => valuePrefix + item.id,
    (item) => {
      const val = valuePrefix + item.id;
      return html`<option value=${val} .selected=${val === selectedVal}>${item.label || item.name}</option>`;
    }
  );

export const algoOptionsView = (selected) => optionList(ALGORITHMS, selected);

export const dialectOptionsView = (selected) => optionList(DIALECT_OPTIONS, selected);

export const modelOptionsView = (includeLocal, selected) => {
  const opts = includeLocal
    ? [MODEL_OPTIONS[0], ...LOCAL_MODEL_OPTIONS, ...MODEL_OPTIONS.slice(1)]
    : MODEL_OPTIONS;
  return optionList(opts, selected);
};

export const presetChipsView = (presets, onSelectPreset) =>
  repeat(
    presets,
    (phrase) => phrase,
    (phrase) => html`
      <button type="button" class="chip" @click=${() => onSelectPreset(phrase)}>
        ${phrase.toUpperCase()}
      </button>
    `
  );

export const patchCardView = (model) => {
  if (!model) return nothing;
  return repeat(
    model.items,
    ([label]) => label,
    ([label, parts]) => html`
      <div class="patch-item">
        <span>${label}</span>
        ${parts.length > 1
          ? parts.map((p, idx) => html`${idx > 0 ? ' · ' : ''}<span class="patch-kv">${p}</span>`)
          : parts[0]}
      </div>
    `
  );
};

export const phonemeAcView = ({ matches, index }, onAccept) =>
  repeat(
    matches,
    (item) => item.sym,
    (item, idx) => html`
      <li
        class="phoneme-ac-item${idx === index ? ' active' : ''}"
        role="option"
        aria-selected=${String(idx === index)}
        @mousedown=${(e) => { e.preventDefault(); onAccept(idx); }}
      >
        <span class="phoneme-ac-left">
          <span class="phoneme-ac-sym">${item.sym}</span>
          <span class="phoneme-ac-ex">${item.ex}</span>
        </span>
        <span class="phoneme-ac-cat ${item.cat}">${item.cat}</span>
      </li>
    `
  );

export const notePickerKeysView = (octave, curMidi, onPickNote) => {
  const baseMidi = (octave + 1) * 12;
  const keys = Array.from({ length: 12 }, (_, sem) => baseMidi + sem);
  return repeat(
    keys,
    (midi) => midi,
    (midi) => {
      const name = trackerNoteName(midi);
      const cls = `np-key${name.includes('#') ? ' sharp' : ''}${curMidi === midi ? ' selected' : ''}`;
      return html`
        <button type="button" class=${cls} @click=${() => onPickNote(midi)}>
          ${name}
        </button>
      `;
    }
  );
};

export const miniKbdView = (displayKeys, heldMidi = null) =>
  repeat(
    displayKeys,
    ({ midi }) => midi,
    ({ midi, key }) => {
      const name = trackerNoteName(midi);
      const cls = `kbd-key${name.includes('#') ? ' sharp' : ''}${heldMidi === midi ? ' down' : ''}`;
      return html`
        <button
          type="button"
          class=${cls}
          data-midi=${midi}
          title=${`${name} — Key "${key.toUpperCase()}"`}
        >${name}</button>
      `;
    }
  );

export const stepDisplayMetrics = (step, numFrames) => {
  const velPct = Math.round((step.velocity ?? 1.0) * 100);
  const startNorm = Math.max(0, Math.min(1, step.startOffset ?? 0));
  const maxFrame = Math.max(1, numFrames - 1);
  const frameIdx = Math.max(0, Math.min(maxFrame, Math.round(startNorm * maxFrame)));
  const digits = numFrames >= 100 ? 3 : 2;
  const frameTag = `F${String(frameIdx).padStart(digits, '0')}`;
  const noteTxt = trackerNoteName(step.midi);
  const frac = frameIdx / maxFrame;
  return {
    velPct,
    frameIdx,
    frameTag,
    noteTxt,
    offsWidthPct: (frac * 100).toFixed(1),
    xPct: (8 + frac * 84).toFixed(1),
    yPct: (88 - ((velPct - 10) / 90) * 76).toFixed(1),
  };
};

export const sequencerGridView = (seq, numFrames) => {
  const patternLength = seq.patternLength.value;
  const steps = seq.steps.value;
  const currentStep = seq.currentStep.value;
  const draggingPadIdx = seq.draggingPadIdx.value;
  const scrubbingNoteIdx = seq.scrubbingNoteIdx.value;
  const visible = steps.slice(0, patternLength);

  return repeat(
    visible,
    (_, i) => i,
    (step, i) => {
      const hexRow = i.toString(16).toUpperCase().padStart(2, '0');
      const m = stepDisplayMetrics(step, numFrames);
      const cellCls = `pad-cell${i % 4 === 0 ? ' beat-start' : ''}${step.active ? ' active' : ''}${i === currentStep ? ' playing' : ''}`;
      return html`
        <div class=${cellCls} data-step=${i}>
          <div class="trig-well">
            <div
              class="xy-pad${step.active ? ' active' : ''}${draggingPadIdx === i ? ' dragging' : ''}"
              data-step=${i}
              role="button"
              tabindex="0"
              aria-label=${`Trig ${i + 1}: tap to toggle, drag up/down for velocity, left/right for offset`}
            >
              <div class="pad-vel-fill" style=${`height:${m.velPct}%`}></div>
              <div class="pad-xy-axes"></div>
              <div class="pad-xy-puck" style=${`left:${m.xPct}%;top:${m.yPct}%`}></div>
              <div class="pad-top">
                <span>${hexRow}</span>
                <span class="pad-vel-txt">${step.active ? `V${m.velPct}` : '--'}</span>
              </div>
              <div class="pad-mid">${step.active ? m.noteTxt : '---'}</div>
              <div class="pad-bottom">
                <div class="pad-offs-txt${m.frameIdx > 0 ? ' locked' : ''}">${m.frameTag}</div>
                <div class="pad-offs-bar">
                  <div class="pad-offs-fill" style=${`left:0%;width:${m.offsWidthPct}%`}></div>
                </div>
              </div>
            </div>
          </div>
          <button
            type="button"
            class="pad-note-btn${step.active ? '' : ' muted'}${scrubbingNoteIdx === i ? ' scrubbing' : ''}"
            data-step=${i}
            title=${`Trig ${i + 1} Note: tap to pick, drag up/down to shift semitones`}
          >${m.noteTxt}</button>
        </div>
      `;
    }
  );
};

export const speechVoiceOptionsView = (speech, voiceLab) => {
  const showWorld = voiceLab.showWorldVoices.value;
  const customVoices = voiceLab.customVoices.value;
  const activeCvId = voiceLab.activeCustomVoiceId.value;
  const selected = activeCvId ? `voice:${activeCvId}` : speech.neuralVoice.value;
  return html`
    ${customVoices.length > 0
      ? html`<optgroup label="★ CUSTOM VOICES (02:VOICE LAB)">${optionList(customVoices.toReversed(), selected, 'voice:')}</optgroup>`
      : nothing}
    <optgroup label="STOCK KOKORO VOICES (US / UK)">${optionList(NEURAL_VOICES, selected)}</optgroup>
    ${showWorld
      ? html`<optgroup label="WORLD ACCENT VOICES (26)">${optionList(WORLD_NEURAL_VOICES, selected)}</optgroup>`
      : nothing}
  `;
};

export const embedVoiceOptionsView = (speech, voiceLab) => {
  const showWorld = voiceLab.showWorldVoices.value;
  const selected = speech.neuralVoice.value;
  return html`
    <optgroup label="US / UK VOICES (28)">${optionList(NEURAL_VOICES, selected)}</optgroup>
    ${showWorld
      ? html`<optgroup label="WORLD ACCENT VOICES (26)">${optionList(WORLD_NEURAL_VOICES, selected)}</optgroup>`
      : nothing}
  `;
};

export const customVoiceOptionsView = (voiceLab) => {
  const customVoices = voiceLab.customVoices.value;
  const active = voiceLab.activeCustomVoiceId.value || '';
  return html`
    <option value="" .selected=${active === ''}>${customVoices.length ? '— LIVE / UNSAVED —' : 'NO CUSTOM VOICES'}</option>
    ${optionList(customVoices.toReversed(), active)}
  `;
};

export const wavBankOptionsView = (samples) => {
  const bank = samples.bank.value;
  const active = samples.activeId.value || '';
  return html`
    <option value="" .selected=${active === ''}>${bank.length ? '— SELECT SAMPLE —' : 'NO SAMPLES YET'}</option>
    ${repeat(
      bank.toReversed(),
      (w) => w.id,
      (w) => html`<option value=${w.id} .selected=${w.id === active}>${w.displayLabel}</option>`
    )}
  `;
};
