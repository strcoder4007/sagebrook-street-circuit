import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RingGeometry,
  RepeatWrapping,
  SRGBColorSpace,
} from 'three';
import { CONFIG } from '../config.ts';
import { clamp } from '../utils/MathUtils.ts';
import {
  ROADS,
  ROUNDABOUTS,
  distanceToRoundabout,
  distanceToSegment,
  type RoundaboutDef,
  type StraightRoadDef,
} from './Layout.ts';
import type { Terrain } from './Terrain.ts';

export type SurfaceKind = 'road' | 'pavement' | 'grass';

export interface SurfaceInfo {
  surface: SurfaceKind;
  /** Height of the driving surface at this point. */
  height: number;
}

export function createSurfaceInfo(): SurfaceInfo {
  return { surface: 'road', height: 0 };
}

export interface TrackPoint {
  x: number;
  z: number;
  tangentX: number;
  tangentZ: number;
  rightX: number;
  rightZ: number;
  lateral: number;
  progress: number;
  distance: number;
}

export function createTrackPoint(): TrackPoint {
  return {
    x: 0,
    z: 0,
    tangentX: 0,
    tangentZ: 1,
    rightX: -1,
    rightZ: 0,
    lateral: 0,
    progress: 0,
    distance: 0,
  };
}

export interface TrackFrame {
  x: number;
  z: number;
  tangentX: number;
  tangentZ: number;
  yaw: number;
}

export function createTrackFrame(): TrackFrame {
  return { x: 0, z: 0, tangentX: 0, tangentZ: 1, yaw: 0 };
}

/** One straight street segment (detected by lamps, NPC routes and the minimap). */
export interface StreetEdge {
  index: number;
  id: string;
  name: string;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  dirX: number;
  dirZ: number;
  rightX: number;
  rightZ: number;
  length: number;
  yaw: number;
  halfWidth: number;
  kerbWidth: number;
  sidewalkWidth: number;
}

interface TrackSegment {
  ax: number;
  az: number;
  dirX: number;
  dirZ: number;
  rightX: number;
  rightZ: number;
  length: number;
  cumulative: number;
}

const COLOR_ASPHALT_EDGE = new Color(0x44474b);
const COLOR_ASPHALT_MID = new Color(0x4c4f53);
const COLOR_ASPHALT_CENTER = new Color(0x525559);
const COLOR_KERB = new Color(0xd0cabe);
const COLOR_SIDEWALK = new Color(0xb9b3a7);
const COLOR_ROAD_WHITE = new Color(0xe9e6dc);
const COLOR_YELLOW = new Color(0xd8b23e);

function makeTexture(draw: (ctx: CanvasRenderingContext2D) => void): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  draw(ctx);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function createTarmacTexture(): CanvasTexture | null {
  return makeTexture((ctx) => {
    ctx.fillStyle = '#e6e6e6';
    ctx.fillRect(0, 0, 128, 128);
    let seed = 918273;
    const random = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 1400; i++) {
      const shade = Math.round(150 + random() * 100);
      ctx.fillStyle = `rgba(${shade}, ${shade}, ${shade}, ${0.18 + random() * 0.22})`;
      const size = random() < 0.85 ? 1 : 2;
      ctx.fillRect(Math.floor(random() * 128), Math.floor(random() * 128), size, size);
    }
  });
}

function createPavingTexture(): CanvasTexture | null {
  return makeTexture((ctx) => {
    ctx.fillStyle = '#f4f1ea';
    ctx.fillRect(0, 0, 128, 128);
    let seed = 4451;
    const random = (): number => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return seed / 4294967296;
    };
    const slabH = 32;
    const slabW = 64;
    for (let row = 0; row < 4; row++) {
      const offset = row % 2 === 0 ? 0 : slabW / 2;
      for (let col = -1; col < 3; col++) {
        const shade = Math.round(226 + random() * 22);
        ctx.fillStyle = `rgb(${shade}, ${shade - 3}, ${shade - 8})`;
        ctx.fillRect(offset + col * slabW + 1, row * slabH + 1, slabW - 2, slabH - 2);
      }
    }
    ctx.strokeStyle = 'rgba(140, 134, 124, 0.55)';
    ctx.lineWidth = 2;
    for (let row = 0; row <= 4; row++) {
      ctx.beginPath();
      ctx.moveTo(0, row * slabH);
      ctx.lineTo(128, row * slabH);
      ctx.stroke();
    }
  });
}

/**
 * Riny Land road network: every street from `Layout.ROADS` is rendered as an
 * asphalt strip with kerbs, pavements and lane markings, and the south-west
 * roundabout is rendered as a circulating ring with a paved island. The same
 * data drives `surfaceInfoAt` so physics and visuals agree.
 */
export class Track {
  readonly group = new Group();
  readonly halfWidth = CONFIG.track.halfWidth;
  readonly totalLength: number;
  readonly groundY: number;
  readonly roadY: number;
  readonly sidewalkY: number;
  readonly edges: StreetEdge[] = [];

  private readonly segments: TrackSegment[] = [];
  private readonly surfacePoint = createTrackPoint();
  private readonly terrain: Terrain;
  private tarmacTexture: CanvasTexture | null = null;
  private pavingTexture: CanvasTexture | null = null;
  private readonly extraDisposables: Array<{ dispose(): void }> = [];

  constructor(terrain: Terrain) {
    this.group.name = 'Track';
    this.terrain = terrain;
    this.groundY = terrain.getHeightAt(0, 0);
    this.roadY = this.groundY + CONFIG.track.roadLift;
    this.sidewalkY = this.groundY + CONFIG.track.sidewalkLift;

    this.buildEdges();
    this.buildSegments();

    let total = 0;
    for (const segment of this.segments) {
      segment.cumulative = total;
      total += segment.length;
    }
    this.totalLength = Math.max(1, total);

    this.buildSurfaceMeshes();
  }

  /** Sub-centimetre per-street pavement lift avoids z-fighting at shared corners. */
  sidewalkYForEdge(edgeIndex: number): number {
    return this.sidewalkY + (edgeIndex % 5) * 0.0016;
  }

  frameAt(progress: number, lateral: number, out: TrackFrame): void {
    const u = ((progress % 1) + 1) % 1;
    const distance = u * this.totalLength;
    let segment = this.segments[this.segments.length - 1]!;
    for (const candidate of this.segments) {
      if (distance < candidate.cumulative + candidate.length) {
        segment = candidate;
        break;
      }
    }
    const local = clamp(distance - segment.cumulative, 0, segment.length);
    out.x = segment.ax + segment.dirX * local + segment.rightX * lateral;
    out.z = segment.az + segment.dirZ * local + segment.rightZ * lateral;
    out.tangentX = segment.dirX;
    out.tangentZ = segment.dirZ;
    out.yaw = Math.atan2(segment.dirX, segment.dirZ);
  }

  closestPoint(x: number, z: number, out: TrackPoint): void {
    let bestDistanceSq = Infinity;
    let best: TrackSegment = this.segments[0]!;
    let bestT = 0;
    let bestX = 0;
    let bestZ = 0;

    for (const segment of this.segments) {
      const bx = segment.ax + segment.dirX * segment.length;
      const bz = segment.az + segment.dirZ * segment.length;
      const dx = bx - segment.ax;
      const dz = bz - segment.az;
      const t = clamp(
        ((x - segment.ax) * dx + (z - segment.az) * dz) / (segment.length * segment.length),
        0,
        1,
      );
      const px = segment.ax + dx * t;
      const pz = segment.az + dz * t;
      const ox = x - px;
      const oz = z - pz;
      const distanceSq = ox * ox + oz * oz;
      if (distanceSq < bestDistanceSq) {
        bestDistanceSq = distanceSq;
        best = segment;
        bestT = t;
        bestX = px;
        bestZ = pz;
      }
    }

    let progress = (best.cumulative + bestT * best.length) / this.totalLength;
    if (progress >= 1) progress -= 1;
    if (progress < 0) progress += 1;

    out.x = bestX;
    out.z = bestZ;
    out.tangentX = best.dirX;
    out.tangentZ = best.dirZ;
    out.rightX = best.rightX;
    out.rightZ = best.rightZ;
    out.lateral = (x - bestX) * best.rightX + (z - bestZ) * best.rightZ;
    out.progress = progress;
    out.distance = Math.sqrt(bestDistanceSq);
  }

  distanceToCenterline(x: number, z: number): number {
    this.closestPoint(x, z, this.surfacePoint);
    return this.surfacePoint.distance;
  }

  /** Signed clearance from the nearest paved surface (road, kerb, pavement). */
  pavedClearance(x: number, z: number): number {
    let clearance = Infinity;
    for (let i = 0; i < ROADS.length; i++) {
      const road = ROADS[i]!;
      const d = distanceToSegment(x, z, road.ax, road.az, road.bx, road.bz).distance;
      const clear = d - (road.halfWidth + road.kerbWidth + road.sidewalkWidth);
      if (clear < clearance) clearance = clear;
    }
    for (let i = 0; i < ROUNDABOUTS.length; i++) {
      const rb = ROUNDABOUTS[i]!;
      const outer = rb.radius + rb.halfWidth + rb.kerbWidth + rb.sidewalkWidth;
      const dist = Math.hypot(x - rb.x, z - rb.z);
      const clear = dist - outer;
      if (clear < clearance) clearance = clear;
    }
    return clearance;
  }

  /** Road, pavement or grass at a world point plus the matching ride height. */
  surfaceInfoAt(x: number, z: number, out: SurfaceInfo): void {
    let hasRoad = false;
    let hasPavement = false;
    for (let i = 0; i < ROADS.length; i++) {
      const road = ROADS[i]!;
      const d = distanceToSegment(x, z, road.ax, road.az, road.bx, road.bz).distance;
      if (d <= road.halfWidth) {
        hasRoad = true;
        break;
      }
      if (d <= road.halfWidth + road.kerbWidth + road.sidewalkWidth) hasPavement = true;
    }
    if (!hasRoad) {
      for (let i = 0; i < ROUNDABOUTS.length; i++) {
        const rb = ROUNDABOUTS[i]!;
        const d = distanceToRoundabout(x, z, rb);
        if (d <= rb.halfWidth) {
          hasRoad = true;
          break;
        }
        const radial = Math.hypot(x - rb.x, z - rb.z);
        if (d <= rb.halfWidth + rb.kerbWidth + rb.sidewalkWidth || radial < rb.radius - rb.halfWidth) {
          hasPavement = true;
        }
      }
    }
    if (hasRoad) {
      out.surface = 'road';
      out.height = this.roadY;
    } else if (hasPavement) {
      out.surface = 'pavement';
      out.height = this.sidewalkY;
    } else {
      out.surface = 'grass';
      out.height = this.terrain.getHeightAt(x, z);
    }
  }

  dispose(): void {
    this.group.traverse((object) => {
      if (object instanceof Mesh) {
        object.geometry.dispose();
        const material = object.material;
        if (Array.isArray(material)) {
          for (const item of material) item.dispose();
        } else {
          const map = (material as MeshStandardMaterial).map;
          material.dispose();
          map?.dispose();
        }
      }
    });
    for (const item of this.extraDisposables) item.dispose();
    this.extraDisposables.length = 0;
    this.tarmacTexture?.dispose();
    this.pavingTexture?.dispose();
    this.tarmacTexture = null;
    this.pavingTexture = null;
    this.group.removeFromParent();
    this.group.clear();
  }

  private buildEdges(): void {
    ROADS.forEach((road: StraightRoadDef, index: number) => {
      const dx = road.bx - road.ax;
      const dz = road.bz - road.az;
      const length = Math.hypot(dx, dz);
      if (length < 1e-4) return;
      const dirX = dx / length;
      const dirZ = dz / length;
      this.edges.push({
        index: this.edges.length,
        id: road.id,
        name: road.name,
        ax: road.ax,
        az: road.az,
        bx: road.bx,
        bz: road.bz,
        dirX,
        dirZ,
        rightX: -dirZ,
        rightZ: dirX,
        length,
        yaw: Math.atan2(dirX, dirZ),
        halfWidth: road.halfWidth,
        kerbWidth: road.kerbWidth,
        sidewalkWidth: road.sidewalkWidth,
      });
      void index;
    });
  }

  private buildSegments(): void {
    for (const edge of this.edges) {
      this.segments.push({
        ax: edge.ax,
        az: edge.az,
        dirX: edge.dirX,
        dirZ: edge.dirZ,
        rightX: edge.rightX,
        rightZ: edge.rightZ,
        length: edge.length,
        cumulative: 0,
      });
    }
    if (this.segments.length === 0) {
      this.segments.push({
        ax: 0,
        az: 0,
        dirX: 1,
        dirZ: 0,
        rightX: 0,
        rightZ: 1,
        length: 1,
        cumulative: 0,
      });
    }
  }

  private buildSurfaceMeshes(): void {
    const markingLift = CONFIG.track.markingLift;
    const paveBaseY = this.roadY - 0.006;

    this.tarmacTexture = createTarmacTexture();
    this.pavingTexture = createPavingTexture();

    const roadPositions: number[] = [];
    const roadColors: number[] = [];
    const roadUvs: number[] = [];
    const pavementPositions: number[] = [];
    const pavementColors: number[] = [];
    const pavementUvs: number[] = [];
    const markingPositions: number[] = [];
    const markingColors: number[] = [];

    const pushQuad = (
      positions: number[],
      colors: number[] | null,
      uvs: number[] | null,
      ax: number, az: number,
      bx: number, bz: number,
      cx: number, cz: number,
      dx: number, dz: number,
      y: number,
      color: Color,
      uvScale: number,
    ): void => {
      positions.push(
        ax, y, az, bx, y, bz, cx, y, cz,
        bx, y, bz, dx, y, dz, cx, y, cz,
      );
      if (colors) {
        colors.push(
          color.r, color.g, color.b, color.r, color.g, color.b, color.r, color.g, color.b,
          color.r, color.g, color.b, color.r, color.g, color.b, color.r, color.g, color.b,
        );
      }
      if (uvs) {
        for (const [x, z] of [[ax, az], [bx, bz], [cx, cz], [bx, bz], [dx, dz], [cx, cz]]) {
          uvs.push(x / uvScale, z / uvScale);
        }
      }
    };

    const pointOnEdge = (edge: StreetEdge, along: number, lateral: number): [number, number] => [
      edge.ax + edge.dirX * along + edge.rightX * lateral,
      edge.az + edge.dirZ * along + edge.rightZ * lateral,
    ];

    const addEdgeStrip = (
      positions: number[],
      colors: number[] | null,
      uvs: number[] | null,
      edge: StreetEdge,
      from: number,
      to: number,
      lateralA: number,
      lateralB: number,
      y: number,
      color: Color,
    ): void => {
      const [ax, az] = pointOnEdge(edge, from, lateralA);
      const [bx, bz] = pointOnEdge(edge, from, lateralB);
      const [cx, cz] = pointOnEdge(edge, to, lateralA);
      const [dx, dz] = pointOnEdge(edge, to, lateralB);
      pushQuad(positions, colors, uvs, ax, az, bx, bz, cx, cz, dx, dz, y, color, 5);
    };

    const roadBands: readonly (readonly [number, Color])[] = [
      [-1, COLOR_ASPHALT_EDGE],
      [-0.45, COLOR_ASPHALT_MID],
      [0, COLOR_ASPHALT_CENTER],
      [0.45, COLOR_ASPHALT_MID],
      [1, COLOR_ASPHALT_EDGE],
    ];

    for (const edge of this.edges) {
      const yRoad = this.roadY + (edge.index % 5) * 0.00022;
      const yPave = paveBaseY + (edge.index % 7) * 0.00006;
      const full = edge.halfWidth + edge.kerbWidth + edge.sidewalkWidth;

      // Pavement slab under everything on this street.
      addEdgeStrip(pavementPositions, pavementColors, pavementUvs, edge, 0, edge.length, -full, full, yPave, COLOR_SIDEWALK);
      // Kerb strips.
      for (const side of [-1, 1] as const) {
        const a = side * edge.halfWidth;
        const b = side * full;
        addEdgeStrip(pavementPositions, pavementColors, pavementUvs, edge, 0, edge.length, Math.min(a, b), Math.max(a, b), yPave + 0.0003, COLOR_KERB);
      }
      // Asphalt bands.
      for (let band = 0; band < roadBands.length - 1; band++) {
        const a = roadBands[band]![0] * edge.halfWidth;
        const b = roadBands[band + 1]![0] * edge.halfWidth;
        const color = roadBands[band]![1];
        addEdgeStrip(roadPositions, roadColors, roadUvs, edge, 0, edge.length, Math.min(a, b), Math.max(a, b), yRoad, color);
      }
      // Centre dashes (skip very short connector segments and ends near junctions).
      if (edge.length > 14) {
        const dashColor = edge.name.includes('Boulevard') || edge.name.includes('Arterial') ? COLOR_YELLOW : COLOR_ROAD_WHITE;
        const width = 0.14;
        const y = yRoad + markingLift;
        for (let along = 3; along + 2.2 < edge.length - 2; along += 5.8) {
          addEdgeStrip(markingPositions, markingColors, null, edge, along, along + 2.4, -width, width, y, dashColor);
        }
      }
    }

    // ---- Roundabout rings, islands and markings ----------------------------
    const ringPositions: number[] = [];
    const ringColors: number[] = [];
    const ringUvs: number[] = [];
    const ringPavePositions: number[] = [];
    const ringPaveColors: number[] = [];
    const ringPaveUvs: number[] = [];
    const segments = 56;
    for (const rb of ROUNDABOUTS) this.addRoundabout(rb, segments, ringPositions, ringColors, ringUvs, ringPavePositions, ringPaveColors, ringPaveUvs, markingPositions, markingColors, paveBaseY, markingLift);

    const roadMaterial = new MeshStandardMaterial({
      map: this.tarmacTexture ?? undefined,
      vertexColors: true,
      roughness: 0.94,
      metalness: 0,
    });
    const roadGeo = new BufferGeometry();
    roadGeo.setAttribute('position', new BufferAttribute(new Float32Array(roadPositions), 3));
    roadGeo.setAttribute('color', new BufferAttribute(new Float32Array(roadColors), 3));
    roadGeo.setAttribute('uv', new BufferAttribute(new Float32Array(roadUvs), 2));
    roadGeo.computeVertexNormals();
    const roadMesh = new Mesh(roadGeo, roadMaterial);
    roadMesh.name = 'Asphalt';
    roadMesh.receiveShadow = true;
    this.group.add(roadMesh);

    const pavementMaterial = new MeshStandardMaterial({
      map: this.pavingTexture ?? undefined,
      vertexColors: true,
      roughness: 0.95,
      metalness: 0,
    });
    const paveGeo = new BufferGeometry();
    const allPavePositions = [...pavementPositions, ...ringPavePositions];
    const allPaveColors = [...pavementColors, ...ringPaveColors];
    const allPaveUvs = [...pavementUvs, ...ringPaveUvs];
    paveGeo.setAttribute('position', new BufferAttribute(new Float32Array(allPavePositions), 3));
    paveGeo.setAttribute('color', new BufferAttribute(new Float32Array(allPaveColors), 3));
    paveGeo.setAttribute('uv', new BufferAttribute(new Float32Array(allPaveUvs), 2));
    paveGeo.computeVertexNormals();
    const pavementMesh = new Mesh(paveGeo, pavementMaterial);
    pavementMesh.name = 'Pavements';
    pavementMesh.receiveShadow = true;
    this.group.add(pavementMesh);

    // Roundabout asphalt ring + island paving use the same materials.
    const ringGeo = new BufferGeometry();
    ringGeo.setAttribute('position', new BufferAttribute(new Float32Array(ringPositions), 3));
    ringGeo.setAttribute('color', new BufferAttribute(new Float32Array(ringColors), 3));
    ringGeo.setAttribute('uv', new BufferAttribute(new Float32Array(ringUvs), 2));
    ringGeo.computeVertexNormals();
    const ringMesh = new Mesh(ringGeo, roadMaterial);
    ringMesh.name = 'RoundaboutRing';
    ringMesh.receiveShadow = true;
    this.group.add(ringMesh);

    const markingsMaterial = new MeshBasicMaterial({ vertexColors: true });
    const markingsGeo = new BufferGeometry();
    markingsGeo.setAttribute('position', new BufferAttribute(new Float32Array(markingPositions), 3));
    markingsGeo.setAttribute('color', new BufferAttribute(new Float32Array(markingColors), 3));
    const markingsMesh = new Mesh(markingsGeo, markingsMaterial);
    markingsMesh.name = 'RoadMarkings';
    this.group.add(markingsMesh);

    // Roundabout central islands: paved island + green planter.
    for (const rb of ROUNDABOUTS) {
      const islandOuter = rb.radius - rb.halfWidth;
      const grassMat = new MeshStandardMaterial({ color: 0x6f9558, roughness: 1 });
      this.extraDisposables.push(grassMat);
      const islandGeo = new RingGeometry(Math.max(0.5, islandOuter - 3.2), islandOuter - 0.3, 40);
      islandGeo.rotateX(-Math.PI / 2);
      const islandMesh = new Mesh(islandGeo, grassMat);
      islandMesh.position.set(rb.x, this.roadY + 0.035, rb.z);
      islandMesh.receiveShadow = true;
      this.group.add(islandMesh);
      this.extraDisposables.push(islandGeo);
      const centreGeo = new CircleGeometry(Math.max(0.4, islandOuter - 3.2), 36);
      centreGeo.rotateX(-Math.PI / 2);
      const centreMat = new MeshStandardMaterial({ color: 0xd8c98f, roughness: 0.95 });
      this.extraDisposables.push(centreMat, centreGeo);
      const centreMesh = new Mesh(centreGeo, centreMat);
      centreMesh.position.set(rb.x, this.roadY + 0.04, rb.z);
      this.group.add(centreMesh);
    }
  }

  private addRoundabout(
    rb: RoundaboutDef,
    segments: number,
    ringPositions: number[],
    ringColors: number[],
    ringUvs: number[],
    ringPavePositions: number[],
    ringPaveColors: number[],
    ringPaveUvs: number[],
    markingPositions: number[],
    markingColors: number[],
    paveBaseY: number,
    markingLift: number,
  ): void {
    const pushRingStrip = (
      positions: number[],
      colors: number[] | null,
      uvs: number[] | null,
      rInner: number,
      rOuter: number,
      y: number,
      color: Color,
    ): void => {
      for (let i = 0; i < segments; i++) {
        const a0 = (i / segments) * Math.PI * 2;
        const a1 = ((i + 1) / segments) * Math.PI * 2;
        const c0 = Math.cos(a0);
        const s0 = Math.sin(a0);
        const c1 = Math.cos(a1);
        const s1 = Math.sin(a1);
        const ax = rb.x + c0 * rInner, az = rb.z + s0 * rInner;
        const bx = rb.x + c0 * rOuter, bz = rb.z + s0 * rOuter;
        const cx = rb.x + c1 * rInner, cz = rb.z + s1 * rInner;
        const dx = rb.x + c1 * rOuter, dz = rb.z + s1 * rOuter;
        positions.push(ax, y, az, bx, y, bz, cx, y, cz, bx, y, bz, dx, y, dz, cx, y, cz);
        if (colors) {
          for (let k = 0; k < 6; k++) colors.push(color.r, color.g, color.b);
        }
        if (uvs) {
          for (const [px, pz] of [[ax, az], [bx, bz], [cx, cz], [bx, bz], [dx, dz], [cx, cz]]) {
            uvs.push(px / 5, pz / 5);
          }
        }
      }
    };
    const inner = rb.radius - rb.halfWidth;
    const outer = rb.radius + rb.halfWidth;
    const corridor = outer + rb.kerbWidth + rb.sidewalkWidth;
    const yPave = paveBaseY + 0.0004;
    const yRoad = this.roadY + 0.0014;
    pushRingStrip(ringPavePositions, ringPaveColors, ringPaveUvs, inner - rb.kerbWidth, corridor, yPave, COLOR_SIDEWALK);
    pushRingStrip(ringPavePositions, ringPaveColors, ringPaveUvs, inner - rb.kerbWidth, inner, yPave + 0.0003, COLOR_KERB);
    pushRingStrip(ringPositions, ringColors, ringUvs, inner, rb.radius, yRoad, COLOR_ASPHALT_MID);
    pushRingStrip(ringPositions, ringColors, ringUvs, rb.radius, outer, yRoad, COLOR_ASPHALT_CENTER);
    // Dashed centre circle.
    const yMark = yRoad + markingLift;
    const pulseCount = 28;
    for (let i = 0; i < pulseCount; i++) {
      const a0 = (i / pulseCount) * Math.PI * 2;
      const a1 = a0 + 0.11;
      const r0 = rb.radius - 0.09;
      const r1 = rb.radius + 0.09;
      const ax = rb.x + Math.cos(a0) * r0, az = rb.z + Math.sin(a0) * r0;
      const bx = rb.x + Math.cos(a0) * r1, bz = rb.z + Math.sin(a0) * r1;
      const cx = rb.x + Math.cos(a1) * r0, cz = rb.z + Math.sin(a1) * r0;
      const dx = rb.x + Math.cos(a1) * r1, dz = rb.z + Math.sin(a1) * r1;
      markingPositions.push(ax, yMark, az, bx, yMark, bz, cx, yMark, cz, bx, yMark, bz, dx, yMark, dz, cx, yMark, cz);
      for (let k = 0; k < 6; k++) markingColors.push(COLOR_ROAD_WHITE.r, COLOR_ROAD_WHITE.g, COLOR_ROAD_WHITE.b);
    }
  }
}
