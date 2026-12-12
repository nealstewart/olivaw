/**
 * Pure `lit-html` views for Topbar, Digitakt II Hardware Patch Card, and Floating Piano Note Picker.
 */

import { html, nothing } from '../../vendor/lit-html/lit-html.js';
import { trackerNoteName } from '../core/selectors.js';
import { patchCardView, notePickerKeysView } from './templates.js';

const TABS = [
  { id: 'speech', label: '01:SPEECH' },
  { id: 'embed',  label: '02:VOICE LAB', isNeuralHint: true, title: '256-D Neural Voice Embedding Lab' },
  { id: 'wt',     label: '03:WAVETABLE' },
  { id: 'mod',    label: '04:SYNTH/LFO' },
  { id: 'seq',    label: '05:PATTERN' },
];

export const bipolarStyle = (val, min, max) => {
  const pct = ((val - min) / (max - min)) * 100;
  const zeroPct = ((0 - min) / (max - min)) * 100;
  const start = Math.min(zeroPct, pct);
  const end = Math.max(zeroPct, pct);
  return `--fill-start:${start.toFixed(2)}%;--fill-end:${end.toFixed(2)}%`;
};

export const topbarView = (s, derived, send) => {
  const isNeural = s.engineMode === 'neural';
  const badge = derived.patchModel?.badgeText || `${s.numFrames}×${s.frameSize} · C-2`;

  return html`
    <header class="topbar">
      <div class="topbar-left">
        <div class="brand">
          <span class="brand-led"></span>
          <h1>ROBOTVOICE</h1>
        </div>

        <div class="tab-group" role="tablist" aria-label="Studio Pages">
          ${TABS.map((t) => {
            const active = s.activeTab === t.id;
            const cls = `tab-btn${active ? ' active' : ''}${t.isNeuralHint ? ' tab-neural-hint' : ''}${t.isNeuralHint && !isNeural ? ' tab-dimmed' : ''}`;
            return html`
              <button
                id=${t.id === 'embed' ? 'tab-btn-embed' : nothing}
                class=${cls}
                type="button"
                role="tab"
                aria-selected=${String(active)}
                data-tab=${t.id}
                title=${t.title || nothing}
                @click=${() => send('SET_TAB', t.id)}
              >${t.label}</button>
            `;
          })}
        </div>
      </div>

      <div class="topbar-right">
        <div class="topbar-zone audition-zone" aria-label="Audition &amp; Pattern Transport">
          <button
            id="btn-top-pitch"
            class="btn btn-pitch-pill"
            type="button"
            title="Active audition pitch (click to open Piano Note Picker, or press Z–M / Q–P)"
            @click=${() => send('OPEN_NOTE_PICKER', { stepIdx: 'global', midi: s.lastMidi })}
          >${trackerNoteName(s.lastMidi)}</button>
          <button
            id="btn-top-raw"
            class="btn btn-ghost"
            type="button"
            ?disabled=${!s.rawAvailable}
            title="Play raw Stage-2 speech sample (before wavetable extraction)"
            @click=${() => send('FX_PLAY_RAW')}
          >▶ RAW</button>
          <button
            id="btn-trig"
            class="btn btn-accent"
            type="button"
            title="Trigger Stage-4 wavetable synth one-shot (Spacebar)"
            @click=${() => send('FX_TRIG')}
          >▶ SPEAK</button>
          <span class="topbar-sep"></span>
          <button
            id="btn-play"
            class="btn btn-play${s.seq.playing ? ' playing' : ''}"
            type="button"
            @click=${() => send('FX_TOGGLE_PLAY')}
          >${s.seq.playing ? '■ STOP' : '▶ PLAY'}</button>
          <label class="bpm-box">
            BPM
            <input
              id="ctl-bpm"
              type="number"
              min="40"
              max="220"
              .value=${String(s.seq.bpm)}
              @change=${(e) => send('SEQ_SET_BPM', parseFloat(e.target.value) || 118)}
            />
          </label>
        </div>

        <div class="topbar-zone export-zone" aria-label="Digitakt II Hardware Handoff">
          <button
            id="btn-patch-card"
            class="btn btn-ghost"
            type="button"
            title="Show Digitakt II hardware setup guide"
            @click=${() => send('TOGGLE_PATCH_CARD')}
          >DT2 PATCH</button>
          <span id="export-spec-badge" class="export-spec-badge" title="Geometry baked into exported .WAV">${badge}</span>
          <button
            id="btn-download"
            class="btn btn-primary"
            type="button"
            title="Export 48 kHz 16-bit mono Digitakt II wavetable (.WAV)"
            @click=${() => send('FX_EXPORT_WAV')}
          >SAVE .WAV</button>
        </div>
      </div>
    </header>

    <section id="patch-card" class="patch-card${s.patchCardOpen ? '' : ' hidden'}">
      <div class="patch-card-header">
        <strong>DIGITAKT II HARDWARE PATCH SETTINGS</strong>
        <span id="patch-file-meta" class="mono-dim">
          ${derived.patchModel?.metaText || '48 kHz · 16-bit Mono PCM · Browser Filter/ADSR/LFOs are preview-only'}
        </span>
      </div>
      <div id="patch-card-grid" class="patch-card-grid">${patchCardView(derived.patchModel)}</div>
    </section>
  `;
};

export const notePickerView = (s, send) => {
  const { stepIdx, octave } = s.notePicker;
  const isOpen = stepIdx !== -1;
  const isGlobal = stepIdx === 'global';
  const curMidi = isOpen ? (isGlobal ? s.lastMidi : s.seq.steps[stepIdx].midi) : s.lastMidi;
  const title = isOpen
    ? (isGlobal
      ? `AUDITION NOTE · ${trackerNoteName(curMidi)}`
      : `TRIG ${String(stepIdx + 1).padStart(2, '0')} · ${trackerNoteName(curMidi)}`)
    : 'TRIG 01 · NOTE';

  return html`
    <div
      id="note-picker-backdrop"
      class="note-picker-backdrop${isOpen ? '' : ' hidden'}"
      aria-hidden=${String(!isOpen)}
      @click=${(e) => { if (e.target === e.currentTarget) send('CLOSE_NOTE_PICKER'); }}
    >
      <div id="note-picker" class="note-picker" role="dialog" aria-label="Select Note">
        <div class="note-picker-head">
          <span id="note-picker-title">${title}</span>
          <div class="note-picker-oct">
            <button id="np-oct-down" class="btn btn-xs" type="button" @click=${() => send('SHIFT_PICKER_OCTAVE', -1)}>OCT −</button>
            <span id="np-oct-label">OCT ${octave}</span>
            <button id="np-oct-up" class="btn btn-xs" type="button" @click=${() => send('SHIFT_PICKER_OCTAVE', 1)}>OCT +</button>
            <button id="np-close" class="btn btn-xs btn-ghost" type="button" @click=${() => send('CLOSE_NOTE_PICKER')}>✕</button>
          </div>
        </div>
        <div id="note-picker-keys" class="note-picker-keys">
          ${isOpen ? notePickerKeysView(octave, curMidi, send) : nothing}
        </div>
      </div>
    </div>
  `;
};
