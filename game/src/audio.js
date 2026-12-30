// Frosthaven Curling — all sound is synthesized live with the Web Audio API,
// so the game ships no audio files. Two layers run continuously (the granite
// rumble of a sliding stone and the hiss of brooms on pebbled ice) while
// short one-shot voices cover releases, stone-on-stone clacks, score chimes
// and a soft crowd swell. A slow four-chord pad loops underneath as BGM.
//
// Public surface used by the rest of the game:
//   unlock()                       create/resume the context (needs a gesture)
//   setBgmEnabled(bool)            ambient pad on/off
//   setMuted(bool)                 master mute for every voice
//   updateSlide(ratio, sweeping, phase)   drive the two continuous layers
//   playRelease() / playClack(speed) / playScoreChime(points)

// Winter-arena pad progression, one chord every ~4.1s: Cadd9, Am7, Fmaj7, G6.
const PAD_CHORDS = [
  [130.81, 196.0, 293.66],
  [110.0, 164.81, 261.63],
  [174.61, 220.0, 329.63],
  [196.0, 246.94, 329.63],
];
const PAD_PERIOD_MS = 4100;

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.initialized = false;
    this.muted = false;
    this.bgmEnabled = true;
    this.bgmTimer = null;
    this.bgmStep = 0;
    this.noiseBuffer = null;
    // Continuous layers, built once in unlock().
    this.rumbleFilter = null;
    this.rumbleGain = null;
    this.sweepFilter = null;
    this.sweepGain = null;
  }

  // Browsers refuse to start audio before a user gesture, so the game calls
  // this from its first pointer/key handlers and again on every delivery;
  // repeat calls just nudge a suspended context back to running.
  unlock() {
    if (this.initialized) {
      if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return;

    this.ctx = new Ctor();
    this.noiseBuffer = this.#makeNoiseBuffer(2);

    // Granite on pebbled ice: deep, narrow lowpass rumble.
    ({ filter: this.rumbleFilter, gain: this.rumbleGain } =
      this.#startNoiseLoop('lowpass', 135, 1.6));
    // Brooms scrubbing ahead of the stone: brighter bandpass hiss.
    ({ filter: this.sweepFilter, gain: this.sweepGain } =
      this.#startNoiseLoop('bandpass', 1650, 1.3));

    this.initialized = true;
    this.startAmbientBgmLoop();
  }

  #makeNoiseBuffer(seconds) {
    const { sampleRate } = this.ctx;
    const buffer = this.ctx.createBuffer(1, sampleRate * seconds, sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    return buffer;
  }

  // A looping noise source through one filter and a gain that starts silent;
  // updateSlide() is what actually opens these gains up.
  #startNoiseLoop(filterType, frequency, q) {
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = frequency;
    filter.Q.value = q;

    const gain = this.ctx.createGain();
    gain.gain.value = 0;

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    source.start();
    return { filter, gain };
  }

  // One oscillator voice with a pitch glide and an exponential decay.
  // `attackTo`/`attackTime` optionally fade the gain in before the decay,
  // which is how the pad chords breathe instead of clicking on.
  #voice({
    type, from, to, glideTime, peak, decayTime, startAt,
    attackTime = 0, floor = 0.001, tail = 0.01, through = null,
  }) {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, startAt);
    if (to !== undefined) osc.frequency.exponentialRampToValueAtTime(to, startAt + glideTime);

    const gain = this.ctx.createGain();
    if (attackTime > 0) {
      gain.gain.setValueAtTime(floor, startAt);
      gain.gain.linearRampToValueAtTime(peak, startAt + attackTime);
    } else {
      gain.gain.setValueAtTime(peak, startAt);
    }
    gain.gain.exponentialRampToValueAtTime(floor, startAt + decayTime);

    if (through) {
      osc.connect(through);
      through.connect(gain);
    } else {
      osc.connect(gain);
    }
    gain.connect(this.ctx.destination);
    osc.start(startAt);
    osc.stop(startAt + decayTime + tail);
    return osc;
  }

  #ready() {
    return this.initialized && this.ctx && !this.muted;
  }

  startAmbientBgmLoop() {
    if (this.bgmTimer || typeof setInterval !== 'function') return;

    const playNextChord = () => {
      if (!this.#ready() || !this.bgmEnabled) return;
      const now = this.ctx.currentTime;
      const chord = PAD_CHORDS[this.bgmStep % PAD_CHORDS.length];
      this.bgmStep += 1;

      for (const freq of chord) {
        const warmth = this.ctx.createBiquadFilter();
        warmth.type = 'lowpass';
        warmth.frequency.value = 520;
        this.#voice({
          type: 'sine',
          from: freq,
          peak: 0.016,
          attackTime: 1.1,
          decayTime: 3.9,
          floor: 0.0008,
          tail: 0.1,
          startAt: now,
          through: warmth,
        });
      }
    };

    playNextChord();
    this.bgmTimer = setInterval(playNextChord, PAD_PERIOD_MS);
  }

  setBgmEnabled(enabled) {
    this.bgmEnabled = Boolean(enabled);
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.muted && this.ctx) {
      // Silence the continuous layers right away; one-shots check #ready().
      const now = this.ctx.currentTime;
      this.rumbleGain?.gain.setTargetAtTime(0, now, 0.04);
      this.sweepGain?.gain.setTargetAtTime(0, now, 0.04);
    }
  }

  // Called every frame while a stone is in play. speedRatio is the stone's
  // speed as a fraction of the maximum delivery weight; sweepPhase advances
  // while sweeping so the hiss can pulse with the broom strokes.
  updateSlide(speedRatio, isSweeping, sweepPhase) {
    if (!this.initialized || !this.ctx) return;
    const now = this.ctx.currentTime;

    if (this.muted || speedRatio <= 0.01) {
      this.rumbleGain.gain.setTargetAtTime(0, now, 0.05);
      this.sweepGain.gain.setTargetAtTime(0, now, 0.05);
      return;
    }

    // Faster stone = louder, brighter rumble.
    this.rumbleGain.gain.setTargetAtTime(Math.min(0.12, speedRatio * 0.12), now, 0.04);
    this.rumbleFilter.frequency.setTargetAtTime(90 + speedRatio * 155, now, 0.04);

    if (isSweeping) {
      const stroke = 0.5 + 0.5 * Math.abs(Math.sin(sweepPhase * 15));
      this.sweepGain.gain.setTargetAtTime(0.095 * stroke, now, 0.02);
      this.sweepFilter.frequency.setTargetAtTime(1350 + 620 * stroke, now, 0.02);
    } else {
      this.sweepGain.gain.setTargetAtTime(0, now, 0.04);
    }
  }

  // Granite hitting granite: a bright transient that falls in pitch fast.
  // Harder impacts are louder and earn a third, higher partial.
  playClack(impactSpeed) {
    if (!this.#ready()) return;
    const now = this.ctx.currentTime;
    const intensity = Math.min(1, Math.max(0.18, impactSpeed / 300));
    const peak = 0.3 * intensity;

    const partials = [
      { type: 'triangle', from: 1080 + Math.random() * 140, to: 380, glideTime: 0.07 },
      { type: 'sine', from: 2280 + Math.random() * 200, to: 920, glideTime: 0.05 },
    ];
    if (impactSpeed > 160) {
      partials.push({ type: 'sine', from: 3250, to: 1850, glideTime: 0.06 });
    }
    // Each partial gets the same envelope shape; summing enveloped voices
    // is identical to summing the raw oscillators into one shared envelope.
    for (const partial of partials) {
      this.#voice({ ...partial, peak, decayTime: 0.11, startAt: now });
    }
  }

  // Soft upward blip as the stone leaves the hand.
  playRelease() {
    if (!this.#ready()) return;
    this.#voice({
      type: 'sine',
      from: 195,
      to: 355,
      glideTime: 0.095,
      peak: 0.085,
      decayTime: 0.11,
      startAt: this.ctx.currentTime,
    });
  }

  // End-of-end result: a rising arpeggio plus crowd swell when Crimson
  // scores, a short two-note fall when the end goes the other way.
  playScoreChime(points) {
    if (!this.#ready()) return;
    const now = this.ctx.currentTime;
    const notes = points > 0 ? [523.25, 659.25, 783.99, 1046.5] : [392.0, 349.23];

    notes.forEach((freq, i) => {
      this.#voice({
        type: 'triangle',
        from: freq,
        peak: 0.11,
        decayTime: 0.52,
        tail: 0.03,
        startAt: now + i * 0.095,
      });
    });

    if (points > 0 && this.noiseBuffer) this.#crowdSwell(points, now);
  }

  // Filtered noise that swells and fades like a small arena crowd reacting;
  // bigger scores get a louder swell, capped so it never drowns the chime.
  #crowdSwell(points, now) {
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 680;
    filter.Q.value = 0.7;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(Math.min(0.09, 0.035 + points * 0.02), now + 0.18);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.15);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    source.start(now);
    source.stop(now + 1.2);
  }
}
