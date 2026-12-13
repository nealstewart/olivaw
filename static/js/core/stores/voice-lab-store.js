/**
 * Tab 02 256-D Kokoro Voice Lab Store (`voiceLab`):
 * 5D semantic coordinates, OOD range, vocoder character regimes, 2D Alien Mutate pad,
 * 16-slot Custom Voice bank, and auto-memoized `computed` projections (`planeBlend`,
 * `customPins`, `embedConfig`, `isModified`, `sourceSig`, `isDirty`, `drift`).
 */

import { VOICE_SEMANTIC_META, VOICE_256_MAP } from '../../voice-vectors.js';
import { getVoicePos5D, solveSemanticBlend5D } from '../../voice-axes-2d.js';
import {
  WORLD_NEURAL_VOICES,
  computeEmbeddingPreview,
  compareEmbeddings,
} from '../../neural-wt.js';
import { cosineAngleDeg } from '../../math/linalg.js';
import { clamp } from '../fp.js';
import { signal, computed, batch } from '../signals.js';
import { shortVoiceName, formatCustomVoiceLabel } from '../selectors.js';

const REGIME_PRESETS = {
  human:    { prosodyScale: 1.0,   metallicRing: 0.0, slurAmount: 1.0  },
  robot:    { prosodyScale: 0.0,   metallicRing: 0.0, slurAmount: 1.0  },
  metallic: { prosodyScale: 0.12,  metallicRing: 8.8, slurAmount: 1.0  },
  mumble:   { prosodyScale: 0.85,  metallicRing: 0.0, slurAmount: 2.45 },
  collapse: { prosodyScale: -0.25, metallicRing: 0.6, slurAmount: 1.35 },
};

const REGIME_STATUS = {
  human:    'REGIME: HUMAN 1.0× · NATURAL PROSODY & CLEAN TIMBRE',
  robot:    'REGIME: ROBOT MONOTONE (PROSODY CARRIER 0.0× · PITCH VARIANCE HALVED)',
  metallic: 'REGIME: METALLIC DSP CYBORG RING (NULLSPACE SVD +8.8 · ROBOT PROSODY)',
  mumble:   'REGIME: SLURRED CONSONANT MUMBLE (TIMBRE OVERDRIVE 2.45×)',
  collapse: 'REGIME: TIME-WARPED PROSODY COLLAPSE (NEGATIVE CARRIER -0.25×)',
};

export function createVoiceLabStore({ ui, speech, samples }) {
  const adamMeta = VOICE_SEMANTIC_META.find((m) => m.id === 'am_adam') || VOICE_SEMANTIC_META[0];
  const defaultPos5D = getVoicePos5D(adamMeta);

  const pos5d = signal([...defaultPos5D]);
  const charYMode = signal('energy'); // 'energy' | 'rhotic'
  const maxRange = signal(2.6);
  const includeWorld = signal(false);
  const voiceWeights = signal([{ id: 'am_adam', name: 'Adam', weight: 1.0 }]);
  const semanticExtrude = signal({ gender: 0, accent: 0, weight: 0, energy: 0, rhotic: 0 });
  const oodRadius = signal(Math.max(...defaultPos5D.map(Math.abs)));
  const mutateVec = signal({ x: 0, y: 0, z: 0, mag: 0 });
  const perturbScale = signal(1.5);
  const prosodyScale = signal(1.0);
  const metallicRing = signal(0.0);
  const slurAmount = signal(1.0);
  const timbreProsodyBias = signal(0.0);
  const normLock = signal(false);
  const seed = signal(1337);
  const hoveredPinId = signal(null);
  const driftRefMode = signal('base'); // 'base' | 'prev'

  const customVoices = signal([]);
  const customVoiceCounter = signal(0);
  const activeCustomVoiceId = signal(null);

  const showWorldVoices = computed(() =>
    includeWorld.value || WORLD_NEURAL_VOICES.some((v) => v.id === speech.neuralVoice.value)
  );

  const embedConfig = computed(() => ({
    dialect: speech.neuralDialect.value,
    voiceWeights: voiceWeights.value,
    semanticExtrude: semanticExtrude.value,
    mutateVec: mutateVec.value,
    perturbScale: perturbScale.value,
    prosodyScale: prosodyScale.value,
    metallicRing: metallicRing.value,
    slurAmount: slurAmount.value,
    timbreProsodyBias: timbreProsodyBias.value,
    normLock: normLock.value,
    seed: seed.value,
  }));

  const isModified = computed(() => {
    const vw = voiceWeights.value;
    const vId = speech.neuralVoice.value;
    const ext = semanticExtrude.value || {};
    const mv = mutateVec.value;
    const pScale = prosodyScale.value;
    const mRing = metallicRing.value;
    const slur = slurAmount.value;
    const pGain = perturbScale.value;

    const isMulti = (vw?.length || 0) > 1;
    const isMismatch = (vw?.[0]?.id || vId) !== vId;
    const hasExtrude = Object.values(ext).some((v) => Math.abs(v || 0) > 0.015);
    const hasMutate = (mv?.mag || 0) > 0.01 && (pGain || 0) > 0.01;
    const hasVocoderDistort =
      Math.abs((pScale ?? 1.0) - 1.0) > 0.02 ||
      Math.abs(mRing || 0) > 0.02 ||
      Math.abs((slur ?? 1.0) - 1.0) > 0.02;
    return isMulti || isMismatch || hasExtrude || hasMutate || hasVocoderDistort;
  });

  const sourceSig = computed(() => {
    const r = (n) => Number(n || 0).toFixed(2);
    const mv = mutateVec.value;
    return [
      (speech.text.value || '').trim().toLowerCase(),
      speech.neuralDialect.value,
      r(speech.neuralSpeed.value),
      speech.neuralVoice.value,
      ...pos5d.value.map(r),
      r(mv.x), r(mv.y),
      r(perturbScale.value),
      r(prosodyScale.value), r(metallicRing.value), r(slurAmount.value),
      r(timbreProsodyBias.value),
      normLock.value ? '1' : '0',
      String(seed.value),
    ].join('|');
  });

  const isDirty = computed(() =>
    speech.engineMode.value === 'neural' &&
    speech.lastRenderedSig.value !== null &&
    sourceSig.value !== speech.lastRenderedSig.value
  );

  // Attach convenient alias onto `speech` as well
  speech.isNeuralDirty = isDirty;

  const customPins = computed(() =>
    customVoices.value.map((cv) => ({
      id: cv.id,
      label: `◆ ${cv.shortPin}`,
      vec256: cv.vec,
    }))
  );

  const planeBlend = computed(() => ({
    primaryVoice: speech.neuralVoice.value,
    voiceWeights: voiceWeights.value,
    semanticExtrude: semanticExtrude.value,
    oodRadius: oodRadius.value,
  }));

  const drift = computed(() => {
    const voiceA = speech.neuralVoice.value;
    const cfg = embedConfig.value;
    const prevVec = samples.lastGenVec.value;
    const refMode = driftRefMode.value;
    const ood = oodRadius.value || 0;
    const worldOn = includeWorld.value;
    const cvs = customVoices.value;

    const preview = computeEmbeddingPreview({ voiceA, embedConfig: cfg });
    const vsBase = compareEmbeddings(preview.baseStyle, preview.style);
    const vsPrev = prevVec ? compareEmbeddings(prevVec, preview.style) : null;

    const usePrev = refMode === 'prev' && Boolean(vsPrev);
    const active = usePrev ? vsPrev : vsBase;
    const activeRefVec = usePrev ? prevVec : preview.baseStyle;

    const mutSigma = (cfg.mutateVec?.mag || 0) * (cfg.perturbScale || 0);
    const pScale = cfg.prosodyScale ?? 1.0;
    const mRing = cfg.metallicRing ?? 0.0;
    const slur = cfg.slurAmount ?? 1.0;

    let zoneText = 'IN-DIST (HUMAN)';
    let zoneCls = '';
    if (pScale < -0.05) {
      zoneText = 'PROSODY COLLAPSE'; zoneCls = 'mutant';
    } else if (mRing >= 2.0) {
      zoneText = `METALLIC DSP (+${mRing.toFixed(1)})`; zoneCls = 'mutant';
    } else if (slur >= 1.85) {
      zoneText = `SLUR MUMBLE (${slur.toFixed(1)}×)`; zoneCls = 'mutant';
    } else if (pScale <= 0.22) {
      zoneText = 'ROBOTIC MONOTONE'; zoneCls = 'distinct';
    } else if (!cfg.normLock && (ood >= 1.85 || mutSigma >= 1.8 || active.deltaSigma >= 1.9)) {
      zoneText = `EXTREME DISTORT (${Math.max(ood, 1 + mutSigma * 0.5).toFixed(1)}×)`; zoneCls = 'mutant';
    } else if (!cfg.normLock && (ood > 1.05 || mutSigma >= 0.85 || active.deltaSigma >= 1.15)) {
      zoneText = `OUT-OF-DIST (${Math.max(ood, 1.1).toFixed(2)}×)`; zoneCls = 'mutant';
    } else if ((cfg.voiceWeights?.length || 0) > 1 || active.deltaSigma >= 0.35) {
      zoneText = 'IN-DIST BLEND'; zoneCls = 'distinct';
    } else if (active.angleDeg >= 1.5 || active.deltaSigma >= 0.04) {
      zoneText = 'IN-DIST (HUMAN)'; zoneCls = 'natural';
    }

    const pool = worldOn
      ? VOICE_SEMANTIC_META
      : VOICE_SEMANTIC_META.filter((m) => !m.world);
    let bestLabel = shortVoiceName(voiceA);
    let bestAngle = Infinity;

    for (const m of pool) {
      const v256 = VOICE_256_MAP.get(m.id);
      if (!v256) continue;
      const angle = cosineAngleDeg(v256, preview.style);
      if (angle < bestAngle) {
        bestAngle = angle;
        bestLabel = m.name;
      }
    }
    for (const cv of cvs) {
      const angle = cosineAngleDeg(cv.vec, preview.style);
      if (angle < bestAngle) {
        bestAngle = angle;
        bestLabel = cv.shortPin;
      }
    }

    const nearMatch = bestAngle < 12;
    return {
      refLabel: usePrev ? 'REF: LAST GEN' : 'REF: BASE',
      zoneText,
      zoneCls,
      nearText: `${nearMatch ? '≈ ' : 'NEAR: '}${bestLabel} · ${bestAngle.toFixed(0)}°`,
      nearMatch,
      mainText: `Δ ${active.deltaSigma.toFixed(2)}σ · ${active.angleDeg.toFixed(1)}°`,
      splitText: `T ${active.timbreSigma.toFixed(2)}σ | P ${active.prosodySigma.toFixed(2)}σ`,
      prevText: vsPrev ? `VS PREV: ${vsPrev.deltaSigma.toFixed(2)}σ · ${vsPrev.angleDeg.toFixed(0)}°` : 'VS PREV: —',
      prevMoved: Boolean(vsPrev && vsPrev.deltaSigma > 0.02),
      canvasData: {
        refVec: activeRefVec,
        delta: active.delta,
        refSigma: active.refSigma,
        angleDeg: active.angleDeg,
      },
    };
  });

  function setPos5d(rawPos5d, includeWorldOverride = null) {
    if (!Array.isArray(rawPos5d) || rawPos5d.length < 4) return;
    batch(() => {
      const lim = 4.5;
      const nextPos = [
        clamp(-lim, lim, rawPos5d[0] ?? 0),
        clamp(-lim, lim, rawPos5d[1] ?? 0),
        clamp(-lim, lim, rawPos5d[2] ?? 0),
        clamp(-lim, lim, rawPos5d[3] ?? 0),
        clamp(-lim, lim, rawPos5d[4] ?? 0),
      ];
      const nextWorld = includeWorldOverride ?? includeWorld.peek();
      const maxCoord = Math.max(...nextPos.map(Math.abs));
      const curRange = maxRange.peek();
      const nextRange = maxCoord > curRange * 0.96
        ? Math.min(4.5, Math.ceil(maxCoord * 10) / 10 + 0.2)
        : curRange;

      const blend = solveSemanticBlend5D(nextPos, nextWorld);
      speech.neuralVoice.value = blend.primaryVoice;
      pos5d.value = nextPos;
      maxRange.value = nextRange;
      includeWorld.value = nextWorld;
      voiceWeights.value = blend.voiceWeights;
      semanticExtrude.value = blend.semanticExtrude;
      oodRadius.value = blend.oodRadius;
    });
  }

  function snapGeometryToStockVoice(voiceId) {
    const found = VOICE_SEMANTIC_META.find((m) => m.id === voiceId);
    if (!found) {
      speech.neuralVoice.value = voiceId;
      return;
    }
    const nextWorld = found.world ? true : includeWorld.peek();
    setPos5d(getVoicePos5D(found), nextWorld);
  }

  function applySnapshot(s) {
    if (!s) return;
    batch(() => {
      const p5 = Array.isArray(s.pos5d) ? s.pos5d : (Array.isArray(s.pos4d) ? [...s.pos4d, 0] : null);
      const voiceA = s.voiceA || 'am_adam';
      speech.neuralVoice.value = voiceA;
      if (s.dialect) speech.neuralDialect.value = s.dialect;
      speech.neuralSpeed.value = clamp(0.6, 1.6, s.speed ?? 1.0);

      const nextWorld = Boolean(s.includeWorld);
      includeWorld.value = nextWorld;
      charYMode.value = s.charYMode === 'rhotic' ? 'rhotic' : (s.charYMode || charYMode.peek() || 'energy');
      seed.value = s.seed ?? 1337;
      perturbScale.value = s.perturbScale ?? 1.5;
      prosodyScale.value = s.prosodyScale ?? 1.0;
      metallicRing.value = s.metallicRing ?? 0.0;
      slurAmount.value = s.slurAmount ?? 1.0;
      timbreProsodyBias.value = s.timbreProsodyBias ?? 0;
      normLock.value = Boolean(s.normLock);
      mutateVec.value = { ...(s.mutateVec || { x: 0, y: 0, z: 0, mag: 0 }) };

      if (p5) {
        setPos5d(p5, nextWorld);
      } else {
        snapGeometryToStockVoice(voiceA);
      }
    });
  }

  function captureSnapshot() {
    const voiceA = speech.neuralVoice.peek();
    const cfg = embedConfig.peek();
    const preview = computeEmbeddingPreview({ voiceA, embedConfig: cfg });
    const vsBase = compareEmbeddings(preview.baseStyle, preview.style);
    return {
      vec: new Float32Array(preview.style),
      deltaSigma: vsBase.deltaSigma,
      snap: {
        voiceA,
        dialect: speech.neuralDialect.peek(),
        pos5d: [...pos5d.peek()],
        charYMode: charYMode.peek(),
        includeWorld: includeWorld.peek(),
        voiceWeights: (voiceWeights.peek() || []).map((vw) => ({ ...vw })),
        semanticExtrude: { ...semanticExtrude.peek() },
        oodRadius: oodRadius.peek(),
        mutateVec: { ...mutateVec.peek() },
        seed: seed.peek(),
        perturbScale: perturbScale.peek(),
        prosodyScale: prosodyScale.peek(),
        metallicRing: metallicRing.peek(),
        slurAmount: slurAmount.peek(),
        timbreProsodyBias: timbreProsodyBias.peek(),
        normLock: normLock.peek(),
        speed: speech.neuralSpeed.peek(),
      },
    };
  }

  function saveCustomVoice({ quiet = false } = {}) {
    return batch(() => {
      const captured = captureSnapshot();
      const nextNum = customVoiceCounter.peek() + 1;
      const id = `v-${nextNum}`;
      const entry = {
        id,
        shortPin: `V${nextNum}`,
        label: formatCustomVoiceLabel(nextNum, captured.snap, captured.deltaSigma),
        vec: captured.vec,
        snap: captured.snap,
      };
      customVoiceCounter.value = nextNum;
      customVoices.value = [...customVoices.peek(), entry].slice(-16);
      activeCustomVoiceId.value = id;
      if (!quiet) {
        ui.setStatus(`SAVED CUSTOM VOICE ${entry.label}`, false);
      }
      return entry;
    });
  }

  return {
    pos5d,
    charYMode,
    maxRange,
    includeWorld,
    voiceWeights,
    semanticExtrude,
    oodRadius,
    mutateVec,
    perturbScale,
    prosodyScale,
    metallicRing,
    slurAmount,
    timbreProsodyBias,
    normLock,
    seed,
    hoveredPinId,
    driftRefMode,
    customVoices,
    customVoiceCounter,
    activeCustomVoiceId,

    showWorldVoices,
    embedConfig,
    isModified,
    sourceSig,
    isDirty,
    customPins,
    planeBlend,
    drift,

    setPos5d,
    snapGeometryToStockVoice,
    applySnapshot,
    captureSnapshot,
    saveCustomVoice,

    setMaxRange(r) {
      maxRange.value = clamp(1.2, 4.5, Number(r) || 2.6);
    },

    setCharYMode(mode) {
      charYMode.value = mode === 'rhotic' ? 'rhotic' : 'energy';
    },

    setHoveredPin(id) {
      hoveredPinId.value = id || null;
    },

    setIncludeWorld(flag) {
      setPos5d(pos5d.peek(), Boolean(flag));
    },

    setMutateVec(vec) {
      mutateVec.value = { ...vec };
    },

    zeroMutate() {
      batch(() => {
        mutateVec.value = { x: 0, y: 0, z: 0, mag: 0 };
        ui.setStatus('2D ALIEN MUTATE ZEROED', false);
      });
    },

    rollSeed(nextSeed = Math.floor(1000 + Math.random() * 8999)) {
      batch(() => {
        seed.value = nextSeed;
        ui.setStatus(`NEW MUTATE BASIS SEED #${nextSeed} · READY`, false);
      });
    },

    patchParams(patch) {
      batch(() => {
        if (patch.perturbScale !== undefined) perturbScale.value = patch.perturbScale;
        if (patch.prosodyScale !== undefined) prosodyScale.value = patch.prosodyScale;
        if (patch.metallicRing !== undefined) metallicRing.value = patch.metallicRing;
        if (patch.slurAmount !== undefined) slurAmount.value = patch.slurAmount;
        if (patch.timbreProsodyBias !== undefined) timbreProsodyBias.value = patch.timbreProsodyBias;
        if (patch.normLock !== undefined) normLock.value = Boolean(patch.normLock);
      });
    },

    applyRegime(id) {
      const preset = REGIME_PRESETS[id];
      if (!preset) return;
      batch(() => {
        prosodyScale.value = preset.prosodyScale;
        metallicRing.value = preset.metallicRing;
        slurAmount.value = preset.slurAmount;
        if (REGIME_STATUS[id]) {
          ui.setStatus(REGIME_STATUS[id], false);
        }
      });
    },

    reset() {
      batch(() => {
        const curVoice = speech.neuralVoice.peek();
        snapGeometryToStockVoice(curVoice);
        activeCustomVoiceId.value = null;
        speech.neuralDialect.value = 'auto';
        speech.neuralSpeed.value = 1.0;
        mutateVec.value = { x: 0, y: 0, z: 0, mag: 0 };
        perturbScale.value = 1.5;
        prosodyScale.value = 1.0;
        metallicRing.value = 0.0;
        slurAmount.value = 1.0;
        timbreProsodyBias.value = 0.0;
        normLock.value = false;
        ui.setStatus(`2D AXES & REGIMES RESET TO ${shortVoiceName(curVoice).toUpperCase()}`, false);
      });
    },

    toggleDriftRef(forced = null) {
      driftRefMode.value = forced || (driftRefMode.peek() === 'base' ? 'prev' : 'base');
    },

    updateCustomVoice() {
      const targetId = activeCustomVoiceId.peek();
      if (!targetId) return;
      batch(() => {
        const cap = captureSnapshot();
        let updatedLabel = '';
        customVoices.value = customVoices.peek().map((cv) => {
          if (cv.id !== targetId) return cv;
          const idxNum = parseInt(cv.shortPin.replace(/\D+/g, ''), 10) || 1;
          const label = cv.customName ? cv.label : formatCustomVoiceLabel(idxNum, cap.snap, cap.deltaSigma);
          updatedLabel = label;
          return { ...cv, vec: cap.vec, snap: cap.snap, label };
        });
        if (updatedLabel) ui.setStatus(`UPDATED ${updatedLabel}`, false);
      });
    },

    renameCustomVoice(rawName) {
      const targetId = activeCustomVoiceId.peek();
      if (!targetId || !rawName) return;
      const cleanName = rawName.slice(0, 28);
      if (!cleanName) return;
      batch(() => {
        let renamedLabel = '';
        customVoices.value = customVoices.peek().map((cv) => {
          if (cv.id !== targetId) return cv;
          renamedLabel = `${cv.shortPin} · ${cleanName}`;
          return { ...cv, customName: cleanName, label: renamedLabel };
        });
        if (renamedLabel) ui.setStatus(`RENAMED ${renamedLabel}`, false);
      });
    },

    deleteCustomVoice() {
      const targetId = activeCustomVoiceId.peek();
      if (!targetId) return;
      batch(() => {
        const cur = customVoices.peek();
        const target = cur.find((cv) => cv.id === targetId);
        customVoices.value = cur.filter((cv) => cv.id !== targetId);
        activeCustomVoiceId.value = null;
        if (target) ui.setStatus(`DELETED ${target.label}`, false);
      });
    },
  };
}
