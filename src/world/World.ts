import { Group, Vector3 } from 'three';
import { CONFIG } from '../config';
import { CollisionWorld } from '../physics/CollisionWorld';
import { Environment } from './Environment';
import { Streetscape } from './Streetscape';
import { Terrain, baseTerrainHeight, type TerrainPad } from './Terrain';
import { Track } from './Track';
import {
  TOWNHOUSE_DEPTH,
  TerraceRow,
  TownhouseKit,
  type TownhouseStyleName,
} from './Townhouse';

interface RowSpec {
  id: string;
  x: number;
  z: number;
  rotation: number;
  units: number;
  style: TownhouseStyleName;
  variation: number;
}

/** Distance from the track centerline to the centre of a terrace row. */
const ROW_OFFSET =
  CONFIG.track.halfWidth +
  CONFIG.track.sidewalkWidth +
  CONFIG.track.terraceSetback +
  TOWNHOUSE_DEPTH / 2;

const SOUTH_Z = 58;
const NORTH_Z = -66;
const EAST_X = 82;
const WEST_X = -82;

/**
 * Terraced rows aligned to the circuit's four straights. Local +Z is the
 * facade, so rotations turn every front door toward the road.
 */
const ROW_LAYOUT: readonly RowSpec[] = [
  { id: 'south-outer', x: -3, z: SOUTH_Z + ROW_OFFSET, rotation: Math.PI, units: 9, style: 'redbrick', variation: 0 },
  { id: 'south-inner', x: 15, z: SOUTH_Z - ROW_OFFSET, rotation: 0, units: 6, style: 'cream', variation: 1 },
  { id: 'east-outer', x: EAST_X + ROW_OFFSET, z: -11, rotation: -Math.PI / 2, units: 5, style: 'stock', variation: 2 },
  { id: 'east-inner', x: EAST_X - ROW_OFFSET, z: -19, rotation: Math.PI / 2, units: 4, style: 'umber', variation: 3 },
  { id: 'north-outer', x: -10, z: NORTH_Z - ROW_OFFSET, rotation: 0, units: 6, style: 'stock', variation: 4 },
  { id: 'north-inner', x: -38, z: NORTH_Z + ROW_OFFSET, rotation: Math.PI, units: 5, style: 'redbrick', variation: 5 },
  { id: 'west-outer', x: WEST_X - ROW_OFFSET, z: 11, rotation: Math.PI / 2, units: 5, style: 'redbrick', variation: 6 },
  { id: 'west-inner', x: WEST_X + ROW_OFFSET, z: 11, rotation: -Math.PI / 2, units: 4, style: 'cream', variation: 7 },
];

/** Composes terrain, atmosphere, street circuit, London terraces and streetscape. */
export class World {
  readonly group = new Group();
  readonly terrain: Terrain;
  readonly environment: Environment;
  readonly track: Track;
  readonly streetscape: Streetscape;
  readonly rows: TerraceRow[];
  readonly collisionWorld: CollisionWorld;
  readonly carStartProgress: number;
  readonly carStartLateral = CONFIG.car.startLateral;

  private readonly townhouseKit: TownhouseKit;

  constructor() {
    this.group.name = 'World';

    const pad: TerrainPad = {
      x: 0,
      z: 0,
      radius: CONFIG.world.townPadRadius,
      blend: CONFIG.world.townPadBlend,
      height: baseTerrainHeight(0, 0),
      dirt: false,
    };
    this.terrain = new Terrain([pad]);
    this.group.add(this.terrain.mesh);

    this.environment = new Environment();
    this.group.add(this.environment.group);

    this.track = new Track(this.terrain);
    this.group.add(this.track.group);

    this.collisionWorld = new CollisionWorld((x, z) => this.terrain.getHeightAt(x, z));

    const terraces = new Group();
    terraces.name = 'Terraces';
    this.group.add(terraces);
    this.townhouseKit = new TownhouseKit();
    this.rows = ROW_LAYOUT.map((spec) => {
      const row = new TerraceRow(this.townhouseKit, {
        ...spec,
        y: this.terrain.getHeightAt(spec.x, spec.z) + CONFIG.track.sidewalkLift,
      });
      terraces.add(row.group);
      this.collisionWorld.addBox(row.collider);
      return row;
    });

    this.streetscape = new Streetscape(this.track, this.terrain);
    this.group.add(this.streetscape.group);

    // Start on the grid a few metres before the start/finish gantry.
    this.carStartProgress = (1 - CONFIG.car.startOffset / this.track.totalLength) % 1;
  }

  get townhouseUnits(): number {
    let total = 0;
    for (const row of this.rows) total += row.units;
    return total;
  }

  updateEnvironment(focus: Vector3): void {
    this.environment.update(focus);
  }

  dispose(): void {
    this.streetscape.dispose();
    this.townhouseKit.dispose();
    this.rows.length = 0;
    this.collisionWorld.clear();
    this.track.dispose();
    this.terrain.dispose();
    this.environment.dispose();
    this.group.removeFromParent();
    this.group.clear();
  }
}
