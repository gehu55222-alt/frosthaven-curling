// Frosthaven Curling v4.1 — fully synthesised sound, no audio files.
// Two looping noise beds carry the continuous sounds (granite rumbling over
// pebbled ice, brooms hissing), short oscillator envelopes cover the
// one-shots (release, granite clack, scoring chime with a crowd swell), and
// a slow chord pad keeps the arena feeling inhabited between throws.

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.bgmEnabled = true;
    this.bgmTimer = null;
    this.bgmStep = 0;
    this.rumbleGain = null;
    this.rumbleFilter = null;
    this.sweepGain = null;
    this.sweepFilter = null;
    this.noiseBuffer = null;
    this.initialized = false;
  }

  // Browsers only allow audio after a user gesture, so the context and the
  // looping beds are built lazily on the first interaction.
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

    // Two seconds of white noise, reused by every noise-based sound.
    const { sampleRate } = this.ctx;
    const frameCount = sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, frameCount, sampleRate);
    const samples = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < frameCount; i++) {
      samples[i] = Math.random() * 2 - 1;
    }

    // Granite bed: noise through a low rumble filter, gain driven by speed.
    const rumble = this.#loopingNoiseBed('lowpass', 135, 1.6);
    this.rumbleFilter = rumble.filter;
    this.rumbleGain = rumble.gain;

    // Broom bed: the same noise lifted into a hiss band, pulsed by sweeping.
    const brooms = this.#loopingNoiseBed('bandpass', 1650, 1.3);
    this.sweepFilter = brooms.filter;
    this.sweepGain = brooms.gain;

    this.initialized = true;
    this.startAmbientBgmLoop();
  }

  // One always-running noise loop, silent until its gain is raised.
  #loopingNoiseBed(filterType, frequency, resonance) {
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = frequency;
    filter.Q.value = resonance;

    const gain = this.ctx.createGain();
    gain.gain.value = 0;

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    source.start();
    return { filter, gain };
  }

  // A gentle four-chord pad (Cadd9, Am7, Fmaj7, G6), one chord per breath.
  startAmbientBgmLoop() {
    if (this.bgmTimer || typeof setInterval !== 'function') return;
    const progression = [
      [130.81, 196.0, 293.66],
      [110.0, 164.81, 261.63],
      [174.61, 220.0, 329.63],
      [196.0, 246.94, 329.63],
    ];

    const breatheChord = () => {
      if (!this.initialized || !this.ctx || this.muted || !this.bgmEnabled) return;
      const startAt = this.ctx.currentTime;
      const chord = progression[this.bgmStep % progression.length];
      this.bgmStep++;

      for (const frequency of chord) {
        const voice = this.ctx.createOscillator();
        const softener = this.ctx.createBiquadFilter();
        const envelope = this.ctx.createGain();

        voice.type = 'sine';
        voice.frequency.setValueAtTime(frequency, startAt);
        softener.type = 'lowpass';
        softener.frequency.value = 520;

        // Slow swell in, longer fade out — pads should never announce edges.
        envelope.gain.setValueAtTime(0.0008, startAt);
        envelope.gain.linearRampToValueAtTime(0.016, startAt + 1.1);
        envelope.gain.exponentialRampToValueAtTime(0.0008, startAt + 3.9);

        voice.connect(softener);
        softener.connect(envelope);
        envelope.connect(this.ctx.destination);
        voice.start(startAt);
        voice.stop(startAt + 4.0);
      }
    };

    breatheChord();
    this.bgmTimer = setInterval(breatheChord, 4100);
  }

  setBgmEnabled(enabled) {
    this.bgmEnabled = Boolean(enabled);
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.muted && this.ctx) {
      const now = this.ctx.currentTime;
      this.rumbleGain?.gain.setTargetAtTime(0, now, 0.04);
      this.sweepGain?.gain.setTargetAtTime(0, now, 0.04);
    }
  }

  // Called every frame while a stone slides: rumble tracks speed, broom
  // hiss pulses with the sweep rhythm.
  updateSlide(speedRatio, isSweeping, sweepPhase) {
    if (!this.initialized || !this.ctx) return;
    const now = this.ctx.currentTime;

    if (this.muted || speedRatio <= 0.01) {
      this.rumbleGain.gain.setTargetAtTime(0, now, 0.05);
      this.sweepGain.gain.setTargetAtTime(0, now, 0.05);
      return;
    }

    this.rumbleGain.gain.setTargetAtTime(Math.min(0.12, speedRatio * 0.12), now, 0.04);
    this.rumbleFilter.frequency.setTargetAtTime(90 + speedRatio * 155, now, 0.04);

    if (isSweeping) {
      const strokePulse = 0.5 + 0.5 * Math.abs(Math.sin(sweepPhase * 15));
      this.sweepGain.gain.setTargetAtTime(0.095 * strokePulse, now, 0.02);
      this.sweepFilter.frequency.setTargetAtTime(1350 + 620 * strokePulse, now, 0.02);
    } else {
      this.sweepGain.gain.setTargetAtTime(0, now, 0.04);
    }
  }

  // Granite meeting granite: stacked partials that fall away fast, with an
  // extra bright partial joining only on genuinely hard hits.
  playClack(impactSpeed) {
    if (!this.#readyToPlay()) return;
    const now = this.ctx.currentTime;
    const intensity = Math.min(1, Math.max(0.18, impactSpeed / 300));
    const master = this.ctx.createGain();
    master.gain.setValueAtTime(0.3 * intensity, now);
    master.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    master.connect(this.ctx.destination);

    const partials = [
      { type: 'triangle', from: 1080 + Math.random() * 140, to: 380, over: 0.07 },
      { type: 'sine', from: 2280 + Math.random() * 200, to: 920, over: 0.05 },
    ];
    if (impactSpeed > 160) {
      partials.push({ type: 'sine', from: 3250, to: 1850, over: 0.06 });
    }

    for (const partial of partials) {
      const voice = this.ctx.createOscillator();
      voice.type = partial.type;
      voice.frequency.setValueAtTime(partial.from, now);
      voice.frequency.exponentialRampToValueAtTime(partial.to, now + partial.over);
      voice.connect(master);
      voice.start(now);
      voice.stop(now + 0.12);
    }
  }

  // The soft lift as the stone leaves the hand.
  playRelease() {
    if (!this.#readyToPlay()) return;
    const now = this.ctx.currentTime;
    this.#tone({
      type: 'sine',
      from: 195,
      to: 355,
      glideOver: 0.095,
      peak: 0.085,
      startAt: now,
      decayOver: 0.11,
      stopAt: now + 0.12,
    });
  }

  // Scoring: a rising chime and crowd swell for points, a falling pair for
  // a blank end.
  playScoreChime(points) {
    if (!this.#readyToPlay()) return;
    const now = this.ctx.currentTime;
    const melody = points > 0 ? [523.25, 659.25, 783.99, 1046.5] : [392.0, 349.23];

    melody.forEach((frequency, index) => {
      const startAt = now + index * 0.095;
      this.#tone({
        type: 'triangle',
        from: frequency,
        peak: 0.11,
        startAt,
        decayOver: 0.52,
        stopAt: startAt + 0.55,
      });
    });

    if (points > 0 && this.noiseBuffer) {
      const crowd = this.ctx.createBufferSource();
      crowd.buffer = this.noiseBuffer;
      const crowdFilter = this.ctx.createBiquadFilter();
      crowdFilter.type = 'bandpass';
      crowdFilter.frequency.value = 680;
      crowdFilter.Q.value = 0.7;
      const crowdGain = this.ctx.createGain();
      crowdGain.gain.setValueAtTime(0.001, now);
      crowdGain.gain.linearRampToValueAtTime(Math.min(0.09, 0.035 + points * 0.02), now + 0.18);
      crowdGain.gain.exponentialRampToValueAtTime(0.001, now + 1.15);
      crowd.connect(crowdFilter);
      crowdFilter.connect(crowdGain);
      crowdGain.connect(this.ctx.destination);
      crowd.start(now);
      crowd.stop(now + 1.2);
    }
  }

  #readyToPlay() {
    return this.initialized && this.ctx && !this.muted;
  }

  // One enveloped oscillator note; `to`/`glideOver` add a pitch glide.
  #tone({ type, from, to, glideOver, peak, startAt, decayOver, stopAt }) {
    const voice = this.ctx.createOscillator();
    const envelope = this.ctx.createGain();
    voice.type = type;
    voice.frequency.setValueAtTime(from, startAt);
    if (to !== undefined) {
      voice.frequency.exponentialRampToValueAtTime(to, startAt + glideOver);
    }
    envelope.gain.setValueAtTime(peak, startAt);
    envelope.gain.exponentialRampToValueAtTime(0.001, startAt + decayOver);
    voice.connect(envelope);
    envelope.connect(this.ctx.destination);
    voice.start(startAt);
    voice.stop(stopAt);
  }
}
