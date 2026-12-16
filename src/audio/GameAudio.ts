import { clamp } from '../utils/MathUtils';

export interface AudioState {
  /** |speed| / maxSpeed, clamped 0..1.15. */
  speedRatio: number;
  /** Effective throttle 0..1. */
  throttle: number;
  /** Signed lateral slip speed in m/s. */
  lateralSpeed: number;
  nitroActive: boolean;
  paused: boolean;
  /** True on grass/gardens and raised pavements – adds a low surface rumble. */
  offRoad: boolean;
}

const MASTER_GAIN = 0.32;

/**
 * Fully procedural Web Audio soundscape for Riny Land (no files): engine tone
 * driven by speed/throttle, tyre squeal from lateral slip, nitrous whoosh,
 * off-road surface rumble, and a synthesized collision thud/crunch. The
 * AudioContext is created lazily on the first key or pointer gesture to
 * satisfy browser autoplay rules.
 */
export class GameAudio {
  muted = false;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engineOscA: OscillatorNode | null = null;
  private engineOscB: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private tyreGain: GainNode | null = null;
  private nitroGain: GainNode | null = null;
  private nitroFilter: BiquadFilterNode | null = null;
  private nitroWhine: OscillatorNode | null = null;
  private nitroWhineGain: GainNode | null = null;
  private wasNitroActive = false;
  private surfaceGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  constructor() {
    window.addEventListener('keydown', this.unlock, { passive: true });
    window.addEventListener('pointerdown', this.unlock, { passive: true });
  }

  get isRunning(): boolean {
    return this.ctx !== null && this.ctx.state === 'running' && !this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : MASTER_GAIN, this.ctx.currentTime, 0.03);
    }
    return this.muted;
  }

  update(state: AudioState): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.engineGain) return;
    const t = ctx.currentTime;
    const speedRatio = clamp(state.speedRatio, 0, 1.2);
    const throttle = clamp(state.throttle, 0, 1);

    const nitro = !state.paused && state.nitroActive;
    if (this.engineOscA && this.engineOscB) {
      const frequency =
        44 + 150 * Math.pow(speedRatio, 0.85) + 14 * throttle + (nitro ? 34 + 26 * speedRatio : 0);
      this.engineOscA.frequency.setTargetAtTime(frequency, t, 0.06);
      this.engineOscB.frequency.setTargetAtTime(frequency * 1.5 + 2, t, 0.06);
    }
    if (this.engineFilter) {
      this.engineFilter.frequency.setTargetAtTime(
        230 + 1300 * speedRatio + 420 * throttle + (nitro ? 720 : 0),
        t,
        0.08,
      );
    }
    const engineLevel = state.paused
      ? 0.003
      : 0.018 + 0.036 * throttle + 0.017 * speedRatio + (nitro ? 0.018 : 0);
    this.engineGain.gain.setTargetAtTime(engineLevel, t, 0.07);

    const squeal = state.paused ? 0 : clamp((Math.abs(state.lateralSpeed) - 1.2) / 5, 0, 1);
    this.tyreGain?.gain.setTargetAtTime(squeal * 0.085, t, 0.06);
    if (nitro && !this.wasNitroActive) this.playNitroBurst();
    this.wasNitroActive = nitro;
    this.nitroGain?.gain.setTargetAtTime(nitro ? 0.17 : 0, t, 0.07);
    this.nitroFilter?.frequency.setTargetAtTime(
      nitro ? 720 + 1850 * speedRatio : 720,
      t,
      0.09,
    );
    this.nitroWhine?.frequency.setTargetAtTime(
      nitro ? 210 + 480 * speedRatio + 90 * throttle : 160,
      t,
      0.055,
    );
    this.nitroWhineGain?.gain.setTargetAtTime(nitro ? 0.042 : 0, t, 0.08);
    const rumble =
      !state.paused && state.offRoad
        ? clamp(0.12 + speedRatio * 0.9, 0, 1) * 0.075
        : 0;
    this.surfaceGain?.gain.setTargetAtTime(rumble, t, 0.05);
  }

  /** Collision feedback: filtered noise crunch + low thud, scaled by impact strength. */
  playCrash(intensity = 1): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.muted || !this.master || !this.noiseBuffer) return;
    const strength = clamp(intensity, 0.15, 1);
    const start = ctx.currentTime;

    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(780, start);
    filter.frequency.exponentialRampToValueAtTime(140, start + 0.25);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.3 * strength, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.32);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start(start);
    source.stop(start + 0.36);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(72, start);
    osc.frequency.exponentialRampToValueAtTime(34, start + 0.2);
    const thud = ctx.createGain();
    thud.gain.setValueAtTime(0.0001, start);
    thud.gain.exponentialRampToValueAtTime(0.22 * strength, start + 0.015);
    thud.gain.exponentialRampToValueAtTime(0.0001, start + 0.24);
    osc.connect(thud);
    thud.connect(this.master);
    osc.start(start);
    osc.stop(start + 0.26);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.unlock);
    window.removeEventListener('pointerdown', this.unlock);
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx) {
      ctx.close().catch(() => {
        // Context may already be closed during page teardown.
      });
    }
  }

  /** Short valve hiss + low punch fired when nitrous is first engaged. */
  private playNitroBurst(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.muted || !this.master || !this.noiseBuffer) return;
    const start = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.4;
    filter.frequency.setValueAtTime(2800, start);
    filter.frequency.exponentialRampToValueAtTime(420, start + 0.4);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.22, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.48);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start(start);
    source.stop(start + 0.52);
  }

  private readonly unlock = (): void => {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => undefined);
      return;
    }
    try {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = new Ctor();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : MASTER_GAIN;
      master.connect(ctx.destination);
      this.master = master;

      const noiseBuffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 1.2), ctx.sampleRate);
      const channel = noiseBuffer.getChannelData(0);
      let seed = 1337;
      for (let i = 0; i < channel.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        channel[i] = (seed / 4294967296) * 2 - 1;
      }
      this.noiseBuffer = noiseBuffer;

      const noiseSource = (): AudioBufferSourceNode => {
        const source = ctx.createBufferSource();
        source.buffer = noiseBuffer;
        source.loop = true;
        return source;
      };

      // Engine: detuned saw + square through a low-pass filter.
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 320;
      filter.Q.value = 0.7;
      const engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      filter.connect(engineGain);
      engineGain.connect(master);
      this.engineFilter = filter;
      this.engineGain = engineGain;

      const oscA = ctx.createOscillator();
      oscA.type = 'sawtooth';
      oscA.frequency.value = 44;
      const oscB = ctx.createOscillator();
      oscB.type = 'square';
      oscB.frequency.value = 68;
      const oscBGain = ctx.createGain();
      oscBGain.gain.value = 0.35;
      oscA.connect(filter);
      oscB.connect(oscBGain);
      oscBGain.connect(filter);
      oscA.start();
      oscB.start();
      this.engineOscA = oscA;
      this.engineOscB = oscB;

      const addNoiseLayer = (
        type: BiquadFilterType,
        frequency: number,
        q: number,
      ): GainNode => {
        const source = noiseSource();
        const layerFilter = ctx.createBiquadFilter();
        layerFilter.type = type;
        layerFilter.frequency.value = frequency;
        layerFilter.Q.value = q;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        source.connect(layerFilter);
        layerFilter.connect(gain);
        gain.connect(master);
        source.start();
        return gain;
      };
      this.tyreGain = addNoiseLayer('bandpass', 950, 1.6);
      // Nitrous: turbo whoosh (swept band-pass noise) + rising turbine whine.
      const nitroSource = noiseSource();
      const nitroFilter = ctx.createBiquadFilter();
      nitroFilter.type = 'bandpass';
      nitroFilter.frequency.value = 950;
      nitroFilter.Q.value = 1.1;
      const nitroGain = ctx.createGain();
      nitroGain.gain.value = 0;
      nitroSource.connect(nitroFilter);
      nitroFilter.connect(nitroGain);
      nitroGain.connect(master);
      nitroSource.start();
      this.nitroFilter = nitroFilter;
      this.nitroGain = nitroGain;
      const whine = ctx.createOscillator();
      whine.type = 'sawtooth';
      whine.frequency.value = 160;
      const whineFilter = ctx.createBiquadFilter();
      whineFilter.type = 'bandpass';
      whineFilter.frequency.value = 1150;
      whineFilter.Q.value = 4.5;
      const whineGain = ctx.createGain();
      whineGain.gain.value = 0;
      whine.connect(whineFilter);
      whineFilter.connect(whineGain);
      whineGain.connect(master);
      whine.start();
      this.nitroWhine = whine;
      this.nitroWhineGain = whineGain;
      this.surfaceGain = addNoiseLayer('bandpass', 380, 0.65);

      window.removeEventListener('keydown', this.unlock);
      window.removeEventListener('pointerdown', this.unlock);
      if (ctx.state === 'suspended') ctx.resume().catch(() => undefined);
    } catch {
      // Audio is optional feedback; the game continues silently if Web Audio fails.
      this.ctx = null;
    }
  };
}
