/**
 * Pure stateless canvas draw function + pointer scrub binder for the 2D wavetable ribbon.
 * Uses a `WeakMap` offscreen bitmap cache keyed by `(canvas -> { wt, w, h, baseCanvas })`
 * so 60fps playhead updates only blit the cached static layer.
 */

const bitmapCache = new WeakMap();

function renderStaticLayer(baseCanvas, wt) {
  const w = baseCanvas.width;
  const h = baseCanvas.height;
  const ctx = baseCanvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  ctx.fillStyle = '#1a1c20';
  ctx.fillRect(0, 0, w, h);
  if (!wt) return;

  const { data, numFrames, frameSize, spans, timeline } = wt;
  const labelH = 24 * dpr;
  const bodyTop = labelH;
  const bodyH = h - bodyTop;

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.lineWidth = 1;
  for (let g = 1; g < 4; g++) {
    const y = bodyTop + (bodyH * g) / 4;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  const catColors = {
    vowel:     'rgba(204, 68, 68, 0.16)',
    liquid:    'rgba(184, 189, 199, 0.10)',
    nasal:     'rgba(154, 160, 170, 0.09)',
    fricative: 'rgba(216, 130, 130, 0.13)',
    plosive:   'rgba(204, 68, 68, 0.24)',
    pause:     'rgba(255, 255, 255, 0.02)',
  };

  ctx.font = `600 ${Math.round(10 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  spans.forEach((sp, idx) => {
    const x0 = sp.startFrac * w;
    const x1 = sp.endFrac * w;
    const sw = x1 - x0;

    ctx.fillStyle = catColors[sp.cat] || 'rgba(255,255,255,0.04)';
    ctx.fillRect(x0, 0, sw, labelH);

    if (idx > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.beginPath();
      ctx.moveTo(x0, 0);
      ctx.lineTo(x0, h);
      ctx.stroke();
    }

    if (sw > 14 * dpr) {
      ctx.fillStyle = sp.cat === 'pause' ? 'rgba(255,255,255,0.35)' : '#e2e8f0';
      ctx.fillText(sp.sym === '_' ? '·' : sp.sym, x0 + sw * 0.5, labelH * 0.52);
    }
  });

  const colW = w / numFrames;
  const midY = bodyTop + bodyH * 0.5;
  const maxAmpH = bodyH * 0.44;

  for (let f = 0; f < numFrames; f++) {
    const base = f * frameSize;
    let minV = 0;
    let maxV = 0;
    let rms = 0;
    let zc = 0;
    for (let s = 0; s < frameSize; s++) {
      const v = data[base + s];
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
      rms += v * v;
      if (s > 0 && ((data[base + s - 1] <= 0 && v > 0) || (data[base + s - 1] >= 0 && v < 0))) {
        zc++;
      }
    }
    rms = Math.sqrt(rms / frameSize);
    const brightness = Math.min(1, zc / 48);

    const x = f * colW;
    const yTop = midY - maxV * maxAmpH;
    const yBot = midY - minV * maxAmpH;
    const barH = Math.max(1.5 * dpr, yBot - yTop);

    const r = Math.round(165 + brightness * 55);
    const g = Math.round(168 - brightness * 90);
    const b = Math.round(176 - brightness * 98);
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${0.24 + rms * 0.68})`;
    ctx.fillRect(x, yTop, Math.max(1, colW - 0.5), barH);
  }

  const drawFormantCurve = (formantIdx, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6 * dpr;
    ctx.beginPath();
    for (let f = 0; f < numFrames; f++) {
      const freq = timeline[f].f[formantIdx];
      const norm = Math.max(0, Math.min(1, (Math.log2(freq / 180)) / Math.log2(3600 / 180)));
      const x = (f + 0.5) * colW;
      const y = bodyTop + bodyH * (1 - norm * 0.88 - 0.06);
      if (f === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  };
  drawFormantCurve(0, 'rgba(227, 104, 104, 0.88)');
  drawFormantCurve(1, 'rgba(184, 189, 199, 0.80)');
}

function getStaticBitmap(canvas, wt, w, h) {
  let entry = bitmapCache.get(canvas);
  if (!entry) {
    entry = { baseCanvas: document.createElement('canvas'), wt: undefined, w: 0, h: 0 };
    bitmapCache.set(canvas, entry);
  }
  if (entry.wt !== wt || entry.w !== w || entry.h !== h) {
    entry.baseCanvas.width = w;
    entry.baseCanvas.height = h;
    renderStaticLayer(entry.baseCanvas, wt);
    entry.wt = wt;
    entry.w = w;
    entry.h = h;
  }
  return entry.baseCanvas;
}

export function drawWavetableMap(canvas, { wt = null, playheadFrame = 0, envVal = 0, dragging = false } = {}) {
  if (!canvas || !canvas.clientWidth || !canvas.clientHeight) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(300, Math.floor(canvas.clientWidth * dpr));
  const h = Math.max(120, Math.floor(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  const baseCanvas = getStaticBitmap(canvas, wt, w, h);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(baseCanvas, 0, 0);
  if (!wt) return;

  const frac = playheadFrame / Math.max(1, wt.numFrames - 1);
  const x = frac * w;
  const alpha = dragging ? 1.0 : (0.35 + Math.min(1, envVal) * 0.65);

  ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
  ctx.lineWidth = 2 * dpr;
  ctx.beginPath();
  ctx.moveTo(x, 0);
  ctx.lineTo(x, h);
  ctx.stroke();

  const fIdx = Math.round(playheadFrame);
  const sym = wt.timeline[fIdx]?.sym || '';
  const tag = `F${String(fIdx + 1).padStart(3, '0')} ${sym === '_' ? 'PAUSE' : sym}`;
  ctx.font = `600 ${Math.round(10 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
  const tw = ctx.measureText(tag).width + 12 * dpr;
  const bx = Math.min(w - tw - 4 * dpr, Math.max(4 * dpr, x + 6 * dpr));
  const by = h - 22 * dpr;

  ctx.fillStyle = 'rgba(11, 12, 14, 0.92)';
  ctx.fillRect(bx, by, tw, 18 * dpr);
  ctx.strokeStyle = 'rgba(204, 68, 68, 0.75)';
  ctx.lineWidth = 1;
  ctx.strokeRect(bx, by, tw, 18 * dpr);
  ctx.fillStyle = '#e36868';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(tag, bx + 6 * dpr, by + 9 * dpr);
}

export function bindWavetableScrub(canvas, getWt, onScrub) {
  let dragging = false;

  const getPos = (e) => {
    const rect = canvas.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
  };

  const handleMove = (e) => {
    const pos = getPos(e);
    const wt = getWt();
    if (wt) {
      drawWavetableMap(canvas, { wt, playheadFrame: pos * (wt.numFrames - 1), envVal: 1, dragging: true });
    }
    onScrub?.(true, pos);
  };

  canvas.addEventListener('pointerdown', (e) => {
    dragging = true;
    canvas.setPointerCapture(e.pointerId);
    handleMove(e);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    handleMove(e);
  });

  const endScrub = () => {
    if (!dragging) return;
    dragging = false;
    onScrub?.(false, 0);
  };
  canvas.addEventListener('pointerup', endScrub);
  canvas.addEventListener('pointercancel', endScrub);

  return () => dragging;
}
