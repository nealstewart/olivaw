/**
 * Pure declarative `lit-html` view functions: (state, ...) => TemplateResult.
 * User intents are encoded via `data-action` / `data-step` / `data-midi` attributes.
 * Zero manual HTML escaping or DOM manipulation.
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
import { selectShowWorldVoices, trackerNoteName } from '../core/selectors.js';

const optionList = (list, valuePrefix = '') =>
  repeat(
    list,
    (item) => valuePrefix + item.id,
    (item) => html`<option value=${valuePrefix + item.id}>${item.label || item.name}</option>`
  );

export const algoOptionsView = () => optionList(ALGORITHMS);

export const dialectOptionsView = () => optionList(DIALECT_OPTIONS);

export const modelOptionsView = (includeLocal) => {
  const opts = includeLocal
    ? [MODEL_OPTIONS[0], ...LOCAL_MODEL_OPTIONS, ...MODEL_OPTIONS.slice(1)]
    : MODEL_OPTIONS;
  return optionList(opts);
};

export const presetChipsView = (presets, send) =>
  repeat(
    presets,
    (phrase) => phrase,
    (phrase) => html`
      <button type="button" class="chip" @click=${() => send('SELECT_PRESET', phrase)}>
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

export const phonemeAcView = ({ matches, index }) =>
  repeat(
    matches,
    (item) => item.sym,
    (item, idx) => html`
      <li
        class="phoneme-ac-item${idx === index ? ' active' : ''}"
        role="option"
        aria-selected=${String(idx === index)}
        data-idx=${idx}
        data-action="ACCEPT_PHONEME"
      >
        <span class="phoneme-ac-left">
          <span class="phoneme-ac-sym">${item.sym}</span>
          <span class="phoneme-ac-ex">${item.ex}</span>
        </span>
        <span class="phoneme-ac-cat ${item.cat}">${item.cat}</span>
      </li>
    `
  );

export const notePickerKeysView = (octave, curMidi, send) => {
  const baseMidi = (octave + 1) * 12;
  const keys = Array.from({ length: 12 }, (_, sem) => baseMidi + sem);
  return repeat(
    keys,
    (midi) => midi,
    (midi) => {
      const name = trackerNoteName(midi);
      const cls = `np-key${name.includes('#') ? ' sharp' : ''}${curMidi === midi ? ' selected' : ''}`;
      return html`
        <button type="button" class=${cls} @click=${() => send('PICK_NOTE', midi)}>
          ${name}
        </button>
      `;
    }
  );
};

export const miniKbdView = (displayKeys) =>
  repeat(
    displayKeys,
    ({ midi }) => midi,
    ({ midi, key }) => {
      const name = trackerNoteName(midi);
      const cls = `kbd-key${name.includes('#') ? ' sharp' : ''}`;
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

export const sequencerGridView = (state) => {
  const { patternLength, steps, currentStep } = state.seq;
  const numFrames = state.numFrames;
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
              class="xy-pad${step.active ? ' active' : ''}"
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
            class="pad-note-btn${step.active ? '' : ' muted'}"
            data-step=${i}
            title=${`Trig ${i + 1} Note: tap to pick, drag up/down to shift semitones`}
          >${m.noteTxt}</button>
        </div>
      `;
    }
  );
};

export const speechVoiceOptionsView = (state) => {
  const showWorld = selectShowWorldVoices(state);
  return html`
    ${state.customVoices.length > 0
      ? html`<optgroup label="★ CUSTOM VOICES (02:VOICE LAB)">${optionList(state.customVoices.toReversed(), 'voice:')}</optgroup>`
      : nothing}
    <optgroup label="STOCK KOKORO VOICES (US / UK)">${optionList(NEURAL_VOICES)}</optgroup>
    ${showWorld
      ? html`<optgroup label="WORLD ACCENT VOICES (26)">${optionList(WORLD_NEURAL_VOICES)}</optgroup>`
      : nothing}
  `;
};

export const embedVoiceOptionsView = (state) => {
  const showWorld = selectShowWorldVoices(state);
  return html`
    <optgroup label="US / UK VOICES (28)">${optionList(NEURAL_VOICES)}</optgroup>
    ${showWorld
      ? html`<optgroup label="WORLD ACCENT VOICES (26)">${optionList(WORLD_NEURAL_VOICES)}</optgroup>`
      : nothing}
  `;
};

export const customVoiceOptionsView = (state) => html`
  <option value="">${state.customVoices.length ? '— LIVE / UNSAVED —' : 'NO CUSTOM VOICES'}</option>
  ${optionList(state.customVoices.toReversed())}
`;

export const wavBankOptionsView = (state) => html`
  <option value="">${state.wavBank.length ? '— SELECT SAMPLE —' : 'NO SAMPLES YET'}</option>
  ${repeat(
    state.wavBank.toReversed(),
    (w) => w.id,
    (w) => html`<option value=${w.id}>${w.displayLabel}</option>`
  )}
`;
