/**
 * AudioWorkletProcessor: Digitakt II-style Single-Cycle Wavetable Synth
 * with 2 LFOs (ONE / TRIG / FREE / HOLD), AHD Amp Envelope, and SVF Filter.
 */

class DigitaktWavetableProcessor extends AudioWorkletProcessor {
  constructor() {
    super();

    this.wtData = new Float32Array(367);
    this.numFrames = 1;
    this.frameSize = 367;
    this.baseFrameSize = 367;
    this.wtRootHz = 48000 / 367;

    // Oscillator state
    this.phase = 0;
    this.activeFrame = 0;
    this.noteHz = 130.8128; // C3
    this.velocity = 1.0;

    // Synth parameters
    this.basePos = 0.0;          // 0..1
    this.trigPosOffset = 0.0;    // per-step p-lock offset (0..1)
    this.transposeSemi = 0;      // -24..+24
    this.interpolateFrames = false; // false = authentic Digitakt II stepped
    this.volume = 0.78;

    // Amp ADSR envelope + sequencer gate time
    this.attackSec = 0.008;
    this.decaySec = 0.18;
    this.sustainLevel = 0.85;
    this.releaseSec = 0.22;
    this.gateSec = 0.90;
    this.envStage = 'idle'; // idle | attack | decay | sustain | release
    this.envVal = 0.0;
    this.gateTimer = 0.0;
    this.gateHeld = false;
    this.scrubbing = false;
    this.scrubPos = 0.0;

    // Filter (Chamberlin SVF)
    this.filterType = 'lp';
    this.cutoffHz = 14000;
    this.resonance = 0.12;
    this.svfLow = 0;
    this.svfBand = 0;

    // Two Digitakt-style LFOs
    this.lfos = [
      {
        mode: 'ONE',      // ONE | TRIG | FREE | HOLD
        wave: 'RAMP',     // RAMP | EXP | TRI | SIN | SQR | RND
        dest: 'POS',      // POS | PITCH | FILTER | AMP | OFF
        rateHz: 1.0,
        depth: 1.0,       // -1..+1
        phase: 0,
        done: true,
        randVal: 0,
        heldVal: 0,
        lastOut: 0,
      },
      {
        mode: 'TRIG',
        wave: 'SIN',
        dest: 'PITCH',
        rateHz: 4.0,
        depth: 0.0,
        phase: 0,
        done: false,
        randVal: 0,
        heldVal: 0,
        lastOut: 0,
      },
    ];

    this.telemetryCounter = 0;
    this.lastFramePos = 0;

    this.port.onmessage = (e) => this.handleMessage(e.data);
  }

  handleMessage(msg) {
    if (!msg || !msg.type) return;

    switch (msg.type) {
      case 'wavetable': {
        this.wtData = msg.data;
        this.numFrames = Math.max(1, msg.numFrames | 0);
        this.frameSize = Math.max(16, msg.frameSize | 0);
        this.baseFrameSize = Math.max(16, (msg.baseFrameSize || msg.frameSize) | 0);
        this.wtRootHz = msg.rootHz || (48000 / this.baseFrameSize);
        if (this.phase >= this.frameSize) this.phase = 0;
        this.activeFrame = Math.min(this.activeFrame, this.numFrames - 1);
        break;
      }

      case 'trig': {
        this.noteHz = msg.freq || 130.8128;
        this.velocity = msg.velocity ?? 1.0;
        this.trigPosOffset = msg.startOffset ?? 0.0;
        this.gateHeld = !!msg.held;
        if (msg.gateSec !== undefined) {
          this.gateSec = Math.max(0.02, msg.gateSec);
        }

        // Start ADSR envelope
        this.envStage = 'attack';
        this.gateTimer = 0;
        this.phase = 0;
        const maxFrame = Math.max(0, this.numFrames - 1);
        const startNorm = Math.max(0, Math.min(1, this.basePos + this.trigPosOffset));
        this.activeFrame = Math.round(startNorm * maxFrame);

        // Reset/trigger LFOs according to their mode
        for (let i = 0; i < 2; i++) {
          const lfo = this.lfos[i];
          if (lfo.mode === 'ONE' || lfo.mode === 'TRIG') {
            lfo.phase = 0;
            lfo.done = false;
            lfo.randVal = Math.random() * 2 - 1;
          } else if (lfo.mode === 'HOLD') {
            lfo.heldVal = this.evalWave(lfo.wave, lfo.phase, lfo.randVal);
          }
        }
        break;
      }

      case 'release': {
        this.gateHeld = false;
        if (this.envStage !== 'idle') {
          this.envStage = 'release';
        }
        break;
      }

      case 'scrub': {
        this.scrubbing = !!msg.active;
        if (typeof msg.pos === 'number') {
          this.scrubPos = Math.max(0, Math.min(1, msg.pos));
        }
        if (this.scrubbing) {
          this.noteHz = msg.freq || this.noteHz;
          this.envStage = 'sustain';
          this.envVal = Math.max(this.envVal, 0.05);
        } else {
          this.envStage = 'release';
        }
        break;
      }

      case 'param': {
        if (msg.basePos !== undefined) this.basePos = msg.basePos;
        if (msg.transposeSemi !== undefined) this.transposeSemi = msg.transposeSemi;
        if (msg.interpolateFrames !== undefined) this.interpolateFrames = !!msg.interpolateFrames;
        if (msg.volume !== undefined) this.volume = msg.volume;
        if (msg.attackSec !== undefined) this.attackSec = Math.max(0.001, msg.attackSec);
        if (msg.decaySec !== undefined) this.decaySec = Math.max(0.005, msg.decaySec);
        if (msg.sustainLevel !== undefined) this.sustainLevel = Math.max(0, Math.min(1, msg.sustainLevel));
        if (msg.releaseSec !== undefined) this.releaseSec = Math.max(0.005, msg.releaseSec);
        if (msg.gateSec !== undefined) this.gateSec = Math.max(0.02, msg.gateSec);
        if (msg.filterType !== undefined) this.filterType = msg.filterType;
        if (msg.cutoffHz !== undefined) this.cutoffHz = msg.cutoffHz;
        if (msg.resonance !== undefined) this.resonance = msg.resonance;
        break;
      }

      case 'lfo': {
        const lfo = this.lfos[msg.index];
        if (!lfo) break;
        if (msg.mode !== undefined) {
          lfo.mode = msg.mode;
          if (lfo.mode !== 'ONE') lfo.done = false;
        }
        if (msg.wave !== undefined) lfo.wave = msg.wave;
        if (msg.dest !== undefined) lfo.dest = msg.dest;
        if (msg.rateHz !== undefined) lfo.rateHz = Math.max(0.02, msg.rateHz);
        if (msg.depth !== undefined) lfo.depth = Math.max(-1, Math.min(1, msg.depth));
        break;
      }
    }
  }

  evalWave(wave, phase, randVal) {
    const p = phase - Math.floor(phase);
    switch (wave) {
      case 'RAMP': return p;                                // 0 -> +1 (ideal for speech one-shot)
      case 'EXP':  return 1.0 - Math.exp(-4.2 * p);         // fast start, gentle finish 0 -> ~1
      case 'TRI':  return p < 0.5 ? (p * 4 - 1) : (3 - p * 4);
      case 'SIN':  return Math.sin(p * Math.PI * 2);
      case 'SQR':  return p < 0.5 ? 1.0 : -1.0;
      case 'RND':  return randVal;
      default:     return p;
    }
  }

  stepLfo(lfo, dt) {
    let raw;
    if (lfo.mode === 'HOLD') {
      raw = lfo.heldVal;
      lfo.phase = (lfo.phase + lfo.rateHz * dt) % 1.0;
    } else if (lfo.mode === 'ONE') {
      if (lfo.done) {
        raw = (lfo.wave === 'RAMP' || lfo.wave === 'EXP') ? 1.0 : 0.0;
      } else {
        raw = this.evalWave(lfo.wave, lfo.phase, lfo.randVal);
        lfo.phase += lfo.rateHz * dt;
        if (lfo.phase >= 1.0) {
          lfo.phase = 1.0;
          lfo.done = true;
          raw = (lfo.wave === 'RAMP' || lfo.wave === 'EXP') ? 1.0 : 0.0;
        }
      }
    } else {
      // TRIG or FREE
      raw = this.evalWave(lfo.wave, lfo.phase, lfo.randVal);
      const prev = lfo.phase;
      lfo.phase += lfo.rateHz * dt;
      if (lfo.phase >= 1.0) {
        lfo.phase -= Math.floor(lfo.phase);
        if (prev < 1.0) lfo.randVal = Math.random() * 2 - 1;
      }
    }
    lfo.lastOut = raw * lfo.depth;
    return lfo.lastOut;
  }

  readCycleSample(frameIdx, phase) {
    const base = frameIdx * this.frameSize;
    const i0 = Math.floor(phase);
    const i1 = i0 + 1 < this.frameSize ? i0 + 1 : 0;
    const frac = phase - i0;
    return this.wtData[base + i0] * (1 - frac) + this.wtData[base + i1] * frac;
  }

  process(inputs, outputs) {
    const out = outputs[0]?.[0];
    if (!out) return true;

    const dt = 1.0 / sampleRate;
    const maxFrame = Math.max(0, this.numFrames - 1);

    for (let i = 0; i < out.length; i++) {
      // 1. Step LFOs
      let modPos = 0;
      let modPitch = 0;
      let modFilter = 0;
      let modAmp = 0;

      for (let k = 0; k < 2; k++) {
        const lfo = this.lfos[k];
        const v = this.stepLfo(lfo, dt);
        if (lfo.dest === 'POS') modPos += v;
        else if (lfo.dest === 'PITCH') modPitch += v * 24.0; // +/- 24 semitones
        else if (lfo.dest === 'FILTER') modFilter += v;
        else if (lfo.dest === 'AMP') modAmp += v;
      }

      // 2. Step full ADSR Envelope
      if (this.scrubbing) {
        this.envVal += (0.85 - this.envVal) * 0.02;
      } else if (this.envStage !== 'idle') {
        if (this.envStage !== 'release') {
          this.gateTimer += dt;
          if (!this.gateHeld && this.gateTimer >= this.gateSec) {
            this.envStage = 'release';
          }
        }

        if (this.envStage === 'attack') {
          this.envVal += dt / this.attackSec;
          if (this.envVal >= 1.0) {
            this.envVal = 1.0;
            this.envStage = 'decay';
          }
        } else if (this.envStage === 'decay') {
          const target = this.sustainLevel;
          const coeff = Math.exp(-dt / Math.max(0.005, this.decaySec * 0.35));
          this.envVal = target + (this.envVal - target) * coeff;
          if (Math.abs(this.envVal - target) < 0.001) {
            this.envVal = target;
            this.envStage = 'sustain';
          }
        } else if (this.envStage === 'sustain') {
          this.envVal = this.sustainLevel;
        } else if (this.envStage === 'release') {
          const coeff = Math.exp(-dt / Math.max(0.005, this.releaseSec * 0.35));
          this.envVal *= coeff;
          if (this.envVal < 0.0004) {
            this.envVal = 0;
            this.envStage = 'idle';
          }
        }
      }

      if (this.envVal <= 0 && !this.scrubbing) {
        out[i] = 0;
        continue;
      }

      // 3. Wavetable position (clamped 0..1)
      let posNorm = this.scrubbing
        ? this.scrubPos
        : (this.basePos + this.trigPosOffset + modPos);
      if (posNorm < 0) posNorm = 0;
      else if (posNorm > 1) posNorm = 1;
      const framePos = posNorm * maxFrame;
      this.lastFramePos = framePos;

      // 4. Advance phase (uses baseFrameSize so multi-cycle 2x/4x slices keep exact musical pitch!)
      const pitchHz = this.noteHz * Math.pow(2, (this.transposeSemi + modPitch) / 12);
      const clampedHz = Math.max(20, Math.min(4000, pitchHz));
      const phaseInc = (this.baseFrameSize * clampedHz) / sampleRate;
      this.phase += phaseInc;

      if (this.phase >= this.frameSize) {
        this.phase -= this.frameSize * Math.floor(this.phase / this.frameSize);
        // Update stepped frame cleanly at single-cycle boundary (authentic Digitakt II behavior)
        this.activeFrame = Math.min(maxFrame, Math.max(0, Math.round(framePos)));
      } else if (this.scrubbing) {
        this.activeFrame = Math.min(maxFrame, Math.max(0, Math.round(framePos)));
      }

      // 5. Read wavetable sample
      let sample;
      if (this.interpolateFrames && maxFrame > 0) {
        const fA = Math.floor(framePos);
        const fB = Math.min(maxFrame, fA + 1);
        const frac = framePos - fA;
        sample = this.readCycleSample(fA, this.phase) * (1 - frac) +
                 this.readCycleSample(fB, this.phase) * frac;
      } else {
        sample = this.readCycleSample(this.activeFrame, this.phase);
      }

      // 6. State-Variable Filter (2x oversampled for stability at high cutoff)
      const modCut = this.cutoffHz * Math.pow(2, modFilter * 4.5);
      const fc = Math.max(55, Math.min(sampleRate * 0.42, modCut));
      const fCoeff = 2 * Math.sin((Math.PI * fc) / (sampleRate * 2));
      const qDamp = Math.max(0.12, 1.0 - this.resonance * 0.92);

      let fltOut = sample;
      for (let os = 0; os < 2; os++) {
        const hp = sample - this.svfLow - qDamp * this.svfBand;
        this.svfBand += fCoeff * hp;
        this.svfLow += fCoeff * this.svfBand;
        if (this.filterType === 'lp') fltOut = this.svfLow;
        else if (this.filterType === 'bp') fltOut = this.svfBand;
        else fltOut = hp;
      }

      // 7. Apply envelope, amp LFO, volume, and soft limiter
      const ampMod = Math.max(0, 1.0 + modAmp * 0.85);
      const y = fltOut * this.envVal * this.velocity * ampMod * this.volume;
      out[i] = Math.tanh(y * 1.15);
    }

    // Telemetry ~40 Hz
    this.telemetryCounter += out.length;
    if (this.telemetryCounter >= 1024) {
      this.telemetryCounter = 0;
      this.port.postMessage({
        type: 'telemetry',
        framePos: this.lastFramePos,
        activeFrame: this.activeFrame,
        envVal: this.envVal,
        lfo1: this.lfos[0].lastOut,
        lfo1Phase: this.lfos[0].phase,
        lfo1Done: this.lfos[0].done,
        lfo2: this.lfos[1].lastOut,
        lfo2Phase: this.lfos[1].phase,
        lfo2Done: this.lfos[1].done,
      });
    }

    return true;
  }
}

registerProcessor('digitakt-wt-processor', DigitaktWavetableProcessor);
