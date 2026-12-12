/**
 * Pure canvas draw function + pointer binder for the 2D Off-Manifold Alien Mutate Pad (M1 × M2)
 * (zero OOP classes).
 */

const BOUND = 1.45;

const computePlot = (canvas) => {
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 12 || rect.height < 12) return null;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(rect.width * dpr);
  const h = Math.round(rect.height * dpr);
  const padL = 12 * dpr;
  const padR = 12 * dpr;
  const padT = 18 * dpr;
  const padB = 18 * dpr;
  return {
    rect, w, h, dpr,
    left: padL,
    top: padT,
    width: Math.max(20, w - padL - padR),
    height: Math.max(20, h - padT - padB),
  };
};

const valToPx = (plot, vx, vy) => ({
  sx: plot.left + ((vx + BOUND) / (2 * BOUND)) * plot.width,
  sy: plot.top + ((BOUND - vy) / (2 * BOUND)) * plot.height,
});

const clientToVal = (canvas, clientX, clientY) => {
  const plot = computePlot(canvas);
  if (!plot) return { vx: 0, vy: 0 };
  const px = (clientX - plot.rect.left) * plot.dpr;
  const py = (clientY - plot.rect.top) * plot.dpr;
  const nx = Math.max(0, Math.min(1, (px - plot.left) / Math.max(1, plot.width)));
  const ny = Math.max(0, Math.min(1, (py - plot.top) / Math.max(1, plot.height)));
  return {
    vx: -BOUND + nx * 2 * BOUND,
    vy: BOUND - ny * 2 * BOUND,
  };
};

export function drawMutatePad(canvas, vecObj = { x: 0, y: 0 }) {
  if (!canvas) return;
  const plot = computePlot(canvas);
  if (!plot) return;

  const { w, h, dpr, left: padL, top: padT, width: plotW, height: plotH } = plot;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  const vx = Math.max(-BOUND, Math.min(BOUND, Number(vecObj?.x) || 0));
  const vy = Math.max(-BOUND, Math.min(BOUND, Number(vecObj?.y) || 0));
  const mag = Math.hypot(vx, vy);
  const isHot = mag > 1.02;

  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#16181c';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = isHot ? 'rgba(255, 130, 70, 0.36)' : 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1 * dpr;
  ctx.strokeRect(padL, padT, plotW, plotH);

  const uTL = valToPx(plot, -1.0, 1.0);
  const uBR = valToPx(plot, 1.0, -1.0);
  const orig = valToPx(plot, 0, 0);

  ctx.save();
  ctx.strokeStyle = isHot ? 'rgba(240, 175, 95, 0.42)' : 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1 * dpr;
  ctx.setLineDash([3.5 * dpr, 3.5 * dpr]);
  ctx.beginPath();
  ctx.ellipse(orig.sx, orig.sy, (uBR.sx - uTL.sx) * 0.5, (uBR.sy - uTL.sy) * 0.5, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(orig.sx, padT);
  ctx.lineTo(orig.sx, padT + plotH);
  ctx.moveTo(padL, orig.sy);
  ctx.lineTo(padL + plotW, orig.sy);
  ctx.stroke();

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

  const tip = valToPx(plot, vx, vy);

  ctx.beginPath();
  ctx.arc(orig.sx, orig.sy, 2.5 * dpr, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.fill();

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

export function bindMutatePadPointer(canvas, getVec, onChange) {
  let dragging = false;
  let startClientX = 0;
  let startClientY = 0;
  let startVec = [0, 0];
  let lockedAxis = null;

  const emitVec = (x, y) => {
    const cx = Math.max(-BOUND, Math.min(BOUND, x));
    const cy = Math.max(-BOUND, Math.min(BOUND, y));
    onChange?.({ x: cx, y: cy, z: 0, mag: Math.hypot(cx, cy) });
  };

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    dragging = true;
    lockedAxis = null;
    startClientX = e.clientX;
    startClientY = e.clientY;
    const cur = getVec();
    startVec = [cur?.x || 0, cur?.y || 0];
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    const { vx, vy } = clientToVal(canvas, e.clientX, e.clientY);
    emitVec(vx, vy);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const { vx, vy } = clientToVal(canvas, e.clientX, e.clientY);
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
    emitVec(outX, outY);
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
    e.preventDefault();
    emitVec(0, 0);
  });
}
