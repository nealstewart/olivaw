/**
 * Real-time single-cycle oscilloscope and Digitakt-style LFO waveform scopes.
 */

export class OscilloscopeView {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.wt = null;
    this.frameIdx = 0;
  }

  setWavetable(wt) {
    this.wt = wt;
    this.frameIdx = 0;
    this.render();
  }

  setActiveFrame(idx) {
    if (!this.wt) return;
    this.frameIdx = Math.max(0, Math.min(this.wt.numFrames - 1, idx | 0));
    this.render();
  }

  render() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(160, Math.floor(this.canvas.clientWidth * dpr));
    const h = Math.max(100, Math.floor(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }

    const ctx = this.ctx;
    ctx.fillStyle = '#1a1c20';
    ctx.fillRect(0, 0, w, h);

    // Center zero line
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    if (!this.wt) return;
    const { data, frameSize } = this.wt;
    const base = this.frameIdx * frameSize;

    ctx.strokeStyle = '#d44848';
    ctx.lineWidth = 2 * dpr;
    ctx.beginPath();
    for (let i = 0; i < frameSize; i++) {
      const x = (i / (frameSize - 1)) * w;
      const y = h * 0.5 - data[base + i] * (h * 0.42);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

/**
 * Digitakt-style live LFO waveform scope.
 * Shows the exact shape scaled/inverted by depth, shaded area, and real-time phase dot.
 */
export class LfoScopeView {
  constructor(canvas, accent = '#ff7b29') {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.accent = accent;
    this.cfg = { mode: 'ONE', wave: 'RAMP', dest: 'POS', sync: '1/2', freeHz: 1.0, depth: 1.0 };
    this.phase = 0;
    this.outVal = 0;
    this.done = false;
    // Deterministic preview steps for RND wave visualization
    this.rndSteps = [0.65, -0.45, 0.9, -0.8, 0.25, 0.72, -0.35, -0.92];
  }

  setConfig(cfg) {
    this.cfg = { ...this.cfg, ...cfg };
    this.render();
  }

  setTelemetry(phase, outVal, done) {
    this.phase = phase ?? 0;
    this.outVal = outVal ?? 0;
    this.done = !!done;
    this.render();
  }

  _evalWave(wave, p) {
    const u = Math.max(0, Math.min(0.9999, p));
    switch (wave) {
      case 'RAMP': return u;
      case 'EXP':  return 1.0 - Math.exp(-4.2 * u);
      case 'TRI':  return u < 0.5 ? (u * 4 - 1) : (3 - u * 4);
      case 'SIN':  return Math.sin(u * Math.PI * 2);
      case 'SQR':  return u < 0.5 ? 1.0 : -1.0;
      case 'RND':  return this.rndSteps[Math.floor(u * this.rndSteps.length)];
      default:     return u;
    }
  }

  render() {
    if (!this.canvas.clientWidth || !this.canvas.clientHeight) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(140, Math.floor(this.canvas.clientWidth * dpr));
    const h = Math.max(54, Math.floor(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }

    const ctx = this.ctx;
    const padX = 8 * dpr;
    const padY = 9 * dpr;
    const plotW = w - padX * 2;
    const plotH = h - padY * 2;
    const midY = padY + plotH * 0.5;
    const ampY = plotH * 0.46;

    // Background
    ctx.fillStyle = '#1a1c20';
    ctx.fillRect(0, 0, w, h);

    // Subtle monochrome grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;
    for (let q = 1; q < 4; q++) {
      const gx = padX + (plotW * q) / 4;
      ctx.beginPath();
      ctx.moveTo(gx, padY);
      ctx.lineTo(gx, h - padY);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.moveTo(padX, midY);
    ctx.lineTo(w - padX, midY);
    ctx.stroke();

    const depth = this.cfg.depth ?? 0;
    const wave = this.cfg.wave || 'RAMP';
    const isOff = this.cfg.dest === 'OFF' || Math.abs(depth) < 0.005;

    // Build waveform path scaled by depth
    const steps = 96;
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const p = i / steps;
      const v = this._evalWave(wave, p) * depth;
      pts.push([padX + p * plotW, midY - v * ampY]);
    }

    // Shaded area under curve to zero line
    ctx.beginPath();
    ctx.moveTo(padX, midY);
    for (let i = 0; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.lineTo(padX + plotW, midY);
    ctx.closePath();
    ctx.fillStyle = isOff ? 'rgba(138,143,153,0.06)' : (this.accent === '#b8bdc7' ? 'rgba(184,189,199,0.13)' : 'rgba(204,68,68,0.16)');
    ctx.fill();

    // Waveform stroke
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
      else ctx.lineTo(pts[i][0], pts[i][1]);
    }
    ctx.strokeStyle = isOff ? 'rgba(154,166,186,0.45)' : this.accent;
    ctx.lineWidth = 1.8 * dpr;
    ctx.stroke();

    // Live phase cursor & dot
    const pClamped = Math.max(0, Math.min(1, this.phase));
    const cx = padX + pClamped * plotW;
    const cy = midY - Math.max(-1, Math.min(1, this.outVal)) * ampY;

    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1 * dpr;
    ctx.beginPath();
    ctx.moveTo(cx, padY);
    ctx.lineTo(cx, h - padY);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, 3.6 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = isOff ? '#9aa6ba' : '#ffffff';
    ctx.fill();
    ctx.lineWidth = 1.6 * dpr;
    ctx.strokeStyle = this.accent;
    ctx.stroke();

    // Corner telemetry badge (top-left, clear of right-edge RAMP/EXP peak)
    const rateTxt = this.cfg.sync === 'free' ? `${Number(this.cfg.freeHz).toFixed(1)}Hz` : this.cfg.sync.toUpperCase();
    const stateTxt = this.cfg.mode === 'ONE' && this.done ? ' · HELD' : '';
    ctx.font = `600 ${Math.round(9 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(230,235,242,0.72)';
    ctx.fillText(`${this.cfg.mode} · ${rateTxt}${stateTxt}`, 6 * dpr, 4 * dpr);
  }
}
