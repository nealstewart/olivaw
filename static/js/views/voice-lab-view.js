/**
 * Pure `lit-html` view for Tab 02:VOICE LAB.
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import {
  fmtSigned,
  formatProsodyCarrierReadout,
  formatMetallicReadout,
  formatSlurReadout,
  formatConstellationReadout,
  selectIsNeuralDirty,
  selectCustomPins,
} from '../core/selectors.js';
import {
  dialectOptionsView,
  modelOptionsView,
  embedVoiceOptionsView,
  customVoiceOptionsView,
  wavBankOptionsView,
} from './templates.js';
import { bipolarStyle } from './topbar-view.js';
import { embedDriftSvgView } from './svg-charts.js';
import { paint } from './paint-directive.js';
import {
  IDENTITY_PLANE_SPEC,
  CHARACTER_ENERGY_SPEC,
  CHARACTER_RHOTIC_SPEC,
  drawQualitativePlane,
  drawMutatePad,
} from '../voice-axes-2d.js';

const OOD_RANGES = [
  { value: 1.25, label: '1.2×', title: 'Zoom into 1.0x Normal Human Hull' },
  { value: 2.6,  label: '2.6×', title: 'Show 2.6x Out-of-Distribution Distortion Arena' },
  { value: 4.2,  label: '4.2×', title: 'Extreme 4.2x Vocal Distortion Frontier' },
];

const REGIMES = [
  { id: 'human',    label: 'HUMAN 1×',       title: 'Natural 1.0x Prosody Carrier, Clean Timbre' },
  { id: 'robot',    label: 'ROBOT MONOTONE', title: 'Zeroes Prosody Carrier (dims 128-255 = 0) for deadpan robotic tracker monotone' },
  { id: 'metallic', label: 'METALLIC DSP',   title: 'Injects tail Timbre singular vectors Vt[20]-Vt[25] for voiced metallic DSP comb ringing' },
  { id: 'mumble',   label: 'SLUR MUMBLE',    title: 'Radially overdrives Timbre (2.4x) to smear consonant boundaries into slurred mumbling' },
  { id: 'collapse', label: 'TIME-WARP',      title: 'Negative Prosody Carrier (-0.30x) for time-warped prosody drawl & breakdown' },
];

export const voiceLabView = (s, derived, send) => {
  const e = s.embed;
  const gp = s.genProgress;
  const isNeural = s.engineMode === 'neural';
  const isDirty = selectIsNeuralDirty(s);
  const busy = s.isGeneratingNeural;
  const hasCv = Boolean(s.activeCustomVoiceId);
  const isRhotic = e.charYMode === 'rhotic';

  const genLabel = busy
    ? (gp.btnText?.replace('GEN ', '') || '⏳')
    : (isDirty ? '⚡ GENERATE SAMPLE *' : '⚡ GENERATE SAMPLE');

  const clamped = Math.max(0, Math.min(100, gp.pct));
  const rounded = Math.round(clamped);
  const wrapBusy = gp.mode === 'busy' || gp.mode === 'infer';
  const fillCls = `gen-progress-fill${gp.mode === 'infer' ? ' infer' : ''}${gp.mode === 'done' ? ' done' : ''}${gp.mode === 'err' ? ' err' : ''}`;

  const blend = {
    primaryVoice: s.neuralVoice,
    voiceWeights: e.voiceWeights,
    semanticExtrude: e.semanticExtrude,
    oodRadius: e.oodRadius,
  };
  const sharedPlaneProps = {
    pos5d: e.pos5d,
    blend,
    maxRange: e.maxRange,
    includeWorld: e.includeWorld,
    customPins: selectCustomPins(s),
    hoveredPinId: e.hoveredPinId,
  };
  const identityPlaneProps = { ...sharedPlaneProps, spec: IDENTITY_PLANE_SPEC };
  const characterPlaneProps = { ...sharedPlaneProps, spec: isRhotic ? CHARACTER_RHOTIC_SPEC : CHARACTER_ENERGY_SPEC };

  const effSig = (e.mutateVec.mag || 0) * e.perturbScale;
  const biasText = Math.abs(e.timbreProsodyBias) < 0.05
    ? 'BALANCED'
    : (e.timbreProsodyBias < 0
      ? `TIMBRE ${Math.round(-e.timbreProsodyBias * 100)}%`
      : `PROSODY ${Math.round(e.timbreProsodyBias * 100)}%`);

  const drift = derived.drift || {
    refLabel: 'REF: BASE',
    zoneText: 'IN-DIST (HUMAN)',
    zoneCls: '',
    nearText: 'NEAR: Adam · 0°',
    nearMatch: false,
    mainText: 'Δ 0.00σ · 0.0°',
    splitText: 'T 0.00σ | P 0.00σ',
    prevText: 'VS PREV: —',
    prevMoved: false,
  };

  return html`
    <section class="panel tab-pane page-embed${s.activeTab === 'embed' ? ' active' : ''}" data-pane="embed">
      <div id="embed-mode-banner" class="embed-mode-banner${isNeural ? ' hidden' : ''}">
        <span>256-D KOKORO VOICE LAB IS CURRENTLY INACTIVE (SOURCE IS SET TO <strong id="embed-banner-mode">${s.engineMode.toUpperCase()}</strong>)</span>
        <button id="btn-activate-neural" class="btn btn-primary btn-xs" type="button" @click=${() => send('SET_ENGINE_MODE', 'neural')}>SWITCH TO NEURAL ENGINE</button>
      </div>

      <div class="embed-sticky-bar">
        <div class="embed-toolbar">
          <div class="embed-voices">
            <label>SNAP TO VOICE
              <select id="embed-voice-a" .value=${s.neuralVoice} @change=${(ev) => send('SNAP_TO_VOICE', { voiceId: ev.target.value, source: 'lab' })}>${embedVoiceOptionsView(s)}</select>
            </label>
            <label>DIALECT / R-MODE
              <select id="embed-dialect" .value=${s.neuralDialect} title="Phonemizer Dialect &amp; IPA R-Articulation (synced with 01:SPEECH)" @change=${(ev) => send('SET_NEURAL_DIALECT', ev.target.value)}>${dialectOptionsView()}</select>
            </label>
            <label class="embed-text-label">SPEECH TEXT
              <input id="embed-phrase-input" type="text" .value=${s.text} placeholder="Type words to speak..." autocomplete="off" @input=${(ev) => send('SET_TEXT', ev.target.value)} />
            </label>
          </div>

          <div class="embed-actions">
            <div class="custom-voice-bank" title="Manage reusable 256-D Custom Voices (independent of text)">
              <span class="cv-bank-tag">VOICE</span>
              <select id="embed-custom-voice-select" class="cv-bank-select" .value=${s.activeCustomVoiceId || ''} @change=${(ev) => send('SELECT_CUSTOM_VOICE', ev.target.value)}>${customVoiceOptionsView(s)}</select>
              <button id="btn-embed-save-voice" class="btn btn-xs btn-accent" type="button" title="Save current spot as a reusable Custom Voice (V1, V2…)" @click=${() => send('SAVE_CUSTOM_VOICE')}>+ NEW</button>
              <button id="btn-embed-update-voice" class="btn btn-xs btn-ghost" type="button" ?disabled=${!hasCv} title="Overwrite selected Custom Voice with current position" @click=${() => send('UPDATE_CUSTOM_VOICE')}>UPD</button>
              <button id="btn-embed-rename-voice" class="btn btn-xs btn-ghost" type="button" ?disabled=${!hasCv} title="Rename selected Custom Voice" @click=${() => send('FX_PROMPT_RENAME_VOICE')}>REN</button>
              <button id="btn-embed-delete-voice" class="btn btn-xs btn-ghost" type="button" ?disabled=${!hasCv} title="Delete selected Custom Voice" @click=${() => send('DELETE_CUSTOM_VOICE')}>✕</button>
            </div>

            <select id="embed-model-select" class="embed-model-select" .value=${s.neuralModel} title="Runtime / Model Precision (synced with 01:SPEECH)" @change=${(ev) => send('SET_NEURAL_MODEL', ev.target.value)}>${modelOptionsView(s.localServerAvailable)}</select>
            <button id="btn-embed-gen" class="btn btn-primary${!busy && isDirty ? ' needs-render' : ''}" type="button" ?disabled=${busy} @click=${() => send('FX_GENERATE_NEURAL')}>${genLabel}</button>
            <span id="embed-time" class="gen-time-badge${gp.timeBusy ? ' busy' : ''}" title="Last / active neural generation time">${gp.timeText}</span>

            <div class="wav-bank-group" title="Select an already-generated speech sample (synced across tabs)">
              <span class="wav-bank-tag">SAMPLE</span>
              <select id="embed-build-select" class="wav-bank-select" .value=${s.activeWavId || ''} @change=${(ev) => send('RECALL_WAV', ev.target.value)}>${wavBankOptionsView(s)}</select>
            </div>
            <button id="btn-embed-raw" class="btn btn-ghost" type="button" ?disabled=${!s.rawAvailable} title="Play raw speech sample" @click=${() => send('FX_PLAY_RAW')}>▶ RAW</button>
            <button id="btn-embed-reset" class="btn btn-ghost" type="button" @click=${() => send('RESET_EMBED')}>RESET</button>
          </div>
        </div>

        <div id="embed-progress-wrap" class="gen-progress-wrap embed-progress-wrap${wrapBusy ? ' busy' : ''}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${String(rounded)}>
          <div class="gen-progress-track">
            <div id="embed-progress-fill" class=${fillCls} style="width:${clamped.toFixed(1)}%"></div>
          </div>
          <span id="embed-progress-pct" class="gen-progress-pct">${gp.mode === 'err' ? 'ERR' : `${rounded}%`}</span>
        </div>
      </div>

      <div class="xy-deck-bar">
        <div class="xy-deck-blend">
          <span class="xy-deck-tag">5D VOICE BLEND</span>
          <output id="val-constellation-blend" class="space3d-readout">${formatConstellationReadout(blend)}</output>
        </div>
        <div class="xy-deck-controls">
          <span class="xy-deck-sub">OOD RANGE</span>
          <div class="btn-seg-group" role="group" aria-label="Out-of-Distribution Arena Range">
            ${OOD_RANGES.map((r) => html`
              <button
                class="btn btn-xs range-btn${Math.abs(r.value - e.maxRange) < 0.16 ? ' active' : ''}"
                type="button"
                data-range=${String(r.value)}
                title=${r.title}
                @click=${() => send('SET_EMBED_RANGE', r.value)}
              >${r.label}</button>
            `)}
          </div>
          <label class="toggle-inline world-toggle" title="Include 26 World Accent voice embeddings (FR, IT, ES, PT, HI, JP, ZH)">
            <input id="ctl-world-voices" type="checkbox" .checked=${e.includeWorld} @change=${(ev) => send('SET_EMBED_INCLUDE_WORLD', ev.target.checked)} />
            <span>+WORLD (54)</span>
          </label>
          <span class="xy-deck-hint">SHIFT-DRAG: LOCK AXIS · DBL-CLK: SAVE V#</span>
        </div>
      </div>

      <div class="xy-axes-grid">
        <div class="space3d-card xy-plane-card">
          <div class="space3d-head">
            <div class="space3d-title-group">
              <span class="space3d-title">01 · GENDER × ACCENT</span>
              <output id="val-xy-identity" class="space3d-readout">GEN ${fmtSigned(e.pos5d[0])} · ACC ${fmtSigned(e.pos5d[1])}</output>
            </div>
            <div class="space3d-controls">
              <button id="btn-center-identity" class="btn btn-xs btn-ghost" type="button" title="Center Gender &amp; Accent to neutral (0.00, 0.00)" @click=${() => send('SET_EMBED_POS5D', [0, 0, e.pos5d[2], e.pos5d[3], e.pos5d[4]])}>CTR</button>
            </div>
          </div>
          <div class="xy2d-canvas-wrap">
            <canvas id="canvas-xy-identity" class="oled-canvas xy2d-canvas" ${paint(drawQualitativePlane, identityPlaneProps)}></canvas>
          </div>
        </div>

        <div class="space3d-card xy-plane-card">
          <div class="space3d-head">
            <div class="space3d-title-group">
              <span id="title-xy-character" class="space3d-title">${isRhotic ? '02 · TIMBRE × RHOTIC' : '02 · TIMBRE × PROS'}</span>
              <output id="val-xy-character" class="space3d-readout">
                ${isRhotic
                  ? `BRT ${fmtSigned(e.pos5d[2])} · RHO ${fmtSigned(e.pos5d[4])}`
                  : `BRT ${fmtSigned(e.pos5d[2])} · EXP ${fmtSigned(e.pos5d[3])}`}
              </output>
            </div>
            <div class="space3d-controls">
              <div class="btn-seg-group" role="group" aria-label="Pad 02 Y-Axis Trait">
                <button class="btn btn-xs char-y-btn${!isRhotic ? ' active' : ''}" type="button" data-y="energy" title="Y-Axis = Prosodic Expressiveness (Calm <-> Expressive)" @click=${() => send('SET_EMBED_CHAR_Y_MODE', 'energy')}>PROS</button>
                <button class="btn btn-xs char-y-btn${isRhotic ? ' active' : ''}" type="button" data-y="rhotic" title="Y-Axis = Acoustic Rhoticity / F3 Retroflex Curl (2340 Hz Open <-> 1818 Hz Rhotic)" @click=${() => send('SET_EMBED_CHAR_Y_MODE', 'rhotic')}>F3 RHO</button>
              </div>
              <button
                id="btn-center-character"
                class="btn btn-xs btn-ghost"
                type="button"
                title="Center active Pad 02 axes to neutral (0.00, 0.00)"
                @click=${() => send('SET_EMBED_POS5D', isRhotic ? [e.pos5d[0], e.pos5d[1], 0, e.pos5d[3], 0] : [e.pos5d[0], e.pos5d[1], 0, 0, e.pos5d[4]])}
              >CTR</button>
            </div>
          </div>
          <div class="xy2d-canvas-wrap">
            <canvas id="canvas-xy-character" class="oled-canvas xy2d-canvas" ${paint(drawQualitativePlane, characterPlaneProps)}></canvas>
          </div>
        </div>

        <div class="space3d-card mutate-card">
          <div class="space3d-head">
            <div class="space3d-title-group">
              <span class="space3d-title">03 · ALIEN MUTATE</span>
              <output id="val-orb-mutate" class="space3d-readout">${effSig.toFixed(2)}σ</output>
            </div>
            <div class="space3d-controls">
              <button id="btn-embed-seed" class="btn btn-xs btn-ghost" type="button" title="Roll new orthogonal 256-D alien mutation plane" @click=${() => send('ROLL_EMBED_SEED', Math.floor(1000 + Math.random() * 8999))}>SEED</button>
              <button id="btn-mutate-zero" class="btn btn-xs btn-ghost" type="button" title="Reset 2D mutation vector to (0,0)" @click=${() => send('ZERO_EMBED_MUTATE')}>ZERO</button>
            </div>
          </div>
          <div class="xy2d-canvas-wrap">
            <canvas id="canvas-xy-mutate" class="oled-canvas xy2d-canvas" ${paint(drawMutatePad, e.mutateVec)}></canvas>
          </div>
          <div id="sub-orb-mutate" class="orb-sub">M1 ${fmtSigned(e.mutateVec.x)} · M2 ${fmtSigned(e.mutateVec.y)} · TAIL SVD</div>
        </div>
      </div>

      <div class="embed-drift-panel">
        <div class="embed-drift-head">
          <div class="drift-head-left">
            <span class="drift-title">256-D DIFFERENTIAL DRIFT</span>
            <button id="btn-drift-ref" class="drift-ref-btn" type="button" title="Toggle reference vector between Primary Anchor and Last Generated" @click=${() => send('TOGGLE_DRIFT_REF', s.lastGenVec ? null : 'base')}>${drift.refLabel}</button>
            <span id="drift-zone" class="drift-zone-pill${drift.zoneCls ? ` ${drift.zoneCls}` : ''}">${drift.zoneText}</span>
            <span id="drift-near" class="drift-near-pill${drift.nearMatch ? ' match' : ''}" title="Closest known voice or saved Custom Voice in 256-D space">${drift.nearText}</span>
          </div>
          <div class="drift-metrics">
            <span id="drift-main" class="drift-metric">${drift.mainText}</span>
            <span id="drift-split" class="drift-metric dim">${drift.splitText}</span>
            <span id="drift-prev" class="drift-metric prev${drift.prevMoved ? ' moved' : ''}" title="Distance from the last generated sample">${drift.prevText}</span>
          </div>
        </div>
        <div class="drift-viz-row single-spectrum">
          <div class="drift-canvas-wrap">
            ${embedDriftSvgView(drift)}
          </div>
        </div>
      </div>

      <div class="embed-footer">
        <div class="vocoder-distort-box">
          <div class="vocoder-distort-head">
            <span class="xy-deck-tag">VOCODER CHARACTER &amp; PROSODY REGIMES</span>
            <div class="regime-chips">
              ${REGIMES.map((r) => html`
                <button class="btn btn-xs regime-btn" type="button" data-regime=${r.id} title=${r.title} @click=${() => send('APPLY_REGIME', r.id)}>${r.label}</button>
              `)}
            </div>
          </div>
          <div class="vocoder-distort-sliders">
            <div class="slider-ctrl" title="Scales Prosody half (128-255): 1.0x = Human, 0.0x = True Robotic Monotone, <0 = Time-Warp Collapse, >1.8x = Stretched Drawl">
              <div class="slider-head"><span>PROSODY CARRIER (α)</span><output id="val-prosody-scale">${formatProsodyCarrierReadout(e.prosodyScale)}</output></div>
              <input id="ctl-prosody-scale" type="range" min="-0.5" max="2.5" step="0.05" .value=${String(e.prosodyScale)} @input=${(ev) => send('SET_EMBED_PARAM', { prosodyScale: parseFloat(ev.target.value) })} />
            </div>
            <div class="slider-ctrl" title="Injects high-index Timbre singular vectors (0.7*Vt[20] - 0.7*Vt[25]) for intelligible metallic comb ringing">
              <div class="slider-head"><span>METALLIC RING (SVD)</span><output id="val-metallic-ring">${formatMetallicReadout(e.metallicRing)}</output></div>
              <input id="ctl-metallic-ring" type="range" min="0" max="3.6" step="0.05" .value=${String(e.metallicRing)} @input=${(ev) => send('SET_EMBED_PARAM', { metallicRing: parseFloat(ev.target.value) })} />
            </div>
            <div class="slider-ctrl" title="Radially overdrives Timbre half (0-127) above 1.8x to blur consonant envelopes into mumbling">
              <div class="slider-head"><span>SLUR / MUMBLE (β)</span><output id="val-slur-amount">${formatSlurReadout(e.slurAmount)}</output></div>
              <input id="ctl-slur-amount" type="range" min="1.0" max="2.8" step="0.05" .value=${String(e.slurAmount)} @input=${(ev) => send('SET_EMBED_PARAM', { slurAmount: parseFloat(ev.target.value) })} />
            </div>
          </div>
        </div>

        <div class="embed-sliders">
          <div class="slider-ctrl">
            <div class="slider-head"><span>MUTATE GAIN (σ)</span><output id="val-embed-scale">${e.perturbScale.toFixed(2)}σ</output></div>
            <input id="ctl-embed-scale" type="range" min="0" max="4.0" step="0.05" .value=${String(e.perturbScale)} @input=${(ev) => send('SET_EMBED_PARAM', { perturbScale: parseFloat(ev.target.value) })} />
          </div>
          <div class="slider-ctrl">
            <div class="slider-head"><span>TIMBRE ↔ PROSODY</span><output id="val-embed-bias">${biasText}</output></div>
            <div class="bipolar-wrap">
              <input id="ctl-embed-bias" type="range" min="-1" max="1" step="0.05" .value=${String(e.timbreProsodyBias)} style=${bipolarStyle(e.timbreProsodyBias, -1, 1)} @input=${(ev) => send('SET_EMBED_PARAM', { timbreProsodyBias: parseFloat(ev.target.value) })} />
            </div>
          </div>
          <div class="slider-ctrl">
            <div class="slider-head"><span>SPEECH SPEED</span><output id="val-embed-speed">${s.neuralSpeed.toFixed(2)}×</output></div>
            <input id="ctl-embed-speed" type="range" min="0.6" max="1.6" step="0.05" .value=${String(s.neuralSpeed)} @input=${(ev) => send('SET_NEURAL_SPEED', parseFloat(ev.target.value))} />
          </div>
          <div class="embed-toggles">
            <label class="toggle-inline" title="OFF (default) allows Out-of-Distribution vector growth &amp; deliberate vocal distortion; ON clamps magnitude back onto the normal human sphere">
              <input id="ctl-embed-norm" type="checkbox" .checked=${e.normLock} @change=${(ev) => send('SET_EMBED_PARAM', { normLock: ev.target.checked })} />
              <span>SPHERE CLAMP (SAFE)</span>
            </label>
            <span id="embed-telemetry" class="embed-telemetry${s.status.busy ? ' busy' : ''}">${s.status.message}</span>
          </div>
        </div>
      </div>
    </section>
  `;
};
