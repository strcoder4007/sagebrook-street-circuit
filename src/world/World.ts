import { Group, Vector3, type BufferGeometry } from 'three';
import { CONFIG } from '../config';
import { CollisionWorld } from '../physics/CollisionWorld';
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

/** Distance from the street centerline to the centre of a terrace row. */
const ROW_OFFSET =
  CONFIG.track.halfWidth +
  CONFIG.track.kerbWidth +
  CONFIG.track.sidewalkWidth +
  CONFIG.track.terraceSetback +
  TOWNHOUSE_DEPTH / 2;

export interface WorldOptions {
  shadowMapSize?: number;
}

/** Clearance from a junction centre so rows never collide with the cross street. */
const OUTER_CORNER_CLEARANCE =
  CONFIG.track.halfWidth + CONFIG.track.kerbWidth + CONFIG.track.sidewalkWidth + 0.28;
const INNER_CORNER_CLEARANCE = ROW_OFFSET + TOWNHOUSE_DEPTH / 2 + 0.08;

const ROW_STYLES: readonly TownhouseStyleName[] = ['redbrick', 'cream', 'stock', 'umber'];

/**
 * Composes terrain, atmosphere, the orthogonal grid circuit, dense terrace
 * rows on every street edge, trees/lamps and camera-blocking colliders.
 */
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
  private readonly terraceGeometries: BufferGeometry[];

  constructor(options: WorldOptions = {}) {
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
    // Bake every townhouse into a handful of material-bucketed meshes.
    this.terraceGeometries = mergeStaticGroup(terraces);

    this.streetscape = new Streetscape(this.track, this.terrain, this.rows);
    this.group.add(this.streetscape.group);

    // Start on the grid a few metres before the start/finish gantry.
    this.carStartProgress = (1 - CONFIG.car.startOffset / this.track.totalLength) % 1;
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

  /**
   * Packs terraces along both sides of every grid street. Corner clearances
   * differ for the inside and outside of each 90° turn so perpendicular rows
   * never interpenetrate.
   */
  private createTerraceRows(): TerraceRow[] {
    const edges = this.track.edges;
    const count = edges.length;
    const rows: TerraceRow[] = [];

    for (let i = 0; i < count; i++) {
      const edge = edges[i]!;
      const previous = edges[(i - 1 + count) % count]!;
      const next = edges[(i + 1) % count]!;

      // Which side of this edge is on the inside of the turn at each endpoint?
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
        // Local +Z (the facade) must face back toward the street.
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
