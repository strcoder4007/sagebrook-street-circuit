export interface GameLoopCallbacks {
  fixedUpdate(dt: number): void;
  render(frameDt: number, alpha: number): void;
}

/**
 * requestAnimationFrame loop with a fixed simulation timestep. Rendering gets
 * the leftover alpha so visuals can interpolate between simulation states.
 */
export class GameLoop {
  private readonly fixedUpdate: (dt: number) => void;
  private readonly render: (frameDt: number, alpha: number) => void;
  private readonly fixedDelta: number;
  private readonly maxFrameTime: number;
  private readonly maxSubSteps: number;

  private rafId = 0;
  private running = false;
  private lastTime = 0;
  private accumulator = 0;
  private fpsElapsed = 0;
  private fpsFrames = 0;
  private currentFps = 0;

  constructor(
    callbacks: GameLoopCallbacks,
    fixedDelta: number,
    maxFrameTime: number,
    maxSubSteps: number,
  ) {
    this.fixedUpdate = callbacks.fixedUpdate;
    this.render = callbacks.render;
    this.fixedDelta = fixedDelta;
    this.maxFrameTime = maxFrameTime;
    this.maxSubSteps = maxSubSteps;
  }

  get fps(): number {
    return this.currentFps;
  }

  get isRunning(): boolean {
    return this.running;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.accumulator = 0;
    this.fpsElapsed = 0;
    this.fpsFrames = 0;
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  private tick = (now: number): void => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.tick);

    const rawDt = Math.max(0, (now - this.lastTime) / 1000);
    this.lastTime = now;

    // Keep the FPS readout meaningful after a tab suspension.
    const fpsDt = Math.min(rawDt, 0.25);
    this.fpsElapsed += fpsDt;
    this.fpsFrames += 1;
    if (this.fpsElapsed >= 0.4) {
      this.currentFps = this.fpsFrames / this.fpsElapsed;
      this.fpsElapsed = 0;
      this.fpsFrames = 0;
    }

    // Clamp long frames (tab suspension, debugger pauses) so nothing teleports.
    const frameDt = Math.min(rawDt, this.maxFrameTime);
    this.accumulator += frameDt;

    let steps = 0;
    while (this.accumulator >= this.fixedDelta && steps < this.maxSubSteps) {
      this.fixedUpdate(this.fixedDelta);
      this.accumulator -= this.fixedDelta;
      steps += 1;
    }

    // Drop leftover time if the simulation could not keep up; no death spiral.
    if (this.accumulator >= this.fixedDelta) this.accumulator = 0;

    this.render(frameDt, this.accumulator / this.fixedDelta);
  };
}
