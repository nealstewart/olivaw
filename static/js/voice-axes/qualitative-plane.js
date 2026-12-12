/**
 * Interactive 2D orthographic XY plane over any 2 axes of the 5D qualitative voice space.
 */

import { VOICE_SEMANTIC_META } from '../voice-vectors.js';
import {
  GROUP_COLORS,
  getVoicePos5D,
  project256ToSemantic5D,
  solveSemanticBlend5D,
} from './semantic-5d.js';

export class QualitativePlane2D {
  constructor(canvas, {
    axisIndices = [0, 1],
    xNegLabel = '← -X',
    xPosLabel = '+X →',
    yNegLabel = '↓ -Y',
    yPosLabel = '↑ +Y',
    quadLabels = ['', '', '', ''], // [topLeft, topRight, botLeft, botRight]
    showLegend = false,
    onMove2D = null,
    onSelectPin = null,
    onHoverPin = null,
    onRangeWheel = null,
    onCommitCustom = null,
  } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.axisIndices = axisIndices;
    this.xNegLabel = xNegLabel;
    this.xPosLabel = xPosLabel;
    this.yNegLabel = yNegLabel;
    this.yPosLabel = yPosLabel;
    this.quadLabels = quadLabels;
    this.showLegend = showLegend;

    this.onMove2D = onMove2D;
    this.onSelectPin = onSelectPin;
    this.onHoverPin = onHoverPin;
    this.onRangeWheel = onRangeWheel;
    this.onCommitCustom = onCommitCustom;

    const adam = VOICE_SEMANTIC_META.find((m) => m.id === 'am_adam') || VOICE_SEMANTIC_META[0];
    this.pos5d = getVoicePos5D(adam);
    this.blend = solveSemanticBlend5D(this.pos5d, false);
    this.maxRange = 2.6;
    this.includeWorld = false;
    this.customPins = []; // [{ id, label, vec256 }]

    this.hoveredPin = null;
    this.externalHoverId = null;
    this._screenPins = [];
    this._plot = { left: 0, top: 0, width: 1, height: 1, dpr: 1 };

    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this.render());
      this._ro.observe(this.canvas);
    }
    this._bindPointer();
    this.render();
  }

  setAxisSpec({ axisIndices, xNegLabel, xPosLabel, yNegLabel, yPosLabel, quadLabels } = {}) {
    if (Array.isArray(axisIndices) && axisIndices.length === 2) this.axisIndices = axisIndices;
    if (xNegLabel !== undefined) this.xNegLabel = xNegLabel;
    if (xPosLabel !== undefined) this.xPosLabel = xPosLabel;
    if (yNegLabel !== undefined) this.yNegLabel = yNegLabel;
    if (yPosLabel !== undefined) this.yPosLabel = yPosLabel;
    if (Array.isArray(quadLabels)) this.quadLabels = quadLabels;
    this.render();
  }

  setState({ pos5d, blend, maxRange, includeWorld, customPins } = {}) {
    if (Array.isArray(pos5d) && pos5d.length >= 4) {
      this.pos5d = [pos5d[0], pos5d[1], pos5d[2], pos5d[3], pos5d[4] ?? 0];
    }
    if (blend) this.blend = blend;
    if (typeof maxRange === 'number') this.maxRange = maxRange;
    if (typeof includeWorld === 'boolean') this.includeWorld = includeWorld;
    if (Array.isArray(customPins)) this.customPins = customPins;
    this.render();
  }

  setExternalHoverId(id) {
    const next = id || null;
    if (this.externalHoverId !== next) {
      this.externalHoverId = next;
      this.render();
    }
  }

  _valToPx(vx, vy) {
    const { left, top, width, height } = this._plot;
    const r = this.maxRange;
    const sx = left + ((vx + r) / (2 * r)) * width;
    const sy = top + ((r - vy) / (2 * r)) * height;
    return { sx, sy };
  }

  _clientToVal(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const { left, top, width, height, dpr } = this._plot;
    const px = (clientX - rect.left) * dpr;
    const py = (clientY - rect.top) * dpr;
    const r = this.maxRange;
    const nx = Math.max(0, Math.min(1, (px - left) / Math.max(1, width)));
    const ny = Math.max(0, Math.min(1, (py - top) / Math.max(1, height)));
    return {
      vx: -r + nx * 2 * r,
      vy: r - ny * 2 * r,
    };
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

  _bindPointer() {
    let dragging = false;
    let startClientX = 0;
    let startClientY = 0;
    let startVals = [0, 0];
    let lockedAxis = null; // 'x' | 'y' when Shift is held

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const delta = e.deltaY > 0 ? 0.22 : -0.22;
      const next = Math.max(1.2, Math.min(4.5, this.maxRange + delta));
      this.onRangeWheel?.(next);
    }, { passive: false });

    this.canvas.addEventListener('pointermove', (e) => {
      if (dragging) {
        const { vx, vy } = this._clientToVal(e.clientX, e.clientY);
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
        this.onMove2D?.(outX, outY);
        return;
      }

      const hit = this._hitTest(e.clientX, e.clientY);
      if ((hit?.id || null) !== (this.hoveredPin?.id || null)) {
        this.hoveredPin = hit;
        this.canvas.style.cursor = hit ? 'pointer' : 'crosshair';
        this.onHoverPin?.(hit);
        this.render();
      }
    });

    this.canvas.addEventListener('pointerleave', () => {
      if (!dragging && this.hoveredPin) {
        this.hoveredPin = null;
        this.onHoverPin?.(null);
        this.render();
      }
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const hit = this._hitTest(e.clientX, e.clientY);
      if (hit) {
        e.preventDefault();
        this.onSelectPin?.({ kind: hit.kind, id: hit.id });
        return;
      }

      e.preventDefault();
      dragging = true;
      lockedAxis = null;
      startClientX = e.clientX;
      startClientY = e.clientY;
      const [ix, iy] = this.axisIndices;
      startVals = [this.pos5d[ix], this.pos5d[iy]];
      try { this.canvas.setPointerCapture(e.pointerId); } catch {}

      const { vx, vy } = this._clientToVal(e.clientX, e.clientY);
      this.onMove2D?.(vx, vy);
    });

    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      lockedAxis = null;
      try { this.canvas.releasePointerCapture(e.pointerId); } catch {}
    };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);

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
    const padL = 12 * dpr;
    const padR = 12 * dpr;
    const padT = 18 * dpr;
    const padB = (this.showLegend ? 22 : 18) * dpr;
    const plotW = Math.max(20, w - padL - padR);
    const plotH = Math.max(20, h - padT - padB);
    this._plot = { left: padL, top: padT, width: plotW, height: plotH, dpr };

    const [ix, iy] = this.axisIndices;
    const curX = this.pos5d[ix];
    const curY = this.pos5d[iy];
    const planeOod = Math.max(Math.abs(curX), Math.abs(curY)) > 1.05;
    const anyOod = (this.blend?.oodRadius || 0) > 1.05;

    // 1. Outer Out-of-Distribution (OOD) Distortion Frontier background
    ctx.fillStyle = '#16181c';
    ctx.fillRect(0, 0, w, h);

    // Outer plot border (crimson OOD frontier frame)
    ctx.strokeStyle = planeOod ? 'rgba(255, 130, 70, 0.36)' : 'rgba(210, 80, 80, 0.22)';
    ctx.lineWidth = 1 * dpr;
    ctx.strokeRect(padL, padT, plotW, plotH);

    // Subtle coordinate grid lines at integer / 0.5 intervals
    const step = this.maxRange > 2.8 ? 1.0 : 0.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let g = -Math.floor(this.maxRange / step) * step; g <= this.maxRange + 1e-4; g += step) {
      if (Math.abs(g) < 1e-4 || Math.abs(Math.abs(g) - 1.0) < 1e-4) continue;
      const gx = this._valToPx(g, 0).sx;
      const gy = this._valToPx(0, g).sy;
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
    const hullTL = this._valToPx(-1.0, 1.0);
    const hullBR = this._valToPx(1.0, -1.0);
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

    // 1.0x Normal Hull corner tag
    ctx.font = `700 ${Math.round(7.5 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.fillStyle = planeOod ? 'rgba(240, 175, 95, 0.72)' : 'rgba(136, 202, 167, 0.70)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText('1.0× HUMAN HULL', hullTL.sx + 3 * dpr, hullTL.sy - 2 * dpr);

    // Quadrant watermarks inside the 1.0x square
    if (hullW > 78 * dpr && hullH > 58 * dpr) {
      ctx.font = `700 ${Math.round(7.5 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillStyle = 'rgba(205, 214, 228, 0.16)';
      const qPadX = 5 * dpr;
      const qPadY = 5 * dpr;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      if (this.quadLabels[0]) ctx.fillText(this.quadLabels[0], hullTL.sx + qPadX, hullTL.sy + qPadY);
      ctx.textAlign = 'right';
      if (this.quadLabels[1]) ctx.fillText(this.quadLabels[1], hullBR.sx - qPadX, hullTL.sy + qPadY);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      if (this.quadLabels[2]) ctx.fillText(this.quadLabels[2], hullTL.sx + qPadX, hullBR.sy - qPadY);
      ctx.textAlign = 'right';
      if (this.quadLabels[3]) ctx.fillText(this.quadLabels[3], hullBR.sx - qPadX, hullBR.sy - qPadY);
    }

    // 3. Zero Crosshairs (x = 0, y = 0)
    const orig = this._valToPx(0, 0);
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
    ctx.fillText(this.yPosLabel, orig.sx, 3.5 * dpr);
    ctx.textBaseline = 'bottom';
    ctx.fillText(this.yNegLabel, orig.sx, padT + plotH + 13 * dpr);

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(this.xNegLabel, padL + 4 * dpr, orig.sy - 7 * dpr);
    ctx.textAlign = 'right';
    ctx.fillText(this.xPosLabel, padL + plotW - 4 * dpr, orig.sy - 7 * dpr);

    // 5. Gather & Draw Voice Pins + Custom Pins
    const weightMap = new Map((this.blend?.voiceWeights || []).map((vw) => [vw.id, vw.weight]));
    const pool = this.includeWorld ? VOICE_SEMANTIC_META : VOICE_SEMANTIC_META.filter((m) => !m.world);
    const drawItems = [];

    for (const m of pool) {
      const vx = m.coords[ix];
      const vy = m.coords[iy];
      const { sx, sy } = this._valToPx(vx, vy);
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

    for (const cp of this.customPins) {
      const c5 = cp.vec256 ? project256ToSemantic5D(cp.vec256) : (cp.pos5d || [0, 0, 0, 0, 0]);
      const { sx, sy } = this._valToPx(c5[ix], c5[iy]);
      drawItems.push({
        kind: 'custom',
        id: cp.id,
        label: cp.label,
        sx,
        sy,
        weight: 0,
      });
    }

    this._screenPins = drawItems.map((it) => ({
      kind: it.kind,
      id: it.id,
      label: it.label,
      cssX: it.sx / dpr,
      cssY: it.sy / dpr,
    }));

    const curPx = this._valToPx(curX, curY);

    // Subtle cursor alignment hairlines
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

    // Blend / Extrapolation tethers from 2D cursor to active 4D blended voices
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

    // Smart collision-free label placement (nudges stacked contributing voices so names never overlap!)
    const activeHoverId = this.hoveredPin?.id || this.externalHoverId;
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
      if (it.id === activeHoverId) return 100;
      if (it.kind === 'custom') return 50;
      if (it.weight >= 0.045) return 10 + it.weight;
      return 0;
    };

    // Draw pins back-to-front (passive first, then contributing, custom, hovered on top)
    const orderedPins = [...drawItems].sort((a, b) => priorityScore(a) - priorityScore(b));
    for (const it of orderedPins) {
      const isHover = it.id === activeHoverId;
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

    // Place & draw labels highest-priority first so top blended voices stack cleanly without overlapping
    const labelOrder = [...drawItems].sort((a, b) => priorityScore(b) - priorityScore(a));
    for (const it of labelOrder) {
      const isHover = it.id === activeHoverId;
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

    // Optional group legend at bottom-left
    if (this.showLegend) {
      const isCompact = rect.width < 380;
      const groups = [
        ['US-M', GROUP_COLORS['US-M']],
        ['US-F', GROUP_COLORS['US-F']],
        ['UK-M', GROUP_COLORS['UK-M']],
        ['UK-F', GROUP_COLORS['UK-F']],
      ];
      if (this.includeWorld) groups.push([isCompact ? 'WLD' : 'WORLD', GROUP_COLORS['WLD-M']]);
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

    // Top-right OOD badge when outside 1.0x on this plane
    if (planeOod) {
      const planeR = Math.max(Math.abs(curX), Math.abs(curY));
      ctx.font = `700 ${Math.round(7.6 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillStyle = '#ffb36b';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(`OOD ${planeR.toFixed(2)}×`, w - padR, 3.5 * dpr);
    }
  }
}
