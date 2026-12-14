import { Vector3 } from 'three';
import { ThirdPersonCamera } from '../camera/ThirdPersonCamera';
import { Car, type CarResetOptions } from '../car/Car';
import { CarController } from '../car/CarController';
import { CONFIG } from '../config';
import { InputManager, type PointerDelta } from '../input/InputManager';
import type { BoxCollider } from '../physics/CollisionWorld';
import { LapTracker } from '../race/LapTracker';
import { HUD } from '../ui/HUD';
import { clamp, wrapAngle } from '../utils/MathUtils';
import { World } from '../world/World';
import { createTrackPoint } from '../world/Track';
import { GameLoop } from './GameLoop';
import { Renderer } from './Renderer';
import { SceneManager } from './SceneManager';

interface Vec3State {
  x: number;
  y: number;
  z: number;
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
    steeringAngle: number;
    wheelSpin: number;
    braking: boolean;
    reversing: boolean;
    handbrake: boolean;
    edgeContact: boolean;
    trackProgress: number;
    trackLateral: number;
    tangentYaw: number;
    cornerLateralMax: number;
    longitudinalAccel: number;
    lateralAccel: number;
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
    pointerLocked: boolean;
  };
  race: {
    started: boolean;
    lap: number;
    lapTime: number;
    lastLapTime: number | null;
    bestLapTime: number | null;
  };
  world: {
    trackLength: number;
    roadHalfWidth: number;
    roadY: number;
    edgeMargin: number;
    terraceRows: number;
    townhouseUnits: number;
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
  };
}

export interface GameDebugApi {
  getState(): GameDebugState;
  /** Places the car at normalised circuit progress [0, 1); test/dev setup only. */
  teleportCar(progress: number, options?: CarResetOptions): void;
  /** Normalised circuit progress of the closest centerline point to (x, z). */
  roadProgressAt(x: number, z: number): number;
  /** orbitOffset 0 is directly behind the car; PI looks at the front. */
  setCamera(orbitOffset?: number, elevation?: number, distance?: number): void;
  getCarScreenPosition(): { x: number; y: number; visible: boolean };
}

function vec(state: Vector3): Vec3State {
  return { x: state.x, y: state.y, z: state.z };
}

/** Composition root: builds systems once and connects them without owning their logic. */
export class Game {
  private readonly sceneManager: SceneManager;
  private readonly renderer: Renderer;
  private readonly input: InputManager;
  private readonly world: World;
  private readonly car: Car;
  private readonly controller: CarController;
  private readonly thirdPersonCamera: ThirdPersonCamera;
  private readonly lapTracker: LapTracker;
  private readonly hud: HUD;
  private readonly loop: GameLoop;

  private readonly pointerDelta: PointerDelta = { x: 0, y: 0 };
  private readonly focusPoint = new Vector3();
  private readonly debugPivot = new Vector3();
  private readonly debugProjection = new Vector3();
  private readonly debugTrackPoint = createTrackPoint();
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, hudRoot: HTMLElement) {
    this.sceneManager = new SceneManager();
    this.renderer = new Renderer(canvas);
    this.input = new InputManager(canvas);

    this.world = new World();
    this.sceneManager.add(this.world.group);

    this.thirdPersonCamera = new ThirdPersonCamera(this.renderer.aspect);
    this.renderer.setCamera(this.thirdPersonCamera.camera);

    this.car = new Car(this.world.track, this.world.carStartProgress, this.world.carStartLateral);
    this.sceneManager.add(this.car.model.root);
    this.lapTracker = new LapTracker();
    this.lapTracker.reset(this.car.trackProgress);

    this.thirdPersonCamera.snapTo(this.car.position, this.car.yaw, this.world.collisionWorld);
    this.world.updateEnvironment(this.car.position);

    this.controller = new CarController(this.input);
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
    this.input.dispose();
    this.car.dispose();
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
    };
  }

  private readonly fixedUpdate = (dt: number): void => {
    this.controller.update();
    this.car.fixedUpdate(dt, this.controller.controls, this.world.track);
    this.lapTracker.fixedUpdate(dt, this.car.trackProgress, this.car.speed);
    this.input.endFixedStep();
  };

  private readonly renderFrame = (frameDt: number, alpha: number): void => {
    this.input.consumePointerDelta(this.pointerDelta);
    this.thirdPersonCamera.rotate(this.pointerDelta.x, this.pointerDelta.y);
    this.thirdPersonCamera.zoom(this.input.consumeWheelDelta());

    this.car.syncModel(alpha);
    this.car.getInterpolatedPosition(alpha, this.focusPoint);
    const cameraYaw = this.car.getInterpolatedYaw(alpha);

    this.thirdPersonCamera.update(
      frameDt,
      this.focusPoint,
      cameraYaw,
      this.car.speed,
      this.car.nitroActive,
      this.world.collisionWorld,
    );
    this.world.updateEnvironment(this.focusPoint);

    this.renderer.render(this.sceneManager.scene, this.thirdPersonCamera.camera);
    this.hud.update({
      fps: this.loop.fps,
      speedKmh: this.car.speedKmh,
      gear: this.car.gear,
      nitroFraction: this.car.nitroTank,
      nitroActive: this.car.nitroActive,
      lap: this.lapTracker.lap,
      lapTime: this.lapTracker.currentLapTime,
      bestLapTime: this.lapTracker.bestLapTime,
    });
  };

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
        steeringAngle: car.steeringAngle,
        wheelSpin: car.wheelSpin,
        braking: car.braking,
        reversing: car.reversing,
        handbrake: car.handbrake,
        edgeContact: car.edgeContact,
        trackProgress: car.trackProgress,
        trackLateral: car.trackLateral,
        tangentYaw: car.tangentYaw,
        cornerLateralMax: car.cornerLateralMax,
        longitudinalAccel: car.longitudinalAccel,
        lateralAccel: car.lateralAccel,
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
        pointerLocked: this.input.isPointerLocked,
      },
      race: {
        started: this.lapTracker.started,
        lap: this.lapTracker.lap,
        lapTime: this.lapTracker.currentLapTime,
        lastLapTime: this.lapTracker.lastLapTime,
        bestLapTime: this.lapTracker.bestLapTime,
      },
      world: {
        trackLength: world.track.totalLength,
        roadHalfWidth: world.track.halfWidth,
        roadY: world.track.roadY,
        edgeMargin: CONFIG.track.edgeMargin,
        terraceRows: world.rows.length,
        townhouseUnits: world.townhouseUnits,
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
