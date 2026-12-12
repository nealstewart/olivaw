/**
 * Interactive 3D Rotating Wireframe Sphere / Trackball Widget (Pure Canvas 2D).
 * Designed for exploring 256-D Kokoro voice embedding manifolds in ROBOTVOICE.
 *
 * Dragging rotates a 3x3 orthonormal rotation matrix (no gimbal lock) and emits
 * a live 3D vector (x, y, z) on the unit sphere (or 3-voice barycentric weights).
 */

import {
  vec3Dot,
  vec3Norm,
  mat3Identity,
  mat3Mul,
  mat3MulVec,
  mat3RotX,
  mat3RotY,
  mat3ColumnsWithZ,
  mat3RowsWithZ,
} from './math/mat3.js';

const TRIAD_ANCHORS = [
  [0, 0, 1],
  [0.866, 0.25, -0.433],
  [-0.866, 0.25, -0.433],
];

export class Orb3DView {
  constructor(canvas, {
    mode = 'vector',          // 'vector' | 'triad'
    accent = '#d44848',
    axisLabels = ['+X', '+Y', '+Z'],
    onChange = null,
  } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.mode = mode;
    this.accent = accent;
    this.axisLabels = axisLabels;
    this.onChange = onChange;

    // 3x3 rotation matrix (row-major), starts at identity
    this.R = mat3Identity();
    // For 'vector' mode, neutral pointer starts at (0,0,0) -> rotates away from (0,0,1)
    // We measure displacement from identity pole (0,0,1) so neutral = 0 perturbation!
    this.dragging = false;
    this._bindPointer();
    this.render();
  }

  reset() {
    this.R = mat3Identity();
    this.render();
    this._emit();
  }

  getMatrix() {
    return this.R.slice();
  }

  setMatrix(mat) {
    if (!Array.isArray(mat) || mat.length !== 9) return;
    this.R = mat.slice();
    this.render();
    this._emit();
  }

  /**
   * Orient a 'vector' orb so getVector() produces (vx, vy) with ||(vx, vy)|| <= 0.96.
   * Used when clicking/dragging directly on the 2D Space Map.
   */
  setDirection(vx, vy) {
    let x = vx;
    let y = vy;
    const r = Math.hypot(x, y);
    if (r > 0.96) {
      x = (x / r) * 0.96;
      y = (y / r) * 0.96;
    }
    const px = x;
    const py = -y;
    const pz = Math.sqrt(Math.max(0.04, 1 - px * px - py * py));

    this.R = mat3ColumnsWithZ([px, py, pz]);
    this.render();
    this._emit();
  }

  setTriadTarget(wA, wB, wC) {
    const target = [
      wA * TRIAD_ANCHORS[0][0] + wB * TRIAD_ANCHORS[1][0] + wC * TRIAD_ANCHORS[2][0],
      wA * TRIAD_ANCHORS[0][1] + wB * TRIAD_ANCHORS[1][1] + wC * TRIAD_ANCHORS[2][1],
      wA * TRIAD_ANCHORS[0][2] + wB * TRIAD_ANCHORS[1][2] + wC * TRIAD_ANCHORS[2][2],
    ];
    if (vec3Norm(target) < 1e-5) {
      this.reset();
      return;
    }
    this.R = mat3RowsWithZ(target);
    this.render();
    this._emit();
  }

  snapToTriadAnchor(idx) {
    if (idx === 0) {
      this.reset();
      return;
    }
    this.R = mat3RowsWithZ(TRIAD_ANCHORS[idx] || TRIAD_ANCHORS[0]);
    this.render();
    this._emit();
  }

  /**
   * Returns current 3D perturbation vector in [-1, +1]^3.
   * At identity matrix R = I, vector is (0, 0, 0) (zero perturbation).
   * Rotating the sphere tilts the active pole away from neutral along X, Y, and Z!
   */
  getVector() {
    // Active probe point starts at (0, 0, 1); transformed = (R[2], R[5], R[8])
    const px = this.R[2];
    const py = this.R[5];
    const pz = this.R[8];
    // Displacement from neutral (0, 0, 1): x=px, y=py, z=pz-1 (scaled so 180 deg flip -> -1)
    return {
      x: px,
      y: -py,
      z: (pz - 1) * 0.5, // 0 at rest, -1 at opposite pole
      mag: Math.min(1, Math.hypot(px, py, (pz - 1) * 0.5)),
    };
  }

  /**
   * For 'triad' mode: maps current rotated front pole (R[2], R[5], R[8]) onto
   * smooth 3-voice weights (wA, wB, wC) summing to 1.0.
   * At identity (0, 0, 1) -> 100% Voice A!
   */
  getTriadWeights() {
    const frontRow = [this.R[6], this.R[7], this.R[8]];
    // Transform anchors by R and check proximity to viewer front (0, 0, 1)
    const scores = TRIAD_ANCHORS.map((anchor) => {
      const zProj = vec3Dot(frontRow, anchor);
      // Softmax-like positive weight peaked sharply when anchor faces front (+1)
      return Math.pow(Math.max(0, (zProj + 0.55) / 1.55), 2.2);
    });
    const sum = scores[0] + scores[1] + scores[2];
    if (sum < 1e-6) return { a: 1, b: 0, c: 0 };
    return {
      a: scores[0] / sum,
      b: scores[1] / sum,
      c: scores[2] / sum,
    };
  }

  _rotateBy(dx, dy) {
    const sens = 0.013;
    this.R = mat3Mul(mat3RotX(dy * sens), mat3Mul(mat3RotY(dx * sens), this.R));
    this.render();
    this._emit();
  }

  _emit() {
    if (!this.onChange) return;
    if (this.mode === 'triad') {
      this.onChange(this.getTriadWeights());
    } else {
      this.onChange(this.getVector());
    }
  }

  _bindPointer() {
    let lastX = 0;
    let lastY = 0;
    let moved = false;
    let lastTap = 0;

    this.canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.canvas.setPointerCapture(e.pointerId);
      this.dragging = true;
      moved = false;
      lastX = e.clientX;
      lastY = e.clientY;
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      if (Math.abs(dx) + Math.abs(dy) > 1.5) moved = true;
      lastX = e.clientX;
      lastY = e.clientY;
      this._rotateBy(dx, dy);
    });

    const end = () => {
      if (!this.dragging) return;
      this.dragging = false;
      if (!moved) {
        const now = performance.now();
        if (now - lastTap < 300) {
          this.reset();
          lastTap = 0;
        } else {
          lastTap = now;
        }
      }
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
  }

  _proj(x, y, z, cx, cy, rad) {
    const [rx, ry, rz] = mat3MulVec(this.R, [x, y, z]);
    const persp = 3.2 / (3.2 - rz * 0.65);
    return {
      sx: cx + rx * rad * persp,
      sy: cy + ry * rad * persp,
      z: rz,
    };
  }

  render() {
    if (!this.canvas.clientWidth || !this.canvas.clientHeight) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(100, Math.floor(this.canvas.clientWidth * dpr));
    const h = Math.max(100, Math.floor(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }

    const ctx = this.ctx;
    ctx.fillStyle = '#1a1c20';
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.5;
    const rad = Math.min(w, h) * 0.37;

    // Outer subtle reticle ring
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1 * dpr;
    ctx.beginPath();
    ctx.arc(cx, cy, rad * 1.12, 0, Math.PI * 2);
    ctx.stroke();

    // Draw 3D wireframe latitude & longitude rings
    const drawRing = (pts, strokeStyle, lw = 1) => {
      ctx.lineWidth = lw * dpr;
      for (let i = 0; i < pts.length; i++) {
        const p0 = pts[i];
        const p1 = pts[(i + 1) % pts.length];
        const depthAlpha = 0.14 + 0.32 * Math.max(0, (p0.z + p1.z) * 0.5 + 0.5);
        ctx.strokeStyle = strokeStyle(depthAlpha);
        ctx.beginPath();
        ctx.moveTo(p0.sx, p0.sy);
        ctx.lineTo(p1.sx, p1.sy);
        ctx.stroke();
      }
    };

    const segs = 28;
    // 3 latitudes (-35°, 0°, +35°)
    [-0.58, 0, 0.58].forEach((latY) => {
      const rLat = Math.sqrt(1 - latY * latY);
      const pts = [];
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        pts.push(this._proj(Math.cos(a) * rLat, latY, Math.sin(a) * rLat, cx, cy, rad));
      }
      drawRing(pts, (al) => `rgba(184, 189, 199, ${al.toFixed(2)})`, latY === 0 ? 1.2 : 0.8);
    });

    // 3 longitudes (0°, 60°, 120°)
    [0, Math.PI / 3, (2 * Math.PI) / 3].forEach((lon) => {
      const pts = [];
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const x = Math.cos(a) * Math.cos(lon);
        const y = Math.sin(a);
        const z = Math.cos(a) * Math.sin(lon);
        pts.push(this._proj(x, y, z, cx, cy, rad));
      }
      drawRing(pts, (al) => `rgba(184, 189, 199, ${(al * 0.85).toFixed(2)})`, 0.8);
    });

    ctx.font = `700 ${Math.round(9 * dpr)}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (this.mode === 'triad') {
      // Draw A / B / C voice anchor poles on sphere
      const anchors = [
        { p: [0, 0, 1], lbl: this.axisLabels[0] || 'A' },
        { p: [0.866, 0.25, -0.433], lbl: this.axisLabels[1] || 'B' },
        { p: [-0.866, 0.25, -0.433], lbl: this.axisLabels[2] || 'C' },
      ];
      const wts = this.getTriadWeights();
      const wtList = [wts.a, wts.b, wts.c];

      anchors.forEach((anc, idx) => {
        const pr = this._proj(anc.p[0], anc.p[1], anc.p[2], cx, cy, rad);
        const weight = wtList[idx];
        ctx.strokeStyle = `rgba(212, 72, 72, ${(0.25 + weight * 0.75).toFixed(2)})`;
        ctx.lineWidth = (1 + weight * 1.5) * dpr;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(pr.sx, pr.sy);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(pr.sx, pr.sy, (3.2 + weight * 3.5) * dpr, 0, Math.PI * 2);
        ctx.fillStyle = weight > 0.45 ? this.accent : '#b8bdc7';
        ctx.fill();

        ctx.fillStyle = weight > 0.45 ? '#ffe6e6' : '#d6d9df';
        ctx.fillText(`${anc.lbl}`, pr.sx, pr.sy - 10 * dpr);
      });

      // Front viewer target crosshair
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = 1 * dpr;
      ctx.beginPath();
      ctx.arc(cx, cy, 4 * dpr, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      // Draw 3 orthogonal latent axis tips + active glowing probe needle
      const axes = [
        { p: [1, 0, 0], lbl: this.axisLabels[0] || 'X' },
        { p: [0, -1, 0], lbl: this.axisLabels[1] || 'Y' },
        { p: [0, 0, 1], lbl: this.axisLabels[2] || 'Z' },
      ];
      axes.forEach((ax, idx) => {
        const pr = this._proj(ax.p[0], ax.p[1], ax.p[2], cx, cy, rad);
        const isProbe = idx === 2;
        ctx.strokeStyle = isProbe ? this.accent : 'rgba(184, 189, 199, 0.35)';
        ctx.lineWidth = (isProbe ? 2.2 : 1.0) * dpr;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(pr.sx, pr.sy);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(pr.sx, pr.sy, (isProbe ? 4.2 : 2.2) * dpr, 0, Math.PI * 2);
        ctx.fillStyle = isProbe ? '#ffffff' : '#8a8f99';
        ctx.fill();
        if (isProbe) {
          ctx.lineWidth = 1.8 * dpr;
          ctx.strokeStyle = this.accent;
          ctx.stroke();
        }
        ctx.fillStyle = isProbe ? '#e86b6b' : 'rgba(184, 189, 199, 0.68)';
        ctx.fillText(ax.lbl, pr.sx, pr.sy - 9 * dpr);
      });
    }
  }
}
