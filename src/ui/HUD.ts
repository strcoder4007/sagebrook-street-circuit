import { clamp } from '../utils/MathUtils';
import { Minimap, type MinimapData } from './Minimap';

export type HudOverlayKind = 'none' | 'paused';

export interface HudOverlayState {
  kind: HudOverlayKind;
  title?: string;
  hint?: string;
}

export interface HudState {
  fps: number;
  speedKmh: number;
  gear: string;
  nitroFraction: number;
  nitroActive: boolean;
  drifting: boolean;
  /** Compass heading in degrees, 0 = north (-Z), 90 = east (+X). */
  headingDeg: number;
  yaw: number;
  x: number;
  z: number;
  surface: 'road' | 'pavement' | 'grass';
  overlay: HudOverlayState;
  mapOpen: boolean;
}

const GAUGE_ARC_LENGTH = Math.PI * 86;
const GAUGE_MAX_KMH = 360;

/**
 * Minimal open-world HUD: a clean speedometer cluster (arc gauge, digital km/h,
 * gear, nitrous, drift tag) and a small counter stack (FPS, heading, position,
 * surface). No world name, no control legend, no racing timers.
 */
export class HUD {
  private readonly root: HTMLElement;
  private readonly speedValue: HTMLElement;
  private readonly gaugeArc: SVGRectElement | SVGPathElement | HTMLElement;
  private readonly gearValue: HTMLElement;
  private readonly nitroFill: HTMLElement;
  private readonly nitroWrap: HTMLElement;
  private readonly driftTag: HTMLElement;
  private readonly fpsValue: HTMLElement;
  private readonly headingValue: HTMLElement;
  private readonly coordsValue: HTMLElement;
  private readonly surfaceValue: HTMLElement;
  private readonly boostVignette: HTMLElement;
  private readonly overlay: HTMLElement;
  private readonly overlayTitle: HTMLElement;
  private readonly overlayHint: HTMLElement;
  private readonly mapModal: HTMLElement;
  private readonly fullMapCanvas: HTMLCanvasElement;
  private readonly minimap: Minimap;
  private lastFullMapKey = '';
  private wasMapOpen = false;
  private lastMapCssWidth = 0;
  private lastMinimapAt = 0;
  private lastMapCssHeight = 0;

  private lastGaugeOffset = -1;
  private lastSpeed = '';
  private lastGear = '';
  private lastNitroActive = false;
  private lastNitroBucket = -1;
  private lastDrift: boolean | null = null;
  private lastFps = '';
  private lastHeading = '';
  private lastCoords = '';
  private lastSurface = '';
  private lastOverlayKey = '';

  constructor(root: HTMLElement, minimapData: MinimapData) {
    this.root = root;
    this.root.innerHTML = `
      <div class="hud__boost" data-boost aria-hidden="true"></div>
      <div class="hud">
        <div class="hud__minimap" aria-label="Minimap">
          <canvas data-minimap width="512" height="298"></canvas>
        </div>
        <div class="hud__stats" aria-label="Live counters">
          <div class="hud__stat"><span data-fps>--</span><small>FPS</small></div>
          <div class="hud__stat"><span data-heading>090&deg;</span><small>HDG</small></div>
          <div class="hud__stat hud__stat--wide"><span data-coords>0, 0</span><small>POS</small></div>
          <div class="hud__stat"><span data-surface>ROAD</span><small>SURFACE</small></div>
        </div>

        <section class="hud__cluster" aria-label="Speedometer">
          <div class="hud__gauge">
            <svg viewBox="0 0 220 132" aria-hidden="true">
              <defs>
                <linearGradient id="riny-gauge-gradient" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stop-color="#5cd6ff" />
                  <stop offset="68%" stop-color="#ffe07d" />
                  <stop offset="100%" stop-color="#ff8a3d" />
                </linearGradient>
              </defs>
              <path class="hud__gauge-track" d="M 24 120 A 86 86 0 0 1 196 120" />
              <path class="hud__gauge-progress" data-gauge d="M 24 120 A 86 86 0 0 1 196 120" />
            </svg>
            <div class="hud__readout"><span class="hud__speed" data-speed>0</span><span class="hud__unit">km/h</span></div>
            <span class="hud__dial-end hud__dial-end--min">0</span>
            <span class="hud__dial-end hud__dial-end--max">360</span>
          </div>
          <div class="hud__strip">
            <div class="hud__gear"><small>GEAR</small><span data-gear>N</span></div>
            <div class="hud__nitro" data-nitro>
              <div class="hud__nitro-head"><small>NITRO</small><span class="hud__drift" data-drift>DRIFT</span></div>
              <div class="hud__nitro-track"><div class="hud__nitro-fill" data-nitro-fill></div></div>
            </div>
          </div>
        </section>

        <div class="hud__overlay" data-overlay data-kind="none" hidden>
          <div class="hud__overlay-card">
            <div class="hud__overlay-title" data-overlay-title></div>
            <div class="hud__overlay-hint" data-overlay-hint></div>
          </div>
        </div>
      </div>
      <div class="map-modal" data-map-modal hidden>
        <canvas data-fullmap width="1600" height="1018" aria-label="Full city map"></canvas>
      </div>
    `;

    this.speedValue = this.require('[data-speed]');
    this.gaugeArc = this.require('[data-gauge]');
    this.gearValue = this.require('[data-gear]');
    this.nitroFill = this.require('[data-nitro-fill]');
    this.nitroWrap = this.require('[data-nitro]');
    this.driftTag = this.require('[data-drift]');
    this.fpsValue = this.require('[data-fps]');
    this.headingValue = this.require('[data-heading]');
    this.coordsValue = this.require('[data-coords]');
    this.surfaceValue = this.require('[data-surface]');
    this.boostVignette = this.require('[data-boost]');
    this.overlay = this.require('[data-overlay]');
    this.overlayTitle = this.require('[data-overlay-title]');
    this.overlayHint = this.require('[data-overlay-hint]');
    this.mapModal = this.require('[data-map-modal]');
    this.fullMapCanvas = this.require('[data-fullmap]') as HTMLCanvasElement;
    this.minimap = new Minimap(this.require('[data-minimap]') as HTMLCanvasElement, minimapData);
    this.gaugeArc.style.strokeDasharray = `${GAUGE_ARC_LENGTH}`;
    this.gaugeArc.style.strokeDashoffset = `${GAUGE_ARC_LENGTH}`;
  }

  /** Fit the full map to the viewport while preserving its rendered aspect ratio. */
  private fitFullMap(): void {
    const width = this.fullMapCanvas.width;
    const height = this.fullMapCanvas.height;
    if (width <= 0 || height <= 0) return;
    const scale = Math.min(
      (window.innerWidth * 0.96) / width,
      (window.innerHeight * 0.96) / height,
    );
    const cssWidth = width * scale;
    const cssHeight = height * scale;
    if (cssWidth !== this.lastMapCssWidth || cssHeight !== this.lastMapCssHeight) {
      this.lastMapCssWidth = cssWidth;
      this.lastMapCssHeight = cssHeight;
      this.fullMapCanvas.style.width = `${cssWidth}px`;
      this.fullMapCanvas.style.height = `${cssHeight}px`;
    }
  }

  update(state: HudState): void {
    const forceMinimap = state.mapOpen && !this.wasMapOpen;
    const nowMs = performance.now();
    if (forceMinimap || nowMs - this.lastMinimapAt >= 33) {
      this.lastMinimapAt = nowMs;
      this.minimap.update(state.x, state.z, state.yaw, forceMinimap);
    }
    if (state.mapOpen) {
      this.mapModal.hidden = false;
      const key = `${state.x.toFixed(1)}|${state.z.toFixed(1)}|${state.yaw.toFixed(2)}`;
      if (key !== this.lastFullMapKey) {
        this.lastFullMapKey = key;
        this.minimap.renderFullMap(this.fullMapCanvas);
      }
      this.fitFullMap();
    } else {
      this.mapModal.hidden = true;
      this.lastFullMapKey = '';
    }
    this.wasMapOpen = state.mapOpen;

    const speed = String(Math.round(state.speedKmh));
    if (speed !== this.lastSpeed) {
      this.lastSpeed = speed;
      this.speedValue.textContent = speed;
    }

    const gaugeOffset = GAUGE_ARC_LENGTH * (1 - clamp(state.speedKmh / GAUGE_MAX_KMH, 0, 1));
    if (Math.abs(gaugeOffset - this.lastGaugeOffset) > 0.2) {
      this.lastGaugeOffset = gaugeOffset;
      this.gaugeArc.style.strokeDashoffset = gaugeOffset.toFixed(2);
    }

    if (state.gear !== this.lastGear) {
      this.lastGear = state.gear;
      this.gearValue.textContent = state.gear;
    }

    const fraction = clamp(state.nitroFraction, 0, 1);
    const bucket = Math.round(fraction * 500);
    if (bucket !== this.lastNitroBucket) {
      this.lastNitroBucket = bucket;
      this.nitroFill.style.transform = `scaleX(${fraction.toFixed(3)})`;
    }
    if (state.nitroActive !== this.lastNitroActive) {
      this.lastNitroActive = state.nitroActive;
      this.nitroWrap.dataset.mode = state.nitroActive ? 'active' : fraction < 0.15 ? 'low' : 'ready';
      this.boostVignette.dataset.active = state.nitroActive ? 'true' : 'false';
    } else if (!state.nitroActive) {
      const mode = fraction < 0.05 ? 'empty' : fraction < 0.2 ? 'low' : 'ready';
      if (this.nitroWrap.dataset.mode !== mode) this.nitroWrap.dataset.mode = mode;
    }

    if (state.drifting !== this.lastDrift) {
      this.lastDrift = state.drifting;
      this.driftTag.dataset.active = state.drifting ? 'true' : 'false';
    }

    const fps = state.fps > 0 ? String(Math.round(state.fps)) : '--';
    if (fps !== this.lastFps) {
      this.lastFps = fps;
      this.fpsValue.textContent = fps;
    }

    const heading = `${String(Math.round(state.headingDeg) % 360).padStart(3, '0')}\u00b0`;
    if (heading !== this.lastHeading) {
      this.lastHeading = heading;
      this.headingValue.textContent = heading;
    }

    const coords = `${Math.round(state.x)}, ${Math.round(-state.z)}`;
    if (coords !== this.lastCoords) {
      this.lastCoords = coords;
      this.coordsValue.textContent = coords;
    }

    const surface = state.surface.toUpperCase();
    if (surface !== this.lastSurface) {
      this.lastSurface = surface;
      this.surfaceValue.textContent = surface;
      this.surfaceValue.dataset.surface = state.surface;
    }

    const overlay = state.overlay;
    const key = `${overlay.kind}|${overlay.title ?? ''}|${overlay.hint ?? ''}`;
    if (key !== this.lastOverlayKey) {
      this.lastOverlayKey = key;
      this.overlay.hidden = overlay.kind === 'none';
      this.overlay.dataset.kind = overlay.kind;
      this.overlayTitle.textContent = overlay.title ?? '';
      this.overlayHint.textContent = overlay.hint ?? '';
    }
  }

  dispose(): void {
    this.minimap.dispose();
    document.body.classList.remove('pointer-locked');
    this.root.innerHTML = '';
  }

  private require(selector: string): HTMLElement {
    const element = this.root.querySelector<HTMLElement>(selector);
    if (!element) throw new Error(`HUD markup is missing ${selector}`);
    return element;
  }
}
