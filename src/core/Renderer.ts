import {
  ACESFilmicToneMapping,
  SRGBColorSpace,
  WebGLRenderer,
  type PerspectiveCamera,
} from 'three';

export type QualityPreset = 'high' | 'low';

/** True when Chrome/WebGL falls back to a software rasteriser (SwiftShader/llvmpipe). */
function detectSoftwareRenderer(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') ?? probe.getContext('webgl');
    if (!gl) return false;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(
      ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    );
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|software|basic render/i.test(name);
  } catch {
    return false;
  }
}

export class Renderer {
  readonly quality: QualityPreset;
  readonly software: boolean;

  private readonly renderer: WebGLRenderer;
  private readonly canvas: HTMLCanvasElement;
  private camera: PerspectiveCamera | null = null;
  private width = 1;
  private height = 1;
  private renderScale: number;
  private lastFrameAt = 0;
  private frameAccum = 0;
  private frameCount = 0;
  private adaptAfter = 0;
  private slowWindows = 0;

  constructor(canvas: HTMLCanvasElement, quality: QualityPreset = 'high') {
    this.canvas = canvas;
    this.quality = quality;
    this.software = detectSoftwareRenderer();
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: quality === 'high' && !this.software,
      powerPreference: 'high-performance',
    });
    this.renderer.shadowMap.enabled = false;
    this.renderScale = this.software ? 0.35 : 1;
    this.adaptAfter = performance.now() + 2000;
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

  render(scene: Parameters<WebGLRenderer['render']>[0], camera: PerspectiveCamera): void {
    const now = performance.now();
    if (this.lastFrameAt > 0) {
      this.frameAccum += now - this.lastFrameAt;
      this.frameCount += 1;
      if (this.frameCount >= 8) {
        const avg = this.frameAccum / this.frameCount;
        this.frameAccum = 0;
        this.frameCount = 0;
        const threshold = this.software ? 17.4 : 22;
        if (now > this.adaptAfter && avg > threshold && this.renderScale > 0.1) {
          this.slowWindows += 1;
          if (this.slowWindows >= 2) {
            const factor = avg > 35 ? 0.7 : avg > 24 ? 0.82 : 0.92;
            this.renderScale = Math.max(0.1, this.renderScale * factor);
            this.applyResolution();
            this.slowWindows = 0;
          }
        } else if (avg <= threshold) {
          this.slowWindows = 0;
        }
      }
    }
    this.lastFrameAt = now;
    this.renderer.render(scene, camera);
  }

  private applyResolution(): void {
    const ratioCap = 1;
    const baseRatio = Math.min(window.devicePixelRatio || 1, ratioCap) * this.renderScale;
    this.renderer.setPixelRatio(Math.max(0.05, baseRatio));
    this.renderer.setSize(this.width, this.height, false);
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
    this.applyResolution();

    if (this.camera) {
      this.camera.aspect = this.aspect;
      this.camera.updateProjectionMatrix();
    }
  }
}
