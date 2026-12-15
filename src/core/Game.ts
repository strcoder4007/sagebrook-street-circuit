import { Vector3 } from 'three';
import { GameAudio } from '../audio/GameAudio';
import { ThirdPersonCamera } from '../camera/ThirdPersonCamera';
import { Car, type CarResetOptions } from '../car/Car';
import { CarController } from '../car/CarController';
import { CONFIG } from '../config';
import { InputManager, type PointerDelta } from '../input/InputManager';
import type { BoxCollider } from '../physics/CollisionWorld';
import { HUD, type HudOverlayState, type HudState } from '../ui/HUD';
import { clamp, wrapAngle } from '../utils/MathUtils';
import { World } from '../world/World';
import { GameLoop } from './GameLoop';
import { Renderer, type QualityPreset } from './Renderer';
import { SceneManager } from './SceneManager';

interface Vec3State {
  x: number;
  y: number;
  z: number;
}

export interface TeleportOptions extends CarResetOptions {
  /** World yaw in radians: 0 faces +Z (south), π/2 faces +X (east). */
  yaw?: number;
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
    drifting: boolean;
    surface: 'road' | 'pavement' | 'grass';
    impact: number;
    collisions: number;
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
    drift: boolean;
    lookBack: boolean;
    pointerLocked: boolean;
  };
  paused: boolean;
  mapOpen: boolean;
  audioMuted: boolean;
  world: {
    name: string;
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
    edgeCount: number;
    roadHalfWidth: number;
    roadY: number;
    terraceRows: number;
    townhouseUnits: number;
    treeCount: number;
    bushCount: number;
    flowerCount: number;
    treeSpecies: Record<string, number>;
    parkedCarCount: number;
    lampCount: number;
    brokenLamps: number;
    npcCount: number;
    npcHits: number;
    npcTypes: number;
    uniqueClothingColors: number;
    clothingPaletteSize: number;
    cameraColliderCount: number;
    vehicleColliderCount: number;
    terrainHeightAtCar: number;
    terrainHeightAtCamera: number;
    spawn: { x: number; z: number; yaw: number };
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
  /** Places the car anywhere inside the map boundary; x east, z south. */
  teleportCar(x: number, z: number, options?: TeleportOptions): void;
  /** Read-only pedestrian positions for tests/debugging. */
  getNpcs(): Array<{ x: number; z: number; knocked: boolean; knockAngle: number }>;
  /** Returns the car to the Riny Land gateway spawn. */
  resetCar(): void;
  /** Copies of every static car-obstacle box (houses, trees, lamps, furniture, parked cars, gateway posts). */
  getColliders(): BoxCollider[];
  setCamera(orbitOffset?: number, elevation?: number, distance?: number): void;
  getCarScreenPosition(): { x: number; y: number; visible: boolean };
}

export interface GameOptions {
  quality?: QualityPreset;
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
  private readonly audio: GameAudio;
  private readonly hud: HUD;
  private readonly loop: GameLoop;

  private readonly pointerDelta: PointerDelta = { x: 0, y: 0 };
  private readonly focusPoint = new Vector3();
  private readonly debugPivot = new Vector3();
  private readonly debugProjection = new Vector3();

  private paused = false;
  private mapOpen = false;
  private disposed = false;
  private crashCooldown = 0;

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

    const spawn = this.world.spawn;
    this.car = new Car(this.world.track, spawn.x, spawn.z, spawn.yaw);
    this.sceneManager.add(this.car.model.root);

    this.thirdPersonCamera.snapTo(this.car.position, this.car.yaw, this.world.collisionWorld);
    this.world.updateEnvironment(this.car.position);

    this.controller = new CarController(this.input);
    this.audio = new GameAudio();
    this.hud = new HUD(hudRoot, this.world.getMinimapData());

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
    this.world.dispose();
    this.thirdPersonCamera.dispose();
    this.renderer.dispose();
    this.sceneManager.dispose();
  }

  createDebugApi(): GameDebugApi {
    const c = CONFIG.camera;
    return {
      getState: () => this.getDebugState(),
      teleportCar: (x, z, options = {}) => {
        this.car.reset(this.world.track, x, z, options.yaw ?? 0, {
          speed: options.speed,
          nitro: options.nitro ?? 1,
        });
        this.paused = false;
        this.thirdPersonCamera.snapTo(this.car.position, this.car.yaw, this.world.collisionWorld);
        this.world.updateEnvironment(this.car.position);
      },
      resetCar: () => this.resetCar(),
      getColliders: () => this.world.vehicleColliders.map((box) => ({ ...box })),
      getNpcs: () => this.world.npcs.snapshot(),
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

  /** R key: return to the gateway spawn with zeroed dynamics. */
  resetCar(): void {
    const spawn = this.world.spawn;
    this.car.reset(this.world.track, spawn.x, spawn.z, spawn.yaw, { speed: 0, nitro: 1 });
    this.paused = false;
    this.thirdPersonCamera.snapTo(this.car.position, this.car.yaw, this.world.collisionWorld);
    this.world.updateEnvironment(this.car.position);
  }

  private readonly fixedUpdate = (dt: number): void => {
    if (this.input.wasPressed('mute')) this.audio.toggleMute();
    if (this.input.wasPressed('map')) this.mapOpen = !this.mapOpen;
    if (this.input.wasPressed('mapClose') && this.mapOpen) this.mapOpen = false;
    if (this.mapOpen) {
      this.input.endFixedStep();
      return;
    }
    if (this.input.wasPressed('reset')) {
      this.resetCar();
      this.input.endFixedStep();
      return;
    }
    if (this.input.wasPressed('pause')) this.paused = !this.paused;
    if (this.paused) {
      this.input.endFixedStep();
      return;
    }

    this.controller.update();
    this.crashCooldown = Math.max(0, this.crashCooldown - dt);
    this.car.fixedUpdate(
      dt,
      this.controller.controls,
      this.world.track,
      this.world.vehicleColliders,
      this.world.bounds,
    );
    this.world.npcs.handleCarImpact(
      this.car.position.x,
      this.car.position.z,
      this.car.yaw,
      this.car.velocityX,
      this.car.velocityZ,
      this.car.speed,
    );
    // Only real impacts make a sound; leaning on a wall does not re-trigger it.
    if (this.car.collisionIds.length > 0) {
      this.world.onCarCollisions(
        this.car.collisionIds,
        this.car.incomingVelocityX,
        this.car.incomingVelocityZ,
      );
    }
    if (this.car.collisionImpact > 1.2 && this.crashCooldown <= 0) {
      this.audio.playCrash(clamp(this.car.collisionImpact / 12, 0.25, 1));
      this.crashCooldown = 0.22;
    }
    this.world.fixedUpdate(dt);
    this.input.endFixedStep();
  };

  private readonly renderFrame = (frameDt: number, alpha: number): void => {
    this.input.consumePointerDelta(this.pointerDelta);
    this.thirdPersonCamera.rotate(this.pointerDelta.x, this.pointerDelta.y);
    this.thirdPersonCamera.zoom(this.input.consumeWheelDelta());

    this.car.syncModel(alpha, frameDt);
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
      this.car.impact,
      this.world.collisionWorld,
    );
    this.world.updateEnvironment(this.focusPoint);

    this.audio.update({
      speedRatio: Math.abs(this.car.speed) / CONFIG.car.maxSpeed,
      throttle: this.car.throttleAmount,
      lateralSpeed: this.car.lateralSpeed,
      nitroActive: this.car.nitroActive,
      paused: this.paused,
      offRoad: this.car.surface !== 'road',
    });

    this.renderer.render(this.sceneManager.scene, this.thirdPersonCamera.camera);
    this.hud.update(this.buildHudState());
  };

  private headingDegrees(yaw: number): number {
    // Compass: 0° = north (-Z), 90° = east (+X). Forward = (sin yaw, cos yaw).
    const degrees = (Math.atan2(Math.sin(yaw), -Math.cos(yaw)) * 180) / Math.PI;
    return ((degrees % 360) + 360) % 360;
  }

  private overlayState(): HudOverlayState {
    if (this.paused) {
      return { kind: 'paused', title: 'PAUSED' };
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
      drifting: this.car.drifting,
      headingDeg: this.headingDegrees(this.car.yaw),
      yaw: this.car.yaw,
      x: this.focusPoint.x,
      z: this.focusPoint.z,
      surface: this.car.surface,
      overlay: this.overlayState(),
      mapOpen: this.mapOpen,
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
        drifting: car.drifting,
        surface: car.surface,
        impact: car.impact,
        collisions: car.collisions,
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
        drift: this.input.isDown('drift'),
        lookBack: this.input.isDown('lookBack'),
        pointerLocked: this.input.isPointerLocked,
      },
      paused: this.paused,
      mapOpen: this.mapOpen,
      audioMuted: this.audio.muted,
      world: {
        name: 'Riny Land',
        bounds: { ...world.bounds },
        edgeCount: world.track.edges.length,
        roadHalfWidth: world.track.halfWidth,
        roadY: world.track.roadY,
        terraceRows: world.rows.length,
        townhouseUnits: world.townhouseUnits,
        treeCount: world.streetscape.treeCount,
        bushCount: world.streetscape.bushCount,
        flowerCount: world.streetscape.flowerCount,
        treeSpecies: { ...world.streetscape.speciesCounts },
        parkedCarCount: world.streetscape.parkedCarCount,
        lampCount: world.lampCount,
        brokenLamps: world.brokenLampCount,
        npcCount: world.npcCount,
        npcHits: world.npcHits,
        npcTypes: 8,
        uniqueClothingColors: world.uniqueClothingColors,
        clothingPaletteSize: world.clothingPaletteSize,
        cameraColliderCount: world.collisionWorld.getBoxes().length,
        vehicleColliderCount: world.vehicleColliders.length,
        terrainHeightAtCar: world.terrain.getHeightAt(car.position.x, car.position.z),
        terrainHeightAtCamera: world.terrain.getHeightAt(cam.camera.position.x, cam.camera.position.z),
        spawn: { x: world.spawn.x, z: world.spawn.z, yaw: world.spawn.yaw },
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
