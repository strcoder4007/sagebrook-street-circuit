import { Color, Fog, Scene, type Object3D, type Texture } from 'three';
import { CONFIG } from '../config';

/** Owns the scene root, sky fallback background, distance fog and environment reflections. */
export class SceneManager {
  readonly scene = new Scene();
  private environmentTexture: Texture | null = null;

  constructor() {
    this.scene.background = new Color(CONFIG.world.fogColor);
    this.scene.fog = new Fog(CONFIG.world.fogColor, CONFIG.world.fogNear, CONFIG.world.fogFar);
  }

  add(object: Object3D): void {
    this.scene.add(object);
  }

  setEnvironment(texture: Texture, intensity = 0.38): void {
    this.environmentTexture?.dispose();
    this.environmentTexture = texture;
    this.scene.environment = texture;
    this.scene.environmentIntensity = intensity;
  }

  dispose(): void {
    this.environmentTexture?.dispose();
    this.environmentTexture = null;
    this.scene.environment = null;
    this.scene.clear();
  }
}
