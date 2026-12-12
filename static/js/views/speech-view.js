/**
 * Declarative `lit-html` view for Tab 01:SPEECH.
 * Raw sample playhead (`samples.playheadFrac`) updates `#canvas-raw-wave` directly via `paint()`.
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { PRESETS } from '../core/state.js';
import { selectPhonemeMatches } from '../core/selectors.js';
import {
  algoOptionsView,
  speechVoiceOptionsView,
  dialectOptionsView,
  modelOptionsView,
  wavBankOptionsView,
  phonemeAcView,
  presetChipsView,
} from './templates.js';
import { paint, syncValue } from './paint-directive.js';
import { drawRawSample } from '../visualizers.js';

const getTokenAtCursor = (input) => {
  const val = input.value;
  const pos = input.selectionStart ?? val.length;
  let start = pos;
  while (start > 0 && !/[\s,]/.test(val[start - 1])) start--;
  let end = pos;
  while (end < val.length && !/[\s,]/.test(val[end])) end++;
  return { start, end, token: val.slice(start, pos) };
};

export const speechView = (studio) => {
  const { ui, samples, speech, voiceLab, wt } = studio;

  const updateAcMatches = (input, resetIndex = false) => {
    const { token } = getTokenAtCursor(input);
    const matches = selectPhonemeMatches(token);
    if (!matches.length) {
      ui.closePhonemeAc();
      return;
    }
    const curIndex = ui.phonemeAc.peek().index;
    const index = resetIndex ? 0 : Math.min(curIndex, matches.length - 1);
    ui.setPhonemeAc({ open: true, matches, index });
  };

  const acceptPhonemeAt = (idx) => {
    const input = document.getElementById('phoneme-input');
    const chosen = ui.phonemeAc.peek().matches[idx];
    if (!input || !chosen) return;
    const { start, end } = getTokenAtCursor(input);
    const val = input.value;
    const before = val.slice(0, start);
    const after = val.slice(end).replace(/^\s+/, '');
    const inserted = `${chosen.sym} `;
    input.value = before + inserted + after;
    const newPos = before.length + inserted.length;
    input.setSelectionRange(newPos, newPos);
    speech.setPhonemesText(input.value);
    updateAcMatches(input, true);
    input.focus();
  };

  const onPhonemeKeydown = (e) => {
    const ac = ui.phonemeAc.peek();
    if (!ac.open || !ac.matches.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      const index = (ac.index + step + ac.matches.length) % ac.matches.length;
      ui.setPhonemeAc({ open: true, index });
      document.getElementById('phoneme-ac-list')?.children[index]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      acceptPhonemeAt(ac.index);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      ui.closePhonemeAc();
    }
  };

  const engineMode = speech.engineMode.value;
  const isSynth = engineMode === 'synth';
  const isNeural = engineMode === 'neural';
  const isFile = engineMode === 'file';
  const isSample = isNeural || isFile;
  const isDirty = voiceLab.isDirty.value;
  const busy = speech.isGenerating.value;
  const gp = speech.genProgress.value;
  const status = ui.status.value;
  const phonemeAc = ui.phonemeAc.value;

  const clampedPct = Math.max(0, Math.min(100, gp.pct));
  const roundedPct = Math.round(clampedPct);
  const genLabel = busy
    ? (gp.btnText || '⏳ GEN')
    : (isDirty ? '⚡ GENERATE SAMPLE *' : '⚡ GENERATE SAMPLE');

  const acOpen = phonemeAc.open && phonemeAc.matches.length > 0;

  return html`
    <section class="panel tab-pane page-voice${ui.activeTab.value === 'speech' ? ' active' : ''}" data-pane="speech">
      <div class="voice-gen-box source-stage-box">
        <div class="stage-box-head">
          <span class="stage-tag">SPEECH SOURCE &amp; SAMPLE GENERATOR</span>
          <span id="source-dirty-pill" class="dirty-pill${busy || !isDirty ? ' hidden' : ''}">UNRENDERED CHANGES</span>
          <span id="neural-status" class="neural-status${status.busy ? ' busy' : ''}">${status.message}</span>
        </div>

        <div class="phrase-row">
          <div class="field engine-field">
            <label>SOURCE</label>
            <div class="engine-toggle" role="group" aria-label="Speech Source">
              <button class="btn engine-btn${isSynth ? ' active' : ''}" type="button" data-engine="synth" @click=${() => studio.setEngineMode('synth')}>SYNTH</button>
              <button class="btn engine-btn${isNeural ? ' active' : ''}" type="button" data-engine="neural" @click=${() => studio.setEngineMode('neural')}>NEURAL</button>
              <button class="btn engine-btn${isFile ? ' active' : ''}" type="button" data-engine="file" @click=${() => studio.setEngineMode('file')}>FILE</button>
            </div>
          </div>

          <div class="field grow not-file-only${isFile ? ' hidden' : ''}">
            <label for="phrase-input">SPEECH TEXT</label>
            <input
              id="phrase-input"
              type="text"
              .value=${speech.text.value}
              placeholder="Type words to speak..."
              autocomplete="off"
              @input=${(e) => speech.setText(e.target.value)}
            />
          </div>

          <div class="field algo-field synth-only${isSynth ? '' : ' hidden'}">
            <label for="algo-select">SYNTH ALGORITHM</label>
            <select id="algo-select" @change=${(e) => speech.setAlgorithm(e.target.value)}>${algoOptionsView(speech.algorithm.value)}</select>
          </div>

          <div class="field algo-field neural-only${isNeural ? '' : ' hidden'}">
            <label for="neural-voice">VOICE (STOCK / LAB)</label>
            <select id="neural-voice" @change=${(e) => studio.selectSpeechVoice(e.target.value)}>${speechVoiceOptionsView(speech, voiceLab)}</select>
          </div>

          <div class="field dialect-field neural-only${isNeural ? '' : ' hidden'}">
            <label for="neural-dialect">DIALECT / R-MODE</label>
            <select
              id="neural-dialect"
              title="Phonemizer Dialect &amp; IPA R-Articulation (US, UK, Scottish Tap/Roll, French Uvular)"
              @change=${(e) => speech.setDialect(e.target.value)}
            >${dialectOptionsView(speech.neuralDialect.value)}</select>
          </div>

          <div class="field speed-field neural-only${isNeural ? '' : ' hidden'}">
            <label for="ctl-voice-speed">SPEED</label>
            <input
              id="ctl-voice-speed"
              type="number"
              min="0.6"
              max="1.6"
              step="0.05"
              .value=${speech.neuralSpeed.value.toFixed(2)}
              title="Kokoro utterance speed (0.6x – 1.6x)"
              @input=${(e) => speech.setSpeed(parseFloat(e.target.value))}
            />
          </div>

          <div class="field model-field neural-only${isNeural ? '' : ' hidden'}">
            <label for="neural-model">RUNTIME / MODEL</label>
            <select
              id="neural-model"
              title="Local Python ONNX or Browser WASM Precision"
              @change=${(e) => studio.setNeuralModel(e.target.value)}
            >${modelOptionsView(speech.localServerAvailable.value, speech.neuralModel.value)}</select>
          </div>
        </div>

        <div class="phoneme-row synth-only${isSynth ? '' : ' hidden'}">
          <label for="phoneme-input">PHONEMES</label>
          <div class="phoneme-ac-wrap">
            <input
              id="phoneme-input"
              class="mono-input"
              type="text"
              spellcheck="false"
              autocomplete="off"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded=${String(acOpen)}
              aria-controls="phoneme-ac-list"
              placeholder="Type ARPAbet phonemes (e.g. R OW B AA T)..."
              ${syncValue(speech.phonemeText.value)}
              @focus=${(e) => updateAcMatches(e.target, true)}
              @click=${(e) => updateAcMatches(e.target, false)}
              @input=${(e) => { speech.setPhonemesText(e.target.value); updateAcMatches(e.target, true); }}
              @keydown=${onPhonemeKeydown}
              @blur=${() => setTimeout(() => ui.closePhonemeAc(), 120)}
            />
            <ul id="phoneme-ac-list" class="phoneme-ac-list${acOpen ? '' : ' hidden'}" role="listbox" aria-label="Available phonemes">
              ${acOpen ? phonemeAcView(phonemeAc, acceptPhonemeAt) : ''}
            </ul>
          </div>
          <button id="btn-reset-phonemes" class="btn btn-xs btn-ghost" type="button" @click=${() => studio.resetPhonemes()}>AUTO G2P</button>
        </div>

        <div class="neural-bar sample-source-only${isSample ? '' : ' hidden'}">
          <button
            id="btn-neural-gen"
            class="btn btn-primary neural-only${isNeural ? '' : ' hidden'}${!busy && isDirty ? ' needs-render' : ''}"
            type="button"
            ?disabled=${busy}
            @click=${() => studio.generateNeural()}
          >${genLabel}</button>
          <span id="neural-time" class="gen-time-badge neural-only${isNeural ? '' : ' hidden'}${gp.timeBusy ? ' busy' : ''}" title="Last / active neural generation time">
            ${gp.timeText}
          </span>

          <label class="btn btn-accent file-btn" title="Load a WAV/MP3 into the Sample Bank for Digitakt II wavetable extraction">
            ↑ LOAD AUDIO FILE
            <input
              id="neural-file-input"
              type="file"
              accept="audio/*"
              hidden
              @change=${(e) => {
                const file = e.target.files?.[0];
                if (file) studio.importAudioFile(file);
                e.target.value = '';
              }}
            />
          </label>

          <div class="wav-bank-group" title="Cached speech samples &amp; uploaded files (synced across tabs)">
            <span class="wav-bank-tag">SAMPLE</span>
            <select
              id="neural-wav-select"
              class="wav-bank-select"
              @change=${(e) => studio.recallWav(e.target.value)}
            >${wavBankOptionsView(samples)}</select>
          </div>

          <button
            id="btn-neural-raw"
            class="btn btn-ghost"
            type="button"
            ?disabled=${!samples.rawAvailable.value}
            title="Play raw Stage-2 sample directly"
            @click=${() => studio.playRaw()}
          >▶ PLAY RAW SAMPLE</button>

          <div
            id="neural-progress-wrap"
            class="gen-progress-wrap neural-only${isNeural ? '' : ' hidden'}${gp.mode === 'busy' || gp.mode === 'infer' ? ' busy' : ''}"
            role="progressbar"
            aria-valuemin="0"
            aria-valuemax="100"
            aria-valuenow=${String(roundedPct)}
          >
            <div class="gen-progress-track">
              <div
                id="neural-progress-fill"
                class="gen-progress-fill${gp.mode === 'infer' ? ' infer' : ''}${gp.mode === 'done' ? ' done' : ''}${gp.mode === 'err' ? ' err' : ''}"
                style=${`width:${clampedPct.toFixed(1)}%`}
              ></div>
            </div>
            <span id="neural-progress-pct" class="gen-progress-pct">${gp.mode === 'err' ? 'ERR' : `${roundedPct}%`}</span>
          </div>
        </div>
      </div>

      <div class="speech-monitor-wrap">
        <div class="viz-header">
          <span id="raw-monitor-title">
            ${isSynth
              ? html`UTTERANCE &amp; PHONEME TIMELINE · <span class="mono-dim">CLICK TO SPEAK</span>`
              : html`RAW SPEECH SAMPLE WAVEFORM · <span class="mono-dim">CLICK TO PLAY RAW</span>`}
          </span>
          <div class="speech-monitor-actions">
            <span id="raw-monitor-meta" class="mono-dim">${wt.rawMonitorMeta.value}</span>
            <button id="btn-goto-wt" class="btn btn-xs btn-accent" type="button" @click=${() => ui.setTab('wt')}>OPEN 03:WAVETABLE →</button>
          </div>
        </div>
        <canvas
          id="canvas-raw-wave"
          class="oled-canvas raw-wave-canvas"
          @click=${() => studio.rawWaveClick()}
          ${paint(drawRawSample, () => ({
            mode: speech.engineMode.value,
            pcm: samples.rawAudio.value?.pcm || null,
            numFrames: wt.numFrames.value,
            wt: wt.currentWt.value,
            playFrac: samples.playheadFrac.value,
          }))}
        ></canvas>
      </div>

      <div class="voice-controls-footer not-file-only${isFile ? ' hidden' : ''}">
        <div class="presets-row">
          <span class="row-tag">UTTERANCE PRESETS</span>
          <div id="preset-chips" class="chips">${presetChipsView(PRESETS, (p) => studio.selectPreset(p))}</div>
        </div>
      </div>
    </section>
  `;
};
