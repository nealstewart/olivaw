/**
 * 04:SYNTH/LFO controls: Macros, Voice/Filter/Amp, ADSR canvas preview, and Dual LFOs.
 */

function formatTimeSec(s) {
  return s < 0.1 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(2)} s`;
}

export function initSynthControls(ctx) {
  const { el, state, engine, views, actions } = ctx;

  // ---- Macros ----
  el.formant.addEventListener('input', () => {
    state.formantShift = parseFloat(el.formant.value);
    el.valFormant.textContent = `${state.formantShift > 0 ? '+' : ''}${state.formantShift} st`;
    actions.scheduleRebuild();
  });
  el.bright.addEventListener('input', () => {
    state.brightness = parseFloat(el.bright.value);
    el.valBright.textContent = `${Math.round(state.brightness * 100)}%`;
    actions.scheduleRebuild();
  });
  el.grit.addEventListener('input', () => {
    state.consonantGrit = parseFloat(el.grit.value);
    el.valGrit.textContent = `${Math.round(state.consonantGrit * 100)}%`;
    actions.scheduleRebuild();
  });
  el.smooth.addEventListener('input', () => {
    state.smoothing = parseFloat(el.smooth.value);
    el.valSmooth.textContent = `${Math.round(state.smoothing * 100)}%`;
    actions.scheduleRebuild();
  });

  // ---- Voice / Filter / Amp ----
  el.interp.addEventListener('change', () => {
    engine.setParam({ interpolateFrames: el.interp.checked });
    if (el.scopeInterpBadge) {
      el.scopeInterpBadge.textContent = el.interp.checked ? 'SMOOTH (PREVIEW)' : 'STEPPED (DT2 GRID)';
    }
  });
  el.pos.addEventListener('input', () => {
    const v = parseFloat(el.pos.value);
    ctx.updateStartFrameReadout();
    engine.setParam({ basePos: v });
  });
  el.tune.addEventListener('input', () => {
    const v = parseInt(el.tune.value, 10);
    el.valTune.textContent = `${v > 0 ? '+' : ''}${v} st`;
    engine.setParam({ transposeSemi: v });
  });
  el.fltType.addEventListener('change', () => {
    engine.setParam({ filterType: el.fltType.value });
  });
  el.cutoff.addEventListener('input', () => {
    const v = parseFloat(el.cutoff.value);
    el.valCutoff.textContent = v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : `${Math.round(v)} Hz`;
    engine.setParam({ cutoffHz: v });
  });
  el.reso.addEventListener('input', () => {
    const v = parseFloat(el.reso.value);
    el.valReso.textContent = `${Math.round(v * 100)}%`;
    engine.setParam({ resonance: v });
  });

  function drawAdsrPreview() {
    const canvas = el.adsrCanvas;
    if (!canvas || !canvas.clientWidth || !canvas.clientHeight) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(120, Math.floor(canvas.clientWidth * dpr));
    const h = Math.max(48, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const c2d = canvas.getContext('2d');
    c2d.fillStyle = '#1a1c20';
    c2d.fillRect(0, 0, w, h);

    const padX = 8 * dpr;
    const padY = 8 * dpr;
    const pw = w - padX * 2;
    const ph = h - padY * 2;
    const { attackSec: a, decaySec: d, sustainLevel: s, releaseSec: r, gateSec: g } = engine.synthParams;
    const sustainHold = Math.max(0.08, g - (a + d));
    const totalT = Math.max(0.25, a + d + sustainHold + r);

    const x0 = padX;
    const xA = padX + (a / totalT) * pw;
    const xD = padX + ((a + d) / totalT) * pw;
    const xS = padX + ((a + d + sustainHold) / totalT) * pw;
    const xR = padX + pw;

    const yBot = padY + ph;
    const yTop = padY;
    const ySus = padY + (1 - s) * ph;

    // Fill
    c2d.beginPath();
    c2d.moveTo(x0, yBot);
    c2d.lineTo(xA, yTop);
    c2d.lineTo(xD, ySus);
    c2d.lineTo(xS, ySus);
    c2d.lineTo(xR, yBot);
    c2d.closePath();
    c2d.fillStyle = 'rgba(204, 68, 68, 0.18)';
    c2d.fill();

    // Curve stroke
    c2d.beginPath();
    c2d.moveTo(x0, yBot);
    c2d.lineTo(xA, yTop);
    c2d.lineTo(xD, ySus);
    c2d.lineTo(xS, ySus);
    c2d.lineTo(xR, yBot);
    c2d.strokeStyle = '#d44848';
    c2d.lineWidth = 1.8 * dpr;
    c2d.stroke();

    // Gate-off vertical marker
    c2d.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    c2d.lineWidth = 1;
    c2d.beginPath();
    c2d.moveTo(xS, padY);
    c2d.lineTo(xS, yBot);
    c2d.stroke();

    // Stage label
    c2d.font = `600 ${Math.round(9 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
    c2d.fillStyle = 'rgba(214, 217, 223, 0.72)';
    c2d.textAlign = 'right';
    c2d.textBaseline = 'top';
    c2d.fillText(`ADSR · GATE ${g.toFixed(2)}s`, w - 6 * dpr, 4 * dpr);
  }

  el.attack.addEventListener('input', () => {
    const v = parseFloat(el.attack.value);
    el.valAttack.textContent = formatTimeSec(v);
    engine.setParam({ attackSec: v });
    drawAdsrPreview();
  });
  el.decay.addEventListener('input', () => {
    const v = parseFloat(el.decay.value);
    el.valDecay.textContent = formatTimeSec(v);
    engine.setParam({ decaySec: v });
    drawAdsrPreview();
  });
  el.sustain.addEventListener('input', () => {
    const v = parseFloat(el.sustain.value);
    el.valSustain.textContent = `${Math.round(v * 100)}%`;
    engine.setParam({ sustainLevel: v });
    drawAdsrPreview();
  });
  el.release.addEventListener('input', () => {
    const v = parseFloat(el.release.value);
    el.valRelease.textContent = formatTimeSec(v);
    engine.setParam({ releaseSec: v });
    drawAdsrPreview();
  });
  el.gate.addEventListener('input', () => {
    const v = parseFloat(el.gate.value);
    el.valGate.textContent = `${v.toFixed(2)} s`;
    engine.setParam({ gateSec: v });
    drawAdsrPreview();
  });

  // ---- Dual LFOs ----
  [0, 1].forEach((idx) => {
    const mode = document.getElementById(`lfo${idx}-mode`);
    const wave = document.getElementById(`lfo${idx}-wave`);
    const dest = document.getElementById(`lfo${idx}-dest`);
    const sync = document.getElementById(`lfo${idx}-sync`);
    const depth = document.getElementById(`lfo${idx}-depth`);
    const hz = document.getElementById(`lfo${idx}-hz`);
    const valDepth = document.getElementById(`val-lfo${idx}-depth`);
    const valHz = document.getElementById(`val-lfo${idx}-hz`);
    const wrapHz = document.getElementById(`wrap-lfo${idx}-hz`);

    const updateHzVisibility = () => {
      wrapHz.classList.toggle('hidden', sync.value !== 'free');
    };
    updateHzVisibility();

    const syncView = () => views.lfoViews[idx].setConfig(engine.lfoConfigs[idx]);
    syncView();

    mode.addEventListener('change', () => { engine.setLfo(idx, { mode: mode.value }); syncView(); });
    wave.addEventListener('change', () => { engine.setLfo(idx, { wave: wave.value }); syncView(); });
    dest.addEventListener('change', () => { engine.setLfo(idx, { dest: dest.value }); syncView(); });
    sync.addEventListener('change', () => {
      engine.setLfo(idx, { sync: sync.value });
      if (idx === 0 && sync.value !== 'free' && state.autoFitLfo) {
        state.autoFitLfo = false;
        if (el.ctlAutoFitLfo) el.ctlAutoFitLfo.checked = false;
      }
      updateHzVisibility();
      syncView();
    });
    depth.addEventListener('input', () => {
      const v = parseFloat(depth.value);
      valDepth.textContent = `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`;
      engine.setLfo(idx, { depth: v });
      syncView();
    });
    hz.addEventListener('input', () => {
      const v = parseFloat(hz.value);
      valHz.textContent = `${v.toFixed(1)} Hz`;
      if (sync.value !== 'free') {
        sync.value = 'free';
        updateHzVisibility();
      }
      engine.setLfo(idx, { sync: 'free', freeHz: v });
      syncView();
    });
  });

  ctx.actions.drawAdsrPreview = drawAdsrPreview;
}
