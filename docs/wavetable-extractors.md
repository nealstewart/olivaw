# OLIVAW Wavetable Extractor Algorithms

## 1. Purpose

This document describes the eight algorithms in `static/js/wavetable/extractor.js`. These algorithms convert mono [PCM](https://en.wikipedia.org/wiki/Pulse-code_modulation) audio—from Neural TTS ([dsp-algorithms.md](dsp-algorithms.md#5-neural-speech-synthesis)) or uploaded WAV/MP3 files—into single-cycle [wavetables](https://en.wikipedia.org/wiki/Wavetable_synthesis) for the Elektron Digitakt II.

Each section explains how an algorithm works, how OLIVAW uses it, and where it came from.

---

## 2. What a Wavetable Is

A [wavetable](https://en.wikipedia.org/wiki/Wavetable_synthesis) is a sequence of short, single-cycle waveforms stored back-to-back in one audio file. A synthesizer loops one cycle at a time to play any musical pitch and scans through the sequence (usually with an [LFO](https://en.wikipedia.org/wiki/Low-frequency_oscillation)) so the timbre evolves over time—in OLIVAW, turning a sequence of vocal slices into speech.

Every OLIVAW wavetable has five core attributes:

- **Audio format**: 48 kHz, 16-bit mono PCM `.wav`.
- **Slice count**: `64` slices (Digitakt II Grid machine) or `120` frames (Digitakt II One-Shot `STA`/`LEN` `0–120`).
- **Frame size (root pitch)**: samples per cycle—`734` (C-2, 65.4 Hz), `367` (C-3, 130.8 Hz), or `1024` (F-1, 46.9 Hz).
- **Cycles per slice**: `1×`, `2×`, or `4×` cycles per slice (multi-cycle slices reduce buzz on unvoiced consonants).
- **Conditioning**: [DC offset](https://en.wikipedia.org/wiki/DC_bias) removed, cycle [phase](https://en.wikipedia.org/wiki/Phase_(waves)) aligned across neighbor frames for click-free scanning, and peak normalized to −0.5 [dBFS](https://en.wikipedia.org/wiki/DBFS).

For step-by-step hardware patch settings on the Digitakt II, see [digitakt-ii-guide.md](digitakt-ii-guide.md).

---

## 3. Motivation

Raw speech is a continuous waveform with gliding pitch and non-repeating consonants, whereas a wavetable synthesizer expects fixed-length single-cycle loops tuned to one root pitch (such as 734 samples at 48 kHz for C-2). Slicing raw audio directly into fixed chunks creates boundary clicks, pitch beating, and broken formants. Instead, OLIVAW analyzes each moment of the audio and rebuilds a phase-aligned single cycle that best approximates that sound at the target root pitch. Eight extractors are included so you can trade off raw timbre (TD-PSOLA), clean formant stability (WORLD, True Envelope, LPC-14), consonant separation (SMS, HNM), and maximum loudness (Schroeder Phase).

---

## 4. Shared Preparation Steps

Before an extractor runs, OLIVAW prepares the input audio in three steps:

1. OLIVAW resamples the mono audio to 48 kHz and trims silence from the start and end.
2. OLIVAW sets 64 or 120 frame centers across the audio, either evenly or by [spectral flux](https://en.wikipedia.org/wiki/Spectral_flux).
3. At each frame center, OLIVAW measures [fundamental frequency](https://en.wikipedia.org/wiki/Fundamental_frequency) ($f_0$), [voicing](https://en.wikipedia.org/wiki/Voice_(phonetics)), [RMS](https://en.wikipedia.org/wiki/Root_mean_square) level, and a 14th-order [LPC](https://en.wikipedia.org/wiki/Linear_predictive_coding) model.

After an extractor builds a single cycle, OLIVAW aligns the cycle phase, removes DC offset, and normalizes the full wavetable to −0.5 dBFS.

---

## 5. Extractor Algorithms

### 5.1 WORLD (CheapTrick + Aperiodicity)

**What it does**
WORLD is a speech [vocoder](https://en.wikipedia.org/wiki/Vocoder) that splits speech into three parts: pitch ($f_0$), a smooth [spectral envelope](https://en.wikipedia.org/wiki/Spectral_envelope), and band aperiodicity. CheapTrick estimates the spectral envelope by removing pitch ripple from the power spectrum. Band aperiodicity measures how much noise exists in each frequency band.

**How OLIVAW uses it**
OLIVAW calculates a CheapTrick envelope, [minimum phase](https://en.wikipedia.org/wiki/Minimum_phase), and six-band aperiodicity at each frame. It smooths the envelope across neighbor frames and samples the envelope at each target [harmonic](https://en.wikipedia.org/wiki/Harmonic). For each harmonic, OLIVAW adds random phase in proportion to the band aperiodicity, then sums the cosine harmonics into one cycle.

**Origin**
Masanori Morise developed CheapTrick in 2015 at the University of Yamanashi in Japan. Morise, Fumiya Yokomori, and Kenji Ozawa published the full WORLD system in 2016 as a real-time vocoder for speech synthesis. Morise also published the D4C band-aperiodicity estimator in 2016.

**References**
- Morise, M. (2015). "CheapTrick, a spectral envelope estimator for high-quality speech synthesis." *Speech Communication*, 67, 1–7.
- Morise, M., Yokomori, F., & Ozawa, K. (2016). "WORLD: A Vocoder-Based High-Quality Speech Synthesis System for Real-Time Applications." *IEICE Transactions on Information and Systems*, E99-D(7), 1877–1884.
- Morise, M. (2016). "D4C, a band-aperiodicity estimator for high-quality speech synthesis." *Speech Communication*, 84, 57–65.

---

### 5.2 TD-PSOLA (True Timbre)

**What it does**
[TD-PSOLA](https://en.wikipedia.org/wiki/PSOLA) stands for Time-Domain Pitch-Synchronous Overlap-Add. It changes the pitch of speech directly in the time domain. The algorithm cuts short windowed segments centered on each pitch period and overlaps them at the new pitch period. Because it works directly on the waveform, it keeps the original vocal timbre.

**How OLIVAW uses it**
At each frame center, OLIVAW extracts a pitch-synchronous [Hann-windowed](https://en.wikipedia.org/wiki/Hann_function) grain from the padded 48 kHz audio. It warps the grain length by the [formant](https://en.wikipedia.org/wiki/Formant) shift ratio and overlap-adds the grain into the target cycle length. For multi-cycle slices, OLIVAW offsets each cycle center slightly to avoid robotic buzz on consonants.

**Origin**
Eric Moulines, Francis Charpentier, and Christian Hamon developed PSOLA and TD-PSOLA in the late 1980s at CNET in Lannion, France. They introduced it for diphone text-to-speech systems that needed fast, natural pitch and duration changes.

**References**
- Hamon, C., Moulines, E., & Charpentier, F. (1989). "A diphone synthesis system based on time-domain prosodic modifications of speech." *Proceedings of IEEE ICASSP 1989*, 238–241.
- Moulines, E., & Charpentier, F. (1990). "Pitch-synchronous waveform processing techniques for text-to-speech synthesis using diphones." *Speech Communication*, 9(5–6), 453–467.

---

### 5.3 Sinusoidal Peaks (Serum)

**What it does**
Sinusoidal modeling ([additive synthesis](https://en.wikipedia.org/wiki/Additive_synthesis)) represents a sound as a sum of sine waves with measured frequencies, amplitudes, and phases. The algorithm runs an [FFT](https://en.wikipedia.org/wiki/Fast_Fourier_transform) on a windowed frame, finds the strongest local spectral peaks, and rebuilds the frame from those peaks. Modern wavetable synthesizers, such as Xfer Records Serum, use this method to map audio partials onto single-cycle harmonics.

**How OLIVAW uses it**
OLIVAW runs a 2048-point FFT on each frame and finds local magnitude peaks. It shifts each peak frequency by the formant shift ratio and snaps it to the nearest harmonic bin. It then sums the cosine harmonics into one cycle, using random phase on unvoiced high frequencies above 2 kHz.

**Origin**
Robert J. McAulay and Thomas F. Quatieri developed the Sinusoidal Model (often called the MQ model) in 1986 at MIT Lincoln Laboratory. They designed it for speech coding and synthesis by tracking spectral peaks across short-time Fourier frames.

**References**
- McAulay, R. J., & Quatieri, T. F. (1986). "Speech analysis/synthesis based on a sinusoidal representation." *IEEE Transactions on Acoustics, Speech, and Signal Processing*, 34(4), 744–754.

---

### 5.4 SMS (Sinusoids + Residual)

**What it does**
SMS stands for Spectral Modeling Synthesis. It splits a sound into two parts: a deterministic sinusoidal part and a [stochastic](https://en.wikipedia.org/wiki/Stochastic_process) residual part. The deterministic part holds the pitched tonal partials. The residual part holds the noisy breath and consonant energy that remains after the algorithm subtracts the sinusoids.

**How OLIVAW uses it**
OLIVAW extracts spectral peaks and a smoothed residual magnitude spectrum from each 2048-point FFT frame. It snaps the tonal peaks to harmonic bins and adds them with their measured phases. It also adds the residual spectrum at each harmonic with random phase, scaled by the consonant boost control.

**Origin**
Xavier Serra and Julius O. Smith III developed SMS in 1989 and 1990 at CCRMA, Stanford University. SMS extended the McAulay–Quatieri sinusoidal model so synthesizers could model breathy voices and noisy instruments accurately.

**References**
- Serra, X. (1989). *A System for Sound Analysis/Transformation/Synthesis Based on a Deterministic Plus Stochastic Decomposition*. PhD Dissertation, Stanford University.
- Serra, X., & Smith, J. O. (1990). "Spectral Modeling Synthesis: A Sound Analysis/Synthesis System Based on a Deterministic Plus Stochastic Decomposition." *Computer Music Journal*, 14(4), 12–24.

---

### 5.5 HNM (Harmonic + Noise)

**What it does**
HNM stands for Harmonic plus Noise Model. It splits the frequency spectrum into two bands at a maximum voiced frequency ($F_m$). Below $F_m$, the model represents speech as clean pitch-locked harmonics. Above $F_m$, the model represents speech as random-phase noise.

**How OLIVAW uses it**
OLIVAW estimates $F_m$ from the frame voicing and shifts it by the formant shift ratio. For harmonics at or below $F_m$, OLIVAW adds zero-phase sine partials from the snapped spectral peaks. For harmonics above $F_m$, OLIVAW reads the FFT magnitude spectrum and adds cosine partials with random phase.

**Origin**
Yannis Stylianou, Jean Laroche, and Eric Moulines developed HNM in the mid-1990s at Télécom Paris and AT&T Labs. Stylianou published the full framework in his 1996 doctoral thesis and in a 2001 IEEE paper on concatenative speech synthesis.

**References**
- Stylianou, Y. (1996). *Harmonic plus Noise Models for Speech, Combined with Statistical Methods, for Speech and Speaker Modification*. PhD Thesis, Télécom Paris.
- Stylianou, Y. (2001). "Applying the Harmonic Plus Noise Model in Concatenative Speech Synthesis." *IEEE Transactions on Speech and Audio Processing*, 9(1), 21–29.

---

### 5.6 Schroeder Phase (Punch)

**What it does**
Schroeder phase is a formula that chooses phase angles for a multi-harmonic waveform to minimize its [crest factor](https://en.wikipedia.org/wiki/Crest_factor) (the ratio of peak level to RMS level). When all harmonics start at phase zero, their peaks align and create one sharp spike with low average loudness. Schroeder phase spreads the harmonic energy evenly across the cycle so the waveform sounds loud and punchy.

**How OLIVAW uses it**
OLIVAW reuses the smoothed WORLD CheapTrick spectral envelope for harmonic amplitudes. Instead of minimum phase, it sets each harmonic phase to $\phi_h = \pi h (h - 1) / H_{\max}$, where $H_{\max}$ is the harmonic count. For highly aperiodic frequencies above 2.2 kHz, OLIVAW uses random phase to keep consonants natural.

**Origin**
Manfred R. Schroeder published the phase formula in 1970 while working at Bell Telephone Laboratories and the University of Göttingen. He solved the problem of making multi-tone test signals and radar sequences with the lowest possible peak amplitude.

**References**
- Schroeder, M. R. (1970). "Synthesis of low-peak-factor signals and binary sequences with low autocorrelation." *IEEE Transactions on Information Theory*, 16(1), 85–89.

---

### 5.7 True Envelope (Peak Track)

**What it does**
Standard [cepstral](https://en.wikipedia.org/wiki/Cepstrum) smoothing averages across harmonic peaks and the deep valleys between them, which underestimates formant heights. True Envelope fixes this bias with an iterative cepstral loop. On each pass, the algorithm takes the maximum of the log spectrum and the current cepstral curve, then smooths again until the curve hugs the tops of the harmonic peaks.

**How OLIVAW uses it**
OLIVAW computes the True Envelope and minimum phase from a 2048-point FFT at each frame. It smooths the envelope over neighbor frames and evaluates it at each target harmonic. It adds random phase on unvoiced frequencies above 2 kHz and light phase jitter on breathy voiced frequencies above 3.4 kHz.

**Origin**
Satoshi Imai and Yoshiharu Abe introduced the improved cepstral envelope method in 1979 at the Tokyo Institute of Technology. Axel Röbel and Xavier Rodet at IRCAM in Paris developed fast, practical True Envelope algorithms for pitch shifting and voice transformation in 2005.

**References**
- Imai, S., & Abe, Y. (1979). "Spectral envelope extraction by improved cepstral method." *Electronics and Communications in Japan*, 62-A(4), 10–17.
- Röbel, A., & Rodet, X. (2005). "Efficient Spectral Envelope Estimation and Its Application to Pitch Shifting and Envelope Preservation." *Proceedings of DAFx-05*, 30–35.

---

### 5.8 LPC-14 Formant

**What it does**
[LPC](https://en.wikipedia.org/wiki/Linear_predictive_coding) stands for Linear Predictive Coding. It models the human vocal tract as an all-pole digital filter of order $p$. Each filter pole pair corresponds to a vocal-tract resonance (formant). The algorithm finds the filter coefficients by solving the [autocorrelation](https://en.wikipedia.org/wiki/Autocorrelation) equations with the [Levinson–Durbin recursion](https://en.wikipedia.org/wiki/Levinson_recursion).

**How OLIVAW uses it**
OLIVAW downsamples each frame to 12 kHz and computes a 14th-order LPC model ($p = 14$). At each target harmonic up to 5.8 kHz, it evaluates the all-pole filter magnitude and phase, smooths across neighbor frames, and applies a gentle high-frequency roll-off. It then sums the cosine harmonics into one cycle, using random phase on unvoiced energy above 1.8 kHz.

**Origin**
Fumitada Itakura and Shuzo Saito (NTT, Japan, 1968) and Bishnu S. Atal and Manfred R. Schroeder (Bell Telephone Laboratories, 1967–1971) independently developed LPC for speech analysis and synthesis. LPC relies on the fast autocorrelation solver that Norman Levinson (1947) and James Durbin (1960) created.

**References**
- Levinson, N. (1947). "The Wiener RMS (Root Mean Square) Error Criterion in Filter Design and Prediction." *Journal of Mathematics and Physics*, 25(1–4), 261–278.
- Itakura, F., & Saito, S. (1968). "Analysis synthesis telephony based on the maximum likelihood method." *Proceedings of the 6th International Congress on Acoustics*, C-17–C-20.
- Atal, B. S., & Hanauer, S. L. (1971). "Speech Analysis and Synthesis by Linear Prediction of the Speech Wave." *Journal of the Acoustical Society of America*, 50(2B), 637–655.
- Makhoul, J. (1975). "Linear Prediction: A Tutorial Review." *Proceedings of the IEEE*, 63(4), 561–580.
