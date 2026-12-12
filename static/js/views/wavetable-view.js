/**
 * Pure `lit-html` view for Tab 03:WAVETABLE.
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { ALGORITHMS } from '../speech-dsp.js';
import { NEURAL_MODES_WITH_SMOOTH } from '../core/state.js';
import { algoOptionsView, wavBankOptionsView } from './templates.js';
import { bipolarStyle } from './topbar-view.js';
import { paint } from './paint-directive.js';
import { drawWavetableMap, drawOscilloscope } from '../visualizers.js';

export const wavetableView = (s, derived, send) => {
  const isSynth = s.engineMode === 'synth';
  const isSample = s.engineMode === 'neural' || s.engineMode === 'file';
  const showSmooth = !isSample || NEURAL_MODES_WITH_SMOOTH.has(s.neuralMode);

  let algoDesc = '';
  if (s.engineMode === 'neural') {
    algoDesc = 'Pitch-synchronous extractor converts cached speech samples into 48 kHz Digitakt II slices.';
  } else if (s.engineMode === 'file') {
    algoDesc = 'External audio sample → pitch-synchronous Digitakt II wavetable extractor.';
  } else {
    algoDesc = ALGORITHMS.find((a) => a.id === s.algorithm)?.desc || '';
  }

  return html`
    <section class="panel tab-pane page-wt${s.activeTab === 'wt' ? ' active' : ''}" data-pane="wt">
      <div class="voice-gen-box extractor-stage-box">
        <div class="stage-box-head">
          <span class="stage-tag">DIGITAKT II WAVETABLE GENERATOR <em class="baked-tag">LIVE · BAKED INTO .WAV</em></span>
          <span id="wt-input-badge" class="wt-input-badge">${derived.wtInputBadge}</span>
          <span id="algo-desc" class="algo-desc-inline">${algoDesc}</span>
        </div>

        <div class="extractor-controls-row">
          <div class="field algo-field synth-only${isSynth ? '' : ' hidden'}">
            <label for="wt-algo-select">SYNTH ALGORITHM</label>
            <select id="wt-algo-select" .value=${s.algorithm} @change=${(e) => send('SET_ALGORITHM', e.target.value)}>${algoOptionsView()}</select>
          </div>

          <div class="wav-bank-group sample-source-only${isSample ? '' : ' hidden'}" title="Active speech sample feeding the wavetable extractor (synced with 01:SPEECH &amp; 02:VOICE LAB)">
            <span class="wav-bank-tag">SAMPLE</span>
            <select id="wt-wav-select" class="wav-bank-select" .value=${s.activeWavId || ''} @change=${(e) => send('RECALL_WAV', e.target.value)}>
              ${wavBankOptionsView(s)}
            </select>
          </div>

          <div class="field extractor-field sample-source-only${isSample ? '' : ' hidden'}">
            <label for="neural-mode">EXTRACTOR</label>
            <select id="neural-mode" .value=${s.neuralMode} title="Pitch-Synchronous Wavetable Extraction Method (updates instantly)" @change=${(e) => send('SET_NEURAL_MODE', e.target.value)}>
              <option value="world">WORLD (CHEAPTRICK + AP)</option>
              <option value="tdpsola">TD-PSOLA (TRUE TIMBRE)</option>
              <option value="sinusoidal">SINUSOIDAL PEAKS (SERUM)</option>
              <option value="sms">SMS (SINUSOIDS + RESIDUAL)</option>
              <option value="hnm">HNM (HARMONIC + NOISE)</option>
              <option value="schroeder">SCHROEDER PHASE (PUNCH)</option>
              <option value="natural">TRUE ENV (PEAK TRACK)</option>
              <option value="spectral">LPC-14 FORMANT</option>
            </select>
          </div>

          <div class="field fmt-field">
            <label for="format-select">SLICES</label>
            <select id="format-select" .value=${String(s.numFrames)} @change=${(e) => send('SET_FORMAT', parseInt(e.target.value, 10))}>
              <option value="64">64 (DT2 GRID)</option>
              <option value="120">120 (START 0-120)</option>
            </select>
          </div>

          <div class="field root-field">
            <label for="root-select">ROOT</label>
            <select id="root-select" .value=${String(s.frameSize)} @change=${(e) => send('SET_ROOT', parseInt(e.target.value, 10))}>
              <option value="734">C-2 (734)</option>
              <option value="367">C-3 (367)</option>
              <option value="1024">F-1 (1024)</option>
            </select>
          </div>

          <div class="field cyc-field">
            <label for="cycles-select">CYCLES</label>
            <select id="cycles-select" .value=${String(s.cyclesPerSlice)} title="Cycles per Digitakt II slice (2x/4x reduces consonant buzz)" @change=${(e) => send('SET_CYCLES', parseInt(e.target.value, 10) || 1)}>
              <option value="1">1×</option>
              <option value="2">2×</option>
              <option value="4">4×</option>
            </select>
          </div>

          <label class="toggle-inline flux-toggle sample-source-only${isSample ? '' : ' hidden'}" title="Allocate more frames to consonants &amp; fast transitions">
            <input id="neural-flux" type="checkbox" .checked=${s.adaptiveFlux} @change=${(e) => send('SET_ADAPTIVE_FLUX', e.target.checked)} />
            <span>FLUX ADAPT</span>
          </label>
        </div>

        <div class="macro-grid">
          <div id="knob-formant" class="slider-ctrl">
            <div class="slider-head"><span>FORMANT SHIFT</span><output id="val-formant">${s.formantShift > 0 ? '+' : ''}${s.formantShift} st</output></div>
            <div class="bipolar-wrap">
              <input id="ctl-formant" type="range" min="-12" max="12" step="0.5" .value=${String(s.formantShift)} style=${bipolarStyle(s.formantShift, -12, 12)} @input=${(e) => send('SET_MACRO', { key: 'formantShift', value: parseFloat(e.target.value) })} />
            </div>
          </div>
          <div id="knob-bright" class="slider-ctrl synth-only${isSample ? ' hidden' : ''}">
            <div class="slider-head"><span>BRIGHTNESS</span><output id="val-bright">${Math.round(s.brightness * 100)}%</output></div>
            <input id="ctl-bright" type="range" min="0" max="1" step="0.01" .value=${String(s.brightness)} @input=${(e) => send('SET_MACRO', { key: 'brightness', value: parseFloat(e.target.value) })} />
          </div>
          <div id="knob-grit" class="slider-ctrl">
            <div class="slider-head"><span>CONSONANT GRIT</span><output id="val-grit">${Math.round(s.consonantGrit * 100)}%</output></div>
            <input id="ctl-grit" type="range" min="0" max="1" step="0.01" .value=${String(s.consonantGrit)} @input=${(e) => send('SET_MACRO', { key: 'consonantGrit', value: parseFloat(e.target.value) })} />
          </div>
          <div id="knob-smooth" class="slider-ctrl${showSmooth ? '' : ' hidden'}">
            <div class="slider-head"><span id="lbl-smooth">${isSample ? 'FRAME SMOOTH' : 'COARTICULATION'}</span><output id="val-smooth">${Math.round(s.smoothing * 100)}%</output></div>
            <input id="ctl-smooth" type="range" min="0" max="1" step="0.01" .value=${String(s.smoothing)} @input=${(e) => send('SET_MACRO', { key: 'smoothing', value: parseFloat(e.target.value) })} />
          </div>
        </div>
      </div>

      <div class="viz-grid">
        <div class="viz-main">
          <div class="viz-header">
            <span>WAVETABLE MAP · <span class="mono-dim">DRAG TO SCRUB</span></span>
            <span class="legend">
              <i class="dot dot-f1"></i>F1
              <i class="dot dot-f2"></i>F2
            </span>
          </div>
          <canvas id="canvas-wt" class="oled-canvas wt-canvas" ${paint(drawWavetableMap, { wt: s.currentWt })}></canvas>
        </div>

        <div class="viz-scope">
          <div class="viz-header">
            <span>ACTIVE CYCLE</span>
            <span id="scope-interp-badge" class="mono-dim">${s.synth.interpolateFrames ? 'SMOOTH (PREVIEW)' : 'STEPPED (DT2 GRID)'}</span>
          </div>
          <canvas id="canvas-scope" class="oled-canvas scope-canvas" ${paint(drawOscilloscope, { wt: s.currentWt, frameIdx: 0 })}></canvas>
        </div>
      </div>
    </section>
  `;
};
