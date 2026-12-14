# Using OLIVAW Wavetables on the Elektron Digitakt II

## 1. Purpose

This guide explains how to transfer OLIVAW wavetables to an Elektron Digitakt II and configure either the **GRID** machine (64 slices) or the **ONE SHOT** machine (120 frames) so each trig speaks forward in tune.

---

## 2. Export and Transfer

1. In OLIVAW, select your **Slices** (`64` or `120`), **Root** (`C-2`, `C-3`, or `F-1`), and **Cycles** (`1×`, `2×`, or `4×`) on the `03:WAVETABLE` tab.
2. Click **SAVE .WAV** to download a 48 kHz, 16-bit mono PCM `.wav` file.
3. Connect the Digitakt II over USB and drop the `.wav` file into your project using **Elektron Transfer**.
4. Assign the sample to an audio track.

> Tip: Click **DT2 PATCH** in the OLIVAW top bar at any time to view the live patch summary for your active wavetable.

---

## 3. Choosing a Layout: 64-Slice GRID vs. 120-Frame ONE SHOT

| Layout | SRC Machine | Resolution | Slice Boundaries | Best For |
| --- | --- | --- | --- | --- |
| **64 slices** | `GRID` | 64 frames | Snaps cleanly to exact slice boundaries | Short words and phrases on Digitakt II (recommended) |
| **120 frames** | `ONE SHOT` | 120 frames | Continuous `0.00–120.00` window | Longer phrases, finer timing, or Digitakt I compatibility |

---

## 4. Setup A: 64-Slice GRID Machine (Recommended)

Use this setup for wavetables exported with **64 (DT2 GRID)**.

### SRC Page
- **Machine**: `GRID`
- **GRD (Grid)**: `64` slices
- **SLC (Slice)**: `1` (starting frame)
- **LEN (Length)**: `1` (plays one slice per loop)
- **LOOP**: `ON`

### LFO 1 Page (Speech Sweep)
- **DEST**: `SRC: SLC` (Slice Select)
- **WAVE**: `RAMP` (unipolar `0 → +1` upward ramp)
- **MODE**: `ONE` (runs once per trig, then stops)
- **DEP**: `+63` (sweeps from slice `1` to slice `64`)
- **SPD / MULT**: Adjust to set how fast the phrase speaks (slower `SPD` = slower speech)

### AMP Page
- **ATK**: `2` (removes start click)
- **HLD**: Match the duration of the LFO 1 sweep so the full phrase plays
- **DEC**: `20` (smooth tail)

---

## 5. Setup B: 120-Frame ONE SHOT Machine

Use this setup for wavetables exported with **120 (START 0–120)**. In the Digitakt **ONE SHOT** machine, `STA` (Start) and `LEN` (Length) span `0.00–120.00` equal divisions of the sample, so `LEN = 1.00` isolates exactly one single-cycle frame.

### SRC Page
- **Machine**: `ONE SHOT`
- **PLAY**: `FWD.L` (Forward Loop)
- **STA (Start)**: `0.00`
- **LEN (Length)**: `1.00`

### LFO 1 Page (Speech Sweep)
- **DEST**: `SRC: STA` (Sample Start)
- **WAVE**: `RAMP` (unipolar `0 → +1` upward ramp)
- **MODE**: `ONE` (runs once per trig)
- **DEP**: `+119` on Digitakt II (sweeps `STA` from `0.00` to `119.00`)
- **SPD / MULT**: Adjust to match your target speaking speed

### AMP Page
- **ATK**: `2`
- **HLD**: Match the LFO 1 sweep duration
- **DEC**: `20`

---

## 6. Root Tuning and Multi-Cycle Slices

- **Root pitch**: OLIVAW tunes each single-cycle frame to an exact integer sample count at 48 kHz:
  - **C-2 (`734` samples/cycle, 65.4 Hz)** — Deep vocal range; plays in tune across the chromatic keyboard.
  - **C-3 (`367` samples/cycle, 130.8 Hz)** — Mid vocal range; smaller file size.
  - **F-1 (`1024` samples/cycle, 46.9 Hz)** — Power-of-two standard wavetable frame size (tune `+7` semitones on `SRC: TUNE` to match C).
- **Cycles per slice (`1×`, `2×`, `4×`)**: Packing `2×` or `4×` cycles into each slice keeps the exact same pitch while giving unvoiced consonants (such as `/S/` and `/T/`) longer non-repeating noise bursts so they sound less buzzy.

---

## 7. Performance and Sound-Design Tips

- **Freeze or stutter syllables**: Turn LFO 1 `DEP` to `0` and parameter-lock `SLC` (Grid) or `STA` (One Shot) on individual sequencer steps to jump straight to any syllable.
- **Speak backwards**: Set `SLC = 64` (Grid) with `DEP = -63`, or `STA = 119.00` (One Shot) with `DEP = -119`.
- **Modulate formant character**: Route **LFO 2** to the track filter (`FLTR`) or pitch (`TUNE`) for vibrato, or use `MODE = HOLD` to lock a random starting syllable on every trig.
- **Note**: Browser filter, ADSR, and LFO settings in OLIVAW are preview-only and are not baked into the exported `.wav`.
