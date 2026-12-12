/**
 * Pure `lit-html` view for Tab 01:SPEECH.
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { PRESETS } from '../core/state.js';
import { selectIsNeuralDirty } from '../core/selectors.js';
import {
  algoOptionsView,
  speechVoiceOptionsView,
  dialectOptionsView,
  modelOptionsView,
  wavBankOptionsView,
  phonemeAcView,
  presetChipsView,
} from './templates.js';
import { paint } from './paint-directive.js';
import { drawRawSample } from '../visualizers.js';

export const speechView = (s, derived, send) => {
  const isSynth = s.engineMode === 'synth';
  const isNeural = s.engineMode === 'neural';
  const isFile = s.engineMode === 'file';
  const isSample = isNeural || isFile;
  const isDirty = selectIsNeuralDirty(s);
  const busy = s.isGeneratingNeural;
  const gp = s.genProgress;
  const clampedPct = Math.max(0, Math.min(100, gp.pct));
  const roundedPct = Math.round(clampedPct);
  const genLabel = busy
    ? (gp.btnText || '⏳ GEN')
    : (isDirty ? '⚡ GENERATE SAMPLE *' : '⚡ GENERATE SAMPLE');

  const acOpen = s.phonemeAc.open && s.phonemeAc.matches.length > 0;
  const voiceVal = s.activeCustomVoiceId ? `voice:${s.activeCustomVoiceId}` : s.neuralVoice;

  return html`
    <section class="panel tab-pane page-voice${s.activeTab === 'speech' ? ' active' : ''}" data-pane="speech">
      <div class="voice-gen-box source-stage-box">
        <div class="stage-box-head">
          <span class="stage-tag">SPEECH SOURCE &amp; SAMPLE GENERATOR</span>
          <span id="source-dirty-pill" class="dirty-pill${busy || !isDirty ? ' hidden' : ''}">UNRENDERED CHANGES</span>
          <span id="neural-status" class="neural-status${s.status.busy ? ' busy' : ''}">${s.status.message}</span>
        </div>

        <div class="phrase-row">
          <div class="field engine-field">
            <label>SOURCE</label>
            <div class="engine-toggle" role="group" aria-label="Speech Source">
              <button class="btn engine-btn${isSynth ? ' active' : ''}" type="button" data-engine="synth" @click=${() => send('SET_ENGINE_MODE', 'synth')}>SYNTH</button>
              <button class="btn engine-btn${isNeural ? ' active' : ''}" type="button" data-engine="neural" @click=${() => send('SET_ENGINE_MODE', 'neural')}>NEURAL</button>
              <button class="btn engine-btn${isFile ? ' active' : ''}" type="button" data-engine="file" @click=${() => send('SET_ENGINE_MODE', 'file')}>FILE</button>
            </div>
          </div>

          <div class="field grow not-file-only${isFile ? ' hidden' : ''}">
            <label for="phrase-input">SPEECH TEXT</label>
            <input
              id="phrase-input"
              type="text"
              .value=${s.text}
              placeholder="Type words to speak..."
              autocomplete="off"
              @input=${(e) => send('SET_TEXT', e.target.value)}
            />
          </div>

          <div class="field algo-field synth-only${isSynth ? '' : ' hidden'}">
            <label for="algo-select">SYNTH ALGORITHM</label>
            <select id="algo-select" .value=${s.algorithm} @change=${(e) => send('SET_ALGORITHM', e.target.value)}>${algoOptionsView()}</select>
          </div>

          <div class="field algo-field neural-only${isNeural ? '' : ' hidden'}">
            <label for="neural-voice">VOICE (STOCK / LAB)</label>
            <select id="neural-voice" .value=${voiceVal} @change=${(e) => send('SELECT_SPEECH_VOICE', e.target.value)}>${speechVoiceOptionsView(s)}</select>
          </div>

          <div class="field dialect-field neural-only${isNeural ? '' : ' hidden'}">
            <label for="neural-dialect">DIALECT / R-MODE</label>
            <select
              id="neural-dialect"
              .value=${s.neuralDialect}
              title="Phonemizer Dialect &amp; IPA R-Articulation (US, UK, Scottish Tap/Roll, French Uvular)"
              @change=${(e) => send('SET_NEURAL_DIALECT', e.target.value)}
            >${dialectOptionsView()}</select>
          </div>

          <div class="field speed-field neural-only${isNeural ? '' : ' hidden'}">
            <label for="ctl-voice-speed">SPEED</label>
            <input
              id="ctl-voice-speed"
              type="number"
              min="0.6"
              max="1.6"
              step="0.05"
              .value=${s.neuralSpeed.toFixed(2)}
              title="Kokoro utterance speed (0.6x – 1.6x)"
              @input=${(e) => send('SET_NEURAL_SPEED', parseFloat(e.target.value))}
            />
          </div>

          <div class="field model-field neural-only${isNeural ? '' : ' hidden'}">
            <label for="neural-model">RUNTIME / MODEL</label>
            <select
              id="neural-model"
              .value=${s.neuralModel}
              title="Local Python ONNX or Browser WASM Precision"
              @change=${(e) => send('SET_NEURAL_MODEL', e.target.value)}
            >${modelOptionsView(s.localServerAvailable)}</select>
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
            />
            <ul id="phoneme-ac-list" class="phoneme-ac-list${acOpen ? '' : ' hidden'}" role="listbox" aria-label="Available phonemes">
              ${acOpen ? phonemeAcView(s.phonemeAc) : ''}
            </ul>
          </div>
          <button id="btn-reset-phonemes" class="btn btn-xs btn-ghost" type="button" @click=${() => send('RESET_PHONEMES')}>AUTO G2P</button>
        </div>

        <div class="neural-bar sample-source-only${isSample ? '' : ' hidden'}">
          <button
            id="btn-neural-gen"
            class="btn btn-primary neural-only${isNeural ? '' : ' hidden'}${!busy && isDirty ? ' needs-render' : ''}"
            type="button"
            ?disabled=${busy}
            @click=${() => send('FX_GENERATE_NEURAL')}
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
                if (file) send('FX_IMPORT_AUDIO_FILE', file);
                e.target.value = '';
              }}
            />
          </label>

          <div class="wav-bank-group" title="Cached speech samples &amp; uploaded files (synced across tabs)">
            <span class="wav-bank-tag">SAMPLE</span>
            <select
              id="neural-wav-select"
              class="wav-bank-select"
              .value=${s.activeWavId || ''}
              @change=${(e) => send('RECALL_WAV', e.target.value)}
            >${wavBankOptionsView(s)}</select>
          </div>

          <button
            id="btn-neural-raw"
            class="btn btn-ghost"
            type="button"
            ?disabled=${!s.rawAvailable}
            title="Play raw Stage-2 sample directly"
            @click=${() => send('FX_PLAY_RAW')}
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
            <span id="raw-monitor-meta" class="mono-dim">${derived.rawMonitorMeta}</span>
            <button id="btn-goto-wt" class="btn btn-xs btn-accent" type="button" @click=${() => send('SET_TAB', 'wt')}>OPEN 03:WAVETABLE →</button>
          </div>
        </div>
        <canvas
          id="canvas-raw-wave"
          class="oled-canvas raw-wave-canvas"
          @click=${() => send('FX_RAW_WAVE_CLICK')}
          ${paint(drawRawSample, {
            mode: s.engineMode,
            pcm: s.rawAudio?.pcm || null,
            numFrames: s.numFrames,
            wt: s.currentWt,
            playFrac: -1,
          })}
        ></canvas>
      </div>

      <div class="voice-controls-footer not-file-only${isFile ? ' hidden' : ''}">
        <div class="presets-row">
          <span class="row-tag">UTTERANCE PRESETS</span>
          <div id="preset-chips" class="chips">${presetChipsView(PRESETS, send)}</div>
        </div>
      </div>
    </section>
  `;
};
