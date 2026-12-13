"""Native local Kokoro-82M ONNX inference engine for OLIVAW.

Supports:
  - N-voice qualitative constellation blending across all 54 US/UK/World voices
  - UNCLAMPED 5-axis Out-of-Distribution semantic extrapolation:
      [0] Gender, [1] Accent, [2] Weight/Brightness, [3] Prosodic Energy, [4] Acoustic Rhoticity (F3 Curl)
  - Voiced Metallic DSP tail-SVD Alien Mutation (Vt[18..27]) + Direct Metallic Ring injection
  - Prosody Carrier (alpha: -0.6x collapse <-- 0.0x true robotic monotone <-- 1.0x human --> 2.5x stretched)
  - Slur / Mumble Timbre Overdrive (beta: 1.0x .. 2.8x)
  - Dialect & R-Articulation phonemizer modes (Auto, US Rhotic, UK Non-Rhotic, Scottish Tapped [ɾ],
    Scottish Rolled [ɾr] via espeak-ng `en-gb-scotland`, and French Uvular [ʁ]).
"""

from __future__ import annotations

import math
import pathlib
import re
import threading
import time
import urllib.request
from typing import Any

import numpy as np
import onnxruntime as ort
from kokoro_onnx import Kokoro

ROOT_DIR = pathlib.Path(__file__).resolve().parent
MODELS_DIR = ROOT_DIR / ".models"
STATIC_DATA_DIR = ROOT_DIR / "static" / "data"
RELEASE_BASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0"

MODEL_FILES = {
    "int8": "kokoro-v1.0.int8.onnx",
    "fp32": "kokoro-v1.0.onnx",
}
VOICES_FILE = "voices-v1.0.bin"
STYLE_DIM = 256

EN_VOICE_ORDER = [
    "am_adam", "am_michael", "am_fenrir", "am_onyx", "am_echo",
    "am_eric", "am_liam", "am_puck", "am_santa",
    "af_heart", "af_sarah", "af_bella", "af_sky", "af_alloy",
    "af_aoede", "af_jessica", "af_kore", "af_nicole", "af_nova", "af_river",
    "bm_george", "bm_lewis", "bm_daniel", "bm_fable",
    "bf_emma", "bf_alice", "bf_isabella", "bf_lily",
]


def _mulberry32(seed: int):
    a = seed & 0xFFFFFFFF

    def rng() -> float:
        nonlocal a
        a = (a + 0x6D2B79F5) & 0xFFFFFFFF
        t = ((a ^ (a >> 15)) * (1 | a)) & 0xFFFFFFFF
        t = (t + (((t ^ (t >> 7)) * (61 | t)) & 0xFFFFFFFF) ^ t) & 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0

    return rng


def _build_orthonormal_basis2(dim: int, seed: int) -> np.ndarray:
    rng = _mulberry32(seed)
    vecs = np.zeros((2, dim), dtype=np.float64)
    for b in range(2):
        v = np.empty(dim, dtype=np.float64)
        for i in range(dim):
            u1 = max(1e-7, rng())
            u2 = rng()
            v[i] = math.sqrt(-2.0 * math.log(u1)) * math.cos(2.0 * math.pi * u2)
        for prev in range(b):
            u = vecs[prev]
            v -= float(np.dot(v, u)) * u
        norm = float(np.linalg.norm(v)) or 1.0
        vecs[b] = v / norm
    return vecs.astype(np.float32)


def _measure_half_stats(vec: np.ndarray, start: int, length: int) -> tuple[float, float]:
    sl = vec[start : start + length].astype(np.float64)
    mean = float(np.mean(sl))
    sigma = float(np.sqrt(np.mean((sl - mean) ** 2))) or 0.08
    norm = float(np.linalg.norm(sl)) or 1.0
    return sigma, norm


def _load_semantic_bundle(voices_dict: dict[str, np.ndarray]) -> dict[str, np.ndarray]:
    """Load precomputed 5-axis + metallic SVD bundle from static/data/*.bin (single source of truth)."""
    axes_bin = STATIC_DATA_DIR / "semantic-axes-5x256.bin"
    metal_bin = STATIC_DATA_DIR / "metallic-vec-128.bin"
    tail_bin = STATIC_DATA_DIR / "timbre-tail-10x128.bin"
    if axes_bin.exists() and metal_bin.exists() and tail_bin.exists():
        try:
            axes = np.fromfile(axes_bin, dtype="<f4").reshape(5, 256).astype(np.float32)
            metal = np.fromfile(metal_bin, dtype="<f4").reshape(128).astype(np.float32)
            tail = np.fromfile(tail_bin, dtype="<f4").reshape(10, 128).astype(np.float32)
            return {"axes": axes, "metal": metal, "tail": tail}
        except Exception:
            pass

    # Fallback analytical computation if .npz is missing
    M_en = np.stack([voices_dict[v][12:36, 0, :].mean(0) for v in EN_VOICE_ORDER]).astype(np.float64)
    mu = M_en.mean(0)
    X_en = M_en - mu
    y_gen = np.array([1.0 if v[1] == "f" else -1.0 for v in EN_VOICE_ORDER])
    y_acc = np.array([1.0 if v[0] == "b" else -1.0 for v in EN_VOICE_ORDER])
    reg = 0.6 * np.eye(256)

    ax_gen = np.linalg.solve(X_en.T @ X_en + reg, X_en.T @ y_gen)
    ax_gen /= np.linalg.norm(ax_gen)

    ax_acc = np.linalg.solve(X_en.T @ X_en + reg, X_en.T @ y_acc)
    ax_acc -= np.dot(ax_acc, ax_gen) * ax_gen
    ax_acc /= np.linalg.norm(ax_acc)

    X_rem = X_en - np.outer(X_en @ ax_gen, ax_gen) - np.outer(X_en @ ax_acc, ax_acc)

    ax_wt = np.zeros(256)
    _, _, Vt_t = np.linalg.svd(X_rem[:, :128], full_matrices=False)
    ax_wt[:128] = Vt_t[0]
    for prev in (ax_gen, ax_acc):
        ax_wt -= np.dot(ax_wt, prev) * prev
    ax_wt /= np.linalg.norm(ax_wt)
    if np.dot(X_en[EN_VOICE_ORDER.index("af_sky")] - X_en[EN_VOICE_ORDER.index("am_onyx")], ax_wt) < 0:
        ax_wt = -ax_wt

    ax_en = np.zeros(256)
    _, _, Vt_p = np.linalg.svd(X_rem[:, 128:], full_matrices=False)
    ax_en[128:] = Vt_p[0]
    for prev in (ax_gen, ax_acc, ax_wt):
        ax_en -= np.dot(ax_en, prev) * prev
    ax_en /= np.linalg.norm(ax_en)
    if np.dot(X_en[EN_VOICE_ORDER.index("am_puck")] - X_en[EN_VOICE_ORDER.index("af_river")], ax_en) < 0:
        ax_en = -ax_en

    ax_rh = np.zeros(256)
    ax_rh[:128] = Vt_t[1]
    for prev in (ax_gen, ax_acc, ax_wt, ax_en):
        ax_rh -= np.dot(ax_rh, prev) * prev
    ax_rh /= np.linalg.norm(ax_rh) or 1.0

    axes_unit = np.stack([ax_gen, ax_acc, ax_wt, ax_en, ax_rh])
    scales = np.max(np.abs(X_en @ axes_unit.T), axis=0)
    axes_scaled = (axes_unit * scales[:, None]).astype(np.float32)

    M_row15 = np.stack([voices_dict[v][15, 0, :] for v in sorted(EN_VOICE_ORDER)]).astype(np.float64)
    _, _, Vtt = np.linalg.svd(M_row15[:, :128] - mu[:128], full_matrices=False)
    tail = Vtt[18:28].astype(np.float32)
    metal_raw = 0.70 * Vtt[20] - 0.70 * Vtt[25]
    metal = (metal_raw / (np.linalg.norm(metal_raw) or 1.0)).astype(np.float32)
    return {"axes": axes_scaled, "metal": metal, "tail": tail}


def _phonemize_with_dialect(kokoro: Kokoro, text: str, primary_voice: str, dialect: str) -> tuple[str, str]:
    """Phonemize text with dialect & R-articulation transforms (US, UK, Scottish Tap/Roll, Uvular)."""
    mode = (dialect or "auto").strip().lower()
    default_lang = "en-gb" if primary_voice.startswith("b") else "en-us"

    if mode == "en-us":
        lang = "en-us"
        ph = kokoro.tokenizer.phonemize(text, lang=lang)
        return ph, lang

    if mode == "en-gb":
        lang = "en-gb"
        ph = kokoro.tokenizer.phonemize(text, lang=lang)
        return ph, lang

    if mode in ("scot-tap", "scot-roll", "scotland"):
        try:
            ph = kokoro.tokenizer.phonemize(text, lang="en-gb-scotland")
        except Exception:
            ph = kokoro.tokenizer.phonemize(text, lang="en-us")
            ph = ph.replace("ɹ", "r").replace("ɚ", "ər").replace("ɝ", "ɜːr")
        if mode == "scot-tap":
            # Crisp Scottish alveolar tap [ɾ] (token 125)
            ph = re.sub(r"r+", "ɾ", ph)
        elif mode == "scot-roll":
            # Heavy Scottish rolled trill [ɾr] (tap onset + alveolar trill)
            ph = re.sub(r"r+", "ɾr", ph)
        return ph, "en-gb"

    if mode == "uvular":
        ph = kokoro.tokenizer.phonemize(text, lang="en-us")
        ph = ph.replace("ɚ", "əʁ").replace("ɝ", "ɜːʁ").replace("ɹ", "ʁ").replace("r", "ʁ")
        return ph, "en-gb"

    # Default 'auto'
    ph = kokoro.tokenizer.phonemize(text, lang=default_lang)
    return ph, default_lang


def _build_unified_style_row(
    kokoro: Kokoro,
    primary_voice: str,
    row_idx: int,
    cfg: dict[str, Any],
    bundle: dict[str, np.ndarray],
) -> tuple[np.ndarray, dict[str, float]]:
    axes_scaled = bundle["axes"]
    metal_vec = bundle["metal"]
    tail_10x128 = bundle["tail"]

    p_key = primary_voice if primary_voice in kokoro.voices else "am_adam"
    base_table = kokoro.get_voice_style(p_key)
    base_ref = base_table[min(row_idx, len(base_table) - 1)].reshape(STYLE_DIM).astype(np.float32)

    out = np.zeros(STYLE_DIM, dtype=np.float32)
    vw_list = cfg.get("voiceWeights")
    if isinstance(vw_list, list) and len(vw_list) > 0:
        w_total = 0.0
        for vw in vw_list:
            vid = vw.get("id")
            w = float(vw.get("weight", 0.0))
            if w <= 0.0 or not vid or vid not in kokoro.voices:
                continue
            tbl = kokoro.get_voice_style(vid)
            r = tbl[min(row_idx, len(tbl) - 1)].reshape(STYLE_DIM).astype(np.float32)
            out += r * w
            w_total += w
        if w_total > 0.0:
            out /= w_total
        else:
            out[:] = base_ref
    else:
        out[:] = base_ref

    t_sigma, t_norm = _measure_half_stats(out, 0, 128)
    p_sigma, p_norm = _measure_half_stats(out, 128, 128)
    base_norm = math.hypot(t_norm, p_norm)

    bias = float(cfg.get("timbreProsodyBias", 0.0))
    t_bias_mult = 1.0 - max(0.0, bias) * 0.75
    p_bias_mult = 1.0 - max(0.0, -bias) * 0.75

    # 1. 5-Axis Out-of-Distribution Semantic Extrapolation
    ext = cfg.get("semanticExtrude") or {}
    coeffs = [
        float(ext.get("gender", 0.0)),
        float(ext.get("accent", 0.0)),
        float(ext.get("weight", 0.0)),
        float(ext.get("energy", 0.0)),
        float(ext.get("rhotic", 0.0)),
    ]
    for ax_i, c in enumerate(coeffs):
        if abs(c) < 1e-5 or ax_i >= axes_scaled.shape[0]:
            continue
        out[:128] += c * t_bias_mult * axes_scaled[ax_i, :128]
        out[128:] += c * p_bias_mult * axes_scaled[ax_i, 128:]

    if abs(bias) > 0.02:
        if bias < 0.0:
            keep_p = min(1.0, -bias * 0.85)
            out[128:] = out[128:] * (1.0 - keep_p) + base_ref[128:] * keep_p
        else:
            keep_t = min(1.0, bias * 0.85)
            out[:128] = out[:128] * (1.0 - keep_t) + base_ref[:128] * keep_t

    # 2. 2D Off-Manifold Alien Mutation:
    #    - Timbre (0..127) routed through tail singular vectors Vt[18..27] to preserve voicing!
    #    - Prosody (128..255) routed through seeded orthogonal basis.
    mv = cfg.get("mutateVec") or {}
    mx = float(mv.get("x", 0.0))
    my = float(mv.get("y", 0.0))
    scale_sigma = float(cfg.get("perturbScale", 1.5))
    if scale_sigma > 0.0 and (abs(mx) > 1e-4 or abs(my) > 1e-4):
        seed = int(cfg.get("seed", 1337))
        w_tail = _build_orthonormal_basis2(10, seed + 303)  # (2, 10)
        t_basis = w_tail @ tail_10x128  # (2, 128), exact unit-norm vectors in span(Vt[18..27])
        p_basis = _build_orthonormal_basis2(128, seed + 404)  # (2, 128)

        t_unit = math.sqrt(128.0) * t_sigma * scale_sigma * t_bias_mult
        p_unit = math.sqrt(128.0) * p_sigma * scale_sigma * p_bias_mult
        out[:128] += t_unit * (mx * t_basis[0] + my * t_basis[1])
        out[128:] += p_unit * (mx * p_basis[0] + my * p_basis[1])

    # 3. Direct Empirical Vocoder Distortion Faders
    metallic_ring = float(cfg.get("metallicRing", 0.0))
    if abs(metallic_ring) > 1e-4:
        # Gently attenuate smooth human timbre carrier (up to 28%) as nullspace metallic comb dominates
        human_keep = 1.0 - 0.28 * min(1.0, abs(metallic_ring) / 10.5)
        out[:128] = out[:128] * human_keep + metallic_ring * metal_vec

    slur_amount = float(cfg.get("slurAmount", 1.0))
    if abs(slur_amount - 1.0) > 1e-4:
        out[:128] *= slur_amount

    prosody_scale = float(cfg.get("prosodyScale", 1.0))
    if abs(prosody_scale - 1.0) > 1e-4:
        out[128:] *= prosody_scale

    # 4. Optional Sphere Clamp (default OFF so out-of-distribution distortion overdrives freely!)
    if cfg.get("normLock", False) is True:
        _, new_t = _measure_half_stats(out, 0, 128)
        _, new_p = _measure_half_stats(out, 128, 128)
        if new_t > 1e-6:
            out[:128] *= t_norm / new_t
        if new_p > 1e-6:
            out[128:] *= p_norm / new_p

    diff = (out - base_ref).astype(np.float64)
    avg_sigma = (t_sigma + p_sigma) * 0.5
    delta_rms = float(np.sqrt(np.mean(diff * diff)))
    telemetry = {
        "sigmaTimbre": t_sigma,
        "sigmaProsody": p_sigma,
        "normL2": float(np.linalg.norm(out)),
        "baseNormL2": base_norm,
        "deltaSigma": delta_rms / max(1e-6, avg_sigma),
    }
    return out.astype(np.float32), telemetry


def _download_file(filename: str) -> pathlib.Path:
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    target = MODELS_DIR / filename
    if target.exists() and target.stat().st_size > 1_000_000:
        return target
    tmp = MODELS_DIR / f"{filename}.part"
    url = f"{RELEASE_BASE}/{filename}"
    print(f"[local_neural] Downloading {filename} from GitHub Releases...")
    urllib.request.urlretrieve(url, tmp)
    tmp.replace(target)
    print(f"[local_neural] Saved {target} ({target.stat().st_size / (1024 * 1024):.1f} MB)")
    return target


class LocalKokoroEngine:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._instances: dict[str, Kokoro] = {}
        self._bundle: dict[str, np.ndarray] | None = None

    def health(self) -> dict[str, Any]:
        return {
            "available": True,
            "engine": "kokoro-onnx",
            "providers": ort.get_available_providers(),
            "modelsReady": {
                k: (MODELS_DIR / fname).exists() for k, fname in MODEL_FILES.items()
            },
        }

    def _get_kokoro(self, variant: str) -> Kokoro:
        key = "fp32" if variant == "fp32" else "int8"
        with self._lock:
            if key in self._instances:
                return self._instances[key]
            model_path = _download_file(MODEL_FILES[key])
            voices_path = _download_file(VOICES_FILE)
            kokoro = Kokoro(str(model_path), str(voices_path))
            if self._bundle is None:
                self._bundle = _load_semantic_bundle(kokoro.voices)
            self._instances[key] = kokoro
            return kokoro

    def synthesize(
        self,
        text: str,
        voice: str = "am_adam",
        speed: float = 1.0,
        variant: str = "int8",
        embed_config: dict[str, Any] | None = None,
    ) -> tuple[bytes, int, dict[str, float] | None, float, str]:
        key = "fp32" if variant == "fp32" else "int8"
        kokoro = self._get_kokoro(key)
        assert self._bundle is not None
        clean_text = (text or "").strip() or "robot voice"
        dialect = (embed_config or {}).get("dialect", "auto") if isinstance(embed_config, dict) else "auto"
        phonemes, lang = _phonemize_with_dialect(kokoro, clean_text, voice, str(dialect))
        speed_clamped = max(0.5, min(2.0, float(speed or 1.0)))

        t0 = time.perf_counter()
        telemetry: dict[str, float] | None = None

        if embed_config:
            tokens = kokoro.tokenizer.tokenize(phonemes)
            row_idx = min(max(1, len(tokens)), 510) - 1
            style_vec, telemetry = _build_unified_style_row(
                kokoro, voice, row_idx, embed_config, self._bundle
            )
            custom_table = style_vec.reshape(1, 1, STYLE_DIM)
            audio, sr = kokoro.create(phonemes, voice=custom_table, speed=speed_clamped, lang=lang, is_phonemes=True)
        else:
            v_key = voice if voice in kokoro.voices else "am_adam"
            audio, sr = kokoro.create(phonemes, voice=v_key, speed=speed_clamped, lang=lang, is_phonemes=True)

        pcm = np.ascontiguousarray(audio, dtype=np.float32)
        if pcm.size > 0:
            abs_pcm = np.abs(pcm)
            pk = float(np.max(abs_pcm))
            m_ring = abs(float((embed_config or {}).get("metallicRing", 0.0))) if isinstance(embed_config, dict) else 0.0
            if m_ring > 0.1 and pk > 1e-4:
                # High-Q nullspace metallic comb creates high crest factor & lower raw body level;
                # drive 98.5th-percentile speech body to full loudness and soft-clip spikes via tanh!
                p98 = max(1e-3, float(np.percentile(abs_pcm, 98.5)))
                target_p98 = 0.48 + 0.08 * min(1.0, m_ring / 8.8)
                g = min(10.5, max(1.0, target_p98 / p98))
                pcm = (0.95 * np.tanh((pcm * g) / 0.95)).astype(np.float32)
            elif pk > 0.98:
                # 98.5th-percentile tanh soft-saturator prevents isolated OOD filter spikes
                # from ducking the entire utterance while adding crisp hardware saturation!
                p98 = max(0.18, float(np.percentile(abs_pcm, 98.5)))
                pcm = (0.95 * np.tanh(pcm / (p98 * 1.15))).astype(np.float32)
            elif embed_config and 0.02 < pk < 0.72:
                pcm *= min(3.5, 0.86 / pk)
        infer_ms = (time.perf_counter() - t0) * 1000.0
        return pcm.tobytes(), int(sr), telemetry, infer_ms, key


ENGINE = LocalKokoroEngine()
