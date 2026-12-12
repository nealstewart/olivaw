/**
 * Pure stateless draw function + pointer binder for 2D orthographic XY planes
 * over any 2 axes of the 5D qualitative voice space (zero OOP classes).
 */

import { VOICE_SEMANTIC_META } from '../voice-vectors.js';
import { GROUP_COLORS, project256ToSemantic5D } from './semantic-5d.js';

export const IDENTITY_PLANE_SPEC = {
  axisIndices: [0, 1],
  xNegLabel: '← MASCULINE',
  xPosLabel: 'FEMININE →',
  yNegLabel: '↓ US ACCENT',
  yPosLabel: '↑ UK ACCENT',
  quadLabels: ['UK · MASC', 'UK · FEM', 'US · MASC', 'US · FEM'],
  showLegend: true,
};

export const CHARACTER_ENERGY_SPEC = {
  axisIndices: [2, 3],
  xNegLabel: '← DEEP / DARK',
  xPosLabel: 'BRIGHT / AIRY →',
  yNegLabel: '↓ CALM / EVEN',
  yPosLabel: '↑ EXPRESSIVE',
  quadLabels: ['DARK · EXPR', 'BRIGHT · EXPR', 'DARK · CALM', 'BRIGHT · CALM'],
  showLegend: false,
};

export const CHARACTER_RHOTIC_SPEC = {
  axisIndices: [2, 4],
  xNegLabel: '← DEEP / DARK',
  xPosLabel: 'BRIGHT / AIRY →',
  yNegLabel: '↓ NON-RHOTIC (OPEN F3)',
  yPosLabel: '↑ HYPER-RHOTIC (F3 CURL)',
  quadLabels: ['DARK · RHOTIC', 'BRIGHT · RHOTIC', 'DARK · NON-RHO', 'BRIGHT · NON-RHO'],
  showLegend: false,
};

const screenPinsCache = new WeakMap();

const computePlot = (canvas, showLegend) => {
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 12 || rect.height < 12) return null;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(rect.width * dpr);
  const h = Math.round(rect.height * dpr);
  const padL = 12 * dpr;
  const padR = 12 * dpr;
  const padT = 18 * dpr;
  const padB = (showLegend ? 22 : 18) * dpr;
  return {
    rect, w, h, dpr,
    left: padL,
    top: padT,
    padR,
    width: Math.max(20, w - padL - padR),
    height: Math.max(20, h - padT - padB),
  };
};

const valToPx = (plot, maxRange, vx, vy) => ({
  sx: plot.left + ((vx + maxRange) / (2 * maxRange)) * plot.width,
  sy: plot.top + ((maxRange - vy) / (2 * maxRange)) * plot.height,
});

const clientToVal = (canvas, showLegend, maxRange, clientX, clientY) => {
  const plot = computePlot(canvas, showLegend);
  if (!plot) return { vx: 0, vy: 0 };
  const px = (clientX - plot.rect.left) * plot.dpr;
  const py = (clientY - plot.rect.top) * plot.dpr;
  const nx = Math.max(0, Math.min(1, (px - plot.left) / Math.max(1, plot.width)));
  const ny = Math.max(0, Math.min(1, (py - plot.top) / Math.max(1, plot.height)));
  return {
    vx: -maxRange + nx * 2 * maxRange,
    vy: maxRange - ny * 2 * maxRange,
  };
};

const hitTest = (canvas, clientX, clientY) => {
  const pins = screenPinsCache.get(canvas);
  if (!pins) return null;
  const rect = canvas.getBoundingClientRect();
  const mx = clientX - rect.left;
  const my = clientY - rect.top;
  let best = null;
  let bestScore = 14;
  for (const p of pins) {
    const d = Math.hypot(p.cssX - mx, p.cssY - my);
    const score = p.kind === 'custom' ? d - 2 : d;
    if (d <= 14 && score < bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return best;
};

export function drawQualitativePlane(canvas, props) {
  if (!canvas || !props) return;
  const {
    spec,
    pos5d,
    blend,
    maxRange = 2.6,
    includeWorld = false,
    customPins = [],
    hoveredPinId = null,
  } = props;

  const plot = computePlot(canvas, spec.showLegend);
  if (!plot) return;

  const { rect, w, h, dpr, left: padL, top: padT, padR, width: plotW, height: plotH } = plot;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  const ctx = canvas.getContext('2d');
  const [ix, iy] = spec.axisIndices;
  const curX = pos5d[ix] ?? 0;
  const curY = pos5d[iy] ?? 0;
  const planeOod = Math.max(Math.abs(curX), Math.abs(curY)) > 1.05;
  const anyOod = (blend?.oodRadius || 0) > 1.05;

  // 1. Outer OOD Distortion Frontier background
  ctx.fillStyle = '#16181c';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = planeOod ? 'rgba(255, 130, 70, 0.36)' : 'rgba(210, 80, 80, 0.22)';
  ctx.lineWidth = 1 * dpr;
  ctx.strokeRect(padL, padT, plotW, plotH);

  const step = maxRange > 2.8 ? 1.0 : 0.5;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let g = -Math.floor(maxRange / step) * step; g <= maxRange + 1e-4; g += step) {
    if (Math.abs(g) < 1e-4 || Math.abs(Math.abs(g) - 1.0) < 1e-4) continue;
    const gx = valToPx(plot, maxRange, g, 0).sx;
    const gy = valToPx(plot, maxRange, 0, g).sy;
    if (gx > padL && gx < padL + plotW) {
      ctx.moveTo(gx, padT);
      ctx.lineTo(gx, padT + plotH);
    }
    if (gy > padT && gy < padT + plotH) {
      ctx.moveTo(padL, gy);
      ctx.lineTo(padL + plotW, gy);
    }
  }
  ctx.stroke();

  // 2. Inner [-1.0, +1.0]^2 NORMAL HUMAN DISTRIBUTION Square
  const hullTL = valToPx(plot, maxRange, -1.0, 1.0);
  const hullBR = valToPx(plot, maxRange, 1.0, -1.0);
  const hullW = hullBR.sx - hullTL.sx;
  const hullH = hullBR.sy - hullTL.sy;

  ctx.fillStyle = planeOod ? 'rgba(240, 175, 95, 0.045)' : 'rgba(136, 202, 167, 0.055)';
  ctx.fillRect(hullTL.sx, hullTL.sy, hullW, hullH);

  ctx.save();
  ctx.strokeStyle = planeOod ? 'rgba(240, 175, 95, 0.52)' : 'rgba(136, 202, 167, 0.46)';
  ctx.lineWidth = 1.25 * dpr;
  ctx.setLineDash([4 * dpr, 3.5 * dpr]);
  ctx.strokeRect(hullTL.sx, hullTL.sy, hullW, hullH);
  ctx.restore();

  ctx.font = `700 ${Math.round(7.5 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.fillStyle = planeOod ? 'rgba(240, 175, 95, 0.72)' : 'rgba(136, 202, 167, 0.70)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText('1.0× HUMAN HULL', hullTL.sx + 3 * dpr, hullTL.sy - 2 * dpr);

  if (hullW > 78 * dpr && hullH > 58 * dpr) {
    ctx.font = `700 ${Math.round(7.5 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.fillStyle = 'rgba(205, 214, 228, 0.16)';
    const qPadX = 5 * dpr;
    const qPadY = 5 * dpr;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    if (spec.quadLabels[0]) ctx.fillText(spec.quadLabels[0], hullTL.sx + qPadX, hullTL.sy + qPadY);
    ctx.textAlign = 'right';
    if (spec.quadLabels[1]) ctx.fillText(spec.quadLabels[1], hullBR.sx - qPadX, hullTL.sy + qPadY);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    if (spec.quadLabels[2]) ctx.fillText(spec.quadLabels[2], hullTL.sx + qPadX, hullBR.sy - qPadY);
    ctx.textAlign = 'right';
    if (spec.quadLabels[3]) ctx.fillText(spec.quadLabels[3], hullBR.sx - qPadX, hullBR.sy - qPadY);
  }

  // 3. Zero Crosshairs
  const orig = valToPx(plot, maxRange, 0, 0);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(orig.sx, padT);
  ctx.lineTo(orig.sx, padT + plotH);
  ctx.moveTo(padL, orig.sy);
  ctx.lineTo(padL + plotW, orig.sy);
  ctx.stroke();

  // 4. Edge Pole Labels
  ctx.font = `700 ${Math.round(8.2 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.fillStyle = 'rgba(224, 230, 240, 0.72)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(spec.yPosLabel, orig.sx, 3.5 * dpr);
  ctx.textBaseline = 'bottom';
  ctx.fillText(spec.yNegLabel, orig.sx, padT + plotH + 13 * dpr);

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(spec.xNegLabel, padL + 4 * dpr, orig.sy - 7 * dpr);
  ctx.textAlign = 'right';
  ctx.fillText(spec.xPosLabel, padL + plotW - 4 * dpr, orig.sy - 7 * dpr);

  // 5. Voice Pins + Custom Pins
  const weightMap = new Map((blend?.voiceWeights || []).map((vw) => [vw.id, vw.weight]));
  const pool = includeWorld ? VOICE_SEMANTIC_META : VOICE_SEMANTIC_META.filter((m) => !m.world);
  const drawItems = [];

  for (const m of pool) {
    const { sx, sy } = valToPx(plot, maxRange, m.coords[ix], m.coords[iy]);
    drawItems.push({
      kind: 'stock',
      id: m.id,
      label: m.name,
      group: m.group,
      sx,
      sy,
      weight: weightMap.get(m.id) || 0,
    });
  }

  for (const cp of customPins) {
    const c5 = cp.vec256 ? project256ToSemantic5D(cp.vec256) : (cp.pos5d || [0, 0, 0, 0, 0]);
    const { sx, sy } = valToPx(plot, maxRange, c5[ix], c5[iy]);
    drawItems.push({
      kind: 'custom',
      id: cp.id,
      label: cp.label,
      sx,
      sy,
      weight: 0,
    });
  }

  screenPinsCache.set(
    canvas,
    drawItems.map((it) => ({
      kind: it.kind,
      id: it.id,
      label: it.label,
      cssX: it.sx / dpr,
      cssY: it.sy / dpr,
    }))
  );

  const curPx = valToPx(plot, maxRange, curX, curY);

  ctx.save();
  ctx.strokeStyle = planeOod ? 'rgba(255, 140, 66, 0.22)' : 'rgba(224, 62, 62, 0.18)';
  ctx.lineWidth = 1;
  ctx.setLineDash([2.5 * dpr, 3 * dpr]);
  ctx.beginPath();
  ctx.moveTo(curPx.sx, padT);
  ctx.lineTo(curPx.sx, padT + plotH);
  ctx.moveTo(padL, curPx.sy);
  ctx.lineTo(padL + plotW, curPx.sy);
  ctx.stroke();
  ctx.restore();

  for (const it of drawItems) {
    if (it.weight < 0.045) continue;
    ctx.strokeStyle = anyOod
      ? `rgba(255, 145, 75, ${(0.32 + 0.64 * it.weight).toFixed(2)})`
      : `rgba(232, 88, 88, ${(0.30 + 0.66 * it.weight).toFixed(2)})`;
    ctx.lineWidth = (1.1 + 2.2 * it.weight) * dpr;
    ctx.beginPath();
    ctx.moveTo(curPx.sx, curPx.sy);
    ctx.lineTo(it.sx, it.sy);
    ctx.stroke();
  }

  const placedLabels = [];
  const findFreeLabelY = (lx, baseY, lw, allowNudge = false) => {
    if (lx + lw > w - 4 * dpr) lx = Math.max(padL, w - lw - 4 * dpr);
    const lh = 10.4 * dpr;
    const offsets = allowNudge ? [0, -lh, lh, -2 * lh, 2 * lh] : [0];
    for (const dy of offsets) {
      const ty = baseY + dy;
      if (ty < padT + 6 * dpr || ty > padT + plotH - 6 * dpr) continue;
      let hit = false;
      for (const b of placedLabels) {
        if (lx < b.x + b.w && lx + lw > b.x && Math.abs(ty - b.y) < lh) {
          hit = true;
          break;
        }
      }
      if (!hit) {
        placedLabels.push({ x: lx, y: ty, w: lw });
        return { x: lx, y: ty };
      }
    }
    return null;
  };

  const priorityScore = (it) => {
    if (it.id === hoveredPinId) return 100;
    if (it.kind === 'custom') return 50;
    if (it.weight >= 0.045) return 10 + it.weight;
    return 0;
  };

  const orderedPins = [...drawItems].sort((a, b) => priorityScore(a) - priorityScore(b));
  for (const it of orderedPins) {
    const isHover = it.id === hoveredPinId;
    if (it.kind === 'custom') {
      const r = (isHover ? 5.6 : 4.4) * dpr;
      ctx.save();
      ctx.translate(it.sx, it.sy);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = isHover ? '#ffffff' : '#f2b857';
      ctx.fillRect(-r * 0.72, -r * 0.72, r * 1.44, r * 1.44);
      ctx.restore();
      continue;
    }

    const baseCol = GROUP_COLORS[it.group] || '#9aa4b4';
    const isContrib = it.weight >= 0.045;
    const rad = (isHover ? 5.2 : isContrib ? 3.8 + it.weight * 1.8 : 2.7) * dpr;

    if (isHover || isContrib) {
      ctx.beginPath();
      ctx.arc(it.sx, it.sy, rad + 2.3 * dpr, 0, Math.PI * 2);
      ctx.strokeStyle = isHover ? '#ffffff' : (anyOod ? 'rgba(255, 150, 80, 0.85)' : 'rgba(232, 88, 88, 0.8)');
      ctx.lineWidth = 1.2 * dpr;
      ctx.stroke();
    }

    ctx.globalAlpha = isHover || isContrib ? 1.0 : 0.78;
    ctx.beginPath();
    ctx.arc(it.sx, it.sy, rad, 0, Math.PI * 2);
    ctx.fillStyle = isHover ? '#ffffff' : baseCol;
    ctx.fill();
    ctx.globalAlpha = 1.0;
  }

  const labelOrder = [...drawItems].sort((a, b) => priorityScore(b) - priorityScore(a));
  for (const it of labelOrder) {
    const isHover = it.id === hoveredPinId;
    if (it.kind === 'custom') {
      const approxW = it.label.length * 5.6 * dpr;
      const slot = findFreeLabelY(it.sx + 6 * dpr, it.sy, approxW, true);
      if (slot || isHover) {
        ctx.font = `700 ${Math.round(8.8 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
        ctx.fillStyle = isHover ? '#ffffff' : '#ffd58c';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(it.label, slot ? slot.x : it.sx + 6 * dpr, slot ? slot.y : it.sy);
      }
      continue;
    }

    const isContrib = it.weight >= 0.045;
    const rad = (isHover ? 5.2 : isContrib ? 3.8 + it.weight * 1.8 : 2.7) * dpr;
    const pctSuffix = it.weight >= 0.1 ? ` ${Math.round(it.weight * 100)}%` : '';
    const fullLbl = `${it.label}${pctSuffix}`;
    const approxW = fullLbl.length * 5.2 * dpr;
    const slot = findFreeLabelY(it.sx + rad + 3 * dpr, it.sy, approxW, isHover || isContrib);

    if (slot || isHover) {
      ctx.font = `${isContrib || isHover ? '700' : '500'} ${Math.round((isContrib || isHover ? 8.8 : 7.7) * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillStyle = isHover ? '#ffffff' : isContrib ? '#f4f6fa' : 'rgba(208, 216, 228, 0.65)';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(fullLbl, slot ? slot.x : it.sx + rad + 3 * dpr, slot ? slot.y : it.sy);
    }
  }

  // 6. Live 2D Cursor Puck + OOD Halo
  if (planeOod) {
    ctx.beginPath();
    ctx.arc(curPx.sx, curPx.sy, 9.0 * dpr, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 140, 66, 0.8)';
    ctx.lineWidth = 1.5 * dpr;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(curPx.sx, curPx.sy, 5.0 * dpr, 0, Math.PI * 2);
  ctx.fillStyle = planeOod ? '#ff7a33' : '#e03e3e';
  ctx.fill();
  ctx.lineWidth = 1.7 * dpr;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  if (spec.showLegend) {
    const isCompact = rect.width < 380;
    const groups = [
      ['US-M', GROUP_COLORS['US-M']],
      ['US-F', GROUP_COLORS['US-F']],
      ['UK-M', GROUP_COLORS['UK-M']],
      ['UK-F', GROUP_COLORS['UK-F']],
    ];
    if (includeWorld) groups.push([isCompact ? 'WLD' : 'WORLD', GROUP_COLORS['WLD-M']]);
    let lx = padL;
    const ly = h - 7.5 * dpr;
    const stepX = (isCompact ? 32 : 39) * dpr;
    ctx.font = `700 ${Math.round(7.4 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (const [gName, gCol] of groups) {
      ctx.fillStyle = gCol;
      ctx.beginPath();
      ctx.arc(lx + 2.5 * dpr, ly, 2.5 * dpr, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(205, 212, 224, 0.65)';
      ctx.fillText(gName, lx + 6.5 * dpr, ly);
      lx += stepX;
    }
  }

  if (planeOod) {
    const planeR = Math.max(Math.abs(curX), Math.abs(curY));
    ctx.font = `700 ${Math.round(7.6 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.fillStyle = '#ffb36b';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(`OOD ${planeR.toFixed(2)}×`, w - padR, 3.5 * dpr);
  }
}

export function bindQualitativePlanePointer(canvas, getContext, {
  onMove2D,
  onSelectPin,
  onHoverPin,
  onRangeWheel,
  onCommitCustom,
}) {
  let dragging = false;
  let startClientX = 0;
  let startClientY = 0;
  let startVals = [0, 0];
  let lockedAxis = null;
  let localHoverId = null;

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const { maxRange } = getContext();
    const delta = e.deltaY > 0 ? 0.22 : -0.22;
    const next = Math.max(1.2, Math.min(4.5, maxRange + delta));
    onRangeWheel?.(next);
  }, { passive: false });

  canvas.addEventListener('pointermove', (e) => {
    const { spec, maxRange } = getContext();
    if (dragging) {
      const { vx, vy } = clientToVal(canvas, spec.showLegend, maxRange, e.clientX, e.clientY);
      let outX = vx;
      let outY = vy;
      if (e.shiftKey) {
        if (!lockedAxis) {
          const dx = Math.abs(e.clientX - startClientX);
          const dy = Math.abs(e.clientY - startClientY);
          if (dx + dy > 4) lockedAxis = dx >= dy ? 'x' : 'y';
        }
        if (lockedAxis === 'x') outY = startVals[1];
        else if (lockedAxis === 'y') outX = startVals[0];
      } else {
        lockedAxis = null;
      }
      onMove2D?.(outX, outY);
      return;
    }

    const hit = hitTest(canvas, e.clientX, e.clientY);
    const nextId = hit?.id || null;
    if (nextId !== localHoverId) {
      localHoverId = nextId;
      canvas.style.cursor = hit ? 'pointer' : 'crosshair';
      onHoverPin?.(nextId);
    }
  });

  canvas.addEventListener('pointerleave', () => {
    if (!dragging && localHoverId !== null) {
      localHoverId = null;
      onHoverPin?.(null);
    }
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const hit = hitTest(canvas, e.clientX, e.clientY);
    if (hit) {
      e.preventDefault();
      onSelectPin?.({ kind: hit.kind, id: hit.id });
      return;
    }

    e.preventDefault();
    const { spec, pos5d, maxRange } = getContext();
    dragging = true;
    lockedAxis = null;
    startClientX = e.clientX;
    startClientY = e.clientY;
    const [ix, iy] = spec.axisIndices;
    startVals = [pos5d[ix], pos5d[iy]];
    try { canvas.setPointerCapture(e.pointerId); } catch {}

    const { vx, vy } = clientToVal(canvas, spec.showLegend, maxRange, e.clientX, e.clientY);
    onMove2D?.(vx, vy);
  });

  const endDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    lockedAxis = null;
    try { canvas.releasePointerCapture(e.pointerId); } catch {}
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  canvas.addEventListener('dblclick', (e) => {
    const hit = hitTest(canvas, e.clientX, e.clientY);
    if (!hit && onCommitCustom) {
      e.preventDefault();
      onCommitCustom();
    }
  });
}
