export interface LapTrackerOptions {
  totalLaps?: number;
  bestLapTime?: number | null;
}

/**
 * Time-trial / race lap tracker. It consumes normalised track progress (0..1)
 * and counts laps only when the car crosses the start/finish line moving
 * forward after completing most of the loop. Pure TypeScript: no DOM/Three
 * dependencies, so it is covered directly by Node unit tests.
 */
export class LapTracker {
  started = false;
  finished = false;
  lap = 1;
  currentLapTime = 0;
  lastLapTime: number | null = null;
  bestLapTime: number | null = null;
  /** Current-lap sector times (S1, S2); S3 is the line crossing itself. */
  readonly sectorTimes: [number | null, number | null] = [null, null];
  readonly totalLaps: number;

  private lastProgress = 0;
  private lapProgress = 0;
  private sectorIndex = 0;
  private sectorStartTime = 0;

  constructor(options: LapTrackerOptions = {}) {
    this.totalLaps = options.totalLaps ?? 3;
    this.bestLapTime = options.bestLapTime ?? null;
  }

  /** Call after teleporting or when resetting a race; keeps the stored best lap. */
  reset(progress: number): void {
    this.started = false;
    this.finished = false;
    this.lap = 1;
    this.currentLapTime = 0;
    this.lastLapTime = null;
    this.sectorTimes[0] = null;
    this.sectorTimes[1] = null;
    this.sectorIndex = 0;
    this.sectorStartTime = 0;
    this.lastProgress = progress;
    this.lapProgress = 0;
  }

  /** Start the clock at lights-out without waiting for the first line crossing. */
  beginRace(progress: number): void {
    this.started = true;
    this.finished = false;
    this.lap = 1;
    this.currentLapTime = 0;
    this.lastLapTime = null;
    this.sectorTimes[0] = null;
    this.sectorTimes[1] = null;
    this.sectorIndex = 0;
    this.sectorStartTime = 0;
    this.lastProgress = progress;
    this.lapProgress = 0;
  }

  setBestLap(seconds: number | null): void {
    this.bestLapTime = seconds !== null && Number.isFinite(seconds) && seconds > 0 ? seconds : null;
  }

  /** Dev/test helper: arm the final lap near the line so the finish flow can be exercised. */
  debugArmFinalLap(progress: number, elapsedLapTime = 62.5): void {
    this.started = true;
    this.finished = false;
    this.lap = this.totalLaps;
    this.currentLapTime = elapsedLapTime;
    this.sectorTimes[0] = elapsedLapTime * 0.32;
    this.sectorTimes[1] = elapsedLapTime * 0.33;
    this.sectorIndex = 2;
    this.sectorStartTime = 0;
    this.lapProgress = 0.9;
    this.lastProgress = progress;
  }

  fixedUpdate(dt: number, progress: number, speed: number): void {
    const forwardWrap = this.lastProgress > 0.8 && progress < 0.2 && speed > 0.5;

    if (!this.started) {
      // Used when a session is not started via beginRace: first forward crossing arms lap 1.
      if (forwardWrap) {
        this.started = true;
        this.lap = 1;
        this.currentLapTime = 0;
        this.lapProgress = 0;
        this.sectorIndex = 0;
        this.sectorStartTime = 0;
        this.sectorTimes[0] = null;
        this.sectorTimes[1] = null;
      }
    } else if (!this.finished && forwardWrap && this.lapProgress > 0.8) {
      this.lastLapTime = this.currentLapTime;
      this.bestLapTime =
        this.bestLapTime === null ? this.lastLapTime : Math.min(this.bestLapTime, this.lastLapTime);
      this.lap += 1;
      this.currentLapTime = 0;
      this.lapProgress = 0;
      this.sectorIndex = 0;
      this.sectorStartTime = 0;
      this.sectorTimes[0] = null;
      this.sectorTimes[1] = null;
      if (this.lap > this.totalLaps) this.finished = true;
    }

    let delta = progress - this.lastProgress;
    if (delta < -0.5) delta += 1;
    else if (delta > 0.5) delta -= 1;

    if (this.started && !this.finished) {
      this.currentLapTime += dt;
      if (speed > 0 && delta > 0) {
        this.lapProgress += delta;
        while (this.sectorIndex < 2 && this.lapProgress >= (this.sectorIndex + 1) / 3) {
          this.sectorTimes[this.sectorIndex] = this.currentLapTime - this.sectorStartTime;
          this.sectorStartTime = this.currentLapTime;
          this.sectorIndex += 1;
        }
      }
    }
    this.lastProgress = progress;
  }
}
