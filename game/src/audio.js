// Zero-dependency Web Audio API synthesizer for curling audio feedback.
// Produces granite ice rumble, rhythmic broom sweeping, crisp stone clacks, and brass bell chimes.

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.rumbleGain = null;
    this.rumbleFilter = null;
    this.sweepGain = null;
    this.sweepFilter = null;
    this.noiseBuffer = null;
    this.initialized = false;
  }

  unlock() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    // Create reusable 2-second white noise buffer
    const sampleRate = this.ctx.sampleRate;
    const len = sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, len, sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    // Continuous sliding granite rumble (modulated by active stone speed)
    const rumbleSrc = this.ctx.createBufferSource();
    rumbleSrc.buffer = this.noiseBuffer;
    rumbleSrc.loop = true;

    this.rumbleFilter = this.ctx.createBiquadFilter();
    this.rumbleFilter.type = 'lowpass';
    this.rumbleFilter.frequency.value = 140;
    this.rumbleFilter.Q.value = 1.4;

    this.rumbleGain = this.ctx.createGain();
    this.rumbleGain.gain.value = 0;

    rumbleSrc.connect(this.rumbleFilter);
    this.rumbleFilter.connect(this.rumbleGain);
    this.rumbleGain.connect(this.ctx.destination);
    rumbleSrc.start();

    // Continuous broom sweep hiss (modulated when sweeping)
    const sweepSrc = this.ctx.createBufferSource();
    sweepSrc.buffer = this.noiseBuffer;
    sweepSrc.loop = true;

    this.sweepFilter = this.ctx.createBiquadFilter();
    this.sweepFilter.type = 'bandpass';
    this.sweepFilter.frequency.value = 1450;
    this.sweepFilter.Q.value = 1.2;

    this.sweepGain = this.ctx.createGain();
    this.sweepGain.gain.value = 0;

    sweepSrc.connect(this.sweepFilter);
    this.sweepFilter.connect(this.sweepGain);
    this.sweepGain.connect(this.ctx.destination);
    sweepSrc.start();

    this.initialized = true;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.muted && this.ctx) {
      this.rumbleGain?.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
      this.sweepGain?.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    }
  }

  updateSlide(speedRatio, isSweeping, sweepPhase) {
    if (!this.initialized || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.muted || speedRatio <= 0.01) {
      this.rumbleGain.gain.setTargetAtTime(0, now, 0.05);
      this.sweepGain.gain.setTargetAtTime(0, now, 0.05);
      return;
    }

    const rVol = Math.min(0.11, speedRatio * 0.11);
    const rFreq = 95 + speedRatio * 140;
    this.rumbleGain.gain.setTargetAtTime(rVol, now, 0.04);
    this.rumbleFilter.frequency.setTargetAtTime(rFreq, now, 0.04);

    if (isSweeping) {
      const pulse = 0.55 + 0.45 * Math.abs(Math.sin(sweepPhase * 12));
      this.sweepGain.gain.setTargetAtTime(0.08 * pulse, now, 0.02);
      this.sweepFilter.frequency.setTargetAtTime(1250 + 500 * pulse, now, 0.02);
    } else {
      this.sweepGain.gain.setTargetAtTime(0, now, 0.04);
    }
  }

  playClack(impactSpeed) {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const intensity = Math.min(1, Math.max(0.15, impactSpeed / 320));

    // Crisp granite resonance using two short high-Q oscillators
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc1.type = 'triangle';
    osc2.type = 'sine';
    osc1.frequency.setValueAtTime(1020 + Math.random() * 140, now);
    osc1.frequency.exponentialRampToValueAtTime(420, now + 0.065);
    osc2.frequency.setValueAtTime(2150 + Math.random() * 200, now);
    osc2.frequency.exponentialRampToValueAtTime(860, now + 0.05);

    gain.gain.setValueAtTime(0.28 * intensity, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(this.ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.095);
    osc2.stop(now + 0.095);
  }

  playRelease() {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.09);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  playScoreChime(points) {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = points > 0 ? [523.25, 659.25, 783.99] : [392.0, 349.23];
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.11;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.11, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.48);
    });
  }
}
