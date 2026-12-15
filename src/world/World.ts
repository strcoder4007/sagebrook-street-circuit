import { Group, Vector3, type BufferGeometry } from 'three';
import { CONFIG } from '../config';
import { CollisionWorld, type BoxCollider } from '../physics/CollisionWorld';
import { mergeStaticGroup } from '../utils/StaticMerge';
import { BreakableLamps } from './BreakableLamps';
import { Bridges } from './Bridges';
import { CityDistrict } from './CityBuildings';
import { Environment } from './Environment';
import { CANAL, POND_PAD_DEPTH, PONDS, ROW_GAPS } from './Layout';
import { NPCManager } from './NPCs';
import type { MinimapBuilding, MinimapData } from '../ui/Minimap';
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

interface AlongInterval {
  from: number;
  to: number;
}

/**
 * Riny Land world: terrain, atmosphere, the 12-street town grid, packed
 * terrace rows (with gaps for the Town Square and the curved Crescent), the
 * CityDistrict landmarks/towers/apartments/chapel, detailed streetscape,
 * grove of trees, parked cars, breakable lamp posts, the RINY LAND gateway
 * and the circular stone map boundary.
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
  readonly bridges: Bridges;
  readonly rows: TerraceRow[];
  /** Camera-ray obstacles (terrace rows + new city buildings). */
  readonly collisionWorld: CollisionWorld;
  /** Live car obstacles: rows, city buildings, props, parked cars and intact lamps. */
  readonly vehicleColliders: BoxCollider[];
  readonly boundaryRadius = CONFIG.world.boundaryRadius;
  readonly spawn = { x: CONFIG.car.spawnX, z: CONFIG.car.spawnZ, yaw: CONFIG.car.spawnYaw };

  private readonly townhouseKit: TownhouseKit;
  private readonly terraceGeometries: BufferGeometry[];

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
    // Ring canal basin: overlapping negative pads form a winding water channel.
    for (let i = 0; i < CANAL.pads; i++) {
      const angle = (i / CANAL.pads) * Math.PI * 2;
      pads.push({
        x: CANAL.cx + Math.cos(angle) * CANAL.radius,
        z: CANAL.cz + Math.sin(angle) * CANAL.radius,
        radius: CANAL.padRadius,
        blend: CANAL.padBlend,
        height: baseHeight - CANAL.padDepth,
        dirt: true,
      });
    }
    // Natural basin beneath each outer-district pond.
    for (const pond of PONDS) {
      pads.push({
        x: pond.x,
        z: pond.z,
        radius: pond.r * 0.9,
        blend: 5,
        height: baseHeight - POND_PAD_DEPTH,
        dirt: true,
      });
    }
    this.terrain = new Terrain(pads);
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

    this.city = new CityDistrict(this.track);
    this.group.add(this.city.group);
    for (const collider of this.city.cameraColliders) {
      this.collisionWorld.addBox(collider);
    }

    this.bridges = new Bridges(this.track);
    this.group.add(this.bridges.group);

    this.streetscape = new Streetscape(this.track, this.terrain, this.rows, {
      reservedBoxes: this.city.reservedBoxes,
      reservedCircles: this.city.reservedCircles,
    });
    this.group.add(this.streetscape.group);

    this.lamps = new BreakableLamps(this.track);
    this.group.add(this.lamps.group);

    this.npcs = new NPCManager(this.track);
    this.group.add(this.npcs.group);

    // The circular safety boundary is solved analytically in resolveCarCollisions;
    // the visible stone wall stands just outside CONFIG.world.boundaryRadius.
    this.vehicleColliders = [
      ...this.rows.map((row) => ({ ...row.collider })),
      ...this.city.colliders.map((box) => ({ ...box })),
      ...this.bridges.colliders.map((box) => ({ ...box })),
      ...this.streetscape.vehicleColliders,
      ...this.lamps.colliders,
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

  get lampCount(): number {
    return this.lamps.lampCount;
  }

  get brokenLampCount(): number {
    return this.lamps.brokenCount;
  }

  get npcCount(): number {
    return this.npcs.npcCount;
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
    for (const row of this.rows) {
      const b = row.collider;
      buildings.push({
        id: b.id,
        x: b.centerX,
        z: b.centerZ,
        halfWidth: b.halfWidth,
        halfDepth: b.halfDepth,
        rotation: b.rotation,
      });
    }
    for (const b of this.city.colliders) {
      if (
        b.id.startsWith('town-hall-tower') ||
        b.id.startsWith('park-arch') ||
        b.id.startsWith('canal-wall') ||
        b.id.startsWith('pond-bank') ||
        b.id.startsWith('pond-sign') ||
        b.id.startsWith('warehouse-container')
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
    this.bridges.dispose();
    this.city.dispose();
    this.streetscape.dispose();
    for (const geometry of this.terraceGeometries) geometry.dispose();
    this.terraceGeometries.length = 0;
    for (const row of this.rows) row.dispose();
    this.rows.length = 0;
    this.townhouseKit.dispose();
    this.collisionWorld.clear();
    this.vehicleColliders.length = 0;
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
        let intervals: AlongInterval[] = [
          { from: clearanceStart, to: edge.length - clearanceEnd },
        ];
        for (const gap of ROW_GAPS) {
          if (gap.edgeIndex !== edge.index || gap.side !== side) continue;
          const nextIntervals: AlongInterval[] = [];
          for (const interval of intervals) {
            if (gap.to <= interval.from || gap.from >= interval.to) {
              nextIntervals.push(interval);
              continue;
            }
            if (gap.from > interval.from) nextIntervals.push({ from: interval.from, to: gap.from });
            if (gap.to < interval.to) nextIntervals.push({ from: gap.to, to: interval.to });
          }
          intervals = nextIntervals;
        }

        const segments: Array<{ from: number; units: number; id: string }> = [];
        for (const interval of intervals) {
          const available = interval.to - interval.from;
          const units = Math.floor(available / TOWNHOUSE_WIDTH);
          if (units < 1) continue;
          segments.push({ from: interval.from, units, id: '' });
        }
        segments.forEach((segment, segmentIndex) => {
          const interval = intervals.find(
            (candidate) => candidate.from === segment.from,
          )!;
          const available = interval.to - interval.from;
          const used = segment.units * TOWNHOUSE_WIDTH;
          const centerAlong = interval.from + (available - used) / 2 + used / 2;
          const centerX =
            edge.ax + edge.dirX * centerAlong + edge.rightX * side * ROW_OFFSET;
          const centerZ =
            edge.az + edge.dirZ * centerAlong + edge.rightZ * side * ROW_OFFSET;
          const rotation =
            side > 0
              ? Math.atan2(edge.dirZ, -edge.dirX)
              : Math.atan2(-edge.dirZ, edge.dirX);

          const style = ROW_STYLES[(i * 2 + (side > 0 ? 0 : 1)) % ROW_STYLES.length]!;
          const baseId = `terrace-${edge.index}-${side > 0 ? 'right' : 'left'}`;
          const id = segments.length > 1 ? `${baseId}-${segmentIndex + 1}` : baseId;
          rows.push(
            new TerraceRow(this.townhouseKit, {
              id,
              x: centerX,
              y: this.track.sidewalkYForEdge(edge.index),
              z: centerZ,
              rotation,
              units: segment.units,
              style,
              variation: i + (side > 0 ? 0 : 2) + segmentIndex,
            }),
          );
        });
      }
    }

    return rows;
  }
}
