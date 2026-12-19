/**
 * Procedural ambience. No audio files and no licensing: wind, lake water,
 * rain, night insects, a soft town pad, and a radio band with static and a
 * chord bed. All gains ramp so weather, location, time and radio can change
 * without clicks. Must be started from a user gesture (Enter Oddhaven).
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private ambient: GainNode | null = null;
  private radioBus: GainNode | null = null;
  private waterGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windLevel = 0;
  private forestLevel = 0;
  private rainGain: GainNode | null = null;
  private nightGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private radioMusicGain: GainNode | null = null;
  private radioStaticGain: GainNode | null = null;
  private musicOscillators: OscillatorNode[] = [];
  private radioOscillators: OscillatorNode[] = [];
  private chordIndex = 0;
  private radioChordIndex = 0;
  private chordTimer: number | null = null;
  private quietTimer: number | null = null;
  private radioTimer: number | null = null;
  private muted = false;
  private started = false;

  start(): void {
    if (this.started) return;
    const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Context) return;
    const ctx = new Context();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.7;
    this.master.connect(ctx.destination);
    this.ambient = ctx.createGain();
    this.ambient.gain.value = 1;
    this.ambient.connect(this.master);
    this.radioBus = ctx.createGain();
    this.radioBus.gain.value = 0;
    this.radioBus.connect(this.master);

    this.buildWind(ctx);
    this.buildWater(ctx);
    this.buildRain(ctx);
    this.buildNight(ctx);
    this.buildMusic(ctx);
    this.buildRadio(ctx);
    this.started = true;
    if (ctx.state === "suspended") void ctx.resume();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (!this.ctx || !this.master) return;
    this.master.gain.setTargetAtTime(muted ? 0 : 0.7, this.ctx.currentTime, 0.08);
  }

  toggle(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  setHour(hour: number): void {
    if (!this.ctx || !this.nightGain) return;
    const night = hour >= 20 || hour < 6;
    this.nightGain.gain.setTargetAtTime(night ? 0.0024 : 0, this.ctx.currentTime, 1.5);
  }

  setLocation(label: string): void {
    if (!this.ctx || !this.waterGain) return;
    const nearWater = /pier|lake|lighthouse|waterfall/i.test(label);
    const nearForest = /forest|trail|cemetery|mine|observatory/i.test(label);
    const target = nearWater ? 0.055 : nearForest ? 0.02 : 0.008;
    this.waterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 1.2);
  }

  private updateWind(): void {
    if (!this.ctx || !this.windGain) return;
    this.windGain.gain.setTargetAtTime(
      0.03 + this.forestLevel * 0.025 + this.windLevel * 0.03,
      this.ctx.currentTime,
      1.2,
    );
  }

  /** Water and tree proximity from the map data, 0..1. */
  setEnvironment(water: number, forest: number): void {
    if (!this.ctx || !this.waterGain) return;
    this.forestLevel = Math.max(0, Math.min(1, forest));
    this.waterGain.gain.setTargetAtTime(0.006 + Math.max(0, Math.min(1, water)) * 0.06, this.ctx.currentTime, 0.8);
    this.updateWind();
  }

  setWeather(rain: boolean, wind: number): void {
    this.setRain(rain);
    this.windLevel = Math.max(0, Math.min(1, wind));
    this.updateWind();
  }

  setRain(raining: boolean): void {
    if (!this.ctx || !this.rainGain) return;
    this.rainGain.gain.setTargetAtTime(raining ? 0.05 : 0, this.ctx.currentTime, 1.5);
  }

  /** A distant analog telephone: two rings, low and filtered, no UI. */
  ringPhone(pan = 0): void {
    if (!this.ctx || !this.master || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    // The pad holds its breath so the ring can carry.
    if (this.musicGain) {
      this.musicGain.gain.setTargetAtTime(0, now, 0.2);
      window.setTimeout(() => {
        if (!this.ctx || !this.musicGain) return;
        this.musicGain.gain.setTargetAtTime(0.012, this.ctx.currentTime, 1.5);
      }, 3200);
    }
    const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (panner) panner.pan.value = Math.max(-0.7, Math.min(0.7, pan));
    for (let ring = 0; ring < 2; ring++) {
      const start = now + ring * 1.15;
      const envelope = ctx.createGain();
      envelope.gain.setValueAtTime(0, start);
      envelope.gain.linearRampToValueAtTime(0.055, start + 0.02);
      envelope.gain.setValueAtTime(0.055, start + 0.55);
      envelope.gain.linearRampToValueAtTime(0, start + 0.64);

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 1450;
      filter.Q.value = 0.6;

      const bellA = ctx.createOscillator();
      bellA.type = "sine";
      bellA.frequency.value = 440;
      const bellB = ctx.createOscillator();
      bellB.type = "sine";
      bellB.frequency.value = 480;

      const tremolo = ctx.createOscillator();
      tremolo.frequency.value = 17;
      const tremoloDepth = ctx.createGain();
      tremoloDepth.gain.value = 0.018;
      tremolo.connect(tremoloDepth);
      tremoloDepth.connect(envelope.gain);

      bellA.connect(filter);
      bellB.connect(filter);
      filter.connect(envelope);
      if (panner) {
        envelope.connect(panner);
        panner.connect(this.master);
      } else {
        envelope.connect(this.master);
      }

      bellA.start(start);
      bellB.start(start);
      tremolo.start(start);
      bellA.stop(start + 0.7);
      bellB.stop(start + 0.7);
      tremolo.stop(start + 0.7);
    }
  }

  setRadio(on: boolean): void {
    if (!this.ctx || !this.radioBus || !this.ambient) return;
    this.radioBus.gain.setTargetAtTime(on ? 0.22 : 0, this.ctx.currentTime, 0.4);
    this.ambient.gain.setTargetAtTime(on ? 0.7 : 1, this.ctx.currentTime, 0.5);
  }

  // ------------------------------------------------------------ builders

  private noise(ctx: AudioContext): AudioBufferSourceNode {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let index = 0; index < data.length; index++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[index] = last * 3.2;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.start();
    return source;
  }

  private buildWind(ctx: AudioContext): void {
    const source = this.noise(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 420;
    filter.Q.value = 0.6;
    const gain = ctx.createGain();
    gain.gain.value = 0.045;
    this.windGain = gain;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.ambient!);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const depth = ctx.createGain();
    depth.gain.value = 0.02;
    lfo.connect(depth);
    depth.connect(gain.gain);
    lfo.start();
  }

  private buildWater(ctx: AudioContext): void {
    const source = this.noise(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 680;
    filter.Q.value = 0.4;
    const gain = ctx.createGain();
    gain.gain.value = 0.008;
    this.waterGain = gain;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.ambient!);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.13;
    const depth = ctx.createGain();
    depth.gain.value = 0.018;
    lfo.connect(depth);
    depth.connect(gain.gain);
    lfo.start();
  }

  private buildRain(ctx: AudioContext): void {
    const source = this.noise(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.value = 1600;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    this.rainGain = gain;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.ambient!);
  }

  private buildNight(ctx: AudioContext): void {
    const oscillator = ctx.createOscillator();
    oscillator.type = "sine";
    oscillator.frequency.value = 4300;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    this.nightGain = gain;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 7;
    const depth = ctx.createGain();
    depth.gain.value = 0.0016;
    lfo.connect(depth);
    depth.connect(gain.gain);
    oscillator.connect(gain);
    gain.connect(this.ambient!);
    oscillator.start();
    lfo.start();
  }

  private buildMusic(ctx: AudioContext): void {
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 950;
    const gain = ctx.createGain();
    gain.gain.value = 0.012;
    this.musicGain = gain;
    filter.connect(gain);
    gain.connect(this.ambient!);

    const chord = [196, 246.94, 293.66];
    for (const frequency of chord) {
      const oscillator = ctx.createOscillator();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      oscillator.detune.value = (Math.random() - 0.5) * 6;
      oscillator.connect(filter);
      oscillator.start();
      this.musicOscillators.push(oscillator);
    }

    const progression = [
      [196, 246.94, 293.66],
      [174.61, 220, 261.63],
      [130.81, 196, 246.94],
      [146.83, 196, 220],
    ];
    this.chordTimer = window.setInterval(() => {
      if (!this.ctx) return;
      this.chordIndex = (this.chordIndex + 1) % progression.length;
      const next = progression[this.chordIndex]!;
      this.musicOscillators.forEach((oscillator, index) => {
        oscillator.frequency.setTargetAtTime(next[index] ?? next[0]!, this.ctx!.currentTime, 3);
      });
    }, 14_000);

    // Respect quiet stretches: the pad breathes out for a while every couple
    // of minutes, leaving wind and water alone.
    this.quietTimer = window.setInterval(() => {
      if (!this.ctx || !this.musicGain) return;
      const now = this.ctx.currentTime;
      this.musicGain.gain.setTargetAtTime(0, now, 1.2);
      window.setTimeout(() => {
        if (!this.ctx || !this.musicGain) return;
        this.musicGain.gain.setTargetAtTime(0.012, this.ctx.currentTime, 2.5);
      }, 20_000);
    }, 95_000);
  }

  private buildRadio(ctx: AudioContext): void {
    const staticSource = this.noise(ctx);
    const staticFilter = ctx.createBiquadFilter();
    staticFilter.type = "bandpass";
    staticFilter.frequency.value = 1900;
    staticFilter.Q.value = 0.8;
    const staticGain = ctx.createGain();
    staticGain.gain.value = 0.008;
    this.radioStaticGain = staticGain;
    staticSource.connect(staticFilter);
    staticFilter.connect(staticGain);
    staticGain.connect(this.radioBus!);

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 1500;
    const musicGain = ctx.createGain();
    musicGain.gain.value = 0.05;
    this.radioMusicGain = musicGain;
    filter.connect(musicGain);
    musicGain.connect(this.radioBus!);

    const chord = [261.63, 329.63];
    for (const frequency of chord) {
      const oscillator = ctx.createOscillator();
      oscillator.type = "triangle";
      oscillator.frequency.value = frequency;
      oscillator.connect(filter);
      oscillator.start();
      this.radioOscillators.push(oscillator);
    }

    const progression = [
      [261.63, 329.63],
      [220, 277.18],
      [174.61, 220],
      [196, 246.94],
    ];
    this.radioTimer = window.setInterval(() => {
      if (!this.ctx) return;
      this.radioChordIndex = (this.radioChordIndex + 1) % progression.length;
      const next = progression[this.radioChordIndex]!;
      this.radioOscillators.forEach((oscillator, index) => {
        oscillator.frequency.setTargetAtTime(next[index] ?? next[0]!, this.ctx!.currentTime, 1.5);
      });
    }, 9_000);
  }

  stop(): void {
    if (this.chordTimer !== null) window.clearInterval(this.chordTimer);
    if (this.radioTimer !== null) window.clearInterval(this.radioTimer);
    if (this.quietTimer !== null) window.clearInterval(this.quietTimer);
    this.chordTimer = null;
    this.radioTimer = null;
    this.quietTimer = null;
    void this.ctx?.close();
    this.ctx = null;
    this.started = false;
  }
}

export const audio = new AudioManager();
