/**
 * Minimal time-trial lap tracker. It consumes normalised track progress
 * (0..1) and counts a lap only when the car crosses the start/finish line
 * moving forward after completing most of the loop, so reversing over the line
 * cannot cheat a lap.
 */
export class LapTracker {
  started = false;
  lap = 1;
  currentLapTime = 0;
  lastLapTime: number | null = null;
  bestLapTime: number | null = null;

  private lastProgress = 0;
  private lapProgress = 0;

  /** Call after teleporting or when (re)starting a session. */
  reset(progress: number): void {
    this.started = false;
    this.lap = 1;
    this.currentLapTime = 0;
    this.lastLapTime = null;
    this.bestLapTime = null;
    this.lastProgress = progress;
    this.lapProgress = 0;
  }

  fixedUpdate(dt: number, progress: number, speed: number): void {
    const forwardWrap = this.lastProgress > 0.8 && progress < 0.2 && speed > 0.5;

    if (!this.started) {
      // The standing start is just before the line; the first forward crossing arms lap 1.
      if (forwardWrap) {
        this.started = true;
        this.lap = 1;
        this.currentLapTime = 0;
        this.lapProgress = 0;
      }
    } else if (forwardWrap && this.lapProgress > 0.8) {
      this.lastLapTime = this.currentLapTime;
      this.bestLapTime =
        this.bestLapTime === null ? this.lastLapTime : Math.min(this.bestLapTime, this.lastLapTime);
      this.lap += 1;
      this.currentLapTime = 0;
      this.lapProgress = 0;
    }

    let delta = progress - this.lastProgress;
    if (delta < -0.5) delta += 1;
    else if (delta > 0.5) delta -= 1;

    if (this.started) {
      this.currentLapTime += dt;
      if (speed > 0 && delta > 0) this.lapProgress += delta;
    }
    this.lastProgress = progress;
  }
}
