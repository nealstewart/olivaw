/**
 * Declarative `lit-html` views for Topbar, Digitakt II Hardware Patch Card,
 * and Floating Piano Note Picker.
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

export const topbarView = (studio) => {
  const { ui, samples, speech, wt, synth, seq } = studio;
  const activeTab = ui.activeTab.value;
  const isNeural = speech.engineMode.value === 'neural';
  const patchModel = wt.patchModel.value;
  const badge = patchModel?.badgeText || `${wt.numFrames.value}×${wt.frameSize.value} · C-2`;
  const lastMidi = synth.lastMidi.value;
  const playing = seq.playing.value;

  return html`
    <header class="topbar">
      <div class="topbar-left">
        <div class="brand" title="Open Linguistic Interpolation Voice-to-Audio Wavetable">
          <span class="brand-led"></span>
          <h1>OLIVAW</h1>
        </div>

        <div class="tab-group" role="tablist" aria-label="Studio Pages">
          ${TABS.map((t) => {
            const active = activeTab === t.id;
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
                @click=${() => ui.setTab(t.id)}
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
            @click=${() => ui.openNotePicker('global', synth.lastMidi.peek())}
          >${trackerNoteName(lastMidi)}</button>
          <button
            id="btn-top-raw"
            class="btn btn-ghost"
            type="button"
            ?disabled=${!samples.rawAvailable.value}
            title="Play raw Stage-2 speech sample (before wavetable extraction)"
            @click=${() => studio.playRaw()}
          >▶ RAW</button>
          <button
            id="btn-trig"
            class="btn btn-accent"
            type="button"
            title="Trigger Stage-4 wavetable synth one-shot (Spacebar)"
            @click=${() => studio.trig()}
          >▶ SPEAK</button>
          <span class="topbar-sep"></span>
          <button
            id="btn-play"
            class="btn btn-play${playing ? ' playing' : ''}"
            type="button"
            @click=${() => studio.togglePlay()}
          >${playing ? '■ STOP' : '▶ PLAY'}</button>
          <label class="bpm-box">
            BPM
            <input
              id="ctl-bpm"
              type="number"
              min="40"
              max="220"
              .value=${String(seq.bpm.value)}
              @change=${(e) => seq.setBpm(parseFloat(e.target.value) || 118)}
            />
          </label>
        </div>

        <div class="topbar-zone export-zone" aria-label="Digitakt II Hardware Handoff">
          <button
            id="btn-patch-card"
            class="btn btn-ghost"
            type="button"
            title="Show Digitakt II hardware setup guide"
            @click=${() => ui.togglePatchCard()}
          >DT2 PATCH</button>
          <span id="export-spec-badge" class="export-spec-badge" title="Geometry baked into exported .WAV">${badge}</span>
          <button
            id="btn-download"
            class="btn btn-primary"
            type="button"
            title="Export 48 kHz 16-bit mono Digitakt II wavetable (.WAV)"
            @click=${() => studio.exportWav()}
          >SAVE .WAV</button>
        </div>
      </div>
    </header>

    <section id="patch-card" class="patch-card${ui.patchCardOpen.value ? '' : ' hidden'}">
      <div class="patch-card-header">
        <strong>DIGITAKT II HARDWARE PATCH SETTINGS</strong>
        <span id="patch-file-meta" class="mono-dim">
          ${patchModel?.metaText || '48 kHz · 16-bit Mono PCM · Browser Filter/ADSR/LFOs are preview-only'}
        </span>
      </div>
      <div id="patch-card-grid" class="patch-card-grid">${patchCardView(patchModel)}</div>
    </section>
  `;
};

export const notePickerView = (studio) => {
  const { ui, synth, seq } = studio;
  const { stepIdx, octave } = ui.notePicker.value;
  const isOpen = stepIdx !== -1;
  const isGlobal = stepIdx === 'global';
  const lastMidi = synth.lastMidi.value;
  const curMidi = isOpen ? (isGlobal ? lastMidi : seq.steps.value[stepIdx].midi) : lastMidi;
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
      @click=${(e) => { if (e.target === e.currentTarget) ui.closeNotePicker(); }}
    >
      <div id="note-picker" class="note-picker" role="dialog" aria-label="Select Note">
        <div class="note-picker-head">
          <span id="note-picker-title">${title}</span>
          <div class="note-picker-oct">
            <button id="np-oct-down" class="btn btn-xs" type="button" @click=${() => ui.shiftPickerOctave(-1)}>OCT −</button>
            <span id="np-oct-label">OCT ${octave}</span>
            <button id="np-oct-up" class="btn btn-xs" type="button" @click=${() => ui.shiftPickerOctave(1)}>OCT +</button>
            <button id="np-close" class="btn btn-xs btn-ghost" type="button" @click=${() => ui.closeNotePicker()}>✕</button>
          </div>
        </div>
        <div id="note-picker-keys" class="note-picker-keys">
          ${isOpen ? notePickerKeysView(octave, curMidi, (midi) => studio.pickNote(midi)) : nothing}
        </div>
      </div>
    </div>
  `;
};
