import { clamp } from '../utils/MathUtils';

export interface AudioState {
  /** |speed| / maxSpeed, clamped 0..1.15. */
  speedRatio: number;
  /** Effective throttle 0..1. */
  throttle: number;
  /** Signed lateral slip speed in m/s. */
  lateralSpeed: number;
  edgeContact: boolean;
  kerbImpact: number;
  nitroActive: boolean;
  paused: boolean;
}

const MASTER_GAIN = 0.32;

/**
 * Fully procedural Web Audio soundscape (no files): engine tone driven by
 * speed/throttle, tyre squeal from lateral slip, nitrous whoosh while boosting,
 * kerb rumble from edge contact, and small oscillators for countdown/lap
 * chimes. The AudioContext is created lazily on the first key or pointer
 * gesture to satisfy browser autoplay rules.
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
  private kerbGain: GainNode | null = null;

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

    if (this.engineOscA && this.engineOscB) {
      const frequency = 44 + 150 * Math.pow(speedRatio, 0.85) + 14 * throttle;
      this.engineOscA.frequency.setTargetAtTime(frequency, t, 0.06);
      this.engineOscB.frequency.setTargetAtTime(frequency * 1.5 + 2, t, 0.06);
    }
    if (this.engineFilter) {
      this.engineFilter.frequency.setTargetAtTime(
        230 + 1300 * speedRatio + 420 * throttle,
        t,
        0.08,
      );
    }
    const engineLevel = state.paused ? 0.003 : 0.018 + 0.036 * throttle + 0.017 * speedRatio;
    this.engineGain.gain.setTargetAtTime(engineLevel, t, 0.07);

    const squeal = state.paused ? 0 : clamp((Math.abs(state.lateralSpeed) - 0.8) / 5, 0, 1);
    this.tyreGain?.gain.setTargetAtTime(squeal * 0.085, t, 0.06);
    this.nitroGain?.gain.setTargetAtTime(
      !state.paused && state.nitroActive ? 0.1 : 0,
      t,
      0.08,
    );
    const rumble =
      !state.paused && state.edgeContact ? clamp(state.kerbImpact, 0.18, 1) * 0.16 : 0;
    this.kerbGain?.gain.setTargetAtTime(rumble, t, 0.04);
  }

  /** Short lap/finish arpeggio. */
  playChime(): void {
    this.tone(880, 0, 0.16, 'triangle');
    this.tone(1108.73, 0.11, 0.18, 'triangle');
    this.tone(1318.51, 0.22, 0.36, 'triangle');
  }

  /** Countdown beep; higher pitch for GO. */
  playBeep(frequency: number, duration = 0.14): void {
    this.tone(frequency, 0, duration, 'square', 0.06);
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

      // Shared looping white-noise buffer for tyres, nitrous and kerb rumble.
      const noiseBuffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 1.2), ctx.sampleRate);
      const channel = noiseBuffer.getChannelData(0);
      let seed = 1337;
      for (let i = 0; i < channel.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        channel[i] = (seed / 4294967296) * 2 - 1;
      }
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
      this.nitroGain = addNoiseLayer('highpass', 1600, 0.7);
      this.kerbGain = addNoiseLayer('lowpass', 160, 0.9);

      window.removeEventListener('keydown', this.unlock);
      window.removeEventListener('pointerdown', this.unlock);
      if (ctx.state === 'suspended') ctx.resume().catch(() => undefined);
    } catch {
      // Audio is optional feedback; the game continues silently if Web Audio fails.
      this.ctx = null;
    }
  };

  private tone(
    frequency: number,
    delay: number,
    duration: number,
    type: OscillatorType,
    peak = 0.09,
  ): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.muted || !this.master) return;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(start);
    osc.stop(start + duration + 0.03);
  }
}
