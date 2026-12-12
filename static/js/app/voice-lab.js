/**
 * 02:VOICE LAB controller:
 * Multi-2D Qualitative Axis Deck, 2D Alien Mutate Pad, Vocoder Regimes,
 * and 256-D Differential Drift Monitor.
 */

import { computeEmbeddingPreview, compareEmbeddings } from '../neural-wt.js';
import { EmbedDriftView } from '../visualizers.js';
import { VOICE_SEMANTIC_META, VOICE_256_MAP } from '../voice-vectors.js';
import {
  QualitativePlane2D,
  MutatePad2D,
  getVoicePos5D,
  solveSemanticBlend5D,
} from '../voice-axes-2d.js';
import { shortVoiceName, updateBipolarSlider } from './context.js';

const fmtSigned = (n) => `${n >= 0 ? '+' : ''}${n.toFixed(2)}`;

function formatProsodyCarrierReadout(alpha) {
  if (alpha < -0.05) return `${alpha.toFixed(2)}× COLLAPSE`;
  if (alpha <= 0.18) return `${alpha.toFixed(2)}× ROBOTIC`;
  if (alpha < 0.75) return `${alpha.toFixed(2)}× FLAT`;
  if (alpha <= 1.25) return `${alpha.toFixed(2)}× HUMAN`;
  if (alpha <= 1.80) return `${alpha.toFixed(2)}× DRAMATIC`;
  return `${alpha.toFixed(2)}× STRETCH`;
}

function formatMetallicReadout(m) {
  if (m < 0.08) return '0.00 CLEAN';
  if (m < 1.4) return `+${m.toFixed(2)} METALLIC`;
  if (m < 2.6) return `+${m.toFixed(2)} DSP COMB`;
  return `+${m.toFixed(2)} RINGING`;
}

function formatSlurReadout(beta) {
  if (beta < 1.08) return `${beta.toFixed(2)}× CRISP`;
  if (beta < 1.75) return `${beta.toFixed(2)}× SOFT`;
  if (beta < 2.25) return `${beta.toFixed(2)}× SLURRED`;
  return `${beta.toFixed(2)}× MUMBLE`;
}

function formatConstellationReadout(blend) {
  if (!blend) return 'Adam 100%';
  const top = (blend.voiceWeights || []).slice(0, 3);
  const parts = top
    .filter((vw, idx) => vw.weight >= 0.08 || idx === 0)
    .map((vw) => `${vw.name} ${Math.round(vw.weight * 100)}%`);
  const ood = blend.oodRadius > 1.05 ? ` · ${blend.oodRadius.toFixed(2)}× OOD` : '';
  return `${parts.join(' + ')}${ood}`;
}

export function initVoiceLab(ctx) {
  const { el, state, runtime, views, actions } = ctx;

  const rangeBtns = Array.from(document.querySelectorAll('.range-btn'));
  const charYBtns = Array.from(document.querySelectorAll('.char-y-btn'));
  const regimeBtns = Array.from(document.querySelectorAll('.regime-btn'));

  const embedDriftView = new EmbedDriftView(document.getElementById('canvas-embed-drift'));
  views.embedDriftView = embedDriftView;

  function syncVocoderSlidersFromState() {
    const { prosodyScale, metallicRing, slurAmount } = state.embed;
    if (el.ctlProsodyScale) el.ctlProsodyScale.value = String(prosodyScale);
    if (el.valProsodyScale) el.valProsodyScale.textContent = formatProsodyCarrierReadout(prosodyScale);
    if (el.ctlMetallicRing) el.ctlMetallicRing.value = String(metallicRing);
    if (el.valMetallicRing) el.valMetallicRing.textContent = formatMetallicReadout(metallicRing);
    if (el.ctlSlurAmount) el.ctlSlurAmount.value = String(slurAmount);
    if (el.valSlurAmount) el.valSlurAmount.textContent = formatSlurReadout(slurAmount);
  }

  function syncRangeButtons() {
    const cur = state.embed.maxRange ?? 2.6;
    rangeBtns.forEach((b) => {
      const r = parseFloat(b.dataset.range);
      b.classList.toggle('active', Math.abs(r - cur) < 0.16);
    });
  }

  function markEmbedDirty() {
    if (runtime.isRecallingVoice) return;
    ctx.updateNeuralDirtyState();
  }

  function buildCurrentEmbedConfig() {
    return {
      dialect: state.neuralDialect,
      voiceWeights: state.embed.voiceWeights,
      semanticExtrude: state.embed.semanticExtrude,
      mutateVec: state.embed.mutateVec,
      perturbScale: state.embed.perturbScale,
      prosodyScale: state.embed.prosodyScale,
      metallicRing: state.embed.metallicRing,
      slurAmount: state.embed.slurAmount,
      timbreProsodyBias: state.embed.timbreProsodyBias,
      normLock: state.embed.normLock,
      seed: state.embed.seed,
    };
  }

  function updateCharacterReadout() {
    if (!el.valXyCharacter) return;
    const p = state.embed.pos5d;
    if (state.embed.charYMode === 'rhotic') {
      el.valXyCharacter.textContent = `BRT ${fmtSigned(p[2])} · RHO ${fmtSigned(p[4])}`;
    } else {
      el.valXyCharacter.textContent = `BRT ${fmtSigned(p[2])} · EXP ${fmtSigned(p[3])}`;
    }
  }

  function handleRangeChange(nextRange) {
    state.embed.maxRange = Math.max(1.2, Math.min(4.5, Number(nextRange) || 2.6));
    planeIdentity2D.setState({ maxRange: state.embed.maxRange });
    planeCharacter2D.setState({ maxRange: state.embed.maxRange });
    syncRangeButtons();
  }

  function handlePlanePinSelect(pin) {
    if (!pin) return;
    if (pin.kind === 'custom') {
      actions.recallCustomVoiceById(pin.id);
      return;
    }
    if (pin.kind === 'stock') {
      runtime.activeCustomVoiceId = null;
      runtime.isRecallingVoice = true;
      try {
        snapToStockVoice5D(pin.id, false);
        mutatePad2D.reset(true);
      } finally {
        runtime.isRecallingVoice = false;
      }
      const latest = actions.findLatestSampleForStockVoice(pin.id);
      if (latest) {
        actions.activateSampleAudio(latest, true);
        if (latest.text === state.text) runtime.lastRenderedSig = ctx.computeNeuralSourceSig();
        ctx.setNeuralStatus(`VOICE: ${shortVoiceName(pin.id)} · LOADED ${latest.displayLabel}`, false);
      } else {
        runtime.activeWavId = null;
        ctx.setNeuralStatus(`SNAP TO VOICE: ${shortVoiceName(pin.id)}`, false);
      }
      actions.syncVoiceAndWavDropdowns();
      updateEmbedDrift();
      ctx.updateNeuralDirtyState();
    }
  }

  const planeIdentity2D = new QualitativePlane2D(document.getElementById('canvas-xy-identity'), {
    axisIndices: [0, 1],
    xNegLabel: '← MASCULINE',
    xPosLabel: 'FEMININE →',
    yNegLabel: '↓ US ACCENT',
    yPosLabel: '↑ UK ACCENT',
    quadLabels: ['UK · MASC', 'UK · FEM', 'US · MASC', 'US · FEM'],
    showLegend: true,
    onMove2D: (gx, ay) => {
      const p = state.embed.pos5d;
      applyPos5D([gx, ay, p[2], p[3], p[4]], true);
    },
    onSelectPin: handlePlanePinSelect,
    onHoverPin: (pin) => planeCharacter2D.setExternalHoverId(pin?.id || null),
    onRangeWheel: handleRangeChange,
    onCommitCustom: () => {
      actions.saveCurrentCustomVoice();
      ctx.updateNeuralDirtyState();
    },
  });

  const planeCharacter2D = new QualitativePlane2D(document.getElementById('canvas-xy-character'), {
    axisIndices: [2, 3],
    xNegLabel: '← DEEP / DARK',
    xPosLabel: 'BRIGHT / AIRY →',
    yNegLabel: '↓ CALM / EVEN',
    yPosLabel: '↑ EXPRESSIVE',
    quadLabels: ['DARK · EXPR', 'BRIGHT · EXPR', 'DARK · CALM', 'BRIGHT · CALM'],
    showLegend: false,
    onMove2D: (bx, yVal) => {
      const p = state.embed.pos5d;
      if (state.embed.charYMode === 'rhotic') {
        applyPos5D([p[0], p[1], bx, p[3], yVal], true);
      } else {
        applyPos5D([p[0], p[1], bx, yVal, p[4]], true);
      }
    },
    onSelectPin: handlePlanePinSelect,
    onHoverPin: (pin) => planeIdentity2D.setExternalHoverId(pin?.id || null),
    onRangeWheel: handleRangeChange,
    onCommitCustom: () => {
      actions.saveCurrentCustomVoice();
      ctx.updateNeuralDirtyState();
    },
  });

  const mutatePad2D = new MutatePad2D(document.getElementById('canvas-xy-mutate'), {
    onChange: (v) => {
      state.embed.mutateVec = v;
      const effSig = v.mag * state.embed.perturbScale;
      if (el.valOrbMutate) el.valOrbMutate.textContent = `${effSig.toFixed(2)}σ`;
      if (el.subOrbMutate) {
        el.subOrbMutate.textContent = `M1 ${fmtSigned(v.x)} · M2 ${fmtSigned(v.y)} · TAIL SVD`;
      }
      if (!runtime.isRecallingVoice) {
        markEmbedDirty();
        updateEmbedDrift();
      }
    },
  });

  views.planeIdentity2D = planeIdentity2D;
  views.planeCharacter2D = planeCharacter2D;
  views.mutatePad2D = mutatePad2D;

  function setCharacterPlaneYMode(mode) {
    const isRhotic = mode === 'rhotic';
    state.embed.charYMode = isRhotic ? 'rhotic' : 'energy';
    charYBtns.forEach((b) => b.classList.toggle('active', b.dataset.y === state.embed.charYMode));
    if (el.titleXyCharacter) {
      el.titleXyCharacter.textContent = isRhotic ? '02 · TIMBRE × RHOTIC' : '02 · TIMBRE × PROS';
    }
    planeCharacter2D.setAxisSpec(
      isRhotic
        ? {
            axisIndices: [2, 4],
            yNegLabel: '↓ NON-RHOTIC (OPEN F3)',
            yPosLabel: '↑ HYPER-RHOTIC (F3 CURL)',
            quadLabels: ['DARK · RHOTIC', 'BRIGHT · RHOTIC', 'DARK · NON-RHO', 'BRIGHT · NON-RHO'],
          }
        : {
            axisIndices: [2, 3],
            yNegLabel: '↓ CALM / EVEN',
            yPosLabel: '↑ EXPRESSIVE',
            quadLabels: ['DARK · EXPR', 'BRIGHT · EXPR', 'DARK · CALM', 'BRIGHT · CALM'],
          }
    );
    updateCharacterReadout();
  }

  function applyPos5D(next5d, emit = true) {
    if (!Array.isArray(next5d) || next5d.length < 4) return;
    const lim = 4.5;
    state.embed.pos5d = [
      Math.max(-lim, Math.min(lim, next5d[0] ?? 0)),
      Math.max(-lim, Math.min(lim, next5d[1] ?? 0)),
      Math.max(-lim, Math.min(lim, next5d[2] ?? 0)),
      Math.max(-lim, Math.min(lim, next5d[3] ?? 0)),
      Math.max(-lim, Math.min(lim, next5d[4] ?? 0)),
    ];
    const maxCoord = Math.max(...state.embed.pos5d.map(Math.abs));
    if (maxCoord > state.embed.maxRange * 0.96) {
      state.embed.maxRange = Math.min(4.5, Math.ceil(maxCoord * 10) / 10 + 0.2);
    }

    const blend = solveSemanticBlend5D(state.embed.pos5d, state.embed.includeWorld);
    state.embed.voiceWeights = blend.voiceWeights;
    state.embed.semanticExtrude = blend.semanticExtrude;
    state.embed.oodRadius = blend.oodRadius;
    state.neuralVoice = blend.primaryVoice;

    if (el.valConstellationBlend) {
      el.valConstellationBlend.textContent = formatConstellationReadout(blend);
    }
    if (el.valXyIdentity) {
      el.valXyIdentity.textContent = `GEN ${fmtSigned(state.embed.pos5d[0])} · ACC ${fmtSigned(state.embed.pos5d[1])}`;
    }
    updateCharacterReadout();

    const shared = {
      pos5d: state.embed.pos5d,
      blend,
      maxRange: state.embed.maxRange,
      includeWorld: state.embed.includeWorld,
    };
    planeIdentity2D.setState(shared);
    planeCharacter2D.setState(shared);
    syncRangeButtons();

    if (emit && !runtime.isRecallingVoice) {
      if (!runtime.activeCustomVoiceId) {
        if (el.neuralVoice && el.neuralVoice.value !== state.neuralVoice) {
          el.neuralVoice.value = state.neuralVoice;
        }
        if (el.embedVoiceA && el.embedVoiceA.value !== state.neuralVoice) {
          el.embedVoiceA.value = state.neuralVoice;
        }
      }
      markEmbedDirty();
      updateEmbedDrift();
    }
  }

  function snapToStockVoice5D(voiceId, emit = true) {
    const found = VOICE_SEMANTIC_META.find((m) => m.id === voiceId);
    if (!found) return;
    if (found.world && !state.embed.includeWorld) {
      state.embed.includeWorld = true;
      if (el.ctlWorldVoices) el.ctlWorldVoices.checked = true;
    }
    applyPos5D(getVoicePos5D(found), emit);
  }

  function syncCustomPinsOnMap() {
    const pins = runtime.customVoices.map((cv) => ({
      id: cv.id,
      label: `◆ ${cv.shortPin}`,
      vec256: cv.vec,
    }));
    planeIdentity2D.setState({ customPins: pins });
    planeCharacter2D.setState({ customPins: pins });
  }

  function updateEmbedDrift() {
    const preview = computeEmbeddingPreview({
      voiceA: state.neuralVoice,
      embedConfig: buildCurrentEmbedConfig(),
    });

    const vsBase = compareEmbeddings(preview.baseStyle, preview.style);
    const vsPrev = runtime.lastGenVec ? compareEmbeddings(runtime.lastGenVec, preview.style) : null;

    const usePrev = runtime.driftRefMode === 'prev' && vsPrev;
    const active = usePrev ? vsPrev : vsBase;
    const activeRefVec = usePrev ? runtime.lastGenVec : preview.baseStyle;

    embedDriftView.setData({
      refVec: activeRefVec,
      delta: active.delta,
      refSigma: active.refSigma,
      angleDeg: active.angleDeg,
    });

    if (el.driftMain) {
      el.driftMain.textContent = `Δ ${active.deltaSigma.toFixed(2)}σ · ${active.angleDeg.toFixed(1)}°`;
    }
    if (el.driftSplit) {
      el.driftSplit.textContent = `T ${active.timbreSigma.toFixed(2)}σ | P ${active.prosodySigma.toFixed(2)}σ`;
    }
    if (el.driftPrev) {
      if (vsPrev) {
        el.driftPrev.textContent = `VS PREV: ${vsPrev.deltaSigma.toFixed(2)}σ · ${vsPrev.angleDeg.toFixed(0)}°`;
        el.driftPrev.classList.toggle('moved', vsPrev.deltaSigma > 0.02);
      } else {
        el.driftPrev.textContent = 'VS PREV: —';
        el.driftPrev.classList.remove('moved');
      }
    }
    if (el.btnDriftRef) {
      el.btnDriftRef.textContent = usePrev ? 'REF: LAST GEN' : 'REF: BASE';
    }
    if (el.driftZone) {
      const ood = state.embed.oodRadius || 0;
      const mutSigma = (state.embed.mutateVec?.mag || 0) * (state.embed.perturbScale || 0);
      const pScale = state.embed.prosodyScale ?? 1.0;
      const mRing = state.embed.metallicRing ?? 0.0;
      const slur = state.embed.slurAmount ?? 1.0;
      let zone = 'IN-DIST (HUMAN)';
      let cls = '';
      if (pScale < -0.05) {
        zone = 'PROSODY COLLAPSE';
        cls = 'mutant';
      } else if (mRing >= 1.5) {
        zone = `METALLIC DSP (+${mRing.toFixed(1)})`;
        cls = 'mutant';
      } else if (slur >= 1.85) {
        zone = `SLUR MUMBLE (${slur.toFixed(1)}×)`;
        cls = 'mutant';
      } else if (pScale <= 0.22) {
        zone = 'ROBOTIC MONOTONE';
        cls = 'distinct';
      } else if (!state.embed.normLock && (ood >= 1.85 || mutSigma >= 1.8 || active.deltaSigma >= 1.9)) {
        zone = `EXTREME DISTORT (${Math.max(ood, 1 + mutSigma * 0.5).toFixed(1)}×)`;
        cls = 'mutant';
      } else if (!state.embed.normLock && (ood > 1.05 || mutSigma >= 0.85 || active.deltaSigma >= 1.15)) {
        zone = `OUT-OF-DIST (${Math.max(ood, 1.1).toFixed(2)}×)`;
        cls = 'mutant';
      } else if ((state.embed.voiceWeights?.length || 0) > 1 || active.deltaSigma >= 0.35) {
        zone = 'IN-DIST BLEND';
        cls = 'distinct';
      } else if (active.angleDeg >= 1.5 || active.deltaSigma >= 0.04) {
        zone = 'IN-DIST (HUMAN)';
        cls = 'natural';
      }
      el.driftZone.textContent = zone;
      el.driftZone.className = `drift-zone-pill${cls ? ' ' + cls : ''}`;
    }

    const pool = state.embed.includeWorld
      ? VOICE_SEMANTIC_META
      : VOICE_SEMANTIC_META.filter((m) => !m.world);
    let bestLabel = shortVoiceName(state.neuralVoice);
    let bestAngle = Infinity;

    for (const m of pool) {
      const v256 = VOICE_256_MAP.get(m.id);
      if (!v256) continue;
      const cmp = compareEmbeddings(v256, preview.style);
      if (cmp.angleDeg < bestAngle) {
        bestAngle = cmp.angleDeg;
        bestLabel = m.name;
      }
    }
    for (const cv of runtime.customVoices) {
      const cmp = compareEmbeddings(cv.vec, preview.style);
      if (cmp.angleDeg < bestAngle) {
        bestAngle = cmp.angleDeg;
        bestLabel = cv.shortPin;
      }
    }

    if (el.driftNear) {
      const isMatch = bestAngle < 12;
      el.driftNear.textContent = `${isMatch ? '≈ ' : 'NEAR: '}${bestLabel} · ${bestAngle.toFixed(0)}°`;
      el.driftNear.classList.toggle('match', isMatch);
    }
  }

  // ---- Event Wiring: Planes, Regimes, Drift & Sliders ----
  if (el.btnDriftRef) {
    el.btnDriftRef.addEventListener('click', () => {
      if (!runtime.lastGenVec) {
        runtime.driftRefMode = 'base';
        updateEmbedDrift();
        return;
      }
      runtime.driftRefMode = runtime.driftRefMode === 'base' ? 'prev' : 'base';
      updateEmbedDrift();
    });
  }

  if (el.embedVoiceA) {
    el.embedVoiceA.addEventListener('change', () => {
      const vid = el.embedVoiceA.value;
      if (state.engineMode !== 'neural') actions.setEngineMode('neural');
      runtime.activeCustomVoiceId = null;
      runtime.isRecallingVoice = true;
      try {
        snapToStockVoice5D(vid, false);
        mutatePad2D.reset(true);
      } finally {
        runtime.isRecallingVoice = false;
      }
      const latest = actions.findLatestSampleForStockVoice(vid);
      if (latest) {
        actions.activateSampleAudio(latest, true);
        if (latest.text === state.text) runtime.lastRenderedSig = ctx.computeNeuralSourceSig();
        ctx.setNeuralStatus(`VOICE: ${shortVoiceName(vid)} · LOADED ${latest.displayLabel}`, false);
      } else {
        runtime.activeWavId = null;
        ctx.setNeuralStatus(`SNAP TO VOICE: ${shortVoiceName(vid)}`, false);
      }
      actions.syncVoiceAndWavDropdowns();
      updateEmbedDrift();
      ctx.updateNeuralDirtyState();
    });
  }

  charYBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      setCharacterPlaneYMode(btn.dataset.y || 'energy');
    });
  });

  if (el.btnCenterIdentity) {
    el.btnCenterIdentity.addEventListener('click', () => {
      const p = state.embed.pos5d;
      applyPos5D([0, 0, p[2], p[3], p[4]], true);
    });
  }
  if (el.btnCenterCharacter) {
    el.btnCenterCharacter.addEventListener('click', () => {
      const p = state.embed.pos5d;
      if (state.embed.charYMode === 'rhotic') {
        applyPos5D([p[0], p[1], 0, p[3], 0], true);
      } else {
        applyPos5D([p[0], p[1], 0, 0, p[4]], true);
      }
    });
  }

  rangeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      handleRangeChange(parseFloat(btn.dataset.range) || 2.6);
    });
  });

  if (el.ctlWorldVoices) {
    el.ctlWorldVoices.addEventListener('change', () => {
      state.embed.includeWorld = el.ctlWorldVoices.checked;
      applyPos5D(state.embed.pos5d, true);
      actions.syncVoiceAndWavDropdowns();
    });
  }

  if (el.btnMutateZero) {
    el.btnMutateZero.addEventListener('click', () => {
      mutatePad2D.reset(true);
      ctx.setNeuralStatus('2D ALIEN MUTATE ZEROED', false);
    });
  }

  if (el.ctlProsodyScale) {
    el.ctlProsodyScale.addEventListener('input', () => {
      state.embed.prosodyScale = parseFloat(el.ctlProsodyScale.value);
      if (el.valProsodyScale) el.valProsodyScale.textContent = formatProsodyCarrierReadout(state.embed.prosodyScale);
      markEmbedDirty();
      updateEmbedDrift();
    });
  }
  if (el.ctlMetallicRing) {
    el.ctlMetallicRing.addEventListener('input', () => {
      state.embed.metallicRing = parseFloat(el.ctlMetallicRing.value);
      if (el.valMetallicRing) el.valMetallicRing.textContent = formatMetallicReadout(state.embed.metallicRing);
      markEmbedDirty();
      updateEmbedDrift();
    });
  }
  if (el.ctlSlurAmount) {
    el.ctlSlurAmount.addEventListener('input', () => {
      state.embed.slurAmount = parseFloat(el.ctlSlurAmount.value);
      if (el.valSlurAmount) el.valSlurAmount.textContent = formatSlurReadout(state.embed.slurAmount);
      markEmbedDirty();
      updateEmbedDrift();
    });
  }

  regimeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const reg = btn.dataset.regime;
      if (reg === 'human') {
        state.embed.prosodyScale = 1.0;
        state.embed.metallicRing = 0.0;
        state.embed.slurAmount = 1.0;
        ctx.setNeuralStatus('REGIME: HUMAN 1.0× · NATURAL PROSODY & CLEAN TIMBRE', false);
      } else if (reg === 'robot') {
        state.embed.prosodyScale = 0.0;
        state.embed.metallicRing = 0.0;
        state.embed.slurAmount = 1.0;
        ctx.setNeuralStatus('REGIME: ROBOT MONOTONE (PROSODY CARRIER 0.0× · PITCH VARIANCE HALVED)', false);
      } else if (reg === 'metallic') {
        state.embed.prosodyScale = 0.25;
        state.embed.metallicRing = 2.8;
        state.embed.slurAmount = 1.0;
        ctx.setNeuralStatus('REGIME: METALLIC DSP COMB RINGING (TAIL SVD +2.80 · FLAT PROSODY)', false);
      } else if (reg === 'mumble') {
        state.embed.prosodyScale = 0.85;
        state.embed.metallicRing = 0.0;
        state.embed.slurAmount = 2.45;
        ctx.setNeuralStatus('REGIME: SLURRED CONSONANT MUMBLE (TIMBRE OVERDRIVE 2.45×)', false);
      } else if (reg === 'collapse') {
        state.embed.prosodyScale = -0.25;
        state.embed.metallicRing = 0.6;
        state.embed.slurAmount = 1.35;
        ctx.setNeuralStatus('REGIME: TIME-WARPED PROSODY COLLAPSE (NEGATIVE CARRIER -0.25×)', false);
      }
      syncVocoderSlidersFromState();
      markEmbedDirty();
      updateEmbedDrift();
    });
  });

  el.btnEmbedGen.addEventListener('click', () => actions.runNeuralGenerate());
  el.btnEmbedRaw.addEventListener('click', () => actions.playRawTts());
  el.btnEmbedSeed.addEventListener('click', () => {
    state.embed.seed = Math.floor(1000 + Math.random() * 8999);
    markEmbedDirty();
    ctx.setNeuralStatus(`NEW MUTATE BASIS SEED #${state.embed.seed} · READY`, false);
    updateEmbedDrift();
  });
  el.btnEmbedReset.addEventListener('click', () => {
    runtime.activeCustomVoiceId = null;
    state.embed.perturbScale = 1.5;
    state.embed.prosodyScale = 1.0;
    state.embed.metallicRing = 0.0;
    state.embed.slurAmount = 1.0;
    state.embed.timbreProsodyBias = 0.0;
    state.embed.normLock = false;
    state.neuralSpeed = 1.0;
    ctx.syncDialectInputs('auto');
    syncVocoderSlidersFromState();
    el.ctlEmbedScale.value = '1.5';
    el.valEmbedScale.textContent = '1.50σ';
    el.ctlEmbedBias.value = '0';
    el.valEmbedBias.textContent = 'BALANCED';
    updateBipolarSlider(el.ctlEmbedBias);
    el.ctlEmbedNorm.checked = false;
    ctx.syncSpeedInputs(1.0);
    runtime.isRecallingVoice = true;
    try {
      mutatePad2D.reset(true);
      snapToStockVoice5D(state.neuralVoice, false);
    } finally {
      runtime.isRecallingVoice = false;
    }
    actions.syncVoiceAndWavDropdowns();
    markEmbedDirty();
    ctx.setNeuralStatus(`2D AXES & REGIMES RESET TO ${shortVoiceName(state.neuralVoice).toUpperCase()}`, false);
    updateEmbedDrift();
  });

  el.ctlEmbedScale.addEventListener('input', () => {
    const v = parseFloat(el.ctlEmbedScale.value);
    state.embed.perturbScale = v;
    el.valEmbedScale.textContent = `${v.toFixed(2)}σ`;
    if (el.valOrbMutate) {
      el.valOrbMutate.textContent = `${(state.embed.mutateVec.mag * v).toFixed(2)}σ`;
    }
    markEmbedDirty();
    updateEmbedDrift();
  });
  el.ctlEmbedBias.addEventListener('input', () => {
    const v = parseFloat(el.ctlEmbedBias.value);
    state.embed.timbreProsodyBias = v;
    el.valEmbedBias.textContent = Math.abs(v) < 0.05 ? 'BALANCED' : (v < 0 ? `TIMBRE ${Math.round(-v * 100)}%` : `PROSODY ${Math.round(v * 100)}%`);
    markEmbedDirty();
    updateEmbedDrift();
  });
  el.ctlEmbedSpeed.addEventListener('input', () => {
    ctx.syncSpeedInputs(parseFloat(el.ctlEmbedSpeed.value));
    markEmbedDirty();
  });
  el.ctlEmbedNorm.addEventListener('change', () => {
    state.embed.normLock = el.ctlEmbedNorm.checked;
    markEmbedDirty();
    updateEmbedDrift();
  });

  Object.assign(ctx.actions, {
    buildCurrentEmbedConfig,
    syncVocoderSlidersFromState,
    syncRangeButtons,
    setCharacterPlaneYMode,
    applyPos5D,
    snapToStockVoice5D,
    syncCustomPinsOnMap,
    updateEmbedDrift,
  });

  actions.syncVoiceAndWavDropdowns();
  syncVocoderSlidersFromState();
  applyPos5D(state.embed.pos5d, false);
  updateEmbedDrift();
}
