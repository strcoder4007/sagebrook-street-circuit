import { BufferAttribute, BufferGeometry, Color, Mesh, MeshStandardMaterial } from 'three';
import { CONFIG } from '../config';
import { clamp, lerp, smoothstep } from '../utils/MathUtils';

export interface TerrainPad {
  x: number;
  z: number;
  radius: number;
  blend: number;
  height: number;
  dirt: boolean;
}

/** Rolling hills before building pads are flattened into the landscape. */
export function baseTerrainHeight(x: number, z: number): number {
  return (
    2.6 * Math.sin(x * 0.017 + 0.6) * Math.cos(z * 0.02 - 0.35) +
    1.15 * Math.sin((x + z) * 0.031 + 0.8) +
    0.55 * Math.cos((x - z) * 0.057 + 1.7) +
    0.28 * Math.sin(x * 0.11 + 0.4) * Math.cos(z * 0.095 - 0.2)
  );
}

const GRASS_DARK = new Color(0x5a8345);
const GRASS_LIGHT = new Color(0x7da252);
const GRASS_DRY = new Color(0xa3a25f);
const DIRT_LIGHT = new Color(0x9c8862);
const DIRT_DARK = new Color(0x7e6d52);

function hash2(ix: number, iz: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
}

/**
 * A single low-poly height-field mesh. The same analytic height function drives
 * rendering, player grounding and house placement, so visuals and collision agree.
 */
export class Terrain {
  readonly mesh: Mesh<BufferGeometry, MeshStandardMaterial>;

  private readonly pads: readonly TerrainPad[];
  private gridHeights = new Float32Array(0);
  private gridRow = 0;
  private gridCell = 0;

  constructor(pads: readonly TerrainPad[]) {
    this.pads = pads;
    this.mesh = this.buildMesh();
    this.mesh.name = 'Terrain';
  }

  /**
   * Height of the rendered low-poly mesh (linear within each triangle), as
   * opposed to the analytic height field. Used to drape props onto the surface.
   */
  getSurfaceHeightAt(x: number, z: number): number {
    const segments = CONFIG.world.terrainSegments;
    const half = CONFIG.world.terrainSize / 2;
    const gx = clamp((x + half) / this.gridCell, 0, segments - 1e-6);
    const gz = clamp((z + half) / this.gridCell, 0, segments - 1e-6);
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const fx = gx - ix;
    const fz = gz - iz;
    const row = this.gridRow;
    const h = this.gridHeights;
    const h00 = h[iz * row + ix]!;
    const h01 = h[(iz + 1) * row + ix]!;
    const h10 = h[iz * row + ix + 1]!;
    const h11 = h[(iz + 1) * row + ix + 1]!;

    if ((ix + iz) & 1) {
      // Diagonal (x0,z0)-(x1,z1)
      return fx > fz
        ? h00 + (h10 - h00) * fx + (h11 - h10) * fz
        : h00 + (h01 - h00) * fz + (h11 - h01) * fx;
    }
    // Diagonal (x0,z1)-(x1,z0)
    return fx + fz <= 1
      ? h00 + (h10 - h00) * fx + (h01 - h00) * fz
      : h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
  }

  getHeightAt(x: number, z: number): number {
    let height = baseTerrainHeight(x, z);
    for (let i = 0; i < this.pads.length; i++) {
      const pad = this.pads[i]!;
      const dx = x - pad.x;
      const dz = z - pad.z;
      const distanceSq = dx * dx + dz * dz;
      const outer = pad.radius + pad.blend;
      if (distanceSq >= outer * outer) continue;
      const distance = Math.sqrt(distanceSq);
      const influence = 1 - smoothstep(pad.radius, outer, distance);
      height = lerp(height, pad.height, influence);
    }
    return height;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  private buildMesh(): Mesh<BufferGeometry, MeshStandardMaterial> {
    const size = CONFIG.world.terrainSize;
    const segments = CONFIG.world.terrainSegments;
    const half = size / 2;
    const cell = size / segments;
    const row = segments + 1;

    // Sample each grid vertex once, then reuse it for neighbouring triangles.
    const heights = new Float32Array(row * row);
    for (let iz = 0; iz < row; iz++) {
      const z = -half + iz * cell;
      for (let ix = 0; ix < row; ix++) {
        heights[iz * row + ix] = this.getHeightAt(-half + ix * cell, z);
      }
    }
    this.gridHeights = heights;
    this.gridRow = row;
    this.gridCell = cell;

    const triangleCount = segments * segments * 2;
    const positions = new Float32Array(triangleCount * 3 * 3);
    const colors = new Float32Array(triangleCount * 3 * 3);
    const color = new Color();
    let offset = 0;

    const writeVertex = (x: number, y: number, z: number): void => {
      positions[offset] = x;
      positions[offset + 1] = y;
      positions[offset + 2] = z;
      colors[offset] = color.r;
      colors[offset + 1] = color.g;
      colors[offset + 2] = color.b;
      offset += 3;
    };

    const writeTriangle = (
      ax: number, ay: number, az: number,
      bx: number, by: number, bz: number,
      cx: number, cy: number, cz: number,
    ): void => {
      this.sampleColor((ax + bx + cx) / 3, (az + bz + cz) / 3, color);
      writeVertex(ax, ay, az);
      writeVertex(bx, by, bz);
      writeVertex(cx, cy, cz);
    };

    for (let iz = 0; iz < segments; iz++) {
      const z0 = -half + iz * cell;
      const z1 = z0 + cell;
      for (let ix = 0; ix < segments; ix++) {
        const x0 = -half + ix * cell;
        const x1 = x0 + cell;
        const h00 = heights[iz * row + ix]!;
        const h01 = heights[(iz + 1) * row + ix]!;
        const h10 = heights[iz * row + ix + 1]!;
        const h11 = heights[(iz + 1) * row + ix + 1]!;

        if ((ix + iz) & 1) {
          writeTriangle(x0, h00, z0, x0, h01, z1, x1, h11, z1);
          writeTriangle(x0, h00, z0, x1, h11, z1, x1, h10, z0);
        } else {
          writeTriangle(x0, h00, z0, x0, h01, z1, x1, h10, z0);
          writeTriangle(x0, h01, z1, x1, h11, z1, x1, h10, z0);
        }
      }
    }

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setAttribute('color', new BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();

    const material = new MeshStandardMaterial({
      vertexColors: true,
      roughness: 1,
      metalness: 0,
      flatShading: true,
    });

    const mesh = new Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    return mesh;
  }

  /** Per-triangle colour gives the grass its low-poly patchwork. */
  private sampleColor(x: number, z: number, out: Color): void {
    const broad = valueNoise(x * 0.034 + 17.3, z * 0.034 - 8.1);
    const detail = valueNoise(x * 0.105 - 4.2, z * 0.105 + 23.7);
    const patch = broad * 0.68 + detail * 0.32;
    const grassMix = smoothstep(0.28, 0.74, patch);
    out.copy(GRASS_DARK).lerp(GRASS_LIGHT, grassMix);

    const dryNoise = valueNoise(x * 0.052 + 51.2, z * 0.052 + 9.6);
    const dry = smoothstep(0.58, 0.86, dryNoise) * 0.34;
    if (dry > 0) out.lerp(GRASS_DRY, dry);

    for (let i = 0; i < this.pads.length; i++) {
      const pad = this.pads[i]!;
      if (!pad.dirt) continue;
      const dx = x - pad.x;
      const dz = z - pad.z;
      const distance = Math.sqrt(dx * dx + dz * dz);
      const inner = pad.radius - 0.9;
      const outer = pad.radius + 2.5;
      if (distance >= outer) continue;
      const influence = (1 - smoothstep(inner, outer, distance)) * (0.74 + detail * 0.22);
      out.lerp(detail > 0.5 ? DIRT_LIGHT : DIRT_DARK, clamp(influence, 0, 1));
    }
  }
}
