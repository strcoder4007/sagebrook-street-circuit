import { clamp } from '../utils/MathUtils';

export type HudOverlayKind = 'none' | 'countdown' | 'go' | 'paused' | 'finished';

export interface HudOverlayState {
  kind: HudOverlayKind;
  title?: string;
  subtitle?: string;
  hint?: string;
}

export interface HudState {
  fps: number;
  speedKmh: number;
  gear: string;
  nitroFraction: number;
  nitroActive: boolean;
  lap: number;
  totalLaps: number;
  position: number;
  totalRacers: number;
  lapTime: number;
  bestLapTime: number | null;
  sectors: readonly [number | null, number | null];
  overlay: HudOverlayState;
}

function formatTime(seconds: number | null): string {
  if (seconds === null) return '--:--.--';
  const centis = Math.max(0, Math.floor(seconds * 100));
  const minutes = Math.floor(centis / 6000);
  const secs = Math.floor((centis % 6000) / 100);
  const rest = centis % 100;
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(rest).padStart(2, '0')}`;
}

/** Compact racing overlay: lap/position, timing + sectors, speed, nitrous, controls and race overlays. */
export class HUD {
  private readonly root: HTMLElement;
  private readonly speedValue: HTMLElement;
  private readonly gearValue: HTMLElement;
  private readonly nitroWrap: HTMLElement;
  private readonly nitroFill: HTMLElement;
  private readonly nitroState: HTMLElement;
  private readonly lapValue: HTMLElement;
  private readonly positionValue: HTMLElement;
  private readonly lapTimeValue: HTMLElement;
  private readonly bestLapValue: HTMLElement;
  private readonly sectorValues: [HTMLElement, HTMLElement];
  private readonly fpsValue: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly boostVignette: HTMLElement;
  private readonly overlay: HTMLElement;
  private readonly overlayTitle: HTMLElement;
  private readonly overlaySubtitle: HTMLElement;
  private readonly overlayHint: HTMLElement;

  private lastSpeed = '';
  private lastGear = '';
  private lastNitroState = '';
  private lastNitroActive = false;
  private lastLap = '';
  private lastPosition = '';
  private lastLapTime = '';
  private lastBest = '';
  private lastSectorOne = '';
  private lastSectorTwo = '';
  private lastFps = '';
  private lastOverlayKey = '';

  constructor(root: HTMLElement) {
    this.root = root;
    this.root.innerHTML = `
      <div class="hud__boost" data-boost aria-hidden="true"></div>
      <div class="hud">
        <header class="hud__title">
          <span class="hud__place">Sagebrook Street Circuit</span>
          <span class="hud__subtitle">London Grid &middot; Hilux Street Race</span>
        </header>

        <section class="hud__timing" aria-label="Race timing">
          <div class="hud__timing-top">
            <span class="hud__lap"><span class="hud__tag">Lap</span><span data-lap>1/3</span></span>
            <span class="hud__position" data-position>P1/4</span>
            <span class="hud__fps"><span data-fps>--</span> FPS</span>
          </div>
          <div class="hud__timer" data-lap-time>00:00.00</div>
          <div class="hud__best"><span class="hud__tag">Best lap</span><span data-best-lap>--:--.--</span></div>
          <div class="hud__sectors">
            <span><span class="hud__tag">S1</span> <span data-sector-1>--:--.--</span></span>
            <span><span class="hud__tag">S2</span> <span data-sector-2>--:--.--</span></span>
          </div>
        </section>

        <section class="hud__dash" aria-label="Vehicle telemetry">
          <div class="hud__speed-row">
            <div class="hud__speed"><span class="hud__speed-value" data-speed>0</span><span class="hud__speed-unit">km/h</span></div>
            <div class="hud__gear"><span class="hud__tag">Gear</span><span class="hud__gear-value" data-gear>N</span></div>
          </div>
          <div class="hud__nitro" data-nitro>
            <div class="hud__nitro-head">
              <span class="hud__tag">Nitrous</span>
              <span class="hud__nitro-state" data-nitro-state>Ready</span>
            </div>
            <div class="hud__nitro-track"><div class="hud__nitro-fill" data-nitro-fill></div></div>
          </div>
          <div class="hud__vehicle">Toyota Hilux &middot; 4&times;4 Double Cab</div>
        </section>

        <section class="hud__controls" aria-label="Controls">
          <div class="hud__control">
            <span class="hud__keys"><kbd class="wide">W / &uarr;</kbd></span>
            <span>Accelerate</span>
          </div>
          <div class="hud__control">
            <span class="hud__keys"><kbd class="wide">S / &darr;</kbd></span>
            <span>Brake / reverse</span>
          </div>
          <div class="hud__control">
            <span class="hud__keys"><kbd>A</kbd><kbd>D</kbd><kbd class="wide">&larr; &rarr;</kbd></span>
            <span>Steer</span>
          </div>
          <div class="hud__control">
            <span class="hud__keys"><kbd class="wide">Shift</kbd></span>
            <span>Nitrous boost</span>
          </div>
          <div class="hud__control">
            <span class="hud__keys"><kbd class="wide">Space</kbd></span>
            <span>Handbrake / drift</span>
          </div>
          <div class="hud__control">
            <span class="hud__keys"><kbd class="wide">Mouse</kbd></span>
            <span>Look &middot; wheel zoom</span>
          </div>
          <div class="hud__extra">B Look back &middot; P Pause &middot; R Restart &middot; M Mute</div>
        </section>

        <div class="hud__hint" role="status" aria-live="polite">
          <span data-hint>Click to capture mouse &middot; drag to look &middot; scroll to zoom</span>
        </div>

        <div class="hud__overlay" data-overlay data-kind="none" hidden>
          <div class="hud__overlay-card">
            <div class="hud__overlay-title" data-overlay-title></div>
            <div class="hud__overlay-sub" data-overlay-sub></div>
            <div class="hud__overlay-hint" data-overlay-hint></div>
          </div>
        </div>
      </div>
    `;

    this.speedValue = this.require('[data-speed]');
    this.gearValue = this.require('[data-gear]');
    this.nitroWrap = this.require('[data-nitro]');
    this.nitroFill = this.require('[data-nitro-fill]');
    this.nitroState = this.require('[data-nitro-state]');
    this.lapValue = this.require('[data-lap]');
    this.positionValue = this.require('[data-position]');
    this.lapTimeValue = this.require('[data-lap-time]');
    this.bestLapValue = this.require('[data-best-lap]');
    this.sectorValues = [this.require('[data-sector-1]'), this.require('[data-sector-2]')];
    this.fpsValue = this.require('[data-fps]');
    this.hint = this.require('[data-hint]');
    this.boostVignette = this.require('[data-boost]');
    this.overlay = this.require('[data-overlay]');
    this.overlayTitle = this.require('[data-overlay-title]');
    this.overlaySubtitle = this.require('[data-overlay-sub]');
    this.overlayHint = this.require('[data-overlay-hint]');

    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    this.onPointerLockChange();
  }

  update(state: HudState): void {
    const speed = String(Math.round(state.speedKmh));
    if (speed !== this.lastSpeed) {
      this.lastSpeed = speed;
      this.speedValue.textContent = speed;
    }

    if (state.gear !== this.lastGear) {
      this.lastGear = state.gear;
      this.gearValue.textContent = state.gear;
    }

    const fraction = clamp(state.nitroFraction, 0, 1);
    this.nitroFill.style.transform = `scaleX(${fraction.toFixed(3)})`;
    const mode = state.nitroActive ? 'active' : fraction <= 0.005 ? 'empty' : fraction < 0.2 ? 'low' : 'ready';
    const label = mode === 'active' ? 'Boosting' : mode === 'empty' ? 'Empty' : mode === 'low' ? 'Low' : 'Ready';
    if (label !== this.lastNitroState) {
      this.lastNitroState = label;
      this.nitroState.textContent = label;
    }
    this.nitroWrap.dataset.mode = mode;
    if (state.nitroActive !== this.lastNitroActive) {
      this.lastNitroActive = state.nitroActive;
      this.boostVignette.dataset.active = state.nitroActive ? 'true' : 'false';
    }

    const lap = `${Math.min(state.lap, state.totalLaps)}/${state.totalLaps}`;
    if (lap !== this.lastLap) {
      this.lastLap = lap;
      this.lapValue.textContent = lap;
    }

    const position = `P${state.position}/${state.totalRacers}`;
    if (position !== this.lastPosition) {
      this.lastPosition = position;
      this.positionValue.textContent = position;
    }

    const lapTime = formatTime(state.lapTime);
    if (lapTime !== this.lastLapTime) {
      this.lastLapTime = lapTime;
      this.lapTimeValue.textContent = lapTime;
    }

    const best = formatTime(state.bestLapTime);
    if (best !== this.lastBest) {
      this.lastBest = best;
      this.bestLapValue.textContent = best;
    }

    const s1 = formatTime(state.sectors[0]);
    if (s1 !== this.lastSectorOne) {
      this.lastSectorOne = s1;
      this.sectorValues[0].textContent = s1;
    }
    const s2 = formatTime(state.sectors[1]);
    if (s2 !== this.lastSectorTwo) {
      this.lastSectorTwo = s2;
      this.sectorValues[1].textContent = s2;
    }

    const fps = state.fps > 0 ? String(Math.round(state.fps)) : '--';
    if (fps !== this.lastFps) {
      this.lastFps = fps;
      this.fpsValue.textContent = fps;
    }

    const overlay = state.overlay;
    const overlayKey = `${overlay.kind}|${overlay.title ?? ''}|${overlay.subtitle ?? ''}|${overlay.hint ?? ''}`;
    if (overlayKey !== this.lastOverlayKey) {
      this.lastOverlayKey = overlayKey;
      this.overlay.hidden = overlay.kind === 'none';
      this.overlay.dataset.kind = overlay.kind;
      this.overlayTitle.textContent = overlay.title ?? '';
      this.overlaySubtitle.textContent = overlay.subtitle ?? '';
      this.overlayHint.textContent = overlay.hint ?? '';
    }
  }

  dispose(): void {
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.body.classList.remove('pointer-locked');
    this.root.innerHTML = '';
  }

  private require(selector: string): HTMLElement {
    const element = this.root.querySelector<HTMLElement>(selector);
    if (!element) throw new Error(`HUD markup is missing ${selector}`);
    return element;
  }

  private onPointerLockChange = (): void => {
    const locked = document.pointerLockElement instanceof HTMLCanvasElement;
    document.body.classList.toggle('pointer-locked', locked);
    this.hint.textContent = locked
      ? 'Mouse captured \u00b7 press Esc to release'
      : 'Click to capture mouse \u00b7 drag to look \u00b7 scroll to zoom';
    this.hint.parentElement?.classList.toggle('is-locked', locked);
  };
}
