# OLIVAW — Open Linguistic Interpolation Voice-to-Audio Wavetable

Interactive Digitakt II speech wavetable studio that synthesizes **Elektron Digitakt II-compatible single-cycle wavetables** that simulate speech when scanned forward by an LFO.

**Live web app:** https://nealstewart.github.io/olivaw/ (runs 100% client-side in browser WASM / WebGPU)

![OLIVAW Wavetable Generator & Formant Map](docs/screenshots/wavetable.png)

![OLIVAW 256-D Neural Voice Embedding Lab](docs/screenshots/voice-lab.png)

## Synthesis Engines

OLIVAW combines **7 instant DSP speech synthesizers**, a **client-side Kokoro-82M neural TTS engine with a 256-D Voice Lab**, and **external audio import** feeding **8 pitch-synchronous wavetable extractors**.

### Formant & Physical Speech Synth Engines (7 DSP Models)
Instant, deterministic phoneme-to-wavetable synthesis:

1. **Formant Additive (Klatt)** — Clean, intelligible harmonic vocal-tract model with smooth zero-phase alignment.
2. **FOF Glottal Pulse (VOSIM)** — Time-domain damped formant bursts triggered at glottal closure for warm, singing-synth resonance.
3. **Retro 8-bit (SAM / C64)** — Quantized 3-formant oscillators with stepped consonant bursts and classic home-computer robot crunch.
4. **Hard-Sync / PD Vocal** — Formant carriers hard-synced to the cycle period for aggressive, glassy, bass-friendly talkbox tones.
5. **Resonant Filterbank (Talkbox)** — Bandlimited sawtooth excited through a 4-band resonant vocal filterbank captured at steady state.
6. **Waldorf Microwave (8-bit PPG)** — 64-byte mirrored 128-sample sine-harmonic resynthesis quantized to 8-bit with vintage PPG/Microwave DAC grit.
7. **Kelly-Lochbaum Tube (Physical)** — 10-section physical vocal-tract waveguide lattice excited by a Rosenberg glottal pulse for hollow, organic Bell Labs character.

### Neural TTS Engine & 256-D Voice Lab (Kokoro-82M ONNX)
- **Browser WASM / WebGPU & Local Python ONNX** — Runs directly in the browser (Q4/Q8/FP16/FP32 WASM or WebGPU), or automatically accelerates via the local Python ONNX server when run locally.
- **54-Voice 5D Semantic Space** — Blend and extrapolate across US/UK/World voices along Gender, Accent, Brightness/Weight, Prosodic Energy, and Acoustic Rhoticity (F3 curl), plus nullspace tail-SVD **Alien Mutate**, **Metallic Ring**, **Prosody Carrier**, **Slur/Mumble** regimes, and 6 dialect/R-articulation modes.

### Sample-to-Wavetable Extractors (Neural TTS & Uploaded WAV/MP3)
Convert synthesized neural speech or any uploaded audio file into 48 kHz Digitakt II single-cycle slices using 8 pitch-synchronous extractors:
- **WORLD (CheapTrick + Aperiodicity)** — Clean spectral envelope + aperiodic noise resynthesis.
- **TD-PSOLA (True Timbre)** — Pitch-synchronous overlap-add preserving raw vocal character.
- **Sinusoidal Peaks (Serum)** — Peak-tracked harmonic additive resynthesis.
- **SMS (Sinusoids + Residual)** — Deterministic harmonic partials recombined with stochastic consonant residual.
- **HNM (Harmonic + Noise)** — Split-band harmonic/noise vocal modeling.
- **Schroeder Phase (Punch)** — Low-crest-factor phase-aligned frames for maximum loudness and punch.
- **True Env (Peak Track)** — Cepstral/peak-envelope tracking for natural formant contour.
- **LPC-14 Formant** — 14th-order linear predictive all-pole vocal-tract filter resynthesis.

## Digitakt II Export & Studio Features

- **Digitakt II-Native Formats (48 kHz, 16-bit Mono PCM `.wav`)**
  - **Grid (64 slices)** — Matches Grid machine `64` slices (`LEN = 1`, `LOOP = ON`)
  - **One Shot (120 frames)** — Matches `STA`/`LEN` `0.00–120.00` (`LEN = 1.00`, `PLAY = FWD.L`)
  - **Root Tuning & Multi-Cycle**: C-2 (`734` samples/frame), C-3 (`367` samples/frame), or F-1 (`1024` samples/frame), with `1×`/`2×`/`4×` cycles per slice
- **Browser Previewer, Dual LFOs & XY Pattern Sequencer**
  - Authentic stepped single-cycle `AudioWorklet` playback (with optional Smooth Morph toggle), SVF filter, and ADSR amp envelope
  - **LFO 1 defaults to One-Shot (`ONE`) upward `RAMP` → Wavetable Position** so every trig speaks forward
  - 8/16/32-step XY pattern sequencer with per-step pitch and Start Offset p-locks, 2-octave keyboard, scrubbable wavetable spectrogram, and live oscilloscope
  - One-click `.wav` download ready for **Elektron Transfer**, plus an in-app **DT2 PATCH** hardware setup card

## Quickstart (Local Server with Pixi + Python)

```bash
pixi run serve
```

Then open **http://127.0.0.1:8080** in your browser.

(You can also run directly with Python 3.11+: `python server.py`.)
