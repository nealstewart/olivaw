/**
 * Pure stateless canvas draw functions for single-cycle oscilloscope and LFO scopes.
 */

const RND_STEPS = [0.65, -0.45, 0.9, -0.8, 0.25, 0.72, -0.35, -0.92];

const evalLfoWave = (wave, p) => {
  const u = Math.max(0, Math.min(0.9999, p));
  switch (wave) {
    case 'RAMP': return u;
    case 'EXP':  return 1.0 - Math.exp(-4.2 * u);
    case 'TRI':  return u < 0.5 ? (u * 4 - 1) : (3 - u * 4);
    case 'SIN':  return Math.sin(u * Math.PI * 2);
    case 'SQR':  return u < 0.5 ? 1.0 : -1.0;
    case 'RND':  return RND_STEPS[Math.floor(u * RND_STEPS.length)];
    default:     return u;
  }
};

export function drawOscilloscope(canvas, { wt = null, frameIdx = 0 } = {}) {
  if (!canvas || !canvas.clientWidth || !canvas.clientHeight) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(160, Math.floor(canvas.clientWidth * dpr));
  const h = Math.max(100, Math.floor(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1a1c20';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.stroke();

  if (!wt) return;
  const { data, frameSize } = wt;
  const clampedFrame = Math.max(0, Math.min(wt.numFrames - 1, frameIdx | 0));
  const base = clampedFrame * frameSize;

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

export function drawLfoScope(canvas, { cfg, phase = 0, outVal = 0, done = false, accent = '#ff7b29' } = {}) {
  if (!canvas || !cfg || !canvas.clientWidth || !canvas.clientHeight) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(140, Math.floor(canvas.clientWidth * dpr));
  const h = Math.max(54, Math.floor(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  const ctx = canvas.getContext('2d');
  const padX = 8 * dpr;
  const padY = 9 * dpr;
  const plotW = w - padX * 2;
  const plotH = h - padY * 2;
  const midY = padY + plotH * 0.5;
  const ampY = plotH * 0.46;

  ctx.fillStyle = '#1a1c20';
  ctx.fillRect(0, 0, w, h);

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

  const depth = cfg.depth ?? 0;
  const wave = cfg.wave || 'RAMP';
  const isOff = cfg.dest === 'OFF' || Math.abs(depth) < 0.005;

  const steps = 96;
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const p = i / steps;
    const v = evalLfoWave(wave, p) * depth;
    pts.push([padX + p * plotW, midY - v * ampY]);
  }

  ctx.beginPath();
  ctx.moveTo(padX, midY);
  for (let i = 0; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.lineTo(padX + plotW, midY);
  ctx.closePath();
  ctx.fillStyle = isOff ? 'rgba(138,143,153,0.06)' : (accent === '#b8bdc7' ? 'rgba(184,189,199,0.13)' : 'rgba(204,68,68,0.16)');
  ctx.fill();

  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
    else ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.strokeStyle = isOff ? 'rgba(154,166,186,0.45)' : accent;
  ctx.lineWidth = 1.8 * dpr;
  ctx.stroke();

  const pClamped = Math.max(0, Math.min(1, phase));
  const cx = padX + pClamped * plotW;
  const cy = midY - Math.max(-1, Math.min(1, outVal)) * ampY;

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
  ctx.strokeStyle = accent;
  ctx.stroke();

  const rateTxt = cfg.sync === 'free' ? `${Number(cfg.freeHz).toFixed(1)}Hz` : cfg.sync.toUpperCase();
  const stateTxt = cfg.mode === 'ONE' && done ? ' · HELD' : '';
  ctx.font = `600 ${Math.round(9 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(230,235,242,0.72)';
  ctx.fillText(`${cfg.mode} · ${rateTxt}${stateTxt}`, 6 * dpr, 4 * dpr);
}
