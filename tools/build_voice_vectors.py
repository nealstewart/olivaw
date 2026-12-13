"""Build 5 mutually-orthogonal Kokoro semantic axes + tail Timbre metallic singular vectors.

Writes clean external data files under `static/data/` (no base64 blobs in JS source code):
  - `static/data/voice-meta.json`          (human-readable 54-voice metadata & 5D coordinates)
  - `static/data/voices-54x256.bin`        (54 x 256 little-endian float32 mean voice vectors)
  - `static/data/semantic-axes-5x256.bin`  (5 x 256 little-endian float32 orthogonal semantic axes)
  - `static/data/semantic-mean-256.bin`    (256 little-endian float32 English voice centroid)
  - `static/data/metallic-vec-128.bin`     (128 little-endian float32 unit metallic comb vector)
  - `static/data/timbre-tail-10x128.bin`   (10 x 128 little-endian float32 tail singular vectors Vt[18..27])
"""

from __future__ import annotations

import json
import pathlib
import numpy as np
from kokoro_onnx import Kokoro

ROOT = pathlib.Path(__file__).resolve().parents[1]
MODELS_DIR = ROOT / ".models"
DATA_DIR = ROOT / "static" / "data"

EN_VOICE_ORDER = [
    "am_adam", "am_michael", "am_fenrir", "am_onyx", "am_echo",
    "am_eric", "am_liam", "am_puck", "am_santa",
    "af_heart", "af_sarah", "af_bella", "af_sky", "af_alloy",
    "af_aoede", "af_jessica", "af_kore", "af_nicole", "af_nova", "af_river",
    "bm_george", "bm_lewis", "bm_daniel", "bm_fable",
    "bf_emma", "bf_alice", "bf_isabella", "bf_lily",
]

LANG_TAGS = {
    "e": "ES",
    "f": "FR",
    "h": "HI",
    "i": "IT",
    "j": "JP",
    "p": "PT",
    "z": "ZH",
}


def measure_rhoticity(audio: np.ndarray, sr: int) -> tuple[float, float]:
    hop = int(0.02 * sr)
    win = int(0.04 * sr)
    ratios = []
    f3_ests = []
    window = np.hanning(win)
    freqs = np.fft.rfftfreq(win, 1.0 / sr)
    m_rhot = (freqs >= 1450) & (freqs <= 2050)
    m_nonr = (freqs >= 2350) & (freqs <= 3100)
    m_band = (freqs >= 1400) & (freqs <= 3200)
    f_band = freqs[m_band]

    for start in range(0, len(audio) - win, hop):
        seg = audio[start : start + win]
        if float(np.sqrt(np.mean(seg**2))) < 0.03:
            continue
        spec = np.abs(np.fft.rfft(seg * window))
        e_lo = float(np.mean(spec[m_rhot]))
        e_hi = float(np.mean(spec[m_nonr])) + 1e-9
        ratios.append(e_lo / e_hi)
        sb = spec[m_band] + 1e-9
        f3_ests.append(float(np.sum(f_band * sb) / np.sum(sb)))

    f3_arr = np.array(f3_ests) if f3_ests else np.array([2500.0])
    r_arr = np.array(ratios) if ratios else np.array([1.0])
    return float(np.percentile(f3_arr, 20)), float(np.percentile(r_arr, 80))


def write_f32_bin(path: pathlib.Path, arr: np.ndarray) -> None:
    raw = np.ascontiguousarray(arr, dtype="<f4").tobytes()
    path.write_bytes(raw)
    print(f"Wrote {path.relative_to(ROOT)} ({len(raw):,} bytes, shape={arr.shape})")


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    kokoro = Kokoro(str(MODELS_DIR / "kokoro-v1.0.int8.onnx"), str(MODELS_DIR / "voices-v1.0.bin"))
    voices = kokoro.voices

    M_en = np.stack([voices[v][12:36, 0, :].mean(0) for v in EN_VOICE_ORDER]).astype(np.float64)
    mu = M_en.mean(0)
    X_en = M_en - mu

    y_gen = np.array([1.0 if v[1] == "f" else -1.0 for v in EN_VOICE_ORDER])
    y_acc = np.array([1.0 if v[0] == "b" else -1.0 for v in EN_VOICE_ORDER])
    reg = 0.6 * np.eye(256)

    # [0] Gender
    ax_gen = np.linalg.solve(X_en.T @ X_en + reg, X_en.T @ y_gen)
    ax_gen /= np.linalg.norm(ax_gen)

    # [1] Accent (US -> UK), orthogonal to Gender
    ax_acc = np.linalg.solve(X_en.T @ X_en + reg, X_en.T @ y_acc)
    ax_acc -= np.dot(ax_acc, ax_gen) * ax_gen
    ax_acc /= np.linalg.norm(ax_acc)

    X_rem = X_en - np.outer(X_en @ ax_gen, ax_gen) - np.outer(X_en @ ax_acc, ax_acc)

    # [2] Timbre Weight / Brightness (dims 0..127)
    ax_wt = np.zeros(256)
    _, _, Vt_t_rem = np.linalg.svd(X_rem[:, :128], full_matrices=False)
    ax_wt[:128] = Vt_t_rem[0]
    for prev in (ax_gen, ax_acc):
        ax_wt -= np.dot(ax_wt, prev) * prev
    ax_wt /= np.linalg.norm(ax_wt)
    if np.dot(X_en[EN_VOICE_ORDER.index("af_sky")] - X_en[EN_VOICE_ORDER.index("am_onyx")], ax_wt) < 0:
        ax_wt = -ax_wt

    # [3] Prosodic Energy (dims 128..255)
    ax_en = np.zeros(256)
    _, _, Vt_p_rem = np.linalg.svd(X_rem[:, 128:], full_matrices=False)
    ax_en[128:] = Vt_p_rem[0]
    for prev in (ax_gen, ax_acc, ax_wt):
        ax_en -= np.dot(ax_en, prev) * prev
    ax_en /= np.linalg.norm(ax_en)
    if np.dot(X_en[EN_VOICE_ORDER.index("am_puck")] - X_en[EN_VOICE_ORDER.index("af_river")], ax_en) < 0:
        ax_en = -ax_en

    # [4] Acoustic Rhoticity (F3 retroflex curl measured on fixed en-us rhotic tokens)
    ph_us = kokoro.tokenizer.phonemize("hard car star mother world", lang="en-us")
    rhot_scores = []
    for vid in EN_VOICE_ORDER:
        v20 = voices[vid][20, 0, :]
        aud, sr = kokoro.create(ph_us, voice=v20.reshape(1, 1, 256), speed=1.0, is_phonemes=True)
        _, r_p80 = measure_rhoticity(aud, sr)
        rhot_scores.append(r_p80)

    rhot_arr = np.array(rhot_scores, dtype=np.float64)
    y_rhot = (rhot_arr - rhot_arr.mean()) / (rhot_arr.std() + 1e-9)
    ax_rhot = np.linalg.solve(X_en.T @ X_en + 1.0 * np.eye(256), X_en.T @ y_rhot)
    for prev in (ax_gen, ax_acc, ax_wt, ax_en):
        ax_rhot -= np.dot(ax_rhot, prev) * prev
    ax_rhot /= np.linalg.norm(ax_rhot)
    if np.dot(X_en[EN_VOICE_ORDER.index("af_sky")] - X_en[EN_VOICE_ORDER.index("am_santa")], ax_rhot) < 0:
        ax_rhot = -ax_rhot

    axes_unit = np.stack([ax_gen, ax_acc, ax_wt, ax_en, ax_rhot])  # (5, 256)
    scales = np.max(np.abs(X_en @ axes_unit.T), axis=0)
    axes_scaled = (axes_unit * scales[:, None]).astype(np.float32)

    # Full SVD (full_matrices=True) of human Timbre (0..127) exposes the 100-D untrained
    # ISTFTNet AdaIN nullspace Vt[28..127], where specific filterbank channels produce
    # 25x-75x high-Q metallic comb ringing while preserving pitch periodicity & syllables!
    M_row15 = np.stack([voices[v][15, 0, :] for v in sorted(EN_VOICE_ORDER)]).astype(np.float64)
    _, _, Vtt_full = np.linalg.svd(M_row15[:, :128] - mu[:128], full_matrices=True)

    # Top-10 empirically verified bright-metallic singular vectors with deterministic sign anchors
    # (svd_idx, anchor_dim, expected_sign, super_combo_weight)
    metallic_specs = [
        (109, 109, +1.0, 1.00),
        (89,   89, +1.0, 0.83),
        (21,   79, +1.0, 0.71),
        (66,   66, +1.0, 0.63),
        (86,   86, -1.0, 0.56),
        (83,   83, -1.0, 0.00),
        (81,   81, +1.0, 0.00),
        (104, 104, +1.0, 0.00),
        (94,   94, +1.0, 0.00),
        (121, 121, -1.0, 0.00),
    ]
    oriented_vecs = []
    metal_raw = np.zeros(128, dtype=np.float64)
    for svd_idx, anchor_dim, exp_sign, weight in metallic_specs:
        v = Vtt_full[svd_idx].copy()
        if v[anchor_dim] * exp_sign < 0:
            v = -v
        oriented_vecs.append(v)
        if weight > 0:
            metal_raw += weight * v

    timbre_tail = np.stack(oriented_vecs).astype(np.float32)  # (10, 128) orthonormal bright-metallic basis
    metal_vec_128 = (metal_raw / (np.linalg.norm(metal_raw) or 1.0)).astype(np.float32)

    world_ids = sorted([k for k in voices.keys() if k not in EN_VOICE_ORDER])
    all_ids = list(EN_VOICE_ORDER) + world_ids

    meta_list = []
    vec_rows = []
    axis_norm_sq = np.sum(axes_scaled.astype(np.float64) ** 2, axis=1)

    for vid in all_ids:
        v_mean = voices[vid][12:36, 0, :].mean(0).astype(np.float32)
        vec_rows.append(v_mean)
        diff = v_mean.astype(np.float64) - mu
        coords5 = [round(float(np.dot(diff, axes_scaled[k]) / axis_norm_sq[k]), 4) for k in range(5)]

        is_world = vid not in EN_VOICE_ORDER
        raw_name = vid.split("_", 1)[1].capitalize()
        if is_world:
            ltag = LANG_TAGS.get(vid[0], vid[0].upper())
            disp_name = f"{raw_name} ({ltag})"
            grp = "WLD-F" if vid[1] == "f" else "WLD-M"
        else:
            disp_name = raw_name
            loc = "UK" if vid[0] == "b" else "US"
            gch = "F" if vid[1] == "f" else "M"
            grp = f"{loc}-{gch}"

        meta_list.append({
            "id": vid,
            "name": disp_name,
            "group": grp,
            "world": is_world,
            "coords": coords5,
        })

    all_vecs = np.stack(vec_rows).astype(np.float32)

    # Write clean binary & JSON files into static/data/
    write_f32_bin(DATA_DIR / "voices-54x256.bin", all_vecs)
    write_f32_bin(DATA_DIR / "semantic-axes-5x256.bin", axes_scaled)
    write_f32_bin(DATA_DIR / "semantic-mean-256.bin", mu.astype(np.float32))
    write_f32_bin(DATA_DIR / "metallic-vec-128.bin", metal_vec_128)
    write_f32_bin(DATA_DIR / "timbre-tail-10x128.bin", timbre_tail)

    meta_doc = {
        "styleDim": 256,
        "axes": [
            {"index": 0, "id": "gender", "neg": "Masculine", "pos": "Feminine"},
            {"index": 1, "id": "accent", "neg": "US Accent", "pos": "UK Accent"},
            {"index": 2, "id": "weight", "neg": "Deep / Dark", "pos": "Bright / Airy"},
            {"index": 3, "id": "energy", "neg": "Calm / Even", "pos": "Expressive"},
            {"index": 4, "id": "rhotic", "neg": "Non-Rhotic (Open F3)", "pos": "Hyper-Rhotic (F3 Curl)"},
        ],
        "voices": meta_list,
    }
    meta_path = DATA_DIR / "voice-meta.json"
    meta_path.write_text(json.dumps(meta_doc, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {meta_path.relative_to(ROOT)} ({meta_path.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
