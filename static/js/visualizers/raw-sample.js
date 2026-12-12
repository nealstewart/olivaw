/**
 * 01:SPEECH Utterance & Raw Sample Monitor:
 * - In NEURAL / FILE mode: renders the Stage-2 raw speech PCM waveform with time grid,
 *   slice tick markers along the bottom, and a live sweeping playhead during ▶ PLAY RAW SAMPLE.
 * - In SYNTH mode: renders the ARPAbet phoneme block sequence & F1/F2 formant targets.
 */

export class RawSampleView {
  constructor(canvas, onClick = null) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onClick = onClick;
    this.mode = 'synth'; // 'synth' | 'neural' | 'file'
    this.pcm = null;
    this.sr = 24000;
    this.numFrames = 64;
    this.phonemes = [];
    this.wt = null;
    this.playFrac = -1;

    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this.render());
      this._ro.observe(this.canvas);
    }
    this.canvas.addEventListener('click', () => {
      if (this.onClick) this.onClick();
    });
    this.render();
  }

  setState({ mode, pcm = null, sr = 24000, numFrames = 64, phonemes = [], wt = null }) {
    this.mode = mode;
    this.pcm = pcm;
    this.sr = sr || 24000;
    this.numFrames = numFrames || 64;
    this.phonemes = phonemes || [];
    this.wt = wt || null;
    this.render();
  }

  setPlayhead(frac) {
    this.playFrac = frac;
    this.render();
  }

  render() {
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
    const padX = 10 * dpr;
    const padY = 12 * dpr;
    const plotW = w - padX * 2;
    const plotH = h - padY * 2;
    const midY = padY + plotH * 0.5;

    ctx.fillStyle = '#1a1c20';
    ctx.fillRect(0, 0, w, h);

    // Gridlines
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

    if (this.mode === 'neural' || this.mode === 'file') {
      if (!this.pcm || this.pcm.length === 0) {
        ctx.font = `700 ${Math.round(11 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
        ctx.fillStyle = 'rgba(216, 222, 232, 0.55)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const hint = this.mode === 'file'
          ? 'NO AUDIO FILE LOADED — CLICK ↑ LOAD AUDIO FILE'
          : 'NO SPEECH SAMPLE RENDERED YET — CLICK ⚡ GENERATE SAMPLE';
        ctx.fillText(hint, w * 0.5, midY);
        return;
      }

      const N = this.pcm.length;
      const cols = Math.max(64, Math.min(800, Math.floor(plotW)));
      const spp = N / cols;
      const ampH = plotH * 0.45;

      // Waveform min/max envelope
      ctx.fillStyle = '#d14343';
      for (let c = 0; c < cols; c++) {
        const s0 = Math.floor(c * spp);
        const s1 = Math.min(N, Math.max(s0 + 1, Math.floor((c + 1) * spp)));
        let mn = 1, mx = -1;
        for (let i = s0; i < s1; i++) {
          const v = this.pcm[i];
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
        const x = padX + (c / cols) * plotW;
        const yTop = midY - Math.min(1, Math.max(-1, mx)) * ampH;
        const yBot = midY - Math.min(1, Math.max(-1, mn)) * ampH;
        ctx.fillRect(x, yTop, Math.max(1, plotW / cols), Math.max(1.2 * dpr, yBot - yTop));
      }

      // Bottom Digitakt II slice tick ruler showing how this sample divides into 64/120 frames
      ctx.strokeStyle = 'rgba(230, 184, 125, 0.35)';
      ctx.beginPath();
      for (let f = 0; f <= this.numFrames; f += 4) {
        const tx = padX + (f / this.numFrames) * plotW;
        ctx.moveTo(tx, h - padY);
        ctx.lineTo(tx, h - padY + 5 * dpr);
      }
      ctx.stroke();

      // Sweeping raw playback cursor
      if (this.playFrac >= 0 && this.playFrac <= 1) {
        const cx = padX + this.playFrac * plotW;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6 * dpr;
        ctx.beginPath();
        ctx.moveTo(cx, padY);
        ctx.lineTo(cx, h - padY);
        ctx.stroke();
      }
      return;
    }

    // SYNTH MODE: Draw Phoneme Span Blocks & F1/F2 Formant Contour Preview
    const spans = this.wt?.spans || [];
    const timeline = this.wt?.timeline || [];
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

    // Plot F1 (crimson) & F2 (amber) formant trajectories across frames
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
}
