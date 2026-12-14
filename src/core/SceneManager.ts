import { Color, Scene, type Object3D } from 'three';
import { CONFIG } from '../config';

/** Owns the scene graph root; systems add and remove their own subtrees. */
export class SceneManager {
  readonly scene = new Scene();

  constructor() {
    this.scene.background = new Color(CONFIG.world.fogColor);
  }

  add(object: Object3D): void {
    this.scene.add(object);
  }

  remove(object: Object3D): void {
    this.scene.remove(object);
  }

  dispose(): void {
    this.scene.clear();
  }
}
