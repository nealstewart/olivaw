/**
 * Declarative `lit-html` view for Tab 02:VOICE LAB.
 * Pin hover highlights (`voiceLab.hoveredPinId`) and 2D plane/mutate canvases paint via
 * isolated `paint()` signal getters so hovering never re-renders the root DOM tree.
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import {
  fmtSigned,
  formatProsodyCarrierReadout,
  formatMetallicReadout,
  formatSlurReadout,
  formatConstellationReadout,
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
  planeClientToVal,
  planeHitTest,
  drawMutatePad,
  clampMutateVec,
  mutatePadClientToVal,
} from '../voice-axes-2d.js';

const planeDragMap = new WeakMap();
const mutateDragMap = new WeakMap();

const OOD_RANGES = [
  { value: 1.25, label: '1.2×', title: 'Zoom into 1.0x Normal Human Hull' },
  { value: 2.6,  label: '2.6×', title: 'Show 2.6x Out-of-Distribution Distortion Arena' },
  { value: 4.2,  label: '4.2×', title: 'Extreme 4.2x Vocal Distortion Frontier' },
];

const REGIMES = [
  { id: 'human',    label: 'HUMAN 1×',       title: 'Natural 1.0x Prosody Carrier, Clean Timbre' },
  { id: 'robot',    label: 'ROBOT MONOTONE', title: 'Zeroes Prosody Carrier (dims 128-255 = 0) for deadpan robotic tracker monotone' },
  { id: 'metallic', label: 'METALLIC DSP',   title: 'Injects 100-D ISTFTNet AdaIN nullspace singular vectors (+8.8) for extreme voiced metallic cyborg comb ringing' },
  { id: 'mumble',   label: 'SLUR MUMBLE',    title: 'Radially overdrives Timbre (2.4x) to smear consonant boundaries into slurred mumbling' },
  { id: 'collapse', label: 'TIME-WARP',      title: 'Negative Prosody Carrier (-0.30x) for time-warped prosody drawl & breakdown' },
];

export const voiceLabView = (studio) => {
  const { ui, samples, speech, voiceLab } = studio;

  const engineMode = speech.engineMode.value;
  const isNeural = engineMode === 'neural';
  const isDirty = voiceLab.isDirty.value;
  const busy = speech.isGenerating.value;
  const gp = speech.genProgress.value;
  const status = ui.status.value;

  const pos5d = voiceLab.pos5d.value;
  const maxRange = voiceLab.maxRange.value;
  const includeWorld = voiceLab.includeWorld.value;
  const isRhotic = voiceLab.charYMode.value === 'rhotic';
  const hasCv = Boolean(voiceLab.activeCustomVoiceId.value);
  const mutateVec = voiceLab.mutateVec.value;
  const perturbScale = voiceLab.perturbScale.value;
  const prosodyScale = voiceLab.prosodyScale.value;
  const metallicRing = voiceLab.metallicRing.value;
  const slurAmount = voiceLab.slurAmount.value;
  const timbreProsodyBias = voiceLab.timbreProsodyBias.value;
  const normLock = voiceLab.normLock.value;

  const genLabel = busy
    ? (gp.btnText?.replace('GEN ', '') || '⏳')
    : (isDirty ? '⚡ GENERATE SAMPLE *' : '⚡ GENERATE SAMPLE');

  const clamped = Math.max(0, Math.min(100, gp.pct));
  const rounded = Math.round(clamped);
  const wrapBusy = gp.mode === 'busy' || gp.mode === 'infer';
  const fillCls = `gen-progress-fill${gp.mode === 'infer' ? ' infer' : ''}${gp.mode === 'done' ? ' done' : ''}${gp.mode === 'err' ? ' err' : ''}`;

  const selectPlanePin = (pin) => {
    if (!pin) return;
    if (pin.kind === 'custom') studio.selectCustomVoice(pin.id);
    else if (pin.kind === 'stock') studio.snapToVoice(pin.id, 'lab');
  };

  const makePlaneHandlers = (getSpec, onMove2D) => ({
    onContextMenu: (ev) => ev.preventDefault(),
    onWheel: {
      handleEvent(ev) {
        ev.preventDefault();
        const delta = ev.deltaY > 0 ? 0.22 : -0.22;
        voiceLab.setMaxRange(voiceLab.maxRange.peek() + delta);
      },
      passive: false,
    },
    onPointerDown: (ev) => {
      if (ev.button !== 0) return;
      const canvas = ev.currentTarget;
      const hit = planeHitTest(canvas, ev.clientX, ev.clientY);
      if (hit) {
        ev.preventDefault();
        selectPlanePin({ kind: hit.kind, id: hit.id });
        return;
      }
      ev.preventDefault();
      const spec = getSpec();
      const { vx, vy } = planeClientToVal(canvas, spec.showLegend, voiceLab.maxRange.peek(), ev.clientX, ev.clientY);
      planeDragMap.set(canvas, {
        startClientX: ev.clientX,
        startClientY: ev.clientY,
        startVals: [vx, vy],
        lockedAxis: null,
      });
      try { canvas.setPointerCapture(ev.pointerId); } catch {}
      onMove2D(vx, vy);
    },
    onPointerMove: (ev) => {
      const canvas = ev.currentTarget;
      const drag = planeDragMap.get(canvas);
      if (drag) {
        const spec = getSpec();
        const { vx, vy } = planeClientToVal(canvas, spec.showLegend, voiceLab.maxRange.peek(), ev.clientX, ev.clientY);
        let outX = vx;
        let outY = vy;
        if (ev.shiftKey) {
          if (!drag.lockedAxis) {
            const dx = Math.abs(ev.clientX - drag.startClientX);
            const dy = Math.abs(ev.clientY - drag.startClientY);
            if (dx + dy > 4) drag.lockedAxis = dx >= dy ? 'x' : 'y';
          }
          if (drag.lockedAxis === 'x') outY = drag.startVals[1];
          else if (drag.lockedAxis === 'y') outX = drag.startVals[0];
        } else {
          drag.lockedAxis = null;
        }
        onMove2D(outX, outY);
        return;
      }
      const hit = planeHitTest(canvas, ev.clientX, ev.clientY);
      canvas.style.cursor = hit ? 'pointer' : 'crosshair';
      const nextId = hit?.id || null;
      if (nextId !== voiceLab.hoveredPinId.peek()) {
        voiceLab.setHoveredPin(nextId);
      }
    },
    onPointerLeave: (ev) => {
      if (!planeDragMap.has(ev.currentTarget) && voiceLab.hoveredPinId.peek() !== null) {
        voiceLab.setHoveredPin(null);
      }
    },
    onPointerEnd: (ev) => {
      const canvas = ev.currentTarget;
      if (!planeDragMap.has(canvas)) return;
      planeDragMap.delete(canvas);
      try { canvas.releasePointerCapture(ev.pointerId); } catch {}
    },
    onDblClick: (ev) => {
      const hit = planeHitTest(ev.currentTarget, ev.clientX, ev.clientY);
      if (!hit) {
        ev.preventDefault();
        voiceLab.saveCustomVoice();
      }
    },
  });

  const idPlaneEv = makePlaneHandlers(
    () => IDENTITY_PLANE_SPEC,
    (gx, ay) => {
      const p = voiceLab.pos5d.peek();
      voiceLab.setPos5d([gx, ay, p[2], p[3], p[4]]);
    }
  );
  const charPlaneEv = makePlaneHandlers(
    () => (voiceLab.charYMode.peek() === 'rhotic' ? CHARACTER_RHOTIC_SPEC : CHARACTER_ENERGY_SPEC),
    (bx, yVal) => {
      const p = voiceLab.pos5d.peek();
      voiceLab.setPos5d(
        voiceLab.charYMode.peek() === 'rhotic'
          ? [p[0], p[1], bx, p[3], yVal]
          : [p[0], p[1], bx, yVal, p[4]]
      );
    }
  );

  const effSig = (mutateVec.mag || 0) * perturbScale;
  const biasText = Math.abs(timbreProsodyBias) < 0.05
    ? 'BALANCED'
    : (timbreProsodyBias < 0
      ? `TIMBRE ${Math.round(-timbreProsodyBias * 100)}%`
      : `PROSODY ${Math.round(timbreProsodyBias * 100)}%`);

  const drift = voiceLab.drift.value;

  return html`
    <section class="panel tab-pane page-embed${ui.activeTab.value === 'embed' ? ' active' : ''}" data-pane="embed">
      <div id="embed-mode-banner" class="embed-mode-banner${isNeural ? ' hidden' : ''}">
        <span>256-D KOKORO VOICE LAB IS CURRENTLY INACTIVE (SOURCE IS SET TO <strong id="embed-banner-mode">${engineMode.toUpperCase()}</strong>)</span>
        <button id="btn-activate-neural" class="btn btn-primary btn-xs" type="button" @click=${() => studio.setEngineMode('neural')}>SWITCH TO NEURAL ENGINE</button>
      </div>

      <div class="embed-sticky-bar">
        <div class="embed-toolbar">
          <div class="embed-voices">
            <label>SNAP TO VOICE
              <select id="embed-voice-a" @change=${(ev) => studio.snapToVoice(ev.target.value, 'lab')}>${embedVoiceOptionsView(speech, voiceLab)}</select>
            </label>
            <label>DIALECT / R-MODE
              <select id="embed-dialect" title="Phonemizer Dialect &amp; IPA R-Articulation (synced with 01:SPEECH)" @change=${(ev) => speech.setDialect(ev.target.value)}>${dialectOptionsView(speech.neuralDialect.value)}</select>
            </label>
            <label class="embed-text-label">SPEECH TEXT
              <input id="embed-phrase-input" type="text" .value=${speech.text.value} placeholder="Type words to speak..." autocomplete="off" @input=${(ev) => speech.setText(ev.target.value)} />
            </label>
          </div>

          <div class="embed-actions">
            <div class="custom-voice-bank" title="Manage reusable 256-D Custom Voices (independent of text)">
              <span class="cv-bank-tag">VOICE</span>
              <select id="embed-custom-voice-select" class="cv-bank-select" @change=${(ev) => studio.selectCustomVoice(ev.target.value)}>${customVoiceOptionsView(voiceLab)}</select>
              <button id="btn-embed-save-voice" class="btn btn-xs btn-accent" type="button" title="Save current spot as a reusable Custom Voice (V1, V2…)" @click=${() => voiceLab.saveCustomVoice()}>+ NEW</button>
              <button id="btn-embed-update-voice" class="btn btn-xs btn-ghost" type="button" ?disabled=${!hasCv} title="Overwrite selected Custom Voice with current position" @click=${() => voiceLab.updateCustomVoice()}>UPD</button>
              <button id="btn-embed-rename-voice" class="btn btn-xs btn-ghost" type="button" ?disabled=${!hasCv} title="Rename selected Custom Voice" @click=${() => studio.promptRenameVoice()}>REN</button>
              <button id="btn-embed-delete-voice" class="btn btn-xs btn-ghost" type="button" ?disabled=${!hasCv} title="Delete selected Custom Voice" @click=${() => voiceLab.deleteCustomVoice()}>✕</button>
            </div>

            <select id="embed-model-select" class="embed-model-select" title="Runtime / Model Precision (synced with 01:SPEECH)" @change=${(ev) => studio.setNeuralModel(ev.target.value)}>${modelOptionsView(speech.localServerAvailable.value, speech.neuralModel.value)}</select>
            <button id="btn-embed-gen" class="btn btn-primary${!busy && isDirty ? ' needs-render' : ''}" type="button" ?disabled=${busy} @click=${() => studio.generateNeural()}>${genLabel}</button>
            <span id="embed-time" class="gen-time-badge${gp.timeBusy ? ' busy' : ''}" title="Last / active neural generation time">${gp.timeText}</span>

            <div class="wav-bank-group" title="Select an already-generated speech sample (synced across tabs)">
              <span class="wav-bank-tag">SAMPLE</span>
              <select id="embed-build-select" class="wav-bank-select" @change=${(ev) => studio.recallWav(ev.target.value)}>${wavBankOptionsView(samples)}</select>
            </div>
            <button id="btn-embed-raw" class="btn btn-ghost" type="button" ?disabled=${!samples.rawAvailable.value} title="Play raw speech sample" @click=${() => studio.playRaw()}>▶ RAW</button>
            <button id="btn-embed-reset" class="btn btn-ghost" type="button" @click=${() => voiceLab.reset()}>RESET</button>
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
          <output id="val-constellation-blend" class="space3d-readout">${formatConstellationReadout(voiceLab.planeBlend.value)}</output>
        </div>
        <div class="xy-deck-controls">
          <span class="xy-deck-sub">OOD RANGE</span>
          <div class="btn-seg-group" role="group" aria-label="Out-of-Distribution Arena Range">
            ${OOD_RANGES.map((r) => html`
              <button
                class="btn btn-xs range-btn${Math.abs(r.value - maxRange) < 0.16 ? ' active' : ''}"
                type="button"
                data-range=${String(r.value)}
                title=${r.title}
                @click=${() => voiceLab.setMaxRange(r.value)}
              >${r.label}</button>
            `)}
          </div>
          <label class="toggle-inline world-toggle" title="Include 26 World Accent voice embeddings (FR, IT, ES, PT, HI, JP, ZH)">
            <input id="ctl-world-voices" type="checkbox" .checked=${includeWorld} @change=${(ev) => voiceLab.setIncludeWorld(ev.target.checked)} />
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
              <output id="val-xy-identity" class="space3d-readout">GEN ${fmtSigned(pos5d[0])} · ACC ${fmtSigned(pos5d[1])}</output>
            </div>
            <div class="space3d-controls">
              <button
                id="btn-center-identity"
                class="btn btn-xs btn-ghost"
                type="button"
                title="Center Gender &amp; Accent to neutral (0.00, 0.00)"
                @click=${() => {
                  const p = voiceLab.pos5d.peek();
                  voiceLab.setPos5d([0, 0, p[2], p[3], p[4]]);
                }}
              >CTR</button>
            </div>
          </div>
          <div class="xy2d-canvas-wrap">
            <canvas
              id="canvas-xy-identity"
              class="oled-canvas xy2d-canvas"
              @contextmenu=${idPlaneEv.onContextMenu}
              @wheel=${idPlaneEv.onWheel}
              @pointerdown=${idPlaneEv.onPointerDown}
              @pointermove=${idPlaneEv.onPointerMove}
              @pointerleave=${idPlaneEv.onPointerLeave}
              @pointerup=${idPlaneEv.onPointerEnd}
              @pointercancel=${idPlaneEv.onPointerEnd}
              @dblclick=${idPlaneEv.onDblClick}
              ${paint(drawQualitativePlane, () => ({
                pos5d: voiceLab.pos5d.value,
                blend: voiceLab.planeBlend.value,
                maxRange: voiceLab.maxRange.value,
                includeWorld: voiceLab.includeWorld.value,
                customPins: voiceLab.customPins.value,
                hoveredPinId: voiceLab.hoveredPinId.value,
                spec: IDENTITY_PLANE_SPEC,
              }))}
            ></canvas>
          </div>
        </div>

        <div class="space3d-card xy-plane-card">
          <div class="space3d-head">
            <div class="space3d-title-group">
              <span id="title-xy-character" class="space3d-title">${isRhotic ? '02 · TIMBRE × RHOTIC' : '02 · TIMBRE × PROS'}</span>
              <output id="val-xy-character" class="space3d-readout">
                ${isRhotic
                  ? `BRT ${fmtSigned(pos5d[2])} · RHO ${fmtSigned(pos5d[4])}`
                  : `BRT ${fmtSigned(pos5d[2])} · EXP ${fmtSigned(pos5d[3])}`}
              </output>
            </div>
            <div class="space3d-controls">
              <div class="btn-seg-group" role="group" aria-label="Pad 02 Y-Axis Trait">
                <button class="btn btn-xs char-y-btn${!isRhotic ? ' active' : ''}" type="button" data-y="energy" title="Y-Axis = Prosodic Expressiveness (Calm <-> Expressive)" @click=${() => voiceLab.setCharYMode('energy')}>PROS</button>
                <button class="btn btn-xs char-y-btn${isRhotic ? ' active' : ''}" type="button" data-y="rhotic" title="Y-Axis = Acoustic Rhoticity / F3 Retroflex Curl (2340 Hz Open <-> 1818 Hz Rhotic)" @click=${() => voiceLab.setCharYMode('rhotic')}>F3 RHO</button>
              </div>
              <button
                id="btn-center-character"
                class="btn btn-xs btn-ghost"
                type="button"
                title="Center active Pad 02 axes to neutral (0.00, 0.00)"
                @click=${() => {
                  const p = voiceLab.pos5d.peek();
                  voiceLab.setPos5d(
                    voiceLab.charYMode.peek() === 'rhotic'
                      ? [p[0], p[1], 0, p[3], 0]
                      : [p[0], p[1], 0, 0, p[4]]
                  );
                }}
              >CTR</button>
            </div>
          </div>
          <div class="xy2d-canvas-wrap">
            <canvas
              id="canvas-xy-character"
              class="oled-canvas xy2d-canvas"
              @contextmenu=${charPlaneEv.onContextMenu}
              @wheel=${charPlaneEv.onWheel}
              @pointerdown=${charPlaneEv.onPointerDown}
              @pointermove=${charPlaneEv.onPointerMove}
              @pointerleave=${charPlaneEv.onPointerLeave}
              @pointerup=${charPlaneEv.onPointerEnd}
              @pointercancel=${charPlaneEv.onPointerEnd}
              @dblclick=${charPlaneEv.onDblClick}
              ${paint(drawQualitativePlane, () => ({
                pos5d: voiceLab.pos5d.value,
                blend: voiceLab.planeBlend.value,
                maxRange: voiceLab.maxRange.value,
                includeWorld: voiceLab.includeWorld.value,
                customPins: voiceLab.customPins.value,
                hoveredPinId: voiceLab.hoveredPinId.value,
                spec: voiceLab.charYMode.value === 'rhotic' ? CHARACTER_RHOTIC_SPEC : CHARACTER_ENERGY_SPEC,
              }))}
            ></canvas>
          </div>
        </div>

        <div class="space3d-card mutate-card">
          <div class="space3d-head">
            <div class="space3d-title-group">
              <span class="space3d-title">03 · ALIEN MUTATE</span>
              <output id="val-orb-mutate" class="space3d-readout">${effSig.toFixed(2)}σ</output>
            </div>
            <div class="space3d-controls">
              <button id="btn-embed-seed" class="btn btn-xs btn-ghost" type="button" title="Roll new orthogonal 256-D alien mutation plane" @click=${() => voiceLab.rollSeed()}>SEED</button>
              <button id="btn-mutate-zero" class="btn btn-xs btn-ghost" type="button" title="Reset 2D mutation vector to (0,0)" @click=${() => voiceLab.zeroMutate()}>ZERO</button>
            </div>
          </div>
          <div class="xy2d-canvas-wrap">
            <canvas
              id="canvas-xy-mutate"
              class="oled-canvas xy2d-canvas"
              @contextmenu=${(ev) => ev.preventDefault()}
              @pointerdown=${(ev) => {
                if (ev.button !== 0) return;
                ev.preventDefault();
                const canvas = ev.currentTarget;
                const { vx, vy } = mutatePadClientToVal(canvas, ev.clientX, ev.clientY);
                const clampedVec = clampMutateVec(vx, vy);
                mutateDragMap.set(canvas, {
                  startClientX: ev.clientX,
                  startClientY: ev.clientY,
                  startVec: [clampedVec.x, clampedVec.y],
                  lockedAxis: null,
                });
                try { canvas.setPointerCapture(ev.pointerId); } catch {}
                voiceLab.setMutateVec(clampedVec);
              }}
              @pointermove=${(ev) => {
                const canvas = ev.currentTarget;
                const drag = mutateDragMap.get(canvas);
                if (!drag) return;
                const { vx, vy } = mutatePadClientToVal(canvas, ev.clientX, ev.clientY);
                let outX = vx;
                let outY = vy;
                if (ev.shiftKey) {
                  if (!drag.lockedAxis) {
                    const dx = Math.abs(ev.clientX - drag.startClientX);
                    const dy = Math.abs(ev.clientY - drag.startClientY);
                    if (dx + dy > 4) drag.lockedAxis = dx >= dy ? 'x' : 'y';
                  }
                  if (drag.lockedAxis === 'x') outY = drag.startVec[1];
                  else if (drag.lockedAxis === 'y') outX = drag.startVec[0];
                } else {
                  drag.lockedAxis = null;
                }
                voiceLab.setMutateVec(clampMutateVec(outX, outY));
              }}
              @pointerup=${(ev) => {
                if (!mutateDragMap.has(ev.currentTarget)) return;
                mutateDragMap.delete(ev.currentTarget);
                try { ev.currentTarget.releasePointerCapture(ev.pointerId); } catch {}
              }}
              @pointercancel=${(ev) => {
                if (!mutateDragMap.has(ev.currentTarget)) return;
                mutateDragMap.delete(ev.currentTarget);
                try { ev.currentTarget.releasePointerCapture(ev.pointerId); } catch {}
              }}
              @dblclick=${(ev) => {
                ev.preventDefault();
                voiceLab.setMutateVec(clampMutateVec(0, 0));
              }}
              ${paint(drawMutatePad, () => voiceLab.mutateVec.value)}
            ></canvas>
          </div>
          <div id="sub-orb-mutate" class="orb-sub">M1 ${fmtSigned(mutateVec.x)} · M2 ${fmtSigned(mutateVec.y)} · NULLSPACE SVD</div>
        </div>
      </div>

      <div class="embed-drift-panel">
        <div class="embed-drift-head">
          <div class="drift-head-left">
            <span class="drift-title">256-D DIFFERENTIAL DRIFT</span>
            <button id="btn-drift-ref" class="drift-ref-btn" type="button" title="Toggle reference vector between Primary Anchor and Last Generated" @click=${() => voiceLab.toggleDriftRef(samples.lastGenVec.peek() ? null : 'base')}>${drift.refLabel}</button>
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
                <button class="btn btn-xs regime-btn" type="button" data-regime=${r.id} title=${r.title} @click=${() => voiceLab.applyRegime(r.id)}>${r.label}</button>
              `)}
            </div>
          </div>
          <div class="vocoder-distort-sliders">
            <div class="slider-ctrl" title="Scales Prosody half (128-255): 1.0x = Human, 0.0x = True Robotic Monotone, <0 = Time-Warp Collapse, >1.8x = Stretched Drawl">
              <div class="slider-head"><span>PROSODY CARRIER (α)</span><output id="val-prosody-scale">${formatProsodyCarrierReadout(prosodyScale)}</output></div>
              <input id="ctl-prosody-scale" type="range" min="-0.5" max="2.5" step="0.05" .value=${String(prosodyScale)} @input=${(ev) => voiceLab.patchParams({ prosodyScale: parseFloat(ev.target.value) })} />
            </div>
            <div class="slider-ctrl" title="Injects 100-D ISTFTNet AdaIN nullspace singular vectors (Vt[109], Vt[89], Vt[21], Vt[66], -Vt[86]) for screaming high-Q metallic cyborg comb ringing">
              <div class="slider-head"><span>METALLIC RING (SVD)</span><output id="val-metallic-ring">${formatMetallicReadout(metallicRing)}</output></div>
              <input id="ctl-metallic-ring" type="range" min="0" max="10.5" step="0.1" .value=${String(metallicRing)} @input=${(ev) => voiceLab.patchParams({ metallicRing: parseFloat(ev.target.value) })} />
            </div>
            <div class="slider-ctrl" title="Radially overdrives Timbre half (0-127) above 1.8x to blur consonant envelopes into mumbling">
              <div class="slider-head"><span>SLUR / MUMBLE (β)</span><output id="val-slur-amount">${formatSlurReadout(slurAmount)}</output></div>
              <input id="ctl-slur-amount" type="range" min="1.0" max="2.8" step="0.05" .value=${String(slurAmount)} @input=${(ev) => voiceLab.patchParams({ slurAmount: parseFloat(ev.target.value) })} />
            </div>
          </div>
        </div>

        <div class="embed-sliders">
          <div class="slider-ctrl">
            <div class="slider-head"><span>MUTATE GAIN (σ)</span><output id="val-embed-scale">${perturbScale.toFixed(2)}σ</output></div>
            <input id="ctl-embed-scale" type="range" min="0" max="4.0" step="0.05" .value=${String(perturbScale)} @input=${(ev) => voiceLab.patchParams({ perturbScale: parseFloat(ev.target.value) })} />
          </div>
          <div class="slider-ctrl">
            <div class="slider-head"><span>TIMBRE ↔ PROSODY</span><output id="val-embed-bias">${biasText}</output></div>
            <div class="bipolar-wrap">
              <input id="ctl-embed-bias" type="range" min="-1" max="1" step="0.05" .value=${String(timbreProsodyBias)} style=${bipolarStyle(timbreProsodyBias, -1, 1)} @input=${(ev) => voiceLab.patchParams({ timbreProsodyBias: parseFloat(ev.target.value) })} />
            </div>
          </div>
          <div class="slider-ctrl">
            <div class="slider-head"><span>SPEECH SPEED</span><output id="val-embed-speed">${speech.neuralSpeed.value.toFixed(2)}×</output></div>
            <input id="ctl-embed-speed" type="range" min="0.6" max="1.6" step="0.05" .value=${String(speech.neuralSpeed.value)} @input=${(ev) => speech.setSpeed(parseFloat(ev.target.value))} />
          </div>
          <div class="embed-toggles">
            <label class="toggle-inline" title="OFF (default) allows Out-of-Distribution vector growth &amp; deliberate vocal distortion; ON clamps magnitude back onto the normal human sphere">
              <input id="ctl-embed-norm" type="checkbox" .checked=${normLock} @change=${(ev) => voiceLab.patchParams({ normLock: ev.target.checked })} />
              <span>SPHERE CLAMP (SAFE)</span>
            </label>
            <span id="embed-telemetry" class="embed-telemetry${status.busy ? ' busy' : ''}">${status.message}</span>
          </div>
        </div>
      </div>
    </section>
  `;
};
