/**
 * Pure stateless canvas draw function for 01:SPEECH Utterance & Raw Sample Monitor.
 */

export function drawRawSample(canvas, { mode = 'synth', pcm = null, numFrames = 64, wt = null, playFrac = -1 } = {}) {
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 10 || rect.height < 10) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(rect.width * dpr);
  const h = Math.round(rect.height * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  const ctx = canvas.getContext('2d');
  const padX = 10 * dpr;
  const padY = 12 * dpr;
  const plotW = w - padX * 2;
  const plotH = h - padY * 2;
  const midY = padY + plotH * 0.5;

  ctx.fillStyle = '#1a1c20';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  for (let q = 1; q < 8; q++) {
    const gx = padX + (plotW * q) / 8;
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

  if (mode === 'neural' || mode === 'file') {
    if (!pcm || pcm.length === 0) {
      ctx.font = `700 ${Math.round(11 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillStyle = 'rgba(216, 222, 232, 0.55)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const hint = mode === 'file'
        ? 'NO AUDIO FILE LOADED — CLICK ↑ LOAD AUDIO FILE'
        : 'NO SPEECH SAMPLE RENDERED YET — CLICK ⚡ GENERATE SAMPLE';
      ctx.fillText(hint, w * 0.5, midY);
      return;
    }

    const N = pcm.length;
    const cols = Math.max(64, Math.min(800, Math.floor(plotW)));
    const spp = N / cols;
    const ampH = plotH * 0.45;

    ctx.fillStyle = '#d14343';
    for (let c = 0; c < cols; c++) {
      const s0 = Math.floor(c * spp);
      const s1 = Math.min(N, Math.max(s0 + 1, Math.floor((c + 1) * spp)));
      let mn = 1;
      let mx = -1;
      for (let i = s0; i < s1; i++) {
        const v = pcm[i];
        if (v < mn) mn = v;
        if (v > mx) mx = v;
      }
      const x = padX + (c / cols) * plotW;
      const yTop = midY - Math.min(1, Math.max(-1, mx)) * ampH;
      const yBot = midY - Math.min(1, Math.max(-1, mn)) * ampH;
      ctx.fillRect(x, yTop, Math.max(1, plotW / cols), Math.max(1.2 * dpr, yBot - yTop));
    }

    ctx.strokeStyle = 'rgba(230, 184, 125, 0.35)';
    ctx.beginPath();
    for (let f = 0; f <= numFrames; f += 4) {
      const tx = padX + (f / numFrames) * plotW;
      ctx.moveTo(tx, h - padY);
      ctx.lineTo(tx, h - padY + 5 * dpr);
    }
    ctx.stroke();

    if (playFrac >= 0 && playFrac <= 1) {
      const cx = padX + playFrac * plotW;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6 * dpr;
      ctx.beginPath();
      ctx.moveTo(cx, padY);
      ctx.lineTo(cx, h - padY);
      ctx.stroke();
    }
    return;
  }

  const spans = wt?.spans || [];
  const timeline = wt?.timeline || [];
  if (!spans.length) return;

  ctx.font = `700 ${Math.round(10 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.textBaseline = 'top';
  for (const sp of spans) {
    const x0 = padX + sp.startFrac * plotW;
    const x1 = padX + sp.endFrac * plotW;
    const bw = Math.max(1, x1 - x0 - 1 * dpr);
    ctx.fillStyle = sp.cat === 'vowel'
      ? 'rgba(209, 67, 67, 0.18)'
      : sp.cat === 'pause'
        ? 'rgba(255, 255, 255, 0.03)'
        : 'rgba(230, 184, 125, 0.14)';
    ctx.fillRect(x0, padY + 4 * dpr, bw, plotH - 8 * dpr);

    if (bw > 16 * dpr && sp.sym !== '_') {
      ctx.fillStyle = sp.cat === 'vowel' ? '#ff9494' : '#e6c594';
      ctx.textAlign = 'center';
      ctx.fillText(sp.sym, x0 + bw * 0.5, padY + 8 * dpr);
    }
  }

  if (timeline.length > 1) {
    const hzToY = (hz) => {
      const norm = Math.max(0, Math.min(1, (hz - 200) / 3000));
      return padY + plotH - 10 * dpr - norm * (plotH - 34 * dpr);
    };
    [0, 1].forEach((fIdx) => {
      ctx.beginPath();
      timeline.forEach((frame, idx) => {
        const x = padX + (idx / Math.max(1, timeline.length - 1)) * plotW;
        const y = hzToY(frame.f?.[fIdx] || (fIdx === 0 ? 500 : 1500));
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = fIdx === 0 ? '#e05252' : '#e6b87d';
      ctx.lineWidth = 2 * dpr;
      ctx.stroke();
    });
  }
}
