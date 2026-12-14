import {
  ACESFilmicToneMapping,
  PCFShadowMap,
  PMREMGenerator,
  SRGBColorSpace,
  WebGLRenderer,
  type PerspectiveCamera,
  type Texture,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export type QualityPreset = 'high' | 'low';

export class Renderer {
  readonly quality: QualityPreset;

  private readonly renderer: WebGLRenderer;
  private readonly canvas: HTMLCanvasElement;
  private camera: PerspectiveCamera | null = null;
  private width = 1;
  private height = 1;

  constructor(canvas: HTMLCanvasElement, quality: QualityPreset = 'high') {
    this.canvas = canvas;
    this.quality = quality;
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: quality === 'high',
      powerPreference: 'high-performance',
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;

    this.resize();
    window.addEventListener('resize', this.onWindowResize);
  }

  get aspect(): number {
    return this.width / Math.max(1, this.height);
  }

  get size(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }

  get drawStats(): { calls: number; triangles: number } {
    return {
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
    };
  }

  get pixelRatio(): number {
    return this.renderer.getPixelRatio();
  }

  setCamera(camera: PerspectiveCamera): void {
    this.camera = camera;
    camera.aspect = this.aspect;
    camera.updateProjectionMatrix();
  }

  /** Procedural studio/room reflections so paint, chrome, glass and rims pick up highlights. */
  createEnvironmentMap(): Texture {
    const pmrem = new PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    const target = pmrem.fromScene(room, 0.04);
    room.dispose();
    pmrem.dispose();
    return target.texture;
  }

  render(scene: Parameters<WebGLRenderer['render']>[0], camera: PerspectiveCamera): void {
    this.renderer.render(scene, camera);
  }

  dispose(): void {
    window.removeEventListener('resize', this.onWindowResize);
    this.renderer.dispose();
  }

  private onWindowResize = (): void => {
    this.resize();
  };

  private resize(): void {
    const width = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const height = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    this.width = width;
    this.height = height;
    const ratioCap = this.quality === 'high' ? 2 : 1;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, ratioCap));
    this.renderer.setSize(width, height, false);

    if (this.camera) {
      this.camera.aspect = this.aspect;
      this.camera.updateProjectionMatrix();
    }
  }
}
