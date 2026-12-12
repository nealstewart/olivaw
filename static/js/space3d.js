/**
 * Qualitative Out-of-Distribution 3D Voice Map + Separate 3D Mutate Cube (02:VOICE LAB).
 *
 * - VoiceConstellation3D:
 *     Uses the 28 US/UK (or all 54 World) default Kokoro voices to form a true 3D qualitative map:
 *       X: MASCULINE (-1)  <--->  FEMININE (+1)
 *       Y: US ACCENT (-1)  <--->  UK ACCENT (+1)
 *       Z: DEEP/DARK (-1)  <--->  BRIGHT/AIRY (+1)   [or CALM <-> EXPRESSIVE]
 *     Draws the inner [-1, +1]^3 NORMAL HUMAN DISTRIBUTION boundary inside a wider
 *     [-range, +range]^3 OUT-OF-DISTRIBUTION (OOD) DISTORTION FRONTIER (up to +/-4.5x),
 *     so dragging outside the human cluster deliberately extrapolates & distorts the voice!
 *
 * - MutateSpace3D:
 *     Separate 3D off-manifold perturbation cube (M1 · M2 · M3) orthogonal to the qualitative axes.
 */

import {
  VOICE_SEMANTIC_META,
  VOICE_256_MAP,
  SEMANTIC_MEAN_256,
  SEMANTIC_AXES_4X256,
} from './voice-vectors.js';
import { rowNormsSq, projectOntoAxes } from './math/linalg.js';
import { mat3FromYawPitch, mat3MulVec, mat3MulVecTranspose } from './math/mat3.js';

const GROUP_COLORS = {
  'US-M': '#7ea8d8',
  'US-F': '#e38d9e',
  'UK-M': '#dfb06a',
  'UK-F': '#88caa7',
  'WLD-M': '#a892e6',
  'WLD-F': '#6fd0d6',
};

const AXIS_NORM_SQ = rowNormsSq(SEMANTIC_AXES_4X256, 4, 256);

export function getVoicePos3D(meta, zMode = 'weight') {
  const zIdx = zMode === 'energy' ? 3 : 2;
  return [meta.coords[0], meta.coords[1], meta.coords[zIdx]];
}

/**
 * Project any 256-D voice vector into normalized qualitative 3D coordinates [gender, accent, zTrait].
 */
export function project256ToSemantic3D(vec256, zMode = 'weight') {
  const zIdx = zMode === 'energy' ? 3 : 2;
  return projectOntoAxes(vec256, SEMANTIC_MEAN_256, SEMANTIC_AXES_4X256, 256, [0, 1, zIdx], AXIS_NORM_SQ);
}

/**
 * Solve local voice-anchor weights + UNCLAMPED Out-of-Distribution semantic extrapolation!
 * - Inside the normal human distribution (<= 1.0): smoothly blends nearby voice vectors
 *   (and snaps 100% when directly on a voice pin).
 * - Outside the human distribution (> 1.0 out to +/-4.5): `semanticExtrude` carries the full
 *   unclamped 3D displacement past the nearest edge voices, driving deliberate vocal distortion!
 */
export function solveSemanticBlend(pos3d, zMode = 'weight', includeWorld = false) {
  const [px, py, pz] = pos3d;
  const pool = includeWorld ? VOICE_SEMANTIC_META : VOICE_SEMANTIC_META.filter((m) => !m.world);
  const ranked = pool.map((m) => {
    const mp = getVoicePos3D(m, zMode);
    const d = Math.hypot(px - mp[0], py - mp[1], pz - mp[2]);
    return { meta: m, mp, dist: d };
  }).sort((a, b) => a.dist - b.dist);

  const oodRadius = Math.max(Math.abs(px), Math.abs(py), Math.abs(pz));
  const zIdx = zMode === 'energy' ? 3 : 2;

  if (ranked[0].dist < 0.032) {
    return {
      primaryVoice: ranked[0].meta.id,
      voiceWeights: [{ id: ranked[0].meta.id, name: ranked[0].meta.name, weight: 1.0 }],
      semanticExtrude: { gender: 0, accent: 0, weight: 0, energy: 0 },
      oodRadius,
    };
  }

  // Top-5 Shepard inverse-distance weights on the human manifold
  const top = ranked.slice(0, 5);
  const raw = top.map((it) => 1 / Math.pow(it.dist + 0.085, 2.3));
  const rSum = raw.reduce((a, b) => a + b, 0) || 1;

  const filtered = [];
  let fSum = 0;
  for (let i = 0; i < top.length; i++) {
    const w = raw[i] / rSum;
    if (w >= 0.045 || i === 0) {
      filtered.push({ id: top[i].meta.id, name: top[i].meta.name, mp: top[i].mp, weight: w });
      fSum += w;
    }
  }

  let bx = 0, by = 0, bz = 0;
  for (const f of filtered) {
    f.weight /= fSum || 1;
    bx += f.mp[0] * f.weight;
    by += f.mp[1] * f.weight;
    bz += f.mp[2] * f.weight;
  }

  // UNCLAMPED semantic residual (up to +/-4.8x) so dragging far outside the normal box extrapolates freely!
  const dx = Math.max(-4.8, Math.min(4.8, px - bx));
  const dy = Math.max(-4.8, Math.min(4.8, py - by));
  const dz = Math.max(-4.8, Math.min(4.8, pz - bz));

  return {
    primaryVoice: filtered[0].id,
    voiceWeights: filtered.map(({ id, name, weight }) => ({ id, name, weight })),
    semanticExtrude: {
      gender: dx,
      accent: dy,
      weight: zIdx === 2 ? dz : 0,
      energy: zIdx === 3 ? dz : 0,
    },
    oodRadius,
  };
}

class OrbitCamera3D {
  constructor(yaw = -0.46, pitch = 0.34) {
    this.yaw = yaw;
    this.pitch = pitch;
    this.fovDist = 5.5;
  }

  setPreset(preset) {
    if (preset === 'xy') { this.yaw = 0; this.pitch = 0; }
    else if (preset === 'xz') { this.yaw = 0; this.pitch = 1.48; }
    else if (preset === 'yz') { this.yaw = -Math.PI / 2; this.pitch = 0; }
    else { this.yaw = -0.46; this.pitch = 0.34; }
  }

  orbit(dx, dy) {
    this.yaw += dx * 0.011;
    this.pitch = Math.max(-1.48, Math.min(1.48, this.pitch + dy * 0.011));
  }

  basisMatrix() {
    return mat3FromYawPitch(this.yaw, this.pitch);
  }

  project(pt, cx, cy, unitPx) {
    const [vx, vy, vz] = mat3MulVec(this.basisMatrix(), pt);
    const persp = this.fovDist / Math.max(1.4, this.fovDist + vz);
    return {
      sx: cx + vx * unitPx * persp,
      sy: cy - vy * unitPx * persp,
      vz,
      persp,
    };
  }

  unproject(sx, sy, targetVz, cx, cy, unitPx) {
    const persp = this.fovDist / Math.max(1.4, this.fovDist + targetVz);
    const denom = Math.max(1e-4, unitPx * persp);
    const vx = (sx - cx) / denom;
    const vy = -(sy - cy) / denom;
    return mat3MulVecTranspose(this.basisMatrix(), [vx, vy, targetVz]);
  }
}

function drawWireCube(ctx, cam, cx, cy, unitPx, bound, strokeStyle, lineWidth = 1, dashed = false) {
  const corners = [
    [-bound, -bound, -bound], [bound, -bound, -bound],
    [bound, bound, -bound],   [-bound, bound, -bound],
    [-bound, -bound, bound],  [bound, -bound, bound],
    [bound, bound, bound],    [-bound, bound, bound],
  ].map((p) => cam.project(p, cx, cy, unitPx));

  const edges = [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  ctx.save();
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  if (dashed) ctx.setLineDash([4, 4]);
  ctx.beginPath();
  for (const [i, j] of edges) {
    ctx.moveTo(corners[i].sx, corners[i].sy);
    ctx.lineTo(corners[j].sx, corners[j].sy);
  }
  ctx.stroke();
  ctx.restore();
}

function drawFloorGrid(ctx, cam, cx, cy, unitPx, bound, floorY, steps, strokeStyle) {
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const t = -bound + (2 * bound * i) / steps;
    const a1 = cam.project([t, floorY, -bound], cx, cy, unitPx);
    const a2 = cam.project([t, floorY, bound], cx, cy, unitPx);
    ctx.moveTo(a1.sx, a1.sy);
    ctx.lineTo(a2.sx, a2.sy);

    const b1 = cam.project([-bound, floorY, t], cx, cy, unitPx);
    const b2 = cam.project([bound, floorY, t], cx, cy, unitPx);
    ctx.moveTo(b1.sx, b1.sy);
    ctx.lineTo(b2.sx, b2.sy);
  }
  ctx.stroke();
}

export class VoiceConstellation3D {
  constructor(canvas, { onChange = null, onSelectPin = null, onCommitCustom = null } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onChange = onChange;
    this.onSelectPin = onSelectPin;
    this.onCommitCustom = onCommitCustom;

    // Slight front-tilted 3D perspective so Gender (X) & Accent (Y) quadrants + Z depth all read clearly
    this.cam = new OrbitCamera3D(-0.36, 0.28);
    this.dragMode = 'cursor';     // 'cursor' | 'orbit'
    this.zMode = 'weight';        // 'weight' (Deep<->Bright) | 'energy' (Calm<->Expressive)
    this.includeWorld = false;    // false = 28 EN voices, true = all 54 World voices
    this.maxRange = 2.6;          // Outer Out-of-Distribution arena (+/-2.6x; inner human box is +/-1.0x!)

    const adam = VOICE_SEMANTIC_META.find((m) => m.id === 'am_adam') || VOICE_SEMANTIC_META[0];
    this.cursor = getVoicePos3D(adam, this.zMode);
    this.blend = solveSemanticBlend(this.cursor, this.zMode, this.includeWorld);
    this.customPins = []; // [{ id, label, vec256 }]
    this.hoveredPin = null;
    this._screenPins = [];
    this._metrics = { cx: 0, cy: 0, unitPx: 1, dpr: 1 };

    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this.render());
      this._ro.observe(this.canvas);
    }
    this._bindPointer();
    this.render();
  }

  setDragMode(mode) {
    this.dragMode = mode === 'orbit' ? 'orbit' : 'cursor';
    this.canvas.style.cursor = this.dragMode === 'orbit' ? 'grab' : 'crosshair';
  }

  setCameraPreset(preset) {
    this.cam.setPreset(preset);
    this.render();
  }

  setRange(rangeVal) {
    this.maxRange = Math.max(1.2, Math.min(4.5, Number(rangeVal) || 2.6));
    this.render();
  }

  setZAxisMode(zMode, emit = true) {
    this.zMode = zMode === 'energy' ? 'energy' : 'weight';
    this.blend = solveSemanticBlend(this.cursor, this.zMode, this.includeWorld);
    this.render();
    if (emit && this.onChange) this.onChange(this.blend, this.cursor);
  }

  setIncludeWorld(flag, emit = true) {
    this.includeWorld = Boolean(flag);
    this.blend = solveSemanticBlend(this.cursor, this.zMode, this.includeWorld);
    this.render();
    if (emit && this.onChange) this.onChange(this.blend, this.cursor);
  }

  setCustomPins(pins) {
    this.customPins = pins || [];
    this.render();
  }

  getPosition() {
    return [...this.cursor];
  }

  setPosition(pos3d, emit = true) {
    if (!Array.isArray(pos3d) || pos3d.length !== 3) return;
    const lim = Math.max(this.maxRange, 4.5);
    this.cursor = [
      Math.max(-lim, Math.min(lim, pos3d[0])),
      Math.max(-lim, Math.min(lim, pos3d[1])),
      Math.max(-lim, Math.min(lim, pos3d[2])),
    ];
    // Auto-expand view range if user recalls a far-OOD custom voice
    const maxCoord = Math.max(Math.abs(this.cursor[0]), Math.abs(this.cursor[1]), Math.abs(this.cursor[2]));
    if (maxCoord > this.maxRange * 0.96) {
      this.maxRange = Math.min(4.5, Math.ceil(maxCoord * 10) / 10 + 0.2);
    }
    this.blend = solveSemanticBlend(this.cursor, this.zMode, this.includeWorld);
    this.render();
    if (emit && this.onChange) this.onChange(this.blend, this.cursor);
  }

  snapToVoice(voiceId, emit = true) {
    const found = VOICE_SEMANTIC_META.find((m) => m.id === voiceId);
    if (!found) return;
    if (found.world && !this.includeWorld) this.includeWorld = true;
    this.setPosition(getVoicePos3D(found, this.zMode), emit);
  }

  _hitTest(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    let best = null;
    let bestScore = 14;
    for (const p of this._screenPins) {
      const d = Math.hypot(p.cssX - mx, p.cssY - my);
      const score = p.kind === 'custom' ? d - 2 : d;
      if (d <= 14 && score < bestScore) {
        bestScore = score;
        best = p;
      }
    }
    return best;
  }

  _estimateManifoldDepth(sx, sy) {
    const { cx, cy, unitPx } = this._metrics;
    const curProj = this.cam.project(this.cursor, cx, cy, unitPx);
    const pool = this.includeWorld ? VOICE_SEMANTIC_META : VOICE_SEMANTIC_META.filter((m) => !m.world);
    let wSum = 0;
    let zSum = 0;
    for (const m of pool) {
      const pr = this.cam.project(getVoicePos3D(m, this.zMode), cx, cy, unitPx);
      const d2 = (pr.sx - sx) * (pr.sx - sx) + (pr.sy - sy) * (pr.sy - sy);
      const w = 1 / (d2 + Math.pow(unitPx * 0.65, 2));
      wSum += w;
      zSum += pr.vz * w;
    }
    const nearVz = wSum > 0 ? zSum / wSum : curProj.vz;
    return curProj.vz * 0.35 + nearVz * 0.65;
  }

  _bindPointer() {
    let activeOp = null;
    let lastX = 0;
    let lastY = 0;
    let dragVz = 0;

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    // Wheel zoom adjusts OOD frontier range smoothly between 1.2x and 4.5x!
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const delta = e.deltaY > 0 ? 0.22 : -0.22;
      this.setRange(this.maxRange + delta);
    }, { passive: false });

    this.canvas.addEventListener('pointermove', (e) => {
      if (activeOp === 'orbit') {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        this.cam.orbit(dx, dy);
        this.render();
        return;
      }
      if (activeOp === 'place') {
        const rect = this.canvas.getBoundingClientRect();
        const { cx, cy, unitPx, dpr } = this._metrics;
        const sx = (e.clientX - rect.left) * dpr;
        const sy = (e.clientY - rect.top) * dpr;
        const next3d = this.cam.unproject(sx, sy, dragVz, cx, cy, unitPx);
        this.setPosition(next3d, true);
        return;
      }
      const hit = this._hitTest(e.clientX, e.clientY);
      if ((hit?.id || null) !== (this.hoveredPin?.id || null)) {
        this.hoveredPin = hit;
        this.canvas.style.cursor = hit ? 'pointer' : (this.dragMode === 'orbit' ? 'grab' : 'crosshair');
        this.render();
      }
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      const isOrbitGesture = e.button === 1 || e.button === 2 || e.shiftKey || this.dragMode === 'orbit';
      if (isOrbitGesture) {
        e.preventDefault();
        activeOp = 'orbit';
        lastX = e.clientX;
        lastY = e.clientY;
        this.canvas.style.cursor = 'grabbing';
        try { this.canvas.setPointerCapture(e.pointerId); } catch {}
        return;
      }

      const hit = this._hitTest(e.clientX, e.clientY);
      if (hit) {
        e.preventDefault();
        if (hit.kind === 'custom') {
          this.onSelectPin?.({ kind: 'custom', id: hit.id });
        } else {
          this.snapToVoice(hit.id, true);
          this.onSelectPin?.({ kind: 'stock', id: hit.id });
        }
        return;
      }

      e.preventDefault();
      activeOp = 'place';
      try { this.canvas.setPointerCapture(e.pointerId); } catch {}
      const rect = this.canvas.getBoundingClientRect();
      const { cx, cy, unitPx, dpr } = this._metrics;
      const sx = (e.clientX - rect.left) * dpr;
      const sy = (e.clientY - rect.top) * dpr;
      dragVz = this._estimateManifoldDepth(sx, sy);
      const next3d = this.cam.unproject(sx, sy, dragVz, cx, cy, unitPx);
      this.setPosition(next3d, true);
    });

    const endOp = (e) => {
      if (!activeOp) return;
      activeOp = null;
      this.canvas.style.cursor = this.dragMode === 'orbit' ? 'grab' : 'crosshair';
      try { this.canvas.releasePointerCapture(e.pointerId); } catch {}
    };
    this.canvas.addEventListener('pointerup', endOp);
    this.canvas.addEventListener('pointercancel', endOp);

    this.canvas.addEventListener('dblclick', (e) => {
      const hit = this._hitTest(e.clientX, e.clientY);
      if (!hit && this.onCommitCustom) {
        e.preventDefault();
        this.onCommitCustom();
      }
    });
  }

  render() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 12 || rect.height < 12) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(rect.width * dpr);
    const h = Math.round(rect.height * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }

    const ctx = this.ctx;
    const cx = w * 0.5;
    const cy = h * 0.52;
    const outerR = this.maxRange;
    const unitPx = Math.min(w * 0.37, h * 0.39) / outerR;
    this._metrics = { cx, cy, unitPx, dpr };
    const floorY = -outerR;

    ctx.fillStyle = '#1a1c20';
    ctx.fillRect(0, 0, w, h);

    // 1. Outer Out-of-Distribution (OOD) Distortion Frontier Grid & Cube (+/- maxRange)
    drawFloorGrid(ctx, this.cam, cx, cy, unitPx, outerR, floorY, 6, 'rgba(210, 75, 75, 0.11)');
    drawWireCube(ctx, this.cam, cx, cy, unitPx, outerR, 'rgba(210, 85, 85, 0.18)', 1 * dpr, false);

    // 2. Inner [-1.0, +1.0]^3 NORMAL HUMAN DISTRIBUTION Box (distinct green-teal safe boundary!)
    const isOOD = (this.blend?.oodRadius || 0) > 1.05;
    drawWireCube(
      ctx,
      this.cam,
      cx,
      cy,
      unitPx,
      1.0,
      isOOD ? 'rgba(240, 175, 95, 0.42)' : 'rgba(136, 202, 167, 0.36)',
      1.2 * dpr,
      true
    );

    // 3. Qualitative Axis Lines & Semantic Pole Labels
    const zNegLbl = this.zMode === 'energy' ? 'CALM' : 'DEEP';
    const zPosLbl = this.zMode === 'energy' ? 'EXPRESSIVE' : 'BRIGHT';
    const axisSpecs = [
      [[-outerR, 0, 0], [outerR, 0, 0], '← MASCULINE', 'FEMININE →'],
      [[0, -outerR, 0], [0, outerR, 0], '↓ US ACCENT', '↑ UK ACCENT'],
      [[0, 0, -outerR], [0, 0, outerR], zNegLbl, zPosLbl],
    ];
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.font = `700 ${Math.round(8.5 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const clampPoleX = (x) => Math.max(36 * dpr, Math.min(w - 36 * dpr, x));
    const clampPoleY = (y) => Math.max(22 * dpr, Math.min(h - 24 * dpr, y));

    for (const [p0, p1, lbl0, lbl1] of axisSpecs) {
      const a = this.cam.project(p0, cx, cy, unitPx);
      const b = this.cam.project(p1, cx, cy, unitPx);
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();

      const lp0 = this.cam.project([p0[0] * 1.07, p0[1] * 1.07, p0[2] * 1.07], cx, cy, unitPx);
      const lp1 = this.cam.project([p1[0] * 1.07, p1[1] * 1.07, p1[2] * 1.07], cx, cy, unitPx);
      ctx.fillStyle = 'rgba(220, 226, 236, 0.62)';
      ctx.fillText(lbl0, clampPoleX(lp0.sx), clampPoleY(lp0.sy));
      ctx.fillText(lbl1, clampPoleX(lp1.sx), clampPoleY(lp1.sy));
    }

    // Label the 1.0x Normal Boundary corner
    const hullCorner = this.cam.project([-1.0, 1.04, -1.0], cx, cy, unitPx);
    ctx.font = `700 ${Math.round(7.8 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.fillStyle = isOOD ? 'rgba(240, 175, 95, 0.72)' : 'rgba(136, 202, 167, 0.68)';
    ctx.textAlign = 'left';
    ctx.fillText('1.0× NORMAL HULL', hullCorner.sx + 3 * dpr, hullCorner.sy);

    const weightMap = new Map((this.blend?.voiceWeights || []).map((vw) => [vw.id, vw.weight]));
    const curProj = this.cam.project(this.cursor, cx, cy, unitPx);
    const curFloor = this.cam.project([this.cursor[0], floorY, this.cursor[2]], cx, cy, unitPx);

    const pool = this.includeWorld ? VOICE_SEMANTIC_META : VOICE_SEMANTIC_META.filter((m) => !m.world);
    const drawItems = [];
    for (const m of pool) {
      const pos = getVoicePos3D(m, this.zMode);
      const pr = this.cam.project(pos, cx, cy, unitPx);
      const fl = this.cam.project([pos[0], floorY, pos[2]], cx, cy, unitPx);
      drawItems.push({
        kind: 'stock',
        id: m.id,
        label: m.name,
        group: m.group,
        pos,
        pr,
        fl,
        weight: weightMap.get(m.id) || 0,
      });
    }
    for (const cp of this.customPins) {
      const pos = cp.vec256 ? project256ToSemantic3D(cp.vec256, this.zMode) : (cp.pos || [0, 0, 0]);
      const pr = this.cam.project(pos, cx, cy, unitPx);
      const fl = this.cam.project([pos[0], floorY, pos[2]], cx, cy, unitPx);
      drawItems.push({
        kind: 'custom',
        id: cp.id,
        label: cp.label,
        pos,
        pr,
        fl,
        weight: 0,
      });
    }
    drawItems.sort((a, b) => b.pr.vz - a.pr.vz);

    this._screenPins = drawItems.map((it) => ({
      kind: it.kind,
      id: it.id,
      label: it.label,
      cssX: it.pr.sx / dpr,
      cssY: it.pr.sy / dpr,
    }));

    // Vertical floor drop-stems
    for (const it of drawItems) {
      const active = it.weight > 0.04 || it.kind === 'custom';
      ctx.strokeStyle = active ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.05)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(it.pr.sx, it.pr.sy);
      ctx.lineTo(it.fl.sx, it.fl.sy);
      ctx.stroke();
    }

    // Blend / Extrapolation tethers from cursor to nearest voices
    for (const it of drawItems) {
      if (it.weight < 0.04) continue;
      ctx.strokeStyle = isOOD
        ? `rgba(255, 145, 75, ${(0.3 + 0.65 * it.weight).toFixed(2)})`
        : `rgba(232, 88, 88, ${(0.28 + 0.68 * it.weight).toFixed(2)})`;
      ctx.lineWidth = (1.1 + 2.3 * it.weight) * dpr;
      ctx.beginPath();
      ctx.moveTo(curProj.sx, curProj.sy);
      ctx.lineTo(it.pr.sx, it.pr.sy);
      ctx.stroke();
    }

    // Draw voice pins & labels (with smart label decluttering when zoomed out to 4.2x or 54 World voices)
    const placedLabels = [];
    const canPlaceLabel = (lx, ly, lw) => {
      const lh = 10.5 * dpr;
      for (const b of placedLabels) {
        if (lx < b.x + b.w && lx + lw > b.x && Math.abs(ly - b.y) < lh) return false;
      }
      placedLabels.push({ x: lx, y: ly, w: lw });
      return true;
    };

    // Reserve label boxes for priority items (hovered, custom, and active contributing voices) first
    const priorityItems = drawItems.filter(
      (it) => (this.hoveredPin && this.hoveredPin.id === it.id) || it.kind === 'custom' || it.weight >= 0.045
    );
    for (const it of priorityItems) {
      const pctSuffix = it.weight >= 0.1 ? ` ${Math.round(it.weight * 100)}%` : '';
      const approxW = (it.label.length + pctSuffix.length) * 5.6 * dpr;
      placedLabels.push({ x: it.pr.sx + 5 * dpr, y: it.pr.sy, w: approxW });
    }

    for (const it of drawItems) {
      const isHover = this.hoveredPin && this.hoveredPin.id === it.id;
      const depthAlpha = Math.max(0.38, Math.min(1, it.pr.persp * 0.96));

      if (it.kind === 'custom') {
        const r = (isHover ? 5.8 : 4.6) * dpr * it.pr.persp;
        ctx.save();
        ctx.translate(it.pr.sx, it.pr.sy);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = isHover ? '#ffffff' : '#f2b857';
        ctx.fillRect(-r * 0.72, -r * 0.72, r * 1.44, r * 1.44);
        ctx.restore();

        ctx.font = `700 ${Math.round(9 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
        ctx.fillStyle = isHover ? '#ffffff' : '#ffd58c';
        ctx.textAlign = 'left';
        ctx.fillText(it.label, it.pr.sx + 6 * dpr, it.pr.sy);
        continue;
      }

      const baseCol = GROUP_COLORS[it.group] || '#9aa4b4';
      const isContrib = it.weight >= 0.045;
      const rad = (isHover ? 5.2 : isContrib ? 4.0 + it.weight * 1.8 : 2.8) * dpr * it.pr.persp;

      if (isHover || isContrib) {
        ctx.beginPath();
        ctx.arc(it.pr.sx, it.pr.sy, rad + 2.4 * dpr, 0, Math.PI * 2);
        ctx.strokeStyle = isHover ? '#ffffff' : (isOOD ? 'rgba(255, 150, 80, 0.8)' : 'rgba(232, 88, 88, 0.75)');
        ctx.lineWidth = 1.2 * dpr;
        ctx.stroke();
      }

      ctx.globalAlpha = isHover || isContrib ? 1.0 : depthAlpha * 0.8;
      ctx.beginPath();
      ctx.arc(it.pr.sx, it.pr.sy, rad, 0, Math.PI * 2);
      ctx.fillStyle = isHover ? '#ffffff' : baseCol;
      ctx.fill();

      const pctSuffix = it.weight >= 0.1 ? ` ${Math.round(it.weight * 100)}%` : '';
      const fullLbl = `${it.label}${pctSuffix}`;
      const lblX = it.pr.sx + (rad + 3.2 * dpr);
      const approxW = fullLbl.length * 5.2 * dpr;
      const showLabel = isHover || isContrib || canPlaceLabel(lblX, it.pr.sy, approxW);

      if (showLabel) {
        ctx.font = `${isContrib || isHover ? '700' : '500'} ${Math.round((isContrib || isHover ? 9.2 : 8.0) * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
        ctx.fillStyle = isHover ? '#ffffff' : isContrib ? '#f4f6fa' : 'rgba(208, 216, 228, 0.68)';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(fullLbl, lblX, it.pr.sy);
      }
      ctx.globalAlpha = 1.0;
    }

    // Live 3D Cursor + OOD Distortion Halo
    ctx.save();
    ctx.strokeStyle = isOOD ? 'rgba(255, 145, 75, 0.65)' : 'rgba(255, 107, 107, 0.55)';
    ctx.lineWidth = 1.2 * dpr;
    ctx.setLineDash([2.5 * dpr, 2.5 * dpr]);
    ctx.beginPath();
    ctx.moveTo(curProj.sx, curProj.sy);
    ctx.lineTo(curFloor.sx, curFloor.sy);
    ctx.stroke();
    ctx.restore();

    if (isOOD) {
      ctx.beginPath();
      ctx.arc(curProj.sx, curProj.sy, 9.5 * dpr, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 140, 66, 0.75)';
      ctx.lineWidth = 1.5 * dpr;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(curProj.sx, curProj.sy, 5.4 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = isOOD ? '#ff7a33' : '#e03e3e';
    ctx.fill();
    ctx.lineWidth = 1.8 * dpr;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    // Top-left interaction hint & OOD telemetry
    ctx.font = `700 ${Math.round(8.2 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const isCompactHud = rect.width < 520;
    if (this.hoveredPin) {
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`CLICK: SNAP TO ${this.hoveredPin.label.toUpperCase()}`, 8 * dpr, 6 * dpr);
    } else {
      ctx.fillStyle = isOOD ? '#ffb36b' : 'rgba(216, 222, 232, 0.62)';
      const oodTxt = isOOD
        ? (isCompactHud
          ? `OOD ${(this.blend.oodRadius).toFixed(2)}× · DISTORTION ZONE`
          : `OUT-OF-DISTRIBUTION (${(this.blend.oodRadius).toFixed(2)}× HULL) · DELIBERATE DISTORTION`)
        : (isCompactHud
          ? '1.0× HUMAN HULL · DRAG OUTSIDE TO DISTORT'
          : 'INSIDE 1.0× HUMAN HULL · DRAG OUTSIDE GREEN BOX TO DISTORT · WHEEL: ZOOM');
      ctx.fillText(oodTxt, 8 * dpr, 6 * dpr);
    }

    // Group legend (bottom-left)
    const groups = [
      ['US-M', GROUP_COLORS['US-M']],
      ['US-F', GROUP_COLORS['US-F']],
      ['UK-M', GROUP_COLORS['UK-M']],
      ['UK-F', GROUP_COLORS['UK-F']],
    ];
    if (this.includeWorld) {
      groups.push([isCompactHud ? 'WLD' : 'WORLD', GROUP_COLORS['WLD-M']]);
    }
    let lx = 8 * dpr;
    const ly = h - 10 * dpr;
    const stepX = (isCompactHud ? 34 : 42) * dpr;
    ctx.textBaseline = 'middle';
    for (const [gName, gCol] of groups) {
      ctx.fillStyle = gCol;
      ctx.beginPath();
      ctx.arc(lx + 2.8 * dpr, ly, 2.8 * dpr, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(205, 212, 224, 0.68)';
      ctx.fillText(gName, lx + 7 * dpr, ly);
      lx += stepX;
    }

    // Bottom-right coordinate readout
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(205, 212, 224, 0.68)';
    const f = (n) => `${n >= 0 ? '+' : ''}${n.toFixed(isCompactHud ? 1 : 2)}`;
    const zShort = this.zMode === 'energy' ? 'NRG' : 'BRT';
    const coordTxt = isCompactHud
      ? `G${f(this.cursor[0])} A${f(this.cursor[1])} ${zShort[0]}${f(this.cursor[2])}`
      : `GEN ${f(this.cursor[0])} · ACC ${f(this.cursor[1])} · ${zShort} ${f(this.cursor[2])} (RANGE ±${outerR.toFixed(1)}×)`;
    ctx.fillText(coordTxt, w - 8 * dpr, ly);
  }
}

export class MutateSpace3D {
  constructor(canvas, { onChange = null } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onChange = onChange;

    this.cam = new OrbitCamera3D(-0.58, 0.38);
    this.dragMode = 'cursor';
    this.vec = [0, 0, 0]; // each axis in [-1, +1], scaled by mutateGainSigma (0..4.0σ)
    this._metrics = { cx: 0, cy: 0, unitPx: 1, dpr: 1 };

    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this.render());
      this._ro.observe(this.canvas);
    }
    this._bindPointer();
    this.render();
  }

  setDragMode(mode) {
    this.dragMode = mode === 'orbit' ? 'orbit' : 'cursor';
    this.canvas.style.cursor = this.dragMode === 'orbit' ? 'grab' : 'crosshair';
  }

  setCameraPreset(preset) {
    this.cam.setPreset(preset);
    this.render();
  }

  reset(emit = true) {
    this.setVectorObj({ x: 0, y: 0, z: 0 }, emit);
  }

  getVectorObj() {
    const [x, y, z] = this.vec;
    return { x, y, z, mag: Math.hypot(x, y, z) };
  }

  setVectorObj(v, emit = true) {
    const x = Math.max(-1.5, Math.min(1.5, Number(v?.x) || 0));
    const y = Math.max(-1.5, Math.min(1.5, Number(v?.y) || 0));
    const z = Math.max(-1.5, Math.min(1.5, Number(v?.z) || 0));
    this.vec = [x, y, z];
    this.render();
    if (emit && this.onChange) this.onChange(this.getVectorObj());
  }

  _bindPointer() {
    let activeOp = null;
    let lastX = 0;
    let lastY = 0;
    let dragVz = 0;

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('pointerdown', (e) => {
      const isOrbit = e.button === 1 || e.button === 2 || e.shiftKey || this.dragMode === 'orbit';
      if (isOrbit) {
        e.preventDefault();
        activeOp = 'orbit';
        lastX = e.clientX;
        lastY = e.clientY;
        try { this.canvas.setPointerCapture(e.pointerId); } catch {}
        return;
      }
      e.preventDefault();
      activeOp = 'place';
      try { this.canvas.setPointerCapture(e.pointerId); } catch {}
      const rect = this.canvas.getBoundingClientRect();
      const { cx, cy, unitPx, dpr } = this._metrics;
      dragVz = this.cam.project(this.vec, cx, cy, unitPx).vz;
      const sx = (e.clientX - rect.left) * dpr;
      const sy = (e.clientY - rect.top) * dpr;
      const p = this.cam.unproject(sx, sy, dragVz, cx, cy, unitPx);
      this.setVectorObj({ x: p[0], y: p[1], z: p[2] }, true);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (activeOp === 'orbit') {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        this.cam.orbit(dx, dy);
        this.render();
        return;
      }
      if (activeOp === 'place') {
        const rect = this.canvas.getBoundingClientRect();
        const { cx, cy, unitPx, dpr } = this._metrics;
        const sx = (e.clientX - rect.left) * dpr;
        const sy = (e.clientY - rect.top) * dpr;
        const p = this.cam.unproject(sx, sy, dragVz, cx, cy, unitPx);
        this.setVectorObj({ x: p[0], y: p[1], z: p[2] }, true);
      }
    });

    const endOp = (e) => {
      if (!activeOp) return;
      activeOp = null;
      try { this.canvas.releasePointerCapture(e.pointerId); } catch {}
    };
    this.canvas.addEventListener('pointerup', endOp);
    this.canvas.addEventListener('pointercancel', endOp);

    this.canvas.addEventListener('dblclick', (e) => {
      e.preventDefault();
      this.reset(true);
    });
  }

  render() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 12 || rect.height < 12) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(rect.width * dpr);
    const h = Math.round(rect.height * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }

    const ctx = this.ctx;
    const cx = w * 0.5;
    const cy = h * 0.53;
    const bound = 1.35;
    const unitPx = Math.min(w * 0.34, h * 0.35) / bound;
    this._metrics = { cx, cy, unitPx, dpr };
    const floorY = -bound;

    ctx.fillStyle = '#1a1c20';
    ctx.fillRect(0, 0, w, h);

    drawFloorGrid(ctx, this.cam, cx, cy, unitPx, bound, floorY, 4, 'rgba(255, 255, 255, 0.07)');
    drawWireCube(ctx, this.cam, cx, cy, unitPx, bound, 'rgba(255, 255, 255, 0.13)', 1 * dpr, false);

    // Axes M1, M2, M3
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.font = `700 ${Math.round(8.5 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.fillStyle = 'rgba(208, 216, 228, 0.6)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    [
      [[-bound, 0, 0], [bound, 0, 0], 'M1'],
      [[0, -bound, 0], [0, bound, 0], 'M2'],
      [[0, 0, -bound], [0, 0, bound], 'M3'],
    ].forEach(([p0, p1, lbl]) => {
      const a = this.cam.project(p0, cx, cy, unitPx);
      const b = this.cam.project(p1, cx, cy, unitPx);
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
      const lp = this.cam.project([p1[0] * 1.1, p1[1] * 1.1, p1[2] * 1.1], cx, cy, unitPx);
      ctx.fillText(lbl, lp.sx, lp.sy);
    });

    const orig = this.cam.project([0, 0, 0], cx, cy, unitPx);
    const tip = this.cam.project(this.vec, cx, cy, unitPx);
    const fl = this.cam.project([this.vec[0], floorY, this.vec[2]], cx, cy, unitPx);

    ctx.beginPath();
    ctx.arc(orig.sx, orig.sy, 2.6 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fill();

    ctx.save();
    ctx.strokeStyle = 'rgba(255, 107, 107, 0.45)';
    ctx.setLineDash([2 * dpr, 2 * dpr]);
    ctx.beginPath();
    ctx.moveTo(tip.sx, tip.sy);
    ctx.lineTo(fl.sx, fl.sy);
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = '#e04848';
    ctx.lineWidth = 2.2 * dpr;
    ctx.beginPath();
    ctx.moveTo(orig.sx, orig.sy);
    ctx.lineTo(tip.sx, tip.sy);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(tip.sx, tip.sy, 4.8 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = '#e03e3e';
    ctx.fill();
    ctx.lineWidth = 1.6 * dpr;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    ctx.font = `700 ${Math.round(8 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(216, 222, 232, 0.58)';
    ctx.fillText('OFF-MANIFOLD ALIEN MUTATION · DBL-CLK: ZERO', 7 * dpr, 6 * dpr);
  }
}
