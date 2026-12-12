/**
 * 2D Off-Manifold Alien Mutate Pad (M1 × M2).
 */

export class MutatePad2D {
  constructor(canvas, { onChange = null } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onChange = onChange;

    this.bound = 1.45;
    this.vec = [0, 0]; // [m1, m2] in [-1.45, +1.45], scaled by mutateGainSigma (0..4.0σ)
    this._plot = { left: 0, top: 0, width: 1, height: 1, dpr: 1 };

    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this.render());
      this._ro.observe(this.canvas);
    }
    this._bindPointer();
    this.render();
  }

  reset(emit = true) {
    this.setVectorObj({ x: 0, y: 0, z: 0 }, emit);
  }

  getVectorObj() {
    const [x, y] = this.vec;
    return { x, y, z: 0, mag: Math.hypot(x, y) };
  }

  setVectorObj(v, emit = true) {
    const b = this.bound;
    const x = Math.max(-b, Math.min(b, Number(v?.x) || 0));
    const y = Math.max(-b, Math.min(b, Number(v?.y) || 0));
    this.vec = [x, y];
    this.render();
    if (emit && this.onChange) this.onChange(this.getVectorObj());
  }

  _valToPx(vx, vy) {
    const { left, top, width, height } = this._plot;
    const b = this.bound;
    return {
      sx: left + ((vx + b) / (2 * b)) * width,
      sy: top + ((b - vy) / (2 * b)) * height,
    };
  }

  _clientToVal(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const { left, top, width, height, dpr } = this._plot;
    const px = (clientX - rect.left) * dpr;
    const py = (clientY - rect.top) * dpr;
    const b = this.bound;
    const nx = Math.max(0, Math.min(1, (px - left) / Math.max(1, width)));
    const ny = Math.max(0, Math.min(1, (py - top) / Math.max(1, height)));
    return {
      vx: -b + nx * 2 * b,
      vy: b - ny * 2 * b,
    };
  }

  _bindPointer() {
    let dragging = false;
    let startClientX = 0;
    let startClientY = 0;
    let startVec = [0, 0];
    let lockedAxis = null;

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      dragging = true;
      lockedAxis = null;
      startClientX = e.clientX;
      startClientY = e.clientY;
      startVec = [...this.vec];
      try { this.canvas.setPointerCapture(e.pointerId); } catch {}
      const { vx, vy } = this._clientToVal(e.clientX, e.clientY);
      this.setVectorObj({ x: vx, y: vy }, true);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const { vx, vy } = this._clientToVal(e.clientX, e.clientY);
      let outX = vx;
      let outY = vy;
      if (e.shiftKey) {
        if (!lockedAxis) {
          const dx = Math.abs(e.clientX - startClientX);
          const dy = Math.abs(e.clientY - startClientY);
          if (dx + dy > 4) lockedAxis = dx >= dy ? 'x' : 'y';
        }
        if (lockedAxis === 'x') outY = startVec[1];
        else if (lockedAxis === 'y') outX = startVec[0];
      } else {
        lockedAxis = null;
      }
      this.setVectorObj({ x: outX, y: outY }, true);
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
    const padL = 12 * dpr;
    const padR = 12 * dpr;
    const padT = 18 * dpr;
    const padB = 18 * dpr;
    const plotW = Math.max(20, w - padL - padR);
    const plotH = Math.max(20, h - padT - padB);
    this._plot = { left: padL, top: padT, width: plotW, height: plotH, dpr };

    const mag = Math.hypot(this.vec[0], this.vec[1]);
    const isHot = mag > 1.02;

    ctx.fillStyle = '#16181c';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = isHot ? 'rgba(255, 130, 70, 0.36)' : 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1 * dpr;
    ctx.strokeRect(padL, padT, plotW, plotH);

    // Inner 1.0x reference box & ellipse
    const uTL = this._valToPx(-1.0, 1.0);
    const uBR = this._valToPx(1.0, -1.0);
    const orig = this._valToPx(0, 0);
    ctx.save();
    ctx.strokeStyle = isHot ? 'rgba(240, 175, 95, 0.42)' : 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1 * dpr;
    ctx.setLineDash([3.5 * dpr, 3.5 * dpr]);
    ctx.beginPath();
    ctx.ellipse(
      orig.sx,
      orig.sy,
      (uBR.sx - uTL.sx) * 0.5,
      (uBR.sy - uTL.sy) * 0.5,
      0,
      0,
      Math.PI * 2
    );
    ctx.stroke();
    ctx.restore();

    // Zero crosshairs
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(orig.sx, padT);
    ctx.lineTo(orig.sx, padT + plotH);
    ctx.moveTo(padL, orig.sy);
    ctx.lineTo(padL + plotW, orig.sy);
    ctx.stroke();

    // Axis labels
    ctx.font = `700 ${Math.round(8.0 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.fillStyle = 'rgba(220, 226, 236, 0.65)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('↑ M2+ (ALIEN Y)', orig.sx, 3.5 * dpr);
    ctx.textBaseline = 'bottom';
    ctx.fillText('↓ M2- (DBL-CLK: ZERO)', orig.sx, padT + plotH + 13 * dpr);

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText('← M1-', padL + 4 * dpr, orig.sy - 7 * dpr);
    ctx.textAlign = 'right';
    ctx.fillText('M1+ →', padL + plotW - 4 * dpr, orig.sy - 7 * dpr);

    const tip = this._valToPx(this.vec[0], this.vec[1]);

    // Origin dot
    ctx.beginPath();
    ctx.arc(orig.sx, orig.sy, 2.5 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.fill();

    // Vector ray
    ctx.strokeStyle = isHot ? '#ff7a33' : '#e04848';
    ctx.lineWidth = 2.1 * dpr;
    ctx.beginPath();
    ctx.moveTo(orig.sx, orig.sy);
    ctx.lineTo(tip.sx, tip.sy);
    ctx.stroke();

    if (isHot) {
      ctx.beginPath();
      ctx.arc(tip.sx, tip.sy, 8.6 * dpr, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 140, 66, 0.78)';
      ctx.lineWidth = 1.4 * dpr;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(tip.sx, tip.sy, 4.8 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = isHot ? '#ff7a33' : '#e03e3e';
    ctx.fill();
    ctx.lineWidth = 1.6 * dpr;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  }
}
