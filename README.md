# OLIVAW — Open Linguistic Interpolation Voice-to-Audio Wavetable

Interactive speech [wavetable](https://en.wikipedia.org/wiki/Wavetable_synthesis) studio that produces **Elektron Digitakt II-compatible single-cycle wavetables** that simulate speech when scanned forward by an [LFO](https://en.wikipedia.org/wiki/Low-frequency_oscillation).

**Live web app:** https://nealstewart.github.io/olivaw/ (runs 100% client-side in browser [WASM](https://en.wikipedia.org/wiki/WebAssembly) / [WebGPU](https://en.wikipedia.org/wiki/WebGPU))

![OLIVAW Wavetable Generator & Formant Map](docs/screenshots/wavetable.png)

![OLIVAW 256-D Neural Voice Embedding Lab](docs/screenshots/voice-lab.png)

## Wavetable Creation Pipeline

OLIVAW follows a three-stage model: **Sound Sources** produce either spoken audio ([PCM](https://en.wikipedia.org/wiki/Pulse-code_modulation)) or a [phoneme](https://en.wikipedia.org/wiki/Phoneme) timeline, **Wavetable Conversion** turns that into phase-aligned single-cycle slices, and **Conditioning & Output** packages the result as a 48 kHz 16-bit mono `.wav`.

> **Why two conversion paths?** **Neural TTS** and **Uploaded Audio** both produce continuous PCM audio, so they run through the exact same pitch-synchronous extractor (`static/js/wavetable/extractor.js`). The **7 Direct DSP Engines** (`static/js/dsp/algorithms/`) instead synthesize single-cycle slices straight from the phoneme/[formant](https://en.wikipedia.org/wiki/Formant) timeline without an intermediate audio recording. Both paths converge on the same cycle conditioning and −0.5 [dBFS](https://en.wikipedia.org/wiki/DBFS) normalization.

```mermaid
flowchart LR
  subgraph SRC["1. Sound Sources"]
    direction TB
    T2["Text + 256-D Voice Lab Vector"] --> KOK["Kokoro-82M Neural TTS (24 kHz PCM)"]
    FILE["Uploaded WAV / MP3"] --> DEC["Decoded Mono PCM"]
    T1["Text / ARPAbet Phonemes"] --> TL["Phoneme Timeline (glides, plosives, coarticulation)"]
  end

  subgraph CONV["2. Wavetable Conversion"]
    direction TB
    PRE["Resample 48 kHz · Trim Silence · Frame Centers (Uniform / Flux)"] --> ANA["Pitch, Voicing & Spectral Analysis"] --> RES["8 Pitch-Synchronous Extractors"]
    DSP["7 Direct DSP Speech Engines"]
  end

  KOK --> PRE
  DEC --> PRE
  TL --> DSP

  subgraph OUT["3. Conditioning & Output"]
    COND["DC Removal · Zero-Cross Align · -0.5 dBFS Norm"] --> WT["48 kHz 16-bit Mono Wavetable (64 or 120 slices × 1x/2x/4x cycles)"]
  end

  RES --> COND
  DSP --> COND
```

## 1. Sound Sources

- **Neural TTS & 256-D Voice Lab (Kokoro-82M [ONNX](https://en.wikipedia.org/wiki/Open_Neural_Network_Exchange))** — Synthesizes 24 kHz spoken audio directly in the browser (Q4/Q8/FP16/FP32 WASM or WebGPU) or on the local Python server (`server.py` + `local_neural.py`), which runs native ONNX Runtime and is much faster than browser WASM. Includes a **54-voice 5D semantic space** (Gender, Accent, Brightness/Weight, Prosodic Energy, Acoustic Rhoticity), nullspace tail-[SVD](https://en.wikipedia.org/wiki/Singular_value_decomposition) **Alien Mutate**, **Metallic Ring**, **Prosody Carrier**, **Slur/Mumble** regimes, and 6 dialect/R-articulation modes. See [docs/dsp-algorithms.md](docs/dsp-algorithms.md#5-neural-speech-synthesis) for details and references.
- **Uploaded Audio (WAV / MP3)** — Import any vocal, spoken, or instrumental recording as raw mono PCM audio to feed the wavetable extractors.
- **Direct Phoneme Timeline (Text → [ARPAbet](https://en.wikipedia.org/wiki/ARPABET))** — Converts text to ARPAbet phonemes with [diphthong](https://en.wikipedia.org/wiki/Diphthong) glides, [plosive](https://en.wikipedia.org/wiki/Plosive) closure/burst envelopes, and [coarticulation](https://en.wikipedia.org/wiki/Coarticulation) smoothing to drive the 7 DSP engines directly with zero inference latency.

## 2. Wavetable Conversion

### Sample-to-Wavetable Extractors (8 Pitch-Synchronous Modes)
Converts raw audio from **Neural TTS** or **Uploaded Audio** into 48 kHz single-cycle slices (resampled, silence-trimmed, and spaced uniformly or by [spectral flux](https://en.wikipedia.org/wiki/Spectral_flux)). See [docs/wavetable-extractors.md](docs/wavetable-extractors.md) for algorithm details, origins, and references.

1. **WORLD (CheapTrick + Aperiodicity)** — Clean [spectral envelope](https://en.wikipedia.org/wiki/Spectral_envelope) + aperiodic noise resynthesis.
2. **[TD-PSOLA](https://en.wikipedia.org/wiki/PSOLA) (True Timbre)** — Pitch-synchronous overlap-add preserving raw vocal character.
3. **Sinusoidal Peaks (Serum)** — Peak-tracked harmonic [additive](https://en.wikipedia.org/wiki/Additive_synthesis) resynthesis.
4. **SMS (Sinusoids + Residual)** — Deterministic harmonic partials recombined with [stochastic](https://en.wikipedia.org/wiki/Stochastic_process) consonant residual.
5. **HNM (Harmonic + Noise)** — Split-band harmonic/noise vocal modeling.
6. **Schroeder Phase (Punch)** — Low-[crest-factor](https://en.wikipedia.org/wiki/Crest_factor) phase-aligned frames for maximum loudness and punch.
7. **True Env (Peak Track)** — [Cepstral](https://en.wikipedia.org/wiki/Cepstrum)/peak-envelope tracking for natural formant contour.
8. **[LPC](https://en.wikipedia.org/wiki/Linear_predictive_coding)-14 Formant** — 14th-order linear predictive all-pole vocal-tract filter resynthesis.

### Direct DSP Speech Engines (7 Formant & Physical Models)
Synthesizes single-cycle slices directly from the **Phoneme Timeline**. See [docs/dsp-algorithms.md](docs/dsp-algorithms.md#4-dsp-synthesis-algorithms) for algorithm details, origins, and references.

1. **Formant Additive (Klatt)** — Clean, intelligible harmonic vocal-tract model with smooth zero-phase alignment.
2. **FOF Glottal Pulse (VOSIM)** — Time-domain damped formant bursts triggered at glottal closure for warm, singing-synth resonance.
3. **Retro 8-bit ([SAM](https://en.wikipedia.org/wiki/Software_Automatic_Mouth) / C64)** — Quantized 3-formant oscillators with stepped consonant bursts and classic home-computer robot crunch.
4. **[Hard-Sync](https://en.wikipedia.org/wiki/Oscillator_sync) / [PD](https://en.wikipedia.org/wiki/Phase_distortion_synthesis) Vocal** — Formant carriers hard-synced to the cycle period for aggressive, glassy, bass-friendly talkbox tones.
5. **Resonant Filterbank (Talkbox)** — Bandlimited sawtooth excited through a 4-band resonant [biquad](https://en.wikipedia.org/wiki/Digital_biquad_filter) vocal filterbank captured at steady state.
6. **Waldorf Microwave (8-bit [PPG](https://en.wikipedia.org/wiki/PPG_Wave))** — 64-byte mirrored 128-sample sine-harmonic resynthesis quantized to 8-bit with vintage PPG/Microwave DAC grit.
7. **Kelly-Lochbaum Tube (Physical)** — 10-section physical vocal-tract waveguide lattice excited by a Rosenberg glottal pulse for hollow, organic Bell Labs character.

## 3. Conditioning, Audition & Hardware Export

See [docs/digitakt-ii-guide.md](docs/digitakt-ii-guide.md) for a step-by-step guide to loading and patching OLIVAW wavetables on the Elektron Digitakt II (**GRID** and **ONE SHOT** machines).

- **Digitakt II-Native Formats (48 kHz, 16-bit Mono PCM `.wav`)**
  - Every frame is [DC-removed](https://en.wikipedia.org/wiki/DC_bias), phase/zero-crossing aligned for click-free scanning, and normalized to −0.5 dBFS
  - **Grid (64 slices)** — Matches Grid machine `64` slices (`LEN = 1`, `LOOP = ON`)
  - **One Shot (120 frames)** — Matches `STA`/`LEN` `0.00–120.00` (`LEN = 1.00`, `PLAY = FWD.L`)
  - **Root Tuning & Multi-Cycle**: C-2 (`734` samples/frame), C-3 (`367` samples/frame), or F-1 (`1024` samples/frame), with `1×`/`2×`/`4×` cycles per slice
- **Browser Audition & Pattern Sequencer**
  - Authentic stepped single-cycle `AudioWorklet` playback (with optional Smooth Morph toggle), [SVF filter](https://en.wikipedia.org/wiki/State_variable_filter), and [ADSR](https://en.wikipedia.org/wiki/Envelope_(music)) amp envelope
  - **LFO 1 defaults to One-Shot (`ONE`) upward `RAMP` → Wavetable Position** so every trig speaks forward
  - 8/16/32-step XY pattern sequencer with per-step pitch and Start Offset p-locks, 2-octave keyboard, scrubbable wavetable spectrogram, and live oscilloscope
  - One-click `.wav` download ready for **Elektron Transfer**, plus an in-app **DT2 PATCH** hardware setup card

## Quickstart (Local Server with Pixi + Python)

> **Faster Neural TTS:** While the live GitHub Pages site runs Kokoro-82M entirely in browser WASM, running OLIVAW locally via the Python server executes Kokoro-82M natively through `onnxruntime` and is much faster.

```bash
pixi run serve
```

Then open **http://127.0.0.1:8080** in your browser.

(You can also run directly with Python 3.11+: `python server.py`.)

## Project Layout

- `static/js/dsp/algorithms/` — 7 direct speech-to-wavetable engines (one file per engine with local constants)
- `static/js/dsp/` — shared DSP constants (`constants.js`) and cycle/filter/LPC primitives (`helpers.js`)
- `static/js/wavetable/` — pitch-synchronous sample-to-wavetable extractor (`extractor.js`, 8 modes) and [FFT](https://en.wikipedia.org/wiki/Fast_Fourier_transform)/pitch/LPC/WORLD analysis (`dsp-analysis.js`), shared by Neural TTS and uploaded audio
- `static/js/neural/` — Kokoro-82M WASM/local runtime (`kokoro-runtime.js`) and 256-D Voice Lab embedding math (`embedding.js`)
- `static/js/math/` — zero-copy `Vec`/`Mat` linear algebra (`linalg.js`) and 3D rotation utilities (`mat3.js`)
- `static/js/worklet.js`, `audio-engine.js`, `wav-export.js` — browser audition synth, LFOs/filter/ADSR, and 48 kHz 16-bit `.wav` export
