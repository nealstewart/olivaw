/**
 * 256-D Voice Embedding Monitors:
 *  - EmbedDriftView: 256-D bipolar delta spectrum (Timbre 0-127 | Prosody 128-255)
 *  - EmbedMapView: Interactive 2D latent space map with anchor voices & saved history pins
 */

export class EmbedDriftView {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.refVec = null;
    this.delta = null;
    this.refSigma = 0.095;
    this.angleDeg = 0;

    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this.draw());
      this._ro.observe(this.canvas);
    }
    this.draw();
  }

  setData({ refVec, delta, refSigma = 0.095, angleDeg = 0 }) {
    this.refVec = refVec;
    this.delta = delta;
    this.refSigma = Math.max(1e-5, refSigma);
    this.angleDeg = angleDeg;
    this.draw();
  }

  draw() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(rect.width * dpr);
    const h = Math.round(rect.height * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }

    const ctx = this.ctx;
    const padX = 6 * dpr;
    const padY = 6 * dpr;
    const plotW = w - padX * 2;
    const plotH = h - padY * 2;
    const midY = padY + plotH * 0.5;
    const halfH = plotH * 0.44;

    // Charcoal CRT well
    ctx.fillStyle = '#1a1c20';
    ctx.fillRect(0, 0, w, h);

    // Subtle quarter gridlines + horizontal zero axis
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let q = 1; q < 4; q++) {
      const gx = padX + (plotW * q) / 4;
      ctx.beginPath();
      ctx.moveTo(gx, padY);
      ctx.lineTo(gx, h - padY);
      ctx.stroke();
    }

    // Center divider between Timbre (0-127) and Prosody (128-255)
    const midX = padX + plotW * 0.5;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.setLineDash([3 * dpr, 3 * dpr]);
    ctx.beginPath();
    ctx.moveTo(midX, padY);
    ctx.lineTo(midX, h - padY);
    ctx.stroke();
    ctx.restore();

    // Zero baseline
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.moveTo(padX, midY);
    ctx.lineTo(w - padX, midY);
    ctx.stroke();

    const N = 256;
    const barW = Math.max(1, plotW / N);
    const normScale = this.refSigma * 2.6;

    // Ghost reference silhouette (base or last generated)
    if (this.refVec && this.refVec.length === N) {
      ctx.fillStyle = 'rgba(180, 188, 200, 0.14)';
      for (let i = 0; i < N; i++) {
        const v = Math.max(-1, Math.min(1, this.refVec[i] / normScale));
        const bh = Math.abs(v) * halfH;
        const x = padX + (i / N) * plotW;
        const y = v >= 0 ? midY - bh : midY;
        ctx.fillRect(x, y, Math.max(1, barW - 0.3 * dpr), Math.max(1, bh));
      }
    }

    // Live per-dimension delta bars (New - Old)
    if (this.delta && this.delta.length === N) {
      const hot = this.angleDeg > 45;
      for (let i = 0; i < N; i++) {
        const dNorm = this.delta[i] / normScale;
        if (Math.abs(dNorm) < 0.012) continue;
        const clamped = Math.max(-1, Math.min(1, dNorm));
        const bh = Math.abs(clamped) * halfH;
        const x = padX + (i / N) * plotW;
        const y = clamped >= 0 ? midY - bh : midY;
        // Timbre half: crisp crimson; Prosody half: warm amber-crimson so halves are visually distinct
        if (i < 128) {
          ctx.fillStyle = hot ? '#ff5c5c' : '#d14343';
        } else {
          ctx.fillStyle = hot ? '#ff8b5c' : '#d47452';
        }
        ctx.fillRect(x, y, Math.max(1, barW), Math.max(1.2 * dpr, bh));
      }
    }

    // Half labels
    ctx.font = `700 ${Math.round(8.5 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(216, 222, 232, 0.55)';
    ctx.textAlign = 'left';
    ctx.fillText('TIMBRE 0–127', padX + 3 * dpr, 3 * dpr);
    ctx.textAlign = 'right';
    ctx.fillText('PROSODY 128–255', w - padX - 3 * dpr, 3 * dpr);
  }
}

export class EmbedMapView {
  constructor(canvas, onSelect = null, onPlace = null) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onSelect = onSelect;
    this.onPlace = onPlace; // (mapX, mapY, isCommit) => void
    this.points = [];
    this.screenPins = []; // { point, x, y } in CSS pixels for hit-testing
    this.hoveredId = null;
    this.hoverPos = null; // { x, y } in CSS px when hovering empty space
    this.placing = false;
    this.nearestId = null;
    this.nearestAngle = 999;
    this._viewTransform = { cx: 0, cy: 0, scale: 1, dpr: 1 };

    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this.draw());
      this._ro.observe(this.canvas);
    }
    this._bindPointer();
    this.draw();
  }

  _clientToMapCoords(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const { cx, cy, scale, dpr } = this._viewTransform;
    const px = (clientX - rect.left) * dpr;
    const py = (clientY - rect.top) * dpr;
    const mapX = (px - cx) / Math.max(1e-5, scale);
    const mapY = -(py - cy) / Math.max(1e-5, scale);
    return { mapX, mapY, cssX: clientX - rect.left, cssY: clientY - rect.top };
  }

  _hitTest(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    let best = null;
    let bestDist = 16; // touch-friendly hit radius in CSS px
    for (const pin of this.screenPins) {
      const d = Math.hypot(pin.x - mx, pin.y - my);
      // Prefer custom voice pins slightly over anchors if tightly overlapping
      const score = pin.point.kind === 'history' ? d - 2 : d;
      if (d <= 16 && score < bestDist) {
        bestDist = score;
        best = pin.point;
      }
    }
    return best;
  }

  _bindPointer() {
    this.canvas.addEventListener('pointermove', (e) => {
      if (this.placing && this.onPlace) {
        const { mapX, mapY } = this._clientToMapCoords(e.clientX, e.clientY);
        this.onPlace(mapX, mapY, false);
        return;
      }
      const hit = this._hitTest(e.clientX, e.clientY);
      const nextId = hit ? hit.id : null;
      const rect = this.canvas.getBoundingClientRect();
      this.hoverPos = hit ? null : { x: e.clientX - rect.left, y: e.clientY - rect.top };
      this.hoveredId = nextId;
      this.canvas.style.cursor = hit ? 'pointer' : 'crosshair';
      this.draw();
    });
    this.canvas.addEventListener('pointerleave', () => {
      if (!this.placing && (this.hoveredId !== null || this.hoverPos !== null)) {
        this.hoveredId = null;
        this.hoverPos = null;
        this.canvas.style.cursor = 'default';
        this.draw();
      }
    });
    this.canvas.addEventListener('pointerdown', (e) => {
      const hit = this._hitTest(e.clientX, e.clientY);
      if (hit && this.onSelect) {
        e.preventDefault();
        this.onSelect(hit);
        return;
      }
      if (this.onPlace) {
        e.preventDefault();
        this.placing = true;
        this.hoverPos = null;
        try { this.canvas.setPointerCapture(e.pointerId); } catch {}
        const { mapX, mapY } = this._clientToMapCoords(e.clientX, e.clientY);
        // Single-click & drag previews live without minting a V#; double-click commits a saved Custom Voice
        this.onPlace(mapX, mapY, false);
      }
    });
    const finishPlace = (e) => {
      if (!this.placing) return;
      this.placing = false;
      try { this.canvas.releasePointerCapture(e.pointerId); } catch {}
      if (this.onPlace) {
        const { mapX, mapY } = this._clientToMapCoords(e.clientX, e.clientY);
        this.onPlace(mapX, mapY, false);
      }
    };
    this.canvas.addEventListener('pointerup', finishPlace);
    this.canvas.addEventListener('pointercancel', finishPlace);
    this.canvas.addEventListener('dblclick', (e) => {
      const hit = this._hitTest(e.clientX, e.clientY);
      if (hit) return;
      if (this.onPlace) {
        e.preventDefault();
        const { mapX, mapY } = this._clientToMapCoords(e.clientX, e.clientY);
        this.onPlace(mapX, mapY, true);
      }
    });
  }

  setData({ points = [], nearestId = null, nearestAngle = 999 }) {
    this.points = points;
    this.nearestId = nearestId;
    this.nearestAngle = nearestAngle;
    this.draw();
  }

  draw() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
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
    const radius = Math.min(w, h) * 0.41;

    ctx.fillStyle = '#1a1c20';
    ctx.fillRect(0, 0, w, h);

    // Subtle radar rings & axes
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    [0.35, 0.7, 1.0].forEach((rFrac) => {
      ctx.beginPath();
      ctx.arc(cx, cy, radius * rFrac, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.beginPath();
    ctx.moveTo(4 * dpr, cy);
    ctx.lineTo(w - 4 * dpr, cy);
    ctx.moveTo(cx, 4 * dpr);
    ctx.lineTo(cx, h - 4 * dpr);
    ctx.stroke();

    // Auto-scale to fit all points cleanly around origin A (0,0)
    let maxExtent = 1.05;
    for (const p of this.points) {
      const m = Math.max(Math.abs(p.x), Math.abs(p.y));
      if (m > maxExtent) maxExtent = m;
    }
    const scale = (radius * 0.9) / maxExtent;
    this._viewTransform = { cx, cy, scale, dpr };
    const toPx = (p) => [cx + p.x * scale, cy - p.y * scale];

    // Rebuild clickable screen-space pin cache
    this.screenPins = [];

    // Draw breadcrumb trail connecting generated history pins #1 -> #2 -> ...
    const histPts = this.points.filter((p) => p.kind === 'history');
    if (histPts.length > 1) {
      ctx.beginPath();
      histPts.forEach((p, idx) => {
        const [px, py] = toPx(p);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = 'rgba(220, 185, 130, 0.36)';
      ctx.lineWidth = 1.2 * dpr;
      ctx.stroke();
    }

    const curPt = this.points.find((p) => p.kind === 'current');
    const nearPt = this.points.find((p) => p.id === this.nearestId);

    // Proximity tether when arriving near a landmark (< 24 deg in 256-D)
    if (curPt && nearPt && this.nearestAngle < 24) {
      const [x1, y1] = toPx(curPt);
      const [x2, y2] = toPx(nearPt);
      ctx.save();
      ctx.strokeStyle = this.nearestAngle < 12 ? '#9ec4a3' : '#e6b87d';
      ctx.lineWidth = 1.5 * dpr;
      ctx.setLineDash([2.5 * dpr, 2.5 * dpr]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.font = `700 ${Math.round(8.5 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textBaseline = 'middle';

    // Draw anchors (A/B/C) and clickable history pins (#1..#N)
    let hoveredPin = null;
    for (const p of this.points) {
      if (p.kind === 'current') continue;
      const [px, py] = toPx(p);
      this.screenPins.push({ point: p, x: px / dpr, y: py / dpr });
      const isNear = p.id === this.nearestId && this.nearestAngle < 24;
      const isHover = p.id === this.hoveredId;
      if (isHover) hoveredPin = p;

      if (isHover) {
        ctx.beginPath();
        ctx.arc(px, py, 7.5 * dpr, 0, Math.PI * 2);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2 * dpr;
        ctx.stroke();
      }

      if (p.kind === 'anchor') {
        ctx.beginPath();
        ctx.arc(px, py, (isHover ? 4.2 : isNear ? 3.8 : 3.0) * dpr, 0, Math.PI * 2);
        ctx.fillStyle = isHover ? '#ffffff' : isNear ? '#9ec4a3' : '#969fae';
        ctx.fill();
        ctx.fillStyle = isHover ? '#ffffff' : isNear ? '#c8e8cc' : 'rgba(216,222,232,0.82)';
        ctx.textAlign = 'left';
        ctx.fillText(p.label, px + 5 * dpr, py - 2 * dpr);
      } else if (p.kind === 'history') {
        ctx.beginPath();
        ctx.arc(px, py, (isHover ? 4.8 : isNear ? 4.2 : 3.4) * dpr, 0, Math.PI * 2);
        ctx.fillStyle = isHover ? '#ffffff' : isNear ? '#9ec4a3' : '#e0a254';
        ctx.fill();
        ctx.fillStyle = isHover ? '#ffffff' : isNear ? '#c8e8cc' : '#f0c486';
        ctx.textAlign = 'left';
        ctx.fillText(p.label, px + 5 * dpr, py);
      }
    }

    // Draw live cursor crosshair
    if (curPt) {
      const [px, py] = toPx(curPt);
      ctx.beginPath();
      ctx.arc(px, py, 4.2 * dpr, 0, Math.PI * 2);
      ctx.fillStyle = '#ff5c5c';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.3 * dpr;
      ctx.stroke();
    }

    // Faint hover crosshair when pointing at empty space to create a new embedding
    if (this.hoverPos && !hoveredPin) {
      const hx = this.hoverPos.x * dpr;
      const hy = this.hoverPos.y * dpr;
      ctx.strokeStyle = 'rgba(255, 107, 107, 0.55)';
      ctx.lineWidth = 1 * dpr;
      ctx.beginPath();
      ctx.moveTo(hx - 6 * dpr, hy);
      ctx.lineTo(hx + 6 * dpr, hy);
      ctx.moveTo(hx, hy - 6 * dpr);
      ctx.lineTo(hx, hy + 6 * dpr);
      ctx.stroke();
    }

    // Corner label / hover hint
    ctx.font = `700 ${Math.round(8 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    if (hoveredPin) {
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`CLICK: ${hoveredPin.kind === 'history' ? 'RECALL ' + hoveredPin.label : 'VOICE ' + hoveredPin.label}`, 5 * dpr, 4 * dpr);
    } else if (this.hoverPos) {
      ctx.fillStyle = '#ff8b8b';
      ctx.fillText('DRAG: PREVIEW · DBL-CLK: SAVE V#', 5 * dpr, 4 * dpr);
    } else {
      ctx.fillStyle = 'rgba(216, 222, 232, 0.58)';
      ctx.fillText('SPACE MAP · XY PREVIEW', 5 * dpr, 4 * dpr);
    }
  }
}
