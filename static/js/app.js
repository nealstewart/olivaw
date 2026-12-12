/**
 * Main entry point for ROBOTVOICE — Digitakt II Speech Wavetable Studio.
 */

import { createAppContext, updateBipolarSlider } from './app/context.js';
import { initWavetableController } from './app/wavetable.js';
import { initSpeechControls } from './app/speech-controls.js';
import { initNeuralController } from './app/neural-controller.js';
import { initVoiceBank } from './app/voice-bank.js';
import { initVoiceLab } from './app/voice-lab.js';
import { initSynthControls } from './app/synth-controls.js';
import { initSequencer } from './app/sequencer.js';

const ctx = createAppContext();
const { el, state, engine, views, actions } = ctx;

// Initialize studio feature controllers
initWavetableController(ctx);
initSpeechControls(ctx);
initNeuralController(ctx);
initVoiceBank(ctx);
initVoiceLab(ctx);
initSynthControls(ctx);
initSequencer(ctx);

// ---- Telemetry ----
engine.onTelemetry = (t) => {
  views.wtView.setTelemetry(t.framePos, t.envVal);
  views.scopeView.setActiveFrame(t.activeFrame);
  views.lfoViews[0].setTelemetry(t.lfo1Phase, t.lfo1, t.lfo1Done);
  views.lfoViews[1].setTelemetry(t.lfo2Phase, t.lfo2, t.lfo2Done);
  el.lfoReadout0.textContent = `${t.lfo1 >= 0 ? '+' : ''}${t.lfo1.toFixed(2)}`;
  el.lfoReadout1.textContent = `${t.lfo2 >= 0 ? '+' : ''}${t.lfo2.toFixed(2)}`;
};

// ---- Resize ----
window.addEventListener('resize', () => {
  views.rawSampleView.render();
  views.wtView.render();
  views.scopeView.render();
  views.lfoViews[0].render();
  views.lfoViews[1].render();
  actions.drawAdsrPreview();
  views.planeIdentity2D.render();
  views.planeCharacter2D.render();
  views.mutatePad2D.render();
  views.embedDriftView.draw();
});

// ---- Studio Deck Tabs ----
const tabBtns = Array.from(document.querySelectorAll('.tab-btn'));
const tabPanes = Array.from(document.querySelectorAll('.tab-pane'));

function activateTab(tabId) {
  tabBtns.forEach((btn) => {
    const active = btn.dataset.tab === tabId;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  tabPanes.forEach((pane) => {
    pane.classList.toggle('active', pane.dataset.pane === tabId);
  });
  if (tabId === 'speech') {
    views.rawSampleView.render();
  } else if (tabId === 'wt') {
    views.wtView.render();
    views.scopeView.render();
  } else if (tabId === 'mod') {
    views.lfoViews[0].render();
    views.lfoViews[1].render();
    actions.drawAdsrPreview();
  } else if (tabId === 'embed') {
    views.planeIdentity2D.render();
    views.planeCharacter2D.render();
    views.mutatePad2D.render();
    actions.updateEmbedDrift();
  }
}

actions.activateTab = activateTab;

tabBtns.forEach((btn) => {
  btn.addEventListener('click', () => activateTab(btn.dataset.tab));
});

// Wire center-out fill on all static bipolar sliders (Formant Shift, LFO Depth, Tune)
document.querySelectorAll('.bipolar-wrap input[type="range"]').forEach((slider) => {
  updateBipolarSlider(slider);
  slider.addEventListener('input', () => updateBipolarSlider(slider));
});

// Initial boot
ctx.syncLastMidi(state.lastMidi);
ctx.updateStartFrameReadout();
actions.updateEmbedBannerVisibility();
actions.updateWavKnobVisibility();
actions.rebuildWavetable();
