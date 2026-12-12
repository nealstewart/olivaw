/**
 * Declarative `lit-html` view for Tab 04:SYNTH/LFO.
 * 60 Hz LFO phase & output telemetry bind directly to `#canvas-lfo-*` and `#lfo*-readout`
 * via `paint()` and `watch()` without re-rendering the root DOM tree.
 */

import { html, nothing } from '../../vendor/lit-html/lit-html.js';
import { bipolarStyle } from './topbar-view.js';
import { adsrSvgView } from './svg-charts.js';
import { paint, watch } from './paint-directive.js';
import { drawLfoScope } from '../visualizers.js';

const formatTimeSec = (sec) => (sec < 0.1 ? `${Math.round(sec * 1000)} ms` : `${sec.toFixed(2)} s`);

const lfoPanelView = (idx, synth) => {
  const isPrimary = idx === 0;
  const maxHz = isPrimary ? 12 : 20;
  const stepHz = isPrimary ? 0.05 : 0.1;
  const cfg = synth.lfos.value[idx];
  const autoFitLfo = synth.autoFitLfo.value;
  const patchLfo = (patch) => synth.patchLfo(idx, patch);

  return html`
    <div class="panel-inner lfo-panel">
      <div class="section-head">
        <h2>${isPrimary ? 'LFO 1 · UTTERANCE SCANNER' : 'LFO 2 · MODULATOR'}</h2>
        ${isPrimary
          ? html`
              <label class="toggle-inline autofit-toggle" title="Automatically fit LFO 1 scan rate &amp; Gate Len to generated sample duration">
                <input id="ctl-autofit-lfo" type="checkbox" .checked=${autoFitLfo} @change=${(e) => synth.setAutoFitLfo(e.target.checked)} />
                <span>AUTO-FIT</span>
              </label>
            `
          : nothing}
        <span id=${`lfo${idx}-readout`} class="lfo-out-val${isPrimary ? '' : ' cyan'}">${watch(() => {
          const t = synth.telemetry.value;
          const outVal = isPrimary ? t.lfo1 : t.lfo2;
          return `${outVal >= 0 ? '+' : ''}${outVal.toFixed(2)}`;
        })}</span>
      </div>
      <div class="lfo-scope-wrap">
        <canvas
          id=${`canvas-lfo-${idx}`}
          class="oled-canvas lfo-canvas"
          ${paint(drawLfoScope, () => {
            const liveCfg = synth.lfos.value[idx];
            const t = synth.telemetry.value;
            return {
              cfg: liveCfg,
              phase: isPrimary ? t.lfo1Phase : t.lfo2Phase,
              outVal: isPrimary ? t.lfo1 : t.lfo2,
              done: isPrimary ? t.lfo1Done : t.lfo2Done,
              accent: isPrimary ? '#cc4444' : '#b8bdc7',
            };
          })}
        ></canvas>
      </div>
      <div class="lfo-selects">
        <label>MODE
          <select id=${`lfo${idx}-mode`} .value=${cfg.mode} @change=${(e) => patchLfo({ mode: e.target.value })}>
            <option value="ONE">ONE (One-Shot)</option>
            <option value="TRIG">TRIG (Loop)</option>
            <option value="FREE">FREE</option>
            <option value="HOLD">HOLD</option>
          </select>
        </label>
        <label>WAVE
          <select id=${`lfo${idx}-wave`} .value=${cfg.wave} @change=${(e) => patchLfo({ wave: e.target.value })}>
            <option value="RAMP">RAMP ↑</option>
            <option value="EXP">EXP</option>
            <option value="TRI">TRI</option>
            <option value="SIN">SIN</option>
            <option value="SQR">SQR</option>
            <option value="RND">S&amp;H</option>
          </select>
        </label>
        <label>DEST
          <select id=${`lfo${idx}-dest`} .value=${cfg.dest} @change=${(e) => patchLfo({ dest: e.target.value })}>
            <option value="POS">WT POS</option>
            <option value="PITCH">PITCH</option>
            <option value="FILTER">FILTER</option>
            <option value="AMP">AMP</option>
            <option value="OFF">OFF</option>
          </select>
        </label>
        <label>SYNC
          <select id=${`lfo${idx}-sync`} .value=${cfg.sync} @change=${(e) => patchLfo({ sync: e.target.value })}>
            <option value="2bar">2 BAR</option>
            <option value="1bar">1 BAR</option>
            <option value="1/2">1/2</option>
            <option value="1/4">1/4</option>
            <option value="1/8">1/8</option>
            <option value="1/16">1/16</option>
            <option value="free">FREE Hz</option>
          </select>
        </label>
      </div>
      <div class="lfo-sliders">
        <div class="slider-ctrl">
          <div class="slider-head">
            <span>DEPTH</span>
            <output id=${`val-lfo${idx}-depth`}>${cfg.depth > 0 ? '+' : ''}${Math.round(cfg.depth * 100)}%</output>
          </div>
          <div class="bipolar-wrap">
            <input
              id=${`lfo${idx}-depth`}
              type="range"
              min="-1"
              max="1"
              step="0.01"
              .value=${String(cfg.depth)}
              style=${bipolarStyle(cfg.depth, -1, 1)}
              @input=${(e) => patchLfo({ depth: parseFloat(e.target.value) })}
            />
          </div>
        </div>
        <div class="slider-ctrl${cfg.sync === 'free' ? '' : ' hidden'}" id=${`wrap-lfo${idx}-hz`}>
          <div class="slider-head">
            <span>FREE RATE</span>
            <output id=${`val-lfo${idx}-hz`}>${cfg.freeHz.toFixed(1)} Hz</output>
          </div>
          <input
            id=${`lfo${idx}-hz`}
            type="range"
            min="0.1"
            max=${String(maxHz)}
            step=${String(stepHz)}
            .value=${String(cfg.freeHz)}
            @input=${(e) => patchLfo({ sync: 'free', freeHz: parseFloat(e.target.value) })}
          />
        </div>
      </div>
    </div>
  `;
};

export const synthView = (studio) => {
  const { ui, wt, synth } = studio;
  const sy = synth.params.value;
  const numFrames = wt.numFrames.value;
  const maxIdx = Math.max(1, numFrames - 1);
  const frameIdx = Math.round(sy.basePos * maxIdx);
  const posLabel = `F${String(frameIdx).padStart(numFrames >= 100 ? 3 : 2, '0')}`;
  const cutoffLabel = sy.cutoffHz >= 1000 ? `${(sy.cutoffHz / 1000).toFixed(1)} kHz` : `${Math.round(sy.cutoffHz)} Hz`;
  const patchSynth = (patch) => synth.patchParams(patch);

  return html`
    <section class="panel tab-pane page-mod${ui.activeTab.value === 'mod' ? ' active' : ''}" data-pane="mod">
      <div class="preview-scope-banner">
        <span class="preview-pill">BROWSER SYNTH PREVIEW ONLY</span>
        <span>Filter, ADSR, Pitch &amp; LFOs audition how your wavetable will play on Digitakt II — they are <strong>NOT</strong> baked into the exported <code>.WAV</code>.</span>
      </div>

      <div class="mod-grid-3">
        <div class="panel-inner voice-panel">
          <div class="section-head">
            <h2>VOICE / FILTER / ADSR</h2>
            <label class="toggle-inline" title="OFF = Stepped Digitakt II Grid Machine playback (authentic); ON = Smooth crossfade preview">
              <input id="ctl-interp" type="checkbox" .checked=${sy.interpolateFrames} @change=${(e) => patchSynth({ interpolateFrames: e.target.checked })} />
              <span>SMOOTH PREVIEW</span>
            </label>
          </div>

          <div class="compact-2col">
            <div class="slider-ctrl">
              <div class="slider-head"><span>START POS</span><output id="val-pos">${posLabel}</output></div>
              <input id="ctl-pos" type="range" min="0" max="1" step="0.005" .value=${String(sy.basePos)} @input=${(e) => patchSynth({ basePos: parseFloat(e.target.value) })} />
            </div>
            <div class="slider-ctrl">
              <div class="slider-head"><span>TUNE</span><output id="val-tune">${sy.transposeSemi > 0 ? '+' : ''}${sy.transposeSemi} st</output></div>
              <div class="bipolar-wrap">
                <input id="ctl-tune" type="range" min="-24" max="24" step="1" .value=${String(sy.transposeSemi)} style=${bipolarStyle(sy.transposeSemi, -24, 24)} @input=${(e) => patchSynth({ transposeSemi: parseInt(e.target.value, 10) })} />
              </div>
            </div>
          </div>

          <div class="filter-row">
            <select id="ctl-flttype" class="mini-select" .value=${sy.filterType} @change=${(e) => patchSynth({ filterType: e.target.value })}>
              <option value="lp">LP 12dB</option>
              <option value="bp">BP 12dB</option>
              <option value="hp">HP 12dB</option>
            </select>
            <div class="slider-ctrl grow">
              <div class="slider-head"><span>CUTOFF</span><output id="val-cutoff">${cutoffLabel}</output></div>
              <input id="ctl-cutoff" type="range" min="80" max="16000" step="10" .value=${String(sy.cutoffHz)} @input=${(e) => patchSynth({ cutoffHz: parseFloat(e.target.value) })} />
            </div>
            <div class="slider-ctrl reso-ctrl">
              <div class="slider-head"><span>RESO</span><output id="val-reso">${Math.round(sy.resonance * 100)}%</output></div>
              <input id="ctl-reso" type="range" min="0" max="0.95" step="0.01" .value=${String(sy.resonance)} @input=${(e) => patchSynth({ resonance: parseFloat(e.target.value) })} />
            </div>
          </div>

          <div class="adsr-scope-wrap">
            ${adsrSvgView(sy)}
          </div>

          <div class="adsr-grid">
            <div class="slider-ctrl">
              <div class="slider-head"><span>ATK</span><output id="val-attack">${formatTimeSec(sy.attackSec)}</output></div>
              <input id="ctl-attack" type="range" min="0.001" max="0.5" step="0.005" .value=${String(sy.attackSec)} @input=${(e) => patchSynth({ attackSec: parseFloat(e.target.value) })} />
            </div>
            <div class="slider-ctrl">
              <div class="slider-head"><span>DEC</span><output id="val-decay">${formatTimeSec(sy.decaySec)}</output></div>
              <input id="ctl-decay" type="range" min="0.02" max="1.5" step="0.01" .value=${String(sy.decaySec)} @input=${(e) => patchSynth({ decaySec: parseFloat(e.target.value) })} />
            </div>
            <div class="slider-ctrl">
              <div class="slider-head"><span>SUS</span><output id="val-sustain">${Math.round(sy.sustainLevel * 100)}%</output></div>
              <input id="ctl-sustain" type="range" min="0" max="1" step="0.01" .value=${String(sy.sustainLevel)} @input=${(e) => patchSynth({ sustainLevel: parseFloat(e.target.value) })} />
            </div>
            <div class="slider-ctrl">
              <div class="slider-head"><span>REL</span><output id="val-release">${formatTimeSec(sy.releaseSec)}</output></div>
              <input id="ctl-release" type="range" min="0.02" max="2.0" step="0.01" .value=${String(sy.releaseSec)} @input=${(e) => patchSynth({ releaseSec: parseFloat(e.target.value) })} />
            </div>
            <div class="slider-ctrl">
              <div class="slider-head"><span>GATE</span><output id="val-gate">${sy.gateSec.toFixed(2)}s</output></div>
              <input id="ctl-gate" type="range" min="0.15" max="2.5" step="0.05" .value=${String(sy.gateSec)} @input=${(e) => patchSynth({ gateSec: parseFloat(e.target.value) })} />
            </div>
          </div>
        </div>

        ${lfoPanelView(0, synth)}
        ${lfoPanelView(1, synth)}
      </div>
    </section>
  `;
};
