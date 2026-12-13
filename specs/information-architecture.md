# OLIVAW — Information Architecture Specification

## 1. Purpose & Core Architectural Principle

**OLIVAW** (*Open Linguistic Interpolation Voice-to-Audio Wavetable*) is a studio pipeline for authoring, extracting, auditioning, and exporting **Elektron Digitakt II–compatible single-cycle speech wavetables**.

The Information Architecture (IA) separates the system into **five distinct pipeline stages** operating over **four core domain entities** (`Voice`, `Sample`, `Wavetable`, and `Audition Patch`) plus a **Hardware Handoff** boundary. Every screen, control group, and state indicator must reflect which stage it mutates, how expensive that stage is to recompute, and whether its parameters are **baked into the exported `.WAV`** or apply **only to browser preview**.

---

## 2. Signal & Entity Pipeline

```mermaid
flowchart LR
  subgraph S1["1. VOICE SOURCE"]
    ALG["Synth Algorithm (7 DSP Models)"]
    STK["Stock Kokoro Voices (28)"]
    EMB["Voice Lab (Triad + 4x 3D Orbs + Sigma)"]
    CV["Custom Voices (V1, V2...)"]
    STK --> EMB --> CV
  end

  subgraph S2["2. SPEECH SAMPLE (Async / Banked)"]
    TXT["Utterance (Speech Text + Speed / Phonemes)"]
    MDL["Compute Runtime (Local Py ONNX / Browser WASM)"]
    UPL["External Audio Upload (WAV / MP3)"]
    SMP["Sample Bank (#1 'text' x Voice · 24kHz PCM)"]
    CV & STK --> MDL
    TXT --> MDL --> SMP
    UPL --> SMP
  end

  subgraph S3["3. DT2 WAVETABLE (Instant / Deterministic)"]
    EXT["Extractor (WORLD / TD-PSOLA / SMS / HNM / LPC...)"]
    MAC["Conditioning (Formant / Grit / Smooth / Flux)"]
    GEO["DT2 Geometry (64 Grid vs 120F · Root 734/367/2048 · Cycles)"]
    WT["Active 48kHz 16-bit Wavetable"]
    ALG --> WT
    TXT --> ALG
    SMP --> EXT --> WT
    MAC & GEO --> WT
  end

  subgraph S4["4. BROWSER AUDITION PATCH (Ephemeral)"]
    OSC["Worklet Osc (Tune / Start Frame / Preview Interp)"]
    MOD["LFO 1 (One-Shot Scan + Auto-Fit Lock) + LFO 2"]
    FLT["SVF Filter + Amp ADSR + Gate"]
    SEQ["8/16/32-Step XY Pattern + 2-Oct Keyboard"]
    WT --> OSC --> FLT
    MOD --> OSC & FLT
    SEQ --> OSC
  end

  subgraph S5["5. HARDWARE HANDOFF"]
    WAV["SAVE .WAV (Exports Stage 3 Only)"]
    CRD["DT2 PATCH Card (Manual Setup Recipe for Stage 4)"]
    WT --> WAV
    GEO & MOD --> CRD
  end
```

---

## 3. Domain Entities & Lifecycles

| Domain Entity | Formula / Definition | Recomputation Cost | Persistence / Banking | Exported in `.WAV`? |
| :--- | :--- | :--- | :--- | :--- |
| **Voice** (`Stock` / `V1..Vn` / `Synth Algo`) | 256-D Kokoro style vector (stock or custom blended/perturbed recipe) or parametric DSP model | `< 0.1 ms` (vector math & drift preview) | Banked in `customVoices` (`V1..V16`) with explicit create, rename, update, and delete; independent of text | Indirectly (via `Sample` / `Wavetable`) |
| **Sample** (`#1..#n`) | `Utterance (Text × Speed) × Voice` via TTS, or `Uploaded Audio File` | **Slow (`~1.1 s` Local Py / `~3.6 s` WASM)** — requires explicit `⚡ GENERATE` (or file decode) | Banked in `wavBank` (max 20), including both generated TTS takes and uploaded audio files | Indirectly (via `Wavetable`) |
| **Wavetable** (`currentWt`) | `Extractor(Sample, Conditioning Macros, DT2 Geometry)` or `SynthDSP(Phonemes, Macros, DT2 Geometry)` | **Instant (`~10–30 ms`)** — deterministic, recomputed live on control change | Active singleton (`48 kHz` mono float buffer quantized to 16-bit PCM on export) | **Yes — 100% of `.WAV` export** |
| **Audition Patch** | `Osc (Tune, Start Frame, Preview Interp) + SVF Filter + Amp ADSR/Gate + LFO 1/2 + XY Pattern` | **Real-time (`AudioWorklet`)** | Active singleton (browser preview state) | **No** (browser audition only; translated into human instructions via `DT2 PATCH`) |

---

## 4. Navigation & Global Chrome Architecture

### 4.1 Persistent Top Hardware Bar (3 Functional Zones)
1. **Studio Navigation**:
   - Brand identity + 4 full-screen studio deck tabs ordered upstream-to-downstream:
     1. **`01:WAVETABLE`** — Source/Sample selection, DT2 Wavetable extraction & conditioning, and dual waveform scopes.
     2. **`02:VOICE LAB`** — 256-D Neural Voice Embedding Lab (badged/contextualized for `NEURAL` engine).
     3. **`03:SYNTH/LFO`** — Browser audition synthesizer (`OSC`, `FILTER`, `AMP ADSR`, `LFO 1`, `LFO 2`).
     4. **`04:PATTERN`** — Touch-first 8/16/32-step XY trig sequencer and 2-octave tracker keyboard.
2. **Active Context & Unified Audition Transport**:
   - **Global Audition Pitch Badge**: Displays current `state.lastMidi` root/audition note (e.g., `C-2`), clickable from any tab to change audition pitch.
   - **Staged Transport Controls**:
     - `▶ RAW` — Auditions Stage 2 (`Sample` raw 24 kHz/uploaded audio, when present).
     - `▶ SPEAK` — Triggers Stage 4 one-shot scanned wavetable playback at the active audition pitch.
     - `▶ PLAY` + `BPM` — Runs/stops the Stage 4 pattern sequencer clock.
3. **Hardware Handoff**:
   - `DT2 PATCH` — Toggles the Digitakt II hardware setup recipe overlay derived from current Stage 3 geometry and Stage 4 scan timing.
   - `SAVE .WAV` — Exports Stage 3 (`currentWt`) as a 48 kHz 16-bit mono PCM `.wav` file, accompanied by a compact geometry readout (e.g., `64×734 · C-2 · 48k`).

---

## 5. Page-Level Information Architecture

### 5.1 `01:WAVETABLE` (Source, Extraction & Scopes)
Divided into two explicit control zones above the scopes so asynchronous Stage-2 inputs are never confused with instant Stage-3 wavetable conditioning:

- **Zone A — `SOURCE & SAMPLE` (Stage 1 / Stage 2)**:
  - **Source Mode**: `SYNTH` (parametric phoneme DSP), `NEURAL` (Kokoro-82M TTS), or `AUDIO FILE` (uploaded `.wav`/`.mp3` promoted to a first-class banked sample source).
  - **Utterance Inputs**: `SPEECH TEXT` (+ quick `PRESETS` co-located with text input), `PHONEMES` with autocomplete (`SYNTH` only), or `SPEECH SPEED` (`NEURAL` only).
  - **Neural / Sample Controls** (`NEURAL` / `AUDIO FILE`): `VOICE` selector (`★ CUSTOM VOICES` + `STOCK KOKORO VOICES`), `MODEL` runtime selector (auto-detecting Local Python ONNX vs. Browser WASM), `⚡ GENERATE` with live timer/progress bar and **unrendered-changes (`*`) dirty badge**, `SAMPLE` bank dropdown, `▶ PLAY RAW SAMPLE`, and `↑ LOAD AUDIO`.
- **Zone B — `DT2 WAVETABLE EXTRACTOR` (Stage 3 — Always Instant & Baked Into `.WAV`)**:
  - **Method & Geometry**: `ALGORITHM` (`SYNTH`) or `EXTRACTOR` (`NEURAL`/`FILE`: `WORLD`, `TD-PSOLA`, `Sinusoidal`, `SMS`, `HNM`, `Schroeder`, `True Env`, `LPC-14`), `DT2 FORMAT` (`GRID · 64 SLC` vs. `ONE SHOT · 120F`), `ROOT` (`C-2 · 734 SMP`, `C-3 · 367 SMP`, `STD · 2048 SMP`), `CYCLES` (`1×`, `2×`, `4×`), and `FLUX ADAPT`.
  - **Contextual Conditioning Macros**: Only parameters active for the chosen engine/extractor are shown (`FORMANT SHIFT`, `CONSONANT GRIT`, `BRIGHTNESS` in `SYNTH`, `COARTICULATION` / `FRAME SMOOTH` in envelope-smoothed modes).
- **Visualizers**:
  - `WAVETABLE MAP` (scrubbable 2D slice map with `F1`/`F2` formant contours and phoneme/voicing spans).
  - `ACTIVE CYCLE` (single-cycle oscilloscope reflecting actual wavetable data).

### 5.2 `02:VOICE LAB` (256-D Neural Voice Authoring)
- **Self-Contained Sticky Bar**:
  - Base Triad selectors (`VOICE A`, `VOICE B`, `VOICE C`) + dedicated **`CUSTOM VOICE`** bank selector (`V1..Vn` with save, update, rename, and delete lifecycle actions).
  - Synced **`SPEECH TEXT`** + **`SPEECH SPEED`** + `MODEL` + `⚡ GENERATE` (with dirty-state cue, timer badge, and progress bar) + `SAMPLE` bank + `▶ PLAY RAW SAMPLE`, making `Text × Voice → Sample` complete without tab-switching.
- **Manifold Controls & Telemetry**:
  - Four `σ`-scaled 3D trackball orbs: `TIMBRE (0–127)`, `PROSODY (128–255)`, `TRIAD BLEND (A·B·C)`, and `MUTATE (256-D)`.
  - **Space Map & 256-D Drift Monitor**:
    - Single-clicking or dragging empty Space Map canvas updates the live `NOW` cursor and all 4 3D orbs in **live `UNSAVED` preview** without polluting the Custom Voice bank; committing a `V#` pin requires explicit `+ SAVE VOICE`, `⚡ GENERATE`, or double-click.
    - Clicking an existing voice pin (`A`, `B`, `C`, `V1..Vn`) recalls that voice and selects/auditions the most recent `Sample` generated with it.
  - Global embedding scalars: `PERTURB SCALE (σ)`, `TIMBRE ↔ PROSODY` bias, `NORM LOCK`, and `SEED`.

### 5.3 `03:SYNTH/LFO` (Browser Audition Synthesizer)
 Clearly separated as **ephemeral browser preview** (not baked into `.WAV`):
- **`LFO 1` (Primary Wavetable Scanner)**: One-shot default (`RAMP → WT POS`), equipped with an explicit **`AUTO-FIT LFO`** lock toggle governing whether Stage-2 sample duration updates `LFO 1` rate and `GATE LEN`. `FREE RATE (Hz)` is hidden whenever `SYNC` is set to a tempo division.
- **`LFO 2` (Auxiliary Modulator)**: Secondary modulation lane with matching contextual `FREE RATE` visibility.
- **`OSC & FILTER` vs. `AMP ADSR + GATE`**:
  - **Oscillator & Preview**: `TUNE`, `START FRAME` (expressed in **frames `F00..F63` / `F000..F119`**, unified with `04:PATTERN`), and `PREVIEW INTERP` (`STEPPED (DT2 GRID)` vs. `SMOOTH`, relocated out of Stage-3 data scopes).
  - **Filter**: Co-located `TYPE` (`LP`/`BP`/`HP`), `CUTOFF`, and `RESO`.
  - **Amp Envelope**: OLED ADSR curve + `ATTACK`, `DECAY`, `SUSTAIN`, `RELEASE`, and `GATE LEN`.

### 5.4 `04:PATTERN` (XY Step Sequencer)
- **Pattern Toolbar**: Length (`8` / `16` / `32`), pattern generators (`GROOVE`, `RAND`, `CLR`), and live gesture telemetry.
- **Sculpted XY Trig Grid**: Per-step active toggle, vertical velocity (`V10..V100`), horizontal starting frame (`F00..F63` / `F000..F119`), and touch piano note picker.
- **2-Octave Tracker Keyboard**: Synced bidirectionally with the global topbar audition pitch badge.

---

## 6. Cross-Stage State & Consistency Invariants

1. **Dirty / Unrendered State Transparency**: Any divergence between current Stage-1/Stage-2 inputs (`SPEECH TEXT`, `SPEECH SPEED`, `VOICE`, or unsaved 3D orb state) and the currently active Stage-2 `Sample` must surface an explicit unrendered-changes state on `⚡ GENERATE`.
2. **Non-Destructive Cross-Stage Coupling**: Stage-2 sample generation/recall may only mutate Stage-4 `LFO 1` scan rate and `GATE LEN` when `AUTO-FIT LFO` is enabled; manually selecting a tempo-synced LFO division disengages auto-fit so user modulation patches are never silently overwritten.
3. **Unified Sample Banking**: Every audio source entering Stage 3 in non-synth modes—whether rendered by Kokoro TTS or decoded via `↑ LOAD AUDIO`—is registered as a recallable entry in `wavBank` (`SAMPLE`).
4. **Unit & Export Honesty**: Wavetable position offsets use discrete **Frame indices (`F00..`)** consistently across `SYNTH/LFO` and `PATTERN`, and browser-only playback options (`PREVIEW INTERP`, `FILTER`, `ADSR`, `LFOs`) are visually bounded away from Stage-3 `.WAV` data controls.
