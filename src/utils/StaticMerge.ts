import {
  BufferAttribute,
  BufferGeometry,
  Group,
  type Material,
  Mesh,
  InstancedMesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

interface Bucket {
  material: Material;
  geometries: BufferGeometry[];
  castShadow: boolean;
  receiveShadow: boolean;
  renderOrder: number;
}

const LIGHT_X = -0.45;
const LIGHT_Y = 0.78;
const LIGHT_Z = 0.44;

/**
 * Bakes static Mesh parts under `root` into merged vertex-coloured meshes.
 * Static world geometry uses unlit MeshBasicMaterial with directional shading
 * pre-baked into vertex colours (no per-pixel lighting, no normals/UVs sent),
 * which keeps software WebGL fast. Pass `bakeLighting=false` for animated
 * materials (the car) that need real lights/emissive updates.
 */
export function mergeStaticGroup(
  root: Group,
  extraDisposables?: Array<{ dispose(): void }>,
  bakeLighting = true,
): BufferGeometry[] {
  root.updateMatrixWorld(true);
  const inverseRoot = root.matrixWorld.clone().invert();
  const buckets = new Map<string, Bucket>();
  const sharedMaterials = new Map<string, Material>();
  const preservedChildren = root.children.filter((child) => child instanceof InstancedMesh);

  root.traverse((object) => {
    if (!(object instanceof Mesh) || object instanceof InstancedMesh) return;
    const material = object.material as Material;
    const baked = object.geometry.clone();
    object.updateMatrix();
    baked.applyMatrix4(inverseRoot.clone().multiply(object.matrixWorld));

    let bucketMaterial = material;
    let bucketKey: string;
    const lambert = material instanceof MeshLambertMaterial ? material : null;
    const flat =
      lambert &&
      !lambert.map &&
      !lambert.vertexColors &&
      !lambert.transparent &&
      lambert.opacity === 1 &&
      lambert.depthWrite !== false;

    if (flat && lambert) {
      const count = baked.attributes.position?.count ?? 0;
      if (!baked.attributes.normal) baked.computeVertexNormals();
      if (bakeLighting) {
        const normals = baked.attributes.normal!;
        for (const key of Object.keys(baked.attributes)) {
          if (key !== 'position' && key !== 'normal') baked.deleteAttribute(key);
        }
        const colors = new Float32Array(count * 3);
        const er = lambert.emissive.r * lambert.emissiveIntensity;
        const eg = lambert.emissive.g * lambert.emissiveIntensity;
        const eb = lambert.emissive.b * lambert.emissiveIntensity;
        for (let i = 0; i < count; i++) {
          const nx = normals.getX(i);
          const ny = normals.getY(i);
          const nz = normals.getZ(i);
          const ndl = Math.max(0, nx * LIGHT_X + ny * LIGHT_Y + nz * LIGHT_Z);
          const shade = 0.62 + 0.55 * ndl;
          colors[i * 3] = lambert.color.r * shade + er;
          colors[i * 3 + 1] = lambert.color.g * shade + eg;
          colors[i * 3 + 2] = lambert.color.b * shade + eb;
        }
        baked.setAttribute('color', new BufferAttribute(colors, 3));
        baked.deleteAttribute('normal');
        const matKey = `basic:${lambert.side}:${lambert.toneMapped ? 1 : 0}`;
        let shared = sharedMaterials.get(matKey);
        if (!shared) {
          shared = new MeshBasicMaterial({
            vertexColors: true,
            side: lambert.side,
            toneMapped: lambert.toneMapped,
          });
          sharedMaterials.set(matKey, shared);
          extraDisposables?.push(shared);
        }
        bucketMaterial = shared;
        const attrSig = Object.keys(baked.attributes).sort().join('|');
        const indexSig = baked.index ? 'i' : 'n';
        bucketKey = `b:${matKey}:${attrSig}:${indexSig}:${object.castShadow ? 1 : 0}:${object.receiveShadow ? 1 : 0}:${object.renderOrder}`;
      } else {
        if (!baked.attributes.uv) {
          baked.setAttribute('uv', new BufferAttribute(new Float32Array(count * 2), 2));
        }
        for (const key of Object.keys(baked.attributes)) {
          if (key !== 'position' && key !== 'normal' && key !== 'uv') baked.deleteAttribute(key);
        }
        const colors = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) {
          colors[i * 3] = lambert.color.r;
          colors[i * 3 + 1] = lambert.color.g;
          colors[i * 3 + 2] = lambert.color.b;
        }
        baked.setAttribute('color', new BufferAttribute(colors, 3));
        const matKey = `${lambert.side}:${lambert.flatShading ? 1 : 0}:${lambert.emissive.getHexString()}:${lambert.emissiveIntensity}`;
        let shared = sharedMaterials.get(matKey) as MeshLambertMaterial | undefined;
        if (!shared) {
          shared = new MeshLambertMaterial({
            color: 0xffffff,
            vertexColors: true,
            flatShading: lambert.flatShading,
            side: lambert.side,
          });
          shared.emissive.copy(lambert.emissive);
          shared.emissiveIntensity = lambert.emissiveIntensity;
          sharedMaterials.set(matKey, shared);
          extraDisposables?.push(shared);
        }
        bucketMaterial = shared;
        const attrSig = Object.keys(baked.attributes).sort().join('|');
        const indexSig = baked.index ? 'i' : 'n';
        bucketKey = `v:${matKey}:${attrSig}:${indexSig}:${object.castShadow ? 1 : 0}:${object.receiveShadow ? 1 : 0}:${object.renderOrder}`;
      }
    } else {
      bucketKey = `s:${material.uuid}:${object.geometry.uuid}:${object.castShadow ? 1 : 0}:${object.receiveShadow ? 1 : 0}:${object.renderOrder}`;
    }

    let bucket = buckets.get(bucketKey);
    if (!bucket) {
      bucket = {
        material: bucketMaterial,
        geometries: [],
        castShadow: object.castShadow,
        receiveShadow: object.receiveShadow,
        renderOrder: object.renderOrder,
      };
      buckets.set(bucketKey, bucket);
    }
    bucket.geometries.push(baked);
  });

  root.clear();
  for (const child of preservedChildren) root.add(child);

  const mergedGeometries: BufferGeometry[] = [];
  for (const bucket of buckets.values()) {
    const merged =
      bucket.geometries.length === 1
        ? bucket.geometries[0]!
        : mergeGeometries(bucket.geometries, false);
    if (bucket.geometries.length > 1) {
      for (const geometry of bucket.geometries) geometry.dispose();
    }
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mesh = new Mesh(merged, bucket.material);
    mesh.castShadow = bucket.castShadow;
    mesh.receiveShadow = bucket.receiveShadow;
    mesh.renderOrder = bucket.renderOrder;
    mesh.matrixAutoUpdate = false;
    root.add(mesh);
    mergedGeometries.push(merged);
  }
  return mergedGeometries;
}
