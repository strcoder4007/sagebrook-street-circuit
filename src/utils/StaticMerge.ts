import { BufferGeometry, Group, Material, Mesh } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

interface Bucket {
  material: Material;
  geometries: BufferGeometry[];
  castShadow: boolean;
  receiveShadow: boolean;
  renderOrder: number;
}

/**
 * Bakes every Mesh under `root` into world-baked, material/geometry-grouped
 * merged meshes. Shared source geometries are left untouched; returned
 * geometries are the newly allocated merged ones and should be disposed by
 * the caller when the world is torn down.
 *
 * The root itself must be static (or have its final transform set before the
 * call). Nested groups are supported.
 */
export function mergeStaticGroup(root: Group): BufferGeometry[] {
  root.updateMatrixWorld(true);
  const inverseRoot = root.matrixWorld.clone().invert();
  const buckets = new Map<string, Bucket>();
  const sources: Mesh[] = [];

  root.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    sources.push(object);
    const material = object.material as Material;
    const key = [
      material.uuid,
      object.geometry.uuid,
      object.castShadow ? 1 : 0,
      object.receiveShadow ? 1 : 0,
      object.renderOrder,
    ].join(':');
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        material,
        geometries: [],
        castShadow: object.castShadow,
        receiveShadow: object.receiveShadow,
        renderOrder: object.renderOrder,
      };
      buckets.set(key, bucket);
    }

    object.updateMatrix();
    const relative = inverseRoot.clone().multiply(object.matrixWorld);
    const baked = object.geometry.clone();
    baked.applyMatrix4(relative);
    bucket.geometries.push(baked);
  });

  // Remove the source hierarchy, then add one mesh per bucket.
  root.clear();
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
