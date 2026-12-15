import { Group, Vector3 } from 'three';
import { CONFIG } from '../config';
import { CollisionWorld, type BoxCollider } from '../physics/CollisionWorld';
import { BreakableLamps } from './BreakableLamps';
import { CityDistrict } from './CityBuildings';
import { Environment } from './Environment';
import { CITY_BOUNDS, type CityBounds } from './Layout';
import { NPCManager } from './NPCs';
import type { MinimapBuilding, MinimapData } from '../ui/Minimap';
import { Streetscape } from './Streetscape';
import { Terrain, baseTerrainHeight, type TerrainPad } from './Terrain';
import { Track } from './Track';

export interface WorldOptions {
  shadowMapSize?: number;
}

/**
 * Riny Land world: terrain, atmosphere, the traced real-city street network,
 * named parks and landmark buildings, streetscape, breakable lamp posts, the
 * RINY LAND gateway and the rectangular stone city-limit wall.
 */
export class World {
  readonly group = new Group();
  readonly terrain: Terrain;
  readonly environment: Environment;
  readonly track: Track;
  readonly streetscape: Streetscape;
  readonly city: CityDistrict;
  readonly lamps: BreakableLamps;
  readonly npcs: NPCManager;
  /** Camera-ray obstacles (city buildings). */
  readonly collisionWorld: CollisionWorld;
  /** Live car obstacles: buildings, props, parked cars and intact lamps. */
  readonly vehicleColliders: BoxCollider[];
  readonly bounds: CityBounds = { ...CITY_BOUNDS };
  readonly spawn = { x: CONFIG.car.spawnX, z: CONFIG.car.spawnZ, yaw: CONFIG.car.spawnYaw };
  /** Legacy terrace rows (the traced city uses CityDistrict buildings instead). */
  readonly rows: readonly unknown[] = [];

  constructor(options: WorldOptions = {}) {
    this.group.name = 'RinyLand';

    const baseHeight = baseTerrainHeight(0, 0);
    const pads: TerrainPad[] = [
      {
        x: 0,
        z: 0,
        radius: CONFIG.world.townPadRadius,
        blend: CONFIG.world.townPadBlend,
        height: baseHeight,
        dirt: false,
      },
    ];
    this.terrain = new Terrain(pads);
    this.group.add(this.terrain.mesh);

    this.environment = new Environment(options.shadowMapSize ?? 2048);
    this.group.add(this.environment.group);

    this.track = new Track(this.terrain);
    this.group.add(this.track.group);

    this.collisionWorld = new CollisionWorld((x, z) => this.terrain.getHeightAt(x, z));

    this.city = new CityDistrict(this.track);
    this.group.add(this.city.group);
    for (const collider of this.city.cameraColliders) {
      this.collisionWorld.addBox(collider);
    }

    this.streetscape = new Streetscape(this.track, this.terrain, {
      reservedBoxes: this.city.reservedBoxes,
      reservedCircles: this.city.reservedCircles,
    });
    this.group.add(this.streetscape.group);

    this.lamps = new BreakableLamps(this.track);
    this.group.add(this.lamps.group);

    this.npcs = new NPCManager(this.track);
    this.group.add(this.npcs.group);

    // The rectangular city limit is solved analytically in resolveCarCollisions;
    // the visible stone wall stands just outside CITY_BOUNDS.
    this.vehicleColliders = [
      ...this.city.colliders.map((box) => ({ ...box })),
      ...this.streetscape.vehicleColliders,
      ...this.lamps.colliders,
    ];
  }

  get terraceCount(): number {
    return this.rows.length;
  }

  get townhouseUnits(): number {
    return 0;
  }

  get lampCount(): number {
    return this.lamps.lampCount;
  }

  get brokenLampCount(): number {
    return this.lamps.brokenCount;
  }

  get npcCount(): number {
    return this.npcs.npcCount;
  }

  get npcHits(): number {
    return this.npcs.hitCount;
  }

  get uniqueClothingColors(): number {
    return this.npcs.uniqueClothingColorCount;
  }

  get clothingPaletteSize(): number {
    return this.npcs.clothingPaletteSize;
  }

  /** Breaks any breakable lamp colliders touched this step and removes them from the obstacle list. */
  onCarCollisions(colliderIds: readonly string[], velocityX: number, velocityZ: number): void {
    for (const id of colliderIds) {
      if (!id.startsWith('lamp-')) continue;
      if (!this.lamps.breakFromCollider(id, velocityX, velocityZ)) continue;
      const index = this.vehicleColliders.findIndex((box) => box.id === id);
      if (index >= 0) this.vehicleColliders.splice(index, 1);
    }
  }

  fixedUpdate(dt: number): void {
    this.lamps.fixedUpdate(dt);
    this.npcs.fixedUpdate(dt);
  }

  /** Static geometry snapshot for the HUD minimap. */
  getMinimapData(): MinimapData {
    const buildings: MinimapBuilding[] = [];
    for (const b of this.city.colliders) {
      if (
        b.id.startsWith('park-sign') ||
        b.id.startsWith('park-fence') ||
        b.id.startsWith('lake-bank') ||
        b.id.startsWith('roundabout-planter')
      ) {
        continue;
      }
      buildings.push({
        id: b.id,
        x: b.centerX,
        z: b.centerZ,
        halfWidth: b.halfWidth,
        halfDepth: b.halfDepth,
        rotation: b.rotation,
      });
    }
    return {
      edges: this.track.edges.map((edge) => ({
        ax: edge.ax,
        az: edge.az,
        bx: edge.bx,
        bz: edge.bz,
      })),
      buildings,
    };
  }

  updateEnvironment(focus: Vector3): void {
    this.environment.update(focus);
  }

  dispose(): void {
    this.npcs.dispose();
    this.lamps.dispose();
    this.city.dispose();
    this.streetscape.dispose();
    this.collisionWorld.clear();
    this.vehicleColliders.length = 0;
    this.track.dispose();
    this.terrain.dispose();
    this.environment.dispose();
    this.group.removeFromParent();
    this.group.clear();
  }
}
