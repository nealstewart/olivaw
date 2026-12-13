# OLIVAW — Open Linguistic Interpolation Voice-to-Audio Wavetable

Interactive Digitakt II speech wavetable studio that synthesizes **Elektron Digitakt II-compatible single-cycle wavetables** that simulate speech when scanned forward by an LFO.

**Live web app:** https://nealstewart.github.io/olivaw/ (runs 100% client-side in browser WASM / WebGPU)

## Quickstart (Pixi + Python)

```bash
pixi run serve
```

Then open **http://127.0.0.1:8080** in your browser.

(You can also run directly with Python 3.11+: `python server.py`.)

## Features

- **Digitakt II-Native Formats (48 kHz, 16-bit Mono PCM `.wav`)**
  - **One Shot (120 frames)** — matches `STA`/`LEN` `0.00–120.00` (`LEN = 1.00`, `PLAY = FWD.L`)
  - **Grid (64 slices)** — matches Grid machine `64` slices (`LEN = 1`, `LOOP = ON`)
  - **Root Tuning**: C3 (`367` samples/frame, 130.8 Hz), C2 (`734` samples/frame, 65.4 Hz), or 2048-sample standard frames
- **5 Speech-to-Wavetable Algorithms**
  1. **Formant Additive (Klatt)** — clean harmonic vocal-tract model with zero-phase alignment
  2. **FOF Glottal Pulse (VOSIM)** — time-domain damped formant bursts
  3. **Retro 8-bit (SAM / C64)** — quantized 3-formant oscillators & crunchy consonants
  4. **Hard-Sync / PD Vocal** — aggressive phase-distorted formant carriers
  5. **Resonant Filterbank (Talkbox)** — sawtooth excited through a 4-band resonant IIR vocal filterbank
- **Browser Previewer, Dual LFOs & 16-Step Sequencer**
  - Authentic stepped single-cycle `AudioWorklet` playback (with optional Smooth Morph toggle)
  - **LFO 1 defaults to One-Shot (`ONE`) upward `RAMP` → Wavetable Position** so every trig speaks forward
  - 16-step sequencer with per-step pitch and Start Offset p-locks, plus scrubbable wavetable spectrogram & live oscilloscope
  - One-click `.wav` download ready for **Elektron Transfer**
