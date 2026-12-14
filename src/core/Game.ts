import { Vector3 } from 'three';
import { GameAudio } from '../audio/GameAudio';
import { ThirdPersonCamera } from '../camera/ThirdPersonCamera';
import { Car, type CarResetOptions } from '../car/Car';
import { CarController, type CarControls } from '../car/CarController';
import { Rival } from '../car/Rival';
import { CONFIG } from '../config';
import { InputManager, type PointerDelta } from '../input/InputManager';
import type { BoxCollider } from '../physics/CollisionWorld';
import { LapTracker } from '../race/LapTracker';
import { HUD, type HudOverlayState, type HudState } from '../ui/HUD';
import { clamp, wrapAngle } from '../utils/MathUtils';
import { World } from '../world/World';
import { createTrackPoint } from '../world/Track';
import { GameLoop } from './GameLoop';
import { Renderer, type QualityPreset } from './Renderer';
import { SceneManager } from './SceneManager';

interface Vec3State {
  x: number;
  y: number;
  z: number;
}

export type RacePhase = 'countdown' | 'racing' | 'finished';

export interface RivalDebugState {
  name: string;
  color: number;
  progress: number;
  distance: number;
  speed: number;
  lap: number;
  finished: boolean;
  finishTime: number | null;
  position: Vec3State;
  yaw: number;
}

export interface GameDebugState {
  fps: number;
  car: {
    position: Vec3State;
    previousPosition: Vec3State;
    yaw: number;
    speed: number;
    speedKmh: number;
    gear: string;
    velocityX: number;
    velocityZ: number;
    lateralSpeed: number;
    throttleAmount: number;
    brakeAmount: number;
    steeringAngle: number;
    wheelSpin: number;
    braking: boolean;
    reversing: boolean;
    handbrake: boolean;
    edgeContact: boolean;
    kerbImpact: number;
    trackProgress: number;
    trackLateral: number;
    tangentYaw: number;
    cornerLateralMax: number;
    longitudinalAccel: number;
    lateralAccel: number;
    distance: number;
    nitro: { tank: number; active: boolean };
    modelVisible: boolean;
  };
  camera: {
    yaw: number;
    orbitOffset: number;
    elevation: number;
    distance: number;
    desiredDistance: number;
    zoomedDistance: number;
    collisionDistance: number;
    position: Vec3State;
    pivot: Vec3State;
    fov: number;
    aspect: number;
  };
  input: {
    accelerate: boolean;
    brake: boolean;
    steerLeft: boolean;
    steerRight: boolean;
    nitrous: boolean;
    handbrake: boolean;
    lookBack: boolean;
    pointerLocked: boolean;
  };
  race: {
    phase: RacePhase;
    paused: boolean;
    countdown: number;
    goTimer: number;
    raceTime: number;
    started: boolean;
    finished: boolean;
    lap: number;
    totalLaps: number;
    lapTime: number;
    lastLapTime: number | null;
    bestLapTime: number | null;
    storedBestLap: number | null;
    sectors: [number | null, number | null];
    position: number;
    totalRacers: number;
    playerFinishTime: number | null;
  };
  rivals: RivalDebugState[];
  world: {
    trackLength: number;
    roadHalfWidth: number;
    roadY: number;
    edgeMargin: number;
    edgeCount: number;
    terraceRows: number;
    townhouseUnits: number;
    treeCount: number;
    colliderCount: number;
    terrainHeightAtCar: number;
    terrainHeightAtCamera: number;
    startProgress: number;
    startLateral: number;
    colliders: BoxCollider[];
  };
  renderer: {
    calls: number;
    triangles: number;
    width: number;
    height: number;
    pixelRatio: number;
    quality: QualityPreset;
  };
}

export interface GameDebugApi {
  getState(): GameDebugState;
  /** Places the car at normalised circuit progress [0, 1) and starts a rolling debug session. */
  teleportCar(progress: number, options?: CarResetOptions): void;
  roadProgressAt(x: number, z: number): number;
  /** orbitOffset 0 is directly behind the car; PI looks at the front. */
  setCamera(orbitOffset?: number, elevation?: number, distance?: number): void;
  getCarScreenPosition(): { x: number; y: number; visible: boolean };
  /** Restart the full race from the grid countdown. */
  restartRace(): void;
  /** Dev/test helper: place the car on the final lap just before the line. */
  armFinalLap(): void;
}

export interface GameOptions {
  quality?: QualityPreset;
}

const NEUTRAL_CONTROLS: CarControls = {
  throttle: 0,
  brake: 0,
  steer: 0,
  handbrake: false,
  nitrous: false,
};

function vec(state: Vector3): Vec3State {
  return { x: state.x, y: state.y, z: state.z };
}

function formatRaceTime(seconds: number | null): string {
  if (seconds === null) return '--:--.--';
  const centis = Math.max(0, Math.floor(seconds * 100));
  const minutes = Math.floor(centis / 6000);
  const secs = Math.floor((centis % 6000) / 100);
  const rest = centis % 100;
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(rest).padStart(2, '0')}`;
}

/** Composition root: builds systems once and connects them without owning their logic. */
export class Game {
  private readonly sceneManager: SceneManager;
  private readonly renderer: Renderer;
  private readonly input: InputManager;
  private readonly world: World;
  private readonly car: Car;
  private readonly rivals: Rival[];
  private readonly controller: CarController;
  private readonly thirdPersonCamera: ThirdPersonCamera;
  private readonly lapTracker: LapTracker;
  private readonly audio: GameAudio;
  private readonly hud: HUD;
  private readonly loop: GameLoop;

  private readonly pointerDelta: PointerDelta = { x: 0, y: 0 };
  private readonly focusPoint = new Vector3();
  private readonly debugPivot = new Vector3();
  private readonly debugProjection = new Vector3();
  private readonly debugTrackPoint = createTrackPoint();

  private racePhase: RacePhase = 'countdown';
  private paused = false;
  private countdownRemaining: number = CONFIG.race.countdownSeconds;
  private goTimer = 0;
  private raceTime = 0;
  private playerFinishTime: number | null = null;
  private playerPosition = 1;
  private lastCountdownBeep = 4;
  private storedBestLap: number | null = null;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, hudRoot: HTMLElement, options: GameOptions = {}) {
    const quality = options.quality ?? 'high';
    this.sceneManager = new SceneManager();
    this.renderer = new Renderer(canvas, quality);
    this.sceneManager.setEnvironment(this.renderer.createEnvironmentMap(), 0.38);
    this.input = new InputManager(canvas);

    this.world = new World({ shadowMapSize: quality === 'low' ? 1024 : 2048 });
    this.sceneManager.add(this.world.group);

    this.thirdPersonCamera = new ThirdPersonCamera(this.renderer.aspect);
    this.renderer.setCamera(this.thirdPersonCamera.camera);

    this.car = new Car(this.world.track, this.world.carStartProgress, this.world.carStartLateral);
    this.sceneManager.add(this.car.model.root);

    this.rivals = CONFIG.race.rivals.map((setup) => new Rival(this.world.track, setup));
    for (const rival of this.rivals) this.sceneManager.add(rival.model.root);

    this.storedBestLap = this.loadBestLap();
    this.lapTracker = new LapTracker({
      totalLaps: CONFIG.race.laps,
      bestLapTime: this.storedBestLap,
    });
    this.lapTracker.reset(this.car.trackProgress);

    this.thirdPersonCamera.snapTo(this.car.position, this.car.yaw, this.world.collisionWorld);
    this.world.updateEnvironment(this.car.position);

    this.controller = new CarController(this.input);
    this.audio = new GameAudio();
    this.hud = new HUD(hudRoot);

    this.loop = new GameLoop(
      { fixedUpdate: this.fixedUpdate, render: this.renderFrame },
      CONFIG.loop.fixedDelta,
      CONFIG.loop.maxFrameTime,
      CONFIG.loop.maxSubSteps,
    );
  }

  start(): void {
    this.loop.start();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loop.stop();
    this.hud.dispose();
    this.audio.dispose();
    this.input.dispose();
    this.car.dispose();
    for (const rival of this.rivals) rival.dispose();
    this.world.dispose();
    this.thirdPersonCamera.dispose();
    this.renderer.dispose();
    this.sceneManager.dispose();
  }

  createDebugApi(): GameDebugApi {
    const c = CONFIG.camera;
    return {
      getState: () => this.getDebugState(),
      teleportCar: (progress, options) => {
        const wrapped = ((progress % 1) + 1) % 1;
        this.car.reset(this.world.track, wrapped, options);
        this.lapTracker.reset(this.car.trackProgress);
        this.lapTracker.beginRace(this.car.trackProgress);
        this.racePhase = 'racing';
        this.paused = false;
        this.countdownRemaining = 0;
        this.goTimer = 0;
        this.raceTime = 0;
        this.playerFinishTime = null;
        this.playerPosition = 1;
        for (const rival of this.rivals) rival.reset(this.world.track);
        this.thirdPersonCamera.snapTo(this.car.position, this.car.yaw, this.world.collisionWorld);
        this.world.updateEnvironment(this.car.position);
      },
      roadProgressAt: (x, z) => {
        this.world.track.closestPoint(x, z, this.debugTrackPoint);
        return this.debugTrackPoint.progress;
      },
      setCamera: (orbitOffset, elevation, distance) => {
        if (orbitOffset !== undefined) this.thirdPersonCamera.orbitOffset = wrapAngle(orbitOffset);
        if (elevation !== undefined) {
          this.thirdPersonCamera.elevation = clamp(elevation, c.minElevation, c.maxElevation);
        }
        if (distance !== undefined) {
          const clamped = clamp(distance, c.minDistance, c.maxDistance);
          this.thirdPersonCamera.desiredDistance = clamped;
          this.thirdPersonCamera.zoomedDistance = clamped;
        }
        this.thirdPersonCamera.snapTo(this.car.position, this.car.yaw, this.world.collisionWorld);
      },
      getCarScreenPosition: () => this.getCarScreenPosition(),
      restartRace: () => this.restartRace(),
      armFinalLap: () => this.armFinalLap(),
    };
  }

  /** Dev/test helper: 34 m before the line on the final lap at 20 m/s. */
  private armFinalLap(): void {
    const track = this.world.track;
    const progress = (1 - 34 / track.totalLength) % 1;
    this.car.reset(track, progress, { lateral: this.world.carStartLateral, speed: 20, nitro: 0.5 });
    this.lapTracker.reset(this.car.trackProgress);
    this.lapTracker.debugArmFinalLap(this.car.trackProgress, 62.5);
    for (const rival of this.rivals) rival.reset(track);
    this.racePhase = 'racing';
    this.paused = false;
    this.countdownRemaining = 0;
    this.goTimer = 0;
    this.raceTime = 118;
    this.playerFinishTime = null;
    this.playerPosition = 1;
    this.thirdPersonCamera.snapTo(this.car.position, this.car.yaw, this.world.collisionWorld);
    this.world.updateEnvironment(this.car.position);
  }

  /** Restart key / debug helper: back to the grid for a fresh countdown. */
  restartRace(): void {
    this.car.reset(this.world.track, this.world.carStartProgress, {
      lateral: this.world.carStartLateral,
      speed: 0,
      nitro: 1,
    });
    this.lapTracker.reset(this.car.trackProgress);
    for (const rival of this.rivals) rival.reset(this.world.track);
    this.racePhase = 'countdown';
    this.paused = false;
    this.countdownRemaining = CONFIG.race.countdownSeconds;
    this.goTimer = 0;
    this.raceTime = 0;
    this.playerFinishTime = null;
    this.playerPosition = 1;
    this.lastCountdownBeep = 4;
    this.thirdPersonCamera.snapTo(this.car.position, this.car.yaw, this.world.collisionWorld);
    this.world.updateEnvironment(this.car.position);
  }

  private readonly fixedUpdate = (dt: number): void => {
    if (this.input.wasPressed('mute')) this.audio.toggleMute();
    if (this.input.wasPressed('restart')) {
      this.restartRace();
      this.input.endFixedStep();
      return;
    }
    if (this.input.wasPressed('pause') && this.racePhase !== 'finished') {
      this.paused = !this.paused;
    }
    if (this.paused) {
      this.input.endFixedStep();
      return;
    }

    if (this.racePhase === 'countdown') {
      this.car.fixedUpdate(dt, NEUTRAL_CONTROLS, this.world.track);
      this.countdownRemaining = Math.max(0, this.countdownRemaining - dt);
      const number = Math.ceil(this.countdownRemaining);
      if (number > 0 && number !== this.lastCountdownBeep) {
        this.lastCountdownBeep = number;
        this.audio.playBeep(440, 0.14);
      }
      if (this.countdownRemaining <= 0) this.beginRacing();
      this.input.endFixedStep();
      return;
    }

    if (this.racePhase === 'racing') {
      this.controller.update();
      this.car.fixedUpdate(dt, this.controller.controls, this.world.track);
      const lapBefore = this.lapTracker.lap;
      this.lapTracker.fixedUpdate(dt, this.car.trackProgress, this.car.speed);
      this.raceTime += dt;
      if (this.goTimer > 0) this.goTimer = Math.max(0, this.goTimer - dt);

      for (const rival of this.rivals) {
        rival.fixedUpdate(dt, this.world.track, this.raceTime);
      }

      if (this.lapTracker.lap !== lapBefore) {
        this.audio.playChime();
        if (this.lapTracker.lap > CONFIG.race.laps) this.finishRace();
      }
      this.persistBestIfNeeded();
      if (this.racePhase === 'racing') this.playerPosition = this.computeLivePosition();
      this.input.endFixedStep();
      return;
    }

    // Finished: the Hilux coasts to a stop behind the result overlay.
    this.car.fixedUpdate(dt, NEUTRAL_CONTROLS, this.world.track);
    this.input.endFixedStep();
  };

  private readonly renderFrame = (frameDt: number, alpha: number): void => {
    this.input.consumePointerDelta(this.pointerDelta);
    this.thirdPersonCamera.rotate(this.pointerDelta.x, this.pointerDelta.y);
    this.thirdPersonCamera.zoom(this.input.consumeWheelDelta());

    this.car.syncModel(alpha, frameDt);
    for (const rival of this.rivals) rival.syncModel(alpha, frameDt);
    this.car.getInterpolatedPosition(alpha, this.focusPoint);
    const cameraYaw = this.car.getInterpolatedYaw(alpha);
    const lookBack = this.input.isDown('lookBack');

    this.thirdPersonCamera.update(
      frameDt,
      this.focusPoint,
      cameraYaw,
      this.car.speed,
      this.car.nitroActive,
      lookBack,
      this.car.kerbImpact,
      this.world.collisionWorld,
    );
    this.world.updateEnvironment(this.focusPoint);

    this.audio.update({
      speedRatio: Math.abs(this.car.speed) / CONFIG.car.maxSpeed,
      throttle: this.car.throttleAmount,
      lateralSpeed: this.car.lateralSpeed,
      edgeContact: this.car.edgeContact,
      kerbImpact: this.car.kerbImpact,
      nitroActive: this.car.nitroActive,
      paused: this.paused || this.racePhase === 'finished',
    });

    this.renderer.render(this.sceneManager.scene, this.thirdPersonCamera.camera);
    this.hud.update(this.buildHudState());
  };

  private beginRacing(): void {
    this.racePhase = 'racing';
    this.raceTime = 0;
    this.goTimer = CONFIG.race.goBannerSeconds;
    this.lapTracker.beginRace(this.car.trackProgress);
    this.playerPosition = this.computeLivePosition();
    this.audio.playBeep(880, 0.26);
  }

  private finishRace(): void {
    this.racePhase = 'finished';
    this.goTimer = 0;
    this.playerFinishTime = this.raceTime;
    this.playerPosition = this.computeFinalPosition();
    this.audio.playChime();
    this.persistBestIfNeeded();
  }

  private computeLivePosition(): number {
    let ahead = 0;
    for (const rival of this.rivals) {
      if (rival.finished || rival.distance > this.car.distance) ahead += 1;
    }
    return 1 + ahead;
  }

  private computeFinalPosition(): number {
    const finish = this.playerFinishTime ?? this.raceTime;
    let ahead = 0;
    for (const rival of this.rivals) {
      if (rival.finished && rival.finishTime !== null && rival.finishTime < finish) ahead += 1;
    }
    return 1 + ahead;
  }

  private loadBestLap(): number | null {
    try {
      const raw = window.localStorage.getItem(CONFIG.race.bestLapStorageKey);
      if (!raw) return null;
      const value = Number.parseFloat(raw);
      return Number.isFinite(value) && value > 0 ? value : null;
    } catch {
      return null;
    }
  }

  private saveBestLap(seconds: number): void {
    try {
      window.localStorage.setItem(CONFIG.race.bestLapStorageKey, seconds.toFixed(3));
    } catch {
      // Private browsing or storage quotas can reject writes; the session best still works.
    }
  }

  private persistBestIfNeeded(): void {
    const best = this.lapTracker.bestLapTime;
    if (best === null) return;
    if (this.storedBestLap === null || best < this.storedBestLap - 1e-6) {
      this.storedBestLap = best;
      this.saveBestLap(best);
    }
  }

  private overlayState(): HudOverlayState {
    if (this.paused) {
      return {
        kind: 'paused',
        title: 'PAUSED',
        subtitle: 'Race clock stopped',
        hint: 'P Resume \u00b7 R Restart \u00b7 M Mute',
      };
    }
    if (this.racePhase === 'countdown') {
      return {
        kind: 'countdown',
        title: String(Math.max(1, Math.ceil(this.countdownRemaining))),
        subtitle: 'Get ready',
        hint: 'W accelerate \u00b7 S brake \u00b7 A / D steer',
      };
    }
    if (this.racePhase === 'racing' && this.goTimer > 0) {
      return {
        kind: 'go',
        title: 'GO!',
        subtitle: `${CONFIG.race.laps} laps \u00b7 ${this.rivals.length + 1} cars`,
        hint: '',
      };
    }
    if (this.racePhase === 'finished') {
      return {
        kind: 'finished',
        title: `FINISH \u00b7 P${this.playerPosition}`,
        subtitle: `Total ${formatRaceTime(this.playerFinishTime)} \u00b7 Best lap ${formatRaceTime(this.lapTracker.bestLapTime)}`,
        hint: 'R Restart \u00b7 M Mute',
      };
    }
    return { kind: 'none' };
  }

  private buildHudState(): HudState {
    return {
      fps: this.loop.fps,
      speedKmh: this.car.speedKmh,
      gear: this.car.gear,
      nitroFraction: this.car.nitroTank,
      nitroActive: this.car.nitroActive,
      lap: this.lapTracker.lap,
      totalLaps: CONFIG.race.laps,
      position: this.playerPosition,
      totalRacers: this.rivals.length + 1,
      lapTime: this.lapTracker.currentLapTime,
      bestLapTime: this.lapTracker.bestLapTime,
      sectors: this.lapTracker.sectorTimes,
      overlay: this.overlayState(),
    };
  }

  private getDebugState(): GameDebugState {
    const car = this.car;
    const cam = this.thirdPersonCamera;
    const size = this.renderer.size;
    const stats = this.renderer.drawStats;
    const world = this.world;

    return {
      fps: this.loop.fps,
      car: {
        position: vec(car.position),
        previousPosition: vec(car.previousPosition),
        yaw: car.yaw,
        speed: car.speed,
        speedKmh: car.speedKmh,
        gear: car.gear,
        velocityX: car.velocityX,
        velocityZ: car.velocityZ,
        lateralSpeed: car.lateralSpeed,
        throttleAmount: car.throttleAmount,
        brakeAmount: car.brakeAmount,
        steeringAngle: car.steeringAngle,
        wheelSpin: car.wheelSpin,
        braking: car.braking,
        reversing: car.reversing,
        handbrake: car.handbrake,
        edgeContact: car.edgeContact,
        kerbImpact: car.kerbImpact,
        trackProgress: car.trackProgress,
        trackLateral: car.trackLateral,
        tangentYaw: car.tangentYaw,
        cornerLateralMax: car.cornerLateralMax,
        longitudinalAccel: car.longitudinalAccel,
        lateralAccel: car.lateralAccel,
        distance: car.distance,
        nitro: { tank: car.nitroTank, active: car.nitroActive },
        modelVisible: car.model.root.visible,
      },
      camera: {
        yaw: cam.yaw,
        orbitOffset: cam.orbitOffset,
        elevation: cam.elevation,
        distance: cam.camera.position.distanceTo(cam.getPivot(this.debugPivot)),
        desiredDistance: cam.desiredDistance,
        zoomedDistance: cam.zoomedDistance,
        collisionDistance: cam.collisionDistance,
        position: vec(cam.camera.position),
        pivot: vec(cam.getPivot(this.debugPivot)),
        fov: cam.camera.fov,
        aspect: cam.camera.aspect,
      },
      input: {
        accelerate: this.input.isDown('accelerate'),
        brake: this.input.isDown('brake'),
        steerLeft: this.input.isDown('steerLeft'),
        steerRight: this.input.isDown('steerRight'),
        nitrous: this.input.isDown('nitrous'),
        handbrake: this.input.isDown('handbrake'),
        lookBack: this.input.isDown('lookBack'),
        pointerLocked: this.input.isPointerLocked,
      },
      race: {
        phase: this.racePhase,
        paused: this.paused,
        countdown: this.countdownRemaining,
        goTimer: this.goTimer,
        raceTime: this.raceTime,
        started: this.lapTracker.started,
        finished: this.lapTracker.finished,
        lap: this.lapTracker.lap,
        totalLaps: CONFIG.race.laps,
        lapTime: this.lapTracker.currentLapTime,
        lastLapTime: this.lapTracker.lastLapTime,
        bestLapTime: this.lapTracker.bestLapTime,
        storedBestLap: this.storedBestLap,
        sectors: [this.lapTracker.sectorTimes[0], this.lapTracker.sectorTimes[1]],
        position: this.playerPosition,
        totalRacers: this.rivals.length + 1,
        playerFinishTime: this.playerFinishTime,
      },
      rivals: this.rivals.map((rival) => ({
        name: rival.name,
        color: rival.setup.color,
        progress: rival.progress,
        distance: rival.distance,
        speed: rival.speed,
        lap: rival.lap,
        finished: rival.finished,
        finishTime: rival.finishTime,
        position: vec(rival.position),
        yaw: rival.yaw,
      })),
      world: {
        trackLength: world.track.totalLength,
        roadHalfWidth: world.track.halfWidth,
        roadY: world.track.roadY,
        edgeMargin: CONFIG.track.edgeMargin,
        edgeCount: world.track.edges.length,
        terraceRows: world.rows.length,
        townhouseUnits: world.townhouseUnits,
        treeCount: world.streetscape.treeCount,
        colliderCount: world.collisionWorld.getBoxes().length,
        terrainHeightAtCar: world.collisionWorld.getGroundHeight(car.position.x, car.position.z),
        terrainHeightAtCamera: world.collisionWorld.getGroundHeight(
          cam.camera.position.x,
          cam.camera.position.z,
        ),
        startProgress: world.carStartProgress,
        startLateral: world.carStartLateral,
        colliders: world.collisionWorld.getBoxes().map((box) => ({ ...box })),
      },
      renderer: {
        calls: stats.calls,
        triangles: stats.triangles,
        width: size.width,
        height: size.height,
        pixelRatio: this.renderer.pixelRatio,
        quality: this.renderer.quality,
      },
    };
  }

  private getCarScreenPosition(): { x: number; y: number; visible: boolean } {
    const root = this.car.model.root.position;
    const ndc = this.debugProjection.set(root.x, root.y + 0.9, root.z).project(this.thirdPersonCamera.camera);
    const { width, height } = this.renderer.size;
    return {
      x: ((ndc.x + 1) / 2) * width,
      y: ((1 - ndc.y) / 2) * height,
      visible: ndc.z > -1 && ndc.z < 1 && Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1,
    };
  }
}
