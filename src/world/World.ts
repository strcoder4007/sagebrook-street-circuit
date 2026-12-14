import { Group, Vector3, type BufferGeometry } from 'three';
import { CONFIG } from '../config';
import { CollisionWorld, type BoxCollider } from '../physics/CollisionWorld';
import { mergeStaticGroup } from '../utils/StaticMerge';
import { Environment } from './Environment';
import { Streetscape } from './Streetscape';
import { Terrain, baseTerrainHeight, type TerrainPad } from './Terrain';
import { Track } from './Track';
import {
  TOWNHOUSE_DEPTH,
  TOWNHOUSE_WIDTH,
  TerraceRow,
  TownhouseKit,
  type TownhouseStyleName,
} from './Townhouse';

export interface WorldOptions {
  shadowMapSize?: number;
}


/** Distance from the street centerline to the centre of a terrace row. */
const ROW_OFFSET =
  CONFIG.track.halfWidth +
  CONFIG.track.kerbWidth +
  CONFIG.track.sidewalkWidth +
  CONFIG.track.terraceSetback +
  TOWNHOUSE_DEPTH / 2;

const OUTER_CORNER_CLEARANCE =
  CONFIG.track.halfWidth + CONFIG.track.kerbWidth + CONFIG.track.sidewalkWidth + 0.28;
const INNER_CORNER_CLEARANCE = ROW_OFFSET + TOWNHOUSE_DEPTH / 2 + 0.08;
const ROW_STYLES: readonly TownhouseStyleName[] = ['redbrick', 'cream', 'stock', 'umber'];

/**
 * Riny Land world: terrain, atmosphere, the 12-street grid, 22 packed terrace
 * rows, detailed streetscape, trees, parked cars, the RINY LAND gateway and
 * the circular stone map boundary. Camera ray blockers are just the house rows;
 * `vehicleColliders` adds every tree, lamp, prop, parked car and gateway post
 * for free-roam car collisions.
 */
export class World {
  readonly group = new Group();
  readonly terrain: Terrain;
  readonly environment: Environment;
  readonly track: Track;
  readonly streetscape: Streetscape;
  readonly rows: TerraceRow[];
  /** Camera-ray obstacles (terrace rows). */
  readonly collisionWorld: CollisionWorld;
  /** All static obstacles the car can hit, including trees, props and parked cars. */
  readonly vehicleColliders: readonly BoxCollider[];
  readonly boundaryRadius = CONFIG.world.boundaryRadius;
  readonly spawn = { x: CONFIG.car.spawnX, z: CONFIG.car.spawnZ, yaw: CONFIG.car.spawnYaw };

  private readonly townhouseKit: TownhouseKit;
  private readonly terraceGeometries: BufferGeometry[];

  constructor(options: WorldOptions = {}) {
    this.group.name = 'RinyLand';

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

    this.environment = new Environment(options.shadowMapSize ?? 2048);
    this.group.add(this.environment.group);

    this.track = new Track(this.terrain);
    this.group.add(this.track.group);

    this.collisionWorld = new CollisionWorld((x, z) => this.terrain.getHeightAt(x, z));

    const terraces = new Group();
    terraces.name = 'Terraces';
    this.group.add(terraces);
    this.townhouseKit = new TownhouseKit();
    this.rows = this.createTerraceRows();
    for (const row of this.rows) {
      terraces.add(row.group);
      this.collisionWorld.addBox(row.collider);
    }
    this.terraceGeometries = mergeStaticGroup(terraces);

    this.streetscape = new Streetscape(this.track, this.terrain, this.rows);
    this.group.add(this.streetscape.group);

    // The circular safety boundary is solved analytically in resolveCarCollisions;
    // the visible stone wall stands just outside CONFIG.world.boundaryRadius.
    this.vehicleColliders = [
      ...this.rows.map((row) => ({ ...row.collider })),
      ...this.streetscape.vehicleColliders,
    ];
  }

  get terraceCount(): number {
    return this.rows.length;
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
    for (const geometry of this.terraceGeometries) geometry.dispose();
    this.terraceGeometries.length = 0;
    for (const row of this.rows) row.dispose();
    this.rows.length = 0;
    this.townhouseKit.dispose();
    this.collisionWorld.clear();
    this.track.dispose();
    this.terrain.dispose();
    this.environment.dispose();
    this.group.removeFromParent();
    this.group.clear();
  }

  private createTerraceRows(): TerraceRow[] {
    const edges = this.track.edges;
    const count = edges.length;
    const rows: TerraceRow[] = [];

    for (let i = 0; i < count; i++) {
      const edge = edges[i]!;
      const previous = edges[(i - 1 + count) % count]!;
      const next = edges[(i + 1) % count]!;

      const turnsLeftAtStart = edge.dirX * previous.rightX + edge.dirZ * previous.rightZ < 0;
      const turnsLeftAtEnd = next.dirX * edge.rightX + next.dirZ * edge.rightZ < 0;
      const innerSideAtStart = turnsLeftAtStart ? 1 : -1;
      const innerSideAtEnd = turnsLeftAtEnd ? -1 : 1;

      for (const side of [-1, 1] as const) {
        const clearanceStart =
          side === innerSideAtStart ? INNER_CORNER_CLEARANCE : OUTER_CORNER_CLEARANCE;
        const clearanceEnd =
          side === innerSideAtEnd ? INNER_CORNER_CLEARANCE : OUTER_CORNER_CLEARANCE;
        const available = edge.length - clearanceStart - clearanceEnd;
        const units = Math.floor(available / TOWNHOUSE_WIDTH);
        if (units < 1) continue;

        const used = units * TOWNHOUSE_WIDTH;
        const centerAlong = clearanceStart + (available - used) / 2 + used / 2;
        const centerX =
          edge.ax + edge.dirX * centerAlong + edge.rightX * side * ROW_OFFSET;
        const centerZ =
          edge.az + edge.dirZ * centerAlong + edge.rightZ * side * ROW_OFFSET;
        const rotation =
          side > 0
            ? Math.atan2(edge.dirZ, -edge.dirX)
            : Math.atan2(-edge.dirZ, edge.dirX);

        const style = ROW_STYLES[(i * 2 + (side > 0 ? 0 : 1)) % ROW_STYLES.length]!;
        rows.push(
          new TerraceRow(this.townhouseKit, {
            id: `terrace-${edge.index}-${side > 0 ? 'right' : 'left'}`,
            x: centerX,
            y: this.track.sidewalkYForEdge(edge.index),
            z: centerZ,
            rotation,
            units,
            style,
            variation: i + (side > 0 ? 0 : 2),
          }),
        );
      }
    }

    return rows;
  }
}
