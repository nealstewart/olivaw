# OLIVAW Speech Synthesis Methods

## 1. Purpose

This document describes the speech synthesis methods in OLIVAW: the seven direct DSP engines in `static/js/dsp/algorithms/` and the neural text-to-speech engine in `static/js/neural/`.

The direct DSP engines build single-cycle [wavetables](https://en.wikipedia.org/wiki/Wavetable_synthesis) for the Elektron Digitakt II straight from a [phoneme](https://en.wikipedia.org/wiki/Phoneme) timeline. The neural engine synthesizes 24 kHz [PCM](https://en.wikipedia.org/wiki/Pulse-code_modulation) speech that feeds the eight wavetable extractors in [wavetable-extractors.md](wavetable-extractors.md).

Each section explains how a method works, how OLIVAW uses it, and where it came from.

---

## 2. Background: Speech Synthesis

[Speech synthesis](https://en.wikipedia.org/wiki/Speech_synthesis) began with mechanical models of the human vocal tract. Wolfgang von Kempelen built an acoustic speaking machine in 1791 using bellows, a reed, and a leather resonator. In 1939, Homer Dudley at Bell Telephone Laboratories demonstrated the Voder, the first electronic speech synthesizer played by hand on a keyboard. In 1961, John Kelly and Carol Lochbaum at Bell Labs used an IBM 704 computer to synthesize singing speech ("Daisy Bell") with a digital vocal-tract tube model.

During the 1970s and 1980s, [formant](https://en.wikipedia.org/wiki/Formant) synthesizers (such as Dennis Klatt's MIT system and home-computer engines like [SAM](https://en.wikipedia.org/wiki/Software_Automatic_Mouth)) and [LPC](https://en.wikipedia.org/wiki/Linear_predictive_coding) chips (such as the Texas Instruments Speak & Spell) brought synthetic voices to labs and consumer hardware. In the 1990s and 2000s, concatenative unit-selection systems and statistical parametric [vocoders](https://en.wikipedia.org/wiki/Vocoder) made synthetic speech sound closer to human talkers. Since the late 2010s, neural speech models and neural vocoders have generated near-human speech directly from text.

In broad strokes, most speech synthesizers have two parts: a front end and a back end. The front end normalizes text and converts it into a sequence of [phonemes](https://en.wikipedia.org/wiki/Phoneme), durations, and pitch targets (prosody). The back end turns that timeline into audio—either by filtering an excitation source (formant and physical models), joining recorded speech segments (concatenative models), or predicting waveforms with a neural network.

---

## 3. Shared Preparation Steps

Before a DSP algorithm runs, OLIVAW prepares the speech timeline in three steps:

1. OLIVAW converts the input text into a list of [ARPAbet](https://en.wikipedia.org/wiki/ARPABET) phonemes (`static/js/phonemes.js`).
2. OLIVAW maps the phonemes onto 64 or 120 frames, with [diphthong](https://en.wikipedia.org/wiki/Diphthong) glides, [plosive](https://en.wikipedia.org/wiki/Plosive) envelopes, and Gaussian [coarticulation](https://en.wikipedia.org/wiki/Coarticulation) smoothing (`buildFrameTimeline` in `static/js/dsp/helpers.js`).
3. At each frame, OLIVAW calls the selected algorithm with the frame formants, bandwidths, [voicing](https://en.wikipedia.org/wiki/Voice_(phonetics)), noise level, and [fundamental frequency](https://en.wikipedia.org/wiki/Fundamental_frequency) ($f_0$).

After an algorithm builds a single cycle, OLIVAW removes [DC offset](https://en.wikipedia.org/wiki/DC_bias), normalizes the cycle level, tapers the cycle boundary to zero, and normalizes the full wavetable to −0.5 [dBFS](https://en.wikipedia.org/wiki/DBFS).

---

## 4. DSP Synthesis Algorithms

### 4.1 Formant Additive (Klatt)

**What it does**
Formant [additive synthesis](https://en.wikipedia.org/wiki/Additive_synthesis) models the human voice as a [harmonic](https://en.wikipedia.org/wiki/Harmonic) source filtered by vocal-tract resonances (formants). The algorithm evaluates a parallel formant magnitude response at each harmonic frequency and sums the resulting sine waves. It models unvoiced consonants by adding a band of random-phase high harmonics.

**How OLIVAW uses it**
In `formant-additive.js`, OLIVAW shifts the four formant frequencies and evaluates `formantResponse()` for each harmonic up to the [Nyquist frequency](https://en.wikipedia.org/wiki/Nyquist_frequency). It adds a Lorentzian noise band around `noiseFreq` when consonant energy is present. Voiced harmonics use zero sine [phase](https://en.wikipedia.org/wiki/Phase_(waves)) so sample zero stays at zero, and noise-heavy harmonics use random phase.

**Origin**
Gunnar Fant established the [source–filter model](https://en.wikipedia.org/wiki/Source%E2%80%93filter_model) of speech production in 1960. Dennis H. Klatt built on this theory at MIT in 1980 when he published the Klatt cascade and parallel formant synthesizer (later extended in KLSYN88).

**References**
- Fant, G. (1960). *Acoustic Theory of Speech Production*. Mouton, The Hague.
- Klatt, D. H. (1980). "Software for a cascade/parallel formant synthesizer." *Journal of the Acoustical Society of America*, 67(3), 971–995.
- Klatt, D. H., & Klatt, L. C. (1990). "Analysis, synthesis, and perception of voice quality variations among female and male talkers." *Journal of the Acoustical Society of America*, 87(2), 820–857.

---

### 4.2 FOF Glottal Pulse (VOSIM)

**What it does**
FOF stands for *Fonction d'Onde Formantique* (Formant Wave Function). Instead of summing harmonics in the frequency domain, FOF builds each formant directly in the time domain as a short, exponentially damped sine burst triggered once per pitch period. VOSIM (*VOice SIMulation*) uses a similar time-domain pulse-train idea.

**How OLIVAW uses it**
In `fof-glottal.js`, OLIVAW sums four parallel damped sinusoids with a raised-cosine attack skirt and exponential decay set by each formant bandwidth. It adds the decaying tail from the previous period for smooth wrap-around continuity. For consonants, OLIVAW adds a band of random-phase burst harmonics around `noiseFreq`.

**Origin**
Werner Kaegi and Stan Tempelaars introduced VOSIM at Utrecht University in 1978. Xavier Rodet developed FOF synthesis at IRCAM in Paris in the early 1980s for the CHANT singing-voice synthesizer.

**References**
- Kaegi, W., & Tempelaars, S. (1978). "VOSIM — A New Sound Synthesis System." *Journal of the Audio Engineering Society*, 26(6), 418–425.
- Rodet, X. (1984). "Time-Domain Formant-Wave-Function Synthesis." *Computer Music Journal*, 8(3), 9–14.
- Rodet, X., Potard, Y., & Barrière, J.-B. (1984). "The CHANT Project: From the Synthesis of the Singing Voice to Synthesis in General." *Computer Music Journal*, 8(3), 15–31.

---

### 4.3 Retro 8-bit (SAM / C64)

**What it does**
Early home-computer speech synthesizers ran on 8-bit CPUs with no floating-point math. They locked formant oscillators to integer multiples of the pitch period, used simple waveshapes (sine and square), and drove low-resolution 4-bit to 6-bit [digital-to-analog converters](https://en.wikipedia.org/wiki/Digital-to-analog_converter). This design created the classic crunchy robotic voice of 1980s microcomputers.

**How OLIVAW uses it**
In `retro-sam.js`, OLIVAW rounds F1, F2, and F3 to integer harmonic ratios of $f_0$. It generates sine waves for F1 and F2, a square wave for F3, and shapes them with a decaying glottal envelope. For consonants, it adds stepped 1-bit [LFSR](https://en.wikipedia.org/wiki/Linear-feedback_shift_register) noise and quantizes the output to 10–28 amplitude levels.

**Origin**
Mark Barton wrote [SAM](https://en.wikipedia.org/wiki/Software_Automatic_Mouth) (*Software Automatic Mouth*) in 1982 for Don't Ask Software on the Atari 800, Apple II, and Commodore 64. SAM became one of the most famous software speech synthesizers of the 8-bit era.

**References**
- Barton, M. (1982). *SAM — Software Automatic Mouth*. Don't Ask Computer Software (Atari 800 / Commodore 64 / Apple II).
- Klatt, D. H. (1987). "Review of text-to-speech conversion for English." *Journal of the Acoustical Society of America*, 82(3), 737–793.

---

### 4.4 Hard-Sync / PD Vocal

**What it does**
[Hard oscillator sync](https://en.wikipedia.org/wiki/Oscillator_sync) and [Phase Distortion (PD) synthesis](https://en.wikipedia.org/wiki/Phase_distortion_synthesis) lock formant-frequency carrier waves to the master pitch period so each cycle resets in phase. A raised-cosine window forces the waveform to zero at both ends of the cycle. This window removes the harsh sync click while keeping strong, glassy formant peaks.

**How OLIVAW uses it**
In `hardsync-fm.js`, OLIVAW drives three carrier oscillators at ratios `F1/f0`, `F2/f0`, and `F3/f0`, with phase modulation on the first two carriers controlled by `brightness`. It multiplies the sum by a raised-cosine window and a gentle decay curve. For consonants, it mixes in an inharmonic [FM](https://en.wikipedia.org/wiki/Frequency_modulation_synthesis) noise operator.

**Origin**
Hard oscillator sync came from 1970s analog synthesizers. Masami Ishibashi at Casio Computer Co. invented resonant Phase Distortion synthesis in 1984 for the Casio CZ-101 synthesizer, using a window function to shape synced resonant carriers.

**References**
- Ishibashi, M. (1987). *Electronic Musical Instrument (Phase Distortion Synthesis)*. US Patent 4,658,691 (filed 1984, Casio Computer Co.).
- Roads, C. (1996). *The Computer Music Tutorial*. MIT Press (Chapter 6: "Waveshaping and Phase Distortion").

---

### 4.5 Resonant Filterbank (Talkbox)

**What it does**
A resonant filterbank sends a bright, harmonic-rich excitation wave (such as a [sawtooth wave](https://en.wikipedia.org/wiki/Sawtooth_wave) plus noise) through a parallel bank of [bandpass filters](https://en.wikipedia.org/wiki/Band-pass_filter) tuned to the vocal formants. Running the filterbank for several pitch periods lets the filters reach steady-state resonance, just like a physical talkbox or analog [vocoder](https://en.wikipedia.org/wiki/Vocoder).

**How OLIVAW uses it**
In `filterbank-saw.js`, OLIVAW builds a one-cycle bandlimited sawtooth plus consonant noise. It designs four constant-0 dB-peak-gain RBJ [biquad](https://en.wikipedia.org/wiki/Digital_biquad_filter) bandpass filters for F1–F4, plus a fifth fricative bandpass filter when noise is high. OLIVAW runs five warmup cycles, captures the final steady-state cycle, and rotates it to a rising zero-crossing.

**Origin**
Homer Dudley pioneered parallel vocal filterbanks in 1939 at Bell Telephone Laboratories with the Voder and Channel Vocoder. Walter Lawrence built the Parametric Artificial Talker (PAT) in 1953. Robert Bristow-Johnson published the standard digital biquad EQ formulas used here in his *Audio EQ Cookbook*.

**References**
- Dudley, H. (1939). "Remaking Speech." *Journal of the Acoustical Society of America*, 11(2), 169–177.
- Lawrence, W. (1953). "The synthesis of speech from signals which have a low information rate." In *Communication Theory* (W. Jackson, ed.), Butterworths, 460–469.
- Bristow-Johnson, R. (2005). *Cookbook formulae for audio EQ biquad filter coefficients*. Music-DSP / W3C Web Audio reference.

---

### 4.6 Waldorf Microwave (8-bit PPG)

**What it does**
Classic [PPG Wave](https://en.wikipedia.org/wiki/PPG_Wave) and Waldorf Microwave wavetables save memory by storing only the first 64 samples (64 bytes) of an 8-bit waveform. During playback, the hardware mirrors the second half by reversing and inverting the 64 bytes (`wave[127 - n] = -wave[n]`), making a 128-sample odd-symmetric cycle with crisp 8-bit [quantization](https://en.wikipedia.org/wiki/Quantization_(signal_processing)) grit.

**How OLIVAW uses it**
In `waldorf-ppg.js`, OLIVAW sums up to 63 formant-weighted harmonics over 64 samples with an exact half-sample phase offset ($\pi h / 128$) so the 128-sample mirror splice has zero harmonic leakage. It quantizes the half-wave to 6–8 bits, mirrors it to 128 samples, and resamples it to the Digitakt II frame length with a vintage staircase DAC blend.

**Origin**
Wolfgang Palm invented digital wavetable synthesis at PPG (*Palm Products GmbH*) in Hamburg, Germany, releasing the PPG Wave 2 in 1981 and Wave 2.2/2.3 in 1982–1984. Waldorf Electronics released the Microwave I in 1989 using Palm's custom wavetable ASIC and the same 64-byte mirrored format.

**References**
- Palm, W. (1982). *PPG Wave 2.2 User Manual*. Palm Products GmbH, Hamburg.
- Waldorf Electronics (1989). *Waldorf Microwave User Manual*. Waldorf Electronics GmbH.
- Roads, C. (1996). *The Computer Music Tutorial*. MIT Press (Chapter 4: "Multiple-Wavetable Synthesis").

---

### 4.7 Kelly-Lochbaum Tube (Physical)

**What it does**
The Kelly-Lochbaum model simulates the human vocal tract as a chain of short cylindrical acoustic tubes connected from the [glottis](https://en.wikipedia.org/wiki/Glottis) to the lips. At each tube junction, sound waves partially transmit forward and partially reflect backward according to a reflection coefficient $k_m$. A glottal pulse excites the tube, and lip radiation adds a +6 dB/octave [high-pass](https://en.wikipedia.org/wiki/High-pass_filter) boost at the output.

**How OLIVAW uses it**
In `kelly-lochbaum.js`, OLIVAW computes the [autocorrelation](https://en.wikipedia.org/wiki/Autocorrelation) of the target formant spectrum up to 6 kHz and solves the [Levinson–Durbin recursion](https://en.wikipedia.org/wiki/Levinson_recursion) for 10 reflection coefficients ($|k_m| \le 0.91$). It drives a 10-section all-pole synthesis lattice at 12 kHz for five warmup cycles with a Rosenberg glottal pulse plus noise, applies a first-difference lip-radiation filter, upsamples to 48 kHz, and aligns to a rising zero-crossing.

**Origin**
John L. Kelly Jr. and Carol C. Lochbaum invented the vocal-tract lattice at Bell Telephone Laboratories in 1962 (famous for synthesizing "Daisy Bell" on an IBM 704). Aaron E. Rosenberg published the standard glottal pulse model at Bell Labs in 1971, and John D. Markel and Augustine H. Gray Jr. formalized the exact link between the lattice and [LPC](https://en.wikipedia.org/wiki/Linear_predictive_coding) reflection coefficients in 1976.

**References**
- Kelly, J. L., & Lochbaum, C. C. (1962). "Speech synthesis." *Proceedings of the 4th International Congress on Acoustics*, G42, 1–4.
- Rosenberg, A. E. (1971). "Effect of glottal pulse shape on the quality of natural vowels." *Journal of the Acoustical Society of America*, 49(2B), 583–590.
- Markel, J. D., & Gray, A. H. (1976). *Linear Prediction of Speech*. Springer-Verlag, Berlin.

---

## 5. Neural Speech Synthesis

### 5.1 Kokoro-82M (StyleTTS 2 + iSTFTNet)

**What it does**
Kokoro-82M is a compact, 82-million-parameter [neural network](https://en.wikipedia.org/wiki/Neural_network_(machine_learning)) text-to-speech model. It pairs a StyleTTS 2 acoustic model with an iSTFTNet neural [vocoder](https://en.wikipedia.org/wiki/Vocoder). Instead of generating audio one sample at a time, the model predicts duration, pitch, energy, and short-time spectral frames in parallel, then converts those frames into a 24 kHz waveform with an inverse [STFT](https://en.wikipedia.org/wiki/Short-time_Fourier_transform).

**How OLIVAW uses it**
OLIVAW runs Kokoro-82M in [ONNX](https://en.wikipedia.org/wiki/Open_Neural_Network_Exchange) format either in the browser via [WebAssembly](https://en.wikipedia.org/wiki/WebAssembly) / [WebGPU](https://en.wikipedia.org/wiki/WebGPU) (`static/js/neural/kokoro-runtime.js`) or on the local Python server (`server.py` and `local_neural.py`). Running neural generation on the local Python server uses native ONNX Runtime and is much faster than client-side browser WASM. OLIVAW converts input text into IPA phonemes using six dialect and R-articulation modes, synthesizes 24 kHz mono PCM audio conditioned on a 256-dimensional voice vector, and sends that audio to [wavetable-extractors.md](wavetable-extractors.md) to build Digitakt II slices.

**Origin**
Yinghao Aaron Li, Cong Han, Vinay Raghavan, Gavin Mischler, and Nima Mesgarani introduced StyleTTS 2 at Columbia University in 2023 (NeurIPS). Takuhiro Kaneko, Kou Tanaka, Hirokazu Kameoka, and Shogo Seki at NTT introduced the iSTFTNet vocoder in 2022 (ICASSP). Hexgrad released Kokoro-82M as an open-weight model in 2024–2025.

**References**
- Kaneko, T., Tanaka, K., Kameoka, H., & Seki, S. (2022). "iSTFTNet: Fast and Lightweight Mel-Spectrogram Vocoder Incorporating Inverse Short-Time Fourier Transform." *Proceedings of IEEE ICASSP 2022*, 6207–6211.
- Li, Y. A., Han, C., Raghavan, V., Mischler, G., & Mesgarani, N. (2023). "StyleTTS 2: Towards Human-Level Text-to-Speech through Style Diffusion and Adversarial Training with Large Speech Language Models." *Advances in Neural Information Processing Systems (NeurIPS 2023)*.

---

### 5.2 256-D Voice Lab (Semantic Interpolation & SVD Mutation)

**What it does**
Kokoro-82M controls speaker identity and delivery through a 256-dimensional style vector: dimensions `0..127` encode acoustic timbre and dimensions `128..255` encode prosody and rhythm. Because similar voices cluster smoothly in this vector space, linear combinations blend speakers and orthogonal axes shift traits such as gender, accent, brightness, energy, and rhoticity. Extrapolating beyond the human voice hull or injecting energy along low-variance [SVD](https://en.wikipedia.org/wiki/Singular_value_decomposition) directions pushes the neural vocoder into metallic, robotic, and alien timbres.

**How OLIVAW uses it**
In `static/js/neural/embedding.js` and `static/js/voice-axes/semantic-5d.js`, OLIVAW loads 54 precomputed voice vectors, five orthogonal semantic axes, and ten tail singular vectors (`Vt[18..27]`) built offline by `tools/build_voice_vectors.py`. Users blend voices and extrapolate along the 5D axes, inject nullspace **Alien Mutate** and **Metallic Ring** vectors into the timbre half, and scale the prosody half (`0.0×` for **Robot Monotone**, `< 0` for **Time-Warp**, or overdrive timbre for **Slur/Mumble**).

**Origin**
Continuous speaker-embedding interpolation grew out of neural speaker-verification and multi-speaker TTS systems such as d-vectors (Variani et al., 2014), Global Style Tokens (Wang et al., 2018), and StyleTTS (Li et al., 2022). OLIVAW applies classical orthogonal projection and [principal component / SVD](https://en.wikipedia.org/wiki/Singular_value_decomposition) analysis to Kokoro-82M's 256-D style space for real-time sound design.

**References**
- Variani, E., Lei, X., McDermott, E., Lopez Moreno, I., & Gonzalez-Dominguez, J. (2014). "Deep neural networks for small footprint text-dependent speaker verification." *Proceedings of IEEE ICASSP 2014*, 4052–4056.
- Wang, Y., Stanton, D., Zhang, Y., Skerry-Ryan, R., Battenberg, E., Shor, J., Xiao, Y., Ren, F., Jia, Y., & Saurous, R. A. (2018). "Style Tokens: Unsupervised Style Modeling, Control and Transfer in End-to-End Speech Synthesis." *Proceedings of ICML 2018*, 5180–5189.
