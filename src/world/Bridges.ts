import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BoxCollider } from '../physics/CollisionWorld';
import { makeBoxCollider } from '../physics/carCollision';
import {
  BRIDGES,
  bridgeDeckHalf,
  bridgeElevation,
  type BridgeDef,
} from './Layout';
import type { Track } from './Track';

interface GeoBucket {
  positions: number[];
  colors: number[];
}

const COLOR_ASPHALT = new Color(0x4b4f54);
const COLOR_ASPHALT_EDGE = new Color(0x43474c);
const COLOR_SIDEWALK = new Color(0xb9b3a7);
const COLOR_KERB = new Color(0xd0cabe);
const COLOR_STONE = new Color(0xaaa191);
const COLOR_STONE_DARK = new Color(0x8d8577);
const COLOR_STONE_CAP = new Color(0xc5bcab);
const COLOR_YELLOW = new Color(0xd8b23e);
const COLOR_WHITE = new Color(0xe9e6dc);
const COLOR_PIER = new Color(0x958c7c);

/**
 * Builds the four stone-arch bridges that carry the avenues over the ring
 * canal. The entire bridge system (decks, parapets, piers, markings) is baked
 * into one vertex-coloured mesh = a single draw call; each bridge also owns two
 * parapet colliders so the Hilux cannot drive off the side.
 */
export class Bridges {
  readonly group = new Group();
  readonly colliders: BoxCollider[] = [];

  private readonly geometries: BufferGeometry[] = [];
  private readonly material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0,
    flatShading: true,
    side: DoubleSide,
  });

  constructor(track: Track) {
    this.group.name = 'Bridges';
    const baseY = track.roadY;
    const deckParts: BufferGeometry[] = [];

    for (const bridge of BRIDGES) {
      const bucket: GeoBucket = { positions: [], colors: [] };
      this.buildBridgeGeometry(bridge, bucket, baseY);
      const deckGeometry = new BufferGeometry();
      deckGeometry.setAttribute('position', new BufferAttribute(new Float32Array(bucket.positions), 3));
      deckGeometry.setAttribute('color', new BufferAttribute(new Float32Array(bucket.colors), 3));
      deckGeometry.computeVertexNormals();
      deckGeometry.deleteAttribute('uv');
      deckParts.push(deckGeometry);
      this.addParapetColliders(bridge, baseY);
    }

    const merged = mergeGeometries(deckParts, false);
    for (const part of deckParts) part.dispose();
    if (!merged) throw new Error('Failed to merge bridge geometry');
    merged.computeBoundingSphere();
    this.geometries.push(merged);
    const mesh = new Mesh(merged, this.material);
    mesh.name = 'StoneArchBridges';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
  }

  dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    this.geometries.length = 0;
    this.material.dispose();
    this.colliders.length = 0;
    this.group.removeFromParent();
    this.group.clear();
  }

  private addParapetColliders(bridge: BridgeDef, baseY: number): void {
    const deckHalf = bridgeDeckHalf(bridge);
    const lateral = deckHalf + 0.28;
    for (const side of [-1, 1] as const) {
      if (bridge.axis === 'x') {
        this.colliders.push(
          makeBoxCollider(
            `${bridge.id}-parapet-${side > 0 ? 'south' : 'north'}`,
            bridge.x,
            bridge.z + side * lateral,
            bridge.halfLength,
            0.3,
            0,
            baseY - 3,
            baseY + bridge.archHeight + 2.4,
          ),
        );
      } else {
        this.colliders.push(
          makeBoxCollider(
            `${bridge.id}-parapet-${side > 0 ? 'east' : 'west'}`,
            bridge.x + side * lateral,
            bridge.z,
            bridge.halfLength,
            0.3,
            Math.PI / 2,
            baseY - 3,
            baseY + bridge.archHeight + 2.4,
          ),
        );
      }
    }
  }

  /** Adds world-space geometry for one bridge into a vertex-coloured bucket. */
  private buildBridgeGeometry(bridge: BridgeDef, bucket: GeoBucket, baseY: number): void {
    const cos = bridge.axis === 'x' ? 1 : 0;
    const sin = bridge.axis === 'x' ? 0 : 1;
    // Local (along, up, lateral) -> world (x,y,z); base y = roadY.
    const wx = (along: number, lateral: number): number =>
      bridge.x + along * cos + lateral * sin;
    const wz = (along: number, lateral: number): number =>
      bridge.z - along * sin + lateral * cos;
    const deckHalf = bridgeDeckHalf(bridge);
    const roadHalf = bridge.roadHalfWidth;
    const halfL = bridge.halfLength;

    const pushTri = (
      ax: number, ay: number, az: number,
      bx: number, by: number, bz: number,
      cx: number, cy: number, cz: number,
      color: Color,
    ): void => {
      bucket.positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      for (let i = 0; i < 3; i++) bucket.colors.push(color.r, color.g, color.b);
    };
    const pushQuad = (
      ax: number, ay: number, az: number,
      bx: number, by: number, bz: number,
      cx: number, cy: number, cz: number,
      dx: number, dy: number, dz: number,
      color: Color,
    ): void => {
      pushTri(ax, ay, az, bx, by, bz, cx, cy, cz, color);
      pushTri(bx, by, bz, dx, dy, dz, cx, cy, cz, color);
    };

    // Horizontal strip following the arch between lateralA..lateralB (local coords).
    const addDeckStrip = (
      lateralA: number,
      lateralB: number,
      yOffset: number,
      color: Color,
      x0 = -halfL,
      x1 = halfL,
      steps = 32,
    ): void => {
      for (let i = 0; i < steps; i++) {
        const xa = x0 + ((x1 - x0) * i) / steps;
        const xb = x0 + ((x1 - x0) * (i + 1)) / steps;
        const ya = baseY + bridgeElevation(bridge, xa) + yOffset;
        const yb = baseY + bridgeElevation(bridge, xb) + yOffset;
        const x0w = wx(xa, lateralA);
        const z0w = wz(xa, lateralA);
        const x1w = wx(xa, lateralB);
        const z1w = wz(xa, lateralB);
        const x2w = wx(xb, lateralA);
        const z2w = wz(xb, lateralA);
        const x3w = wx(xb, lateralB);
        const z3w = wz(xb, lateralB);
        // (xa,a) -> (xa,b) -> (xb,a) winds upward for both axes.
        pushTri(x0w, ya, z0w, x1w, ya, z1w, x2w, yb, z2w, color);
        pushTri(x1w, ya, z1w, x3w, yb, z3w, x2w, yb, z2w, color);
      }
    };

    // Deck layers: asphalt road, kerb strips, slab pavements.
    addDeckStrip(-roadHalf, -roadHalf * 0.45, 0.004, COLOR_ASPHALT_EDGE);
    addDeckStrip(-roadHalf * 0.45, 0, 0.004, COLOR_ASPHALT);
    addDeckStrip(0, roadHalf * 0.45, 0.004, COLOR_ASPHALT);
    addDeckStrip(roadHalf * 0.45, roadHalf, 0.004, COLOR_ASPHALT_EDGE);
    for (const side of [-1, 1] as const) {
      const a = side * roadHalf;
      const b = side * deckHalf;
      addDeckStrip(Math.min(a, a + side * 0.22), Math.max(a, a + side * 0.22), 0.012, COLOR_KERB);
      addDeckStrip(
        Math.min(a + side * 0.22, b),
        Math.max(a + side * 0.22, b),
        0.006,
        COLOR_SIDEWALK,
      );
    }

    // Stone parapets along both edges (inner face, outer face and cap).
    const parapetH = 1.05;
    const parapetT = 0.5;
    for (const side of [-1, 1] as const) {
      const zIn = side * deckHalf;
      const zOut = side * (deckHalf + parapetT);
      for (let i = 0; i < 28; i++) {
        const xa = -halfL + (2 * halfL * i) / 28;
        const xb = -halfL + (2 * halfL * (i + 1)) / 28;
        const ya = baseY + bridgeElevation(bridge, xa);
        const yb = baseY + bridgeElevation(bridge, xb);
        // Inner face (facing the deck). pushQuad expects (p00, p10, p01, p11)
        // grid order: bottom-start, bottom-end, top-start, top-end.
        pushQuad(
          wx(xa, zIn), ya, wz(xa, zIn),
          wx(xb, zIn), yb, wz(xb, zIn),
          wx(xa, zIn), ya + parapetH, wz(xa, zIn),
          wx(xb, zIn), yb + parapetH, wz(xb, zIn),
          COLOR_STONE_DARK,
        );
        // Outer face.
        pushQuad(
          wx(xa, zOut), ya, wz(xa, zOut),
          wx(xb, zOut), yb, wz(xb, zOut),
          wx(xa, zOut), ya + parapetH, wz(xa, zOut),
          wx(xb, zOut), yb + parapetH, wz(xb, zOut),
          COLOR_STONE,
        );
        // Top cap (slightly proud).
        pushQuad(
          wx(xa, zIn - side * 0.05), ya + parapetH, wz(xa, zIn - side * 0.05),
          wx(xa, zOut + side * 0.05), ya + parapetH, wz(xa, zOut + side * 0.05),
          wx(xb, zIn - side * 0.05), yb + parapetH, wz(xb, zIn - side * 0.05),
          wx(xb, zOut + side * 0.05), yb + parapetH, wz(xb, zOut + side * 0.05),
          COLOR_STONE_CAP,
        );
      }
      // End posts / newels every ~8.5 m and at both ends.
      for (let k = 0; k <= 8; k++) {
        const along = -halfL + (2 * halfL * k) / 8;
        const elev = baseY + bridgeElevation(bridge, along);
        const cx = wx(along, side * (deckHalf + parapetT * 0.5));
        const cz = wz(along, side * (deckHalf + parapetT * 0.5));
        const isEnd = k === 0 || k === 8;
        const postW = isEnd ? 0.78 : 0.66;
        const postH = isEnd ? 1.45 : 1.28;
        this.addBoxToBucket(
          bucket,
          cx,
          elev + postH / 2 - 0.1,
          cz,
          postW,
          postH,
          postW,
          bridge.axis === 'x' ? 0 : Math.PI / 2,
          COLOR_STONE_CAP,
        );
        this.addBoxToBucket(
          bucket,
          cx,
          elev + postH - 0.02,
          cz,
          postW + 0.16,
          0.14,
          postW + 0.16,
          bridge.axis === 'x' ? 0 : Math.PI / 2,
          COLOR_STONE,
        );
      }

      // Road markings: yellow edge lines and white centre dashes.
      addDeckStrip(side * (roadHalf - 0.52), side * (roadHalf - 0.44), 0.014, COLOR_YELLOW);
    }
    for (let x = -halfL + 4; x < halfL - 4; x += 7) {
      const xa = x;
      const xb = Math.min(halfL - 2, x + 3.2);
      const ya = baseY + bridgeElevation(bridge, xa) + 0.016;
      const yb = baseY + bridgeElevation(bridge, xb) + 0.016;
      const x0w = wx(xa, -0.09);
      const z0w = wz(xa, -0.09);
      const x1w = wx(xa, 0.09);
      const z1w = wz(xa, 0.09);
      const x2w = wx(xb, -0.09);
      const z2w = wz(xb, -0.09);
      const x3w = wx(xb, 0.09);
      const z3w = wz(xb, 0.09);
      pushTri(x0w, ya, z0w, x1w, ya, z1w, x2w, yb, z2w, COLOR_WHITE);
      pushTri(x1w, ya, z1w, x3w, yb, z3w, x2w, yb, z2w, COLOR_WHITE);
    }

    // Stone piers standing in the canal.
    for (const along of [-15, 15]) {
      const elev = baseY + bridgeElevation(bridge, along);
      const top = elev - 0.42;
      const bottom = baseY - 2.4;
      for (const lateral of [-5.2, 5.2]) {
        this.addBoxToBucket(
          bucket,
          wx(along, lateral),
          (top + bottom) / 2,
          wz(along, lateral),
          1.6,
          top - bottom,
          2.2,
          bridge.axis === 'x' ? 0 : Math.PI / 2,
          COLOR_PIER,
        );
        this.addBoxToBucket(
          bucket,
          wx(along, lateral),
          top - 0.18,
          wz(along, lateral),
          2.0,
          0.36,
          2.6,
          bridge.axis === 'x' ? 0 : Math.PI / 2,
          COLOR_STONE_CAP,
        );
      }
    }
  }

  private addBoxToBucket(
    bucket: GeoBucket,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rotationY: number,
    color: Color,
  ): void {
    this.appendColoredBox(bucket, x, y, z, w, h, d, rotationY, color);
  }

  private appendColoredBox(
    bucket: GeoBucket,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rotationY: number,
    color: Color,
  ): void {
    const geometry = new BoxGeometry(w, h, d).toNonIndexed();
    geometry.deleteAttribute('uv');
    const pos = geometry.getAttribute('position');
    const cos = Math.cos(rotationY);
    const sin = Math.sin(rotationY);
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      bucket.positions.push(px * cos + pz * sin + x, py + y, -px * sin + pz * cos + z);
      bucket.colors.push(color.r, color.g, color.b);
    }
    geometry.dispose();
  }
}
