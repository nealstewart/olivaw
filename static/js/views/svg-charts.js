/**
 * Memoized pure `lit-html` SVG chart views (zero `<canvas>`, zero `ResizeObserver`).
 *   - `adsrSvgView(synthParams)`: ADSR envelope & gate preview
 *   - `embedDriftSvgView(drift)`: 256-D bipolar differential drift spectrum
 */

import { html, svg } from '../../vendor/lit-html/lit-html.js';

const adsrCache = new WeakMap();
const driftCache = new WeakMap();

export const adsrSvgView = (synthParams) => {
  if (synthParams && typeof synthParams === 'object' && adsrCache.has(synthParams)) {
    return adsrCache.get(synthParams);
  }

  const W = 360;
  const H = 68;
  const padX = 8;
  const padY = 8;
  const pw = W - padX * 2;
  const ph = H - padY * 2;

  const { attackSec: a, decaySec: d, sustainLevel: s, releaseSec: r, gateSec: g } = synthParams;
  const sustainHold = Math.max(0.08, g - (a + d));
  const totalT = Math.max(0.25, a + d + sustainHold + r);

  const x0 = padX;
  const xA = padX + (a / totalT) * pw;
  const xD = padX + ((a + d) / totalT) * pw;
  const xS = padX + ((a + d + sustainHold) / totalT) * pw;
  const xR = padX + pw;
  const yBot = padY + ph;
  const yTop = padY;
  const ySus = padY + (1 - s) * ph;

  const linePts = `${x0.toFixed(1)},${yBot.toFixed(1)} ${xA.toFixed(1)},${yTop.toFixed(1)} ${xD.toFixed(1)},${ySus.toFixed(1)} ${xS.toFixed(1)},${ySus.toFixed(1)} ${xR.toFixed(1)},${yBot.toFixed(1)}`;

  const tpl = html`
    <svg id="canvas-adsr" class="oled-canvas adsr-canvas" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="ADSR Envelope">
      ${svg`
        <rect x="0" y="0" width="${W}" height="${H}" fill="#1a1c20" />
        <polygon points="${linePts}" fill="rgba(204, 68, 68, 0.18)" />
        <polyline points="${linePts}" fill="none" stroke="#d44848" stroke-width="1.8" vector-effect="non-scaling-stroke" />
        <line x1="${xS.toFixed(1)}" y1="${padY}" x2="${xS.toFixed(1)}" y2="${yBot}" stroke="rgba(255, 255, 255, 0.25)" stroke-width="1" vector-effect="non-scaling-stroke" />
        <text x="${W - 6}" y="12" text-anchor="end" font-family='"JetBrains Mono", ui-monospace, monospace' font-size="9" font-weight="600" fill="rgba(214, 217, 223, 0.72)">
          ADSR · GATE ${g.toFixed(2)}s
        </text>
      `}
    </svg>
  `;

  if (synthParams && typeof synthParams === 'object') {
    adsrCache.set(synthParams, tpl);
  }
  return tpl;
};

const buildBarPath = (values, startIdx, endIdx, normScale, padX, plotW, midY, halfH, minAbs = 0) => {
  if (!values || values.length < 256) return '';
  const N = 256;
  const barW = Math.max(1.2, (plotW / N) - 0.35);
  let d = '';
  for (let i = startIdx; i < endIdx; i++) {
    const norm = values[i] / normScale;
    if (Math.abs(norm) < minAbs) continue;
    const clamped = Math.max(-1, Math.min(1, norm));
    const bh = Math.max(1.2, Math.abs(clamped) * halfH);
    const x = padX + (i / N) * plotW;
    const y = clamped >= 0 ? midY - bh : midY;
    d += `M${x.toFixed(1)} ${y.toFixed(1)}h${barW.toFixed(1)}v${bh.toFixed(1)}h-${barW.toFixed(1)}Z`;
  }
  return d;
};

export const embedDriftSvgView = (drift) => {
  if (drift && typeof drift === 'object' && driftCache.has(drift)) {
    return driftCache.get(drift);
  }

  const W = 1024;
  const H = 62;
  const padX = 6;
  const padY = 6;
  const plotW = W - padX * 2;
  const plotH = H - padY * 2;
  const midX = padX + plotW * 0.5;
  const midY = padY + plotH * 0.5;
  const halfH = plotH * 0.44;

  const data = drift?.canvasData;
  const refSigma = Math.max(1e-5, data?.refSigma ?? 0.095);
  const normScale = refSigma * 2.6;
  const hot = (data?.angleDeg ?? 0) > 45;

  const refPath = buildBarPath(data?.refVec, 0, 256, normScale, padX, plotW, midY, halfH, 0);
  const timbrePath = buildBarPath(data?.delta, 0, 128, normScale, padX, plotW, midY, halfH, 0.012);
  const prosodyPath = buildBarPath(data?.delta, 128, 256, normScale, padX, plotW, midY, halfH, 0.012);

  const tpl = html`
    <svg id="canvas-embed-drift" class="oled-canvas drift-canvas" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="256-D Differential Drift">
      ${svg`
        <rect x="0" y="0" width="${W}" height="${H}" fill="#1a1c20" />
        <line x1="${padX + plotW * 0.25}" y1="${padY}" x2="${padX + plotW * 0.25}" y2="${H - padY}" stroke="rgba(255,255,255,0.06)" stroke-width="1" vector-effect="non-scaling-stroke" />
        <line x1="${padX + plotW * 0.75}" y1="${padY}" x2="${padX + plotW * 0.75}" y2="${H - padY}" stroke="rgba(255,255,255,0.06)" stroke-width="1" vector-effect="non-scaling-stroke" />
        <line x1="${midX}" y1="${padY}" x2="${midX}" y2="${H - padY}" stroke="rgba(255,255,255,0.22)" stroke-width="1" stroke-dasharray="3 3" vector-effect="non-scaling-stroke" />
        <line x1="${padX}" y1="${midY}" x2="${W - padX}" y2="${midY}" stroke="rgba(255,255,255,0.16)" stroke-width="1" vector-effect="non-scaling-stroke" />
        <path d="${refPath}" fill="rgba(180, 188, 200, 0.14)" />
        <path d="${timbrePath}" fill="${hot ? '#ff5c5c' : '#d14343'}" />
        <path d="${prosodyPath}" fill="${hot ? '#ff8b5c' : '#d47452'}" />
        <text x="${padX + 4}" y="12" text-anchor="start" font-family='"JetBrains Mono", ui-monospace, monospace' font-size="8.5" font-weight="700" fill="rgba(216, 222, 232, 0.55)">TIMBRE 0–127</text>
        <text x="${W - padX - 4}" y="12" text-anchor="end" font-family='"JetBrains Mono", ui-monospace, monospace' font-size="8.5" font-weight="700" fill="rgba(216, 222, 232, 0.55)">PROSODY 128–255</text>
      `}
    </svg>
  `;

  if (drift && typeof drift === 'object') {
    driftCache.set(drift, tpl);
  }
  return tpl;
};
