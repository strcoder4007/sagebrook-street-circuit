const DEFAULT_BINDINGS: Readonly<Record<string, readonly string[]>> = {
  accelerate: ['KeyW', 'ArrowUp'],
  brake: ['KeyS', 'ArrowDown'],
  steerLeft: ['KeyA', 'ArrowLeft'],
  steerRight: ['KeyD', 'ArrowRight'],
  nitrous: ['ShiftLeft', 'ShiftRight'],
  handbrake: ['Space'],
};

export interface PointerDelta {
  x: number;
  y: number;
}

/**
 * Collects raw browser input and exposes it as named actions. Gameplay never
 * attaches its own DOM listeners. Pointer lock is used for mouse look; when it
 * is unavailable, dragging with the left or right button rotates the camera.
 */
export class InputManager {
  private readonly canvas: HTMLCanvasElement;
  private readonly bindings = new Map<string, string[]>();
  private readonly codeToActions = new Map<string, string[]>();
  private readonly pressedCodes = new Set<string>();
  private readonly justPressedCodes = new Set<string>();
  private readonly mouseButtons = new Set<number>();

  private pointerDeltaX = 0;
  private pointerDeltaY = 0;
  private wheelDelta = 0;
  private dragging = false;
  private dragButton = -1;
  private dragDistance = 0;
  private lastDragX = 0;
  private lastDragY = 0;
  private pointerLocked = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;

    for (const [action, codes] of Object.entries(DEFAULT_BINDINGS)) {
      this.bindings.set(action, [...codes]);
    }
    this.rebuildCodeMap();

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('pointerlockerror', this.onPointerLockError);
    canvas.addEventListener('mousedown', this.onMouseDown);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('contextmenu', this.onContextMenu);
  }

  /** Register or replace the key codes for an action (e.g. input.bind('inventory', 'KeyI')). */
  bind(action: string, ...codes: string[]): void {
    this.bindings.set(action, codes);
    this.rebuildCodeMap();
  }

  isDown(action: string): boolean {
    const codes = this.bindings.get(action);
    if (!codes) return false;
    for (let i = 0; i < codes.length; i++) {
      if (this.pressedCodes.has(codes[i]!)) return true;
    }
    return false;
  }

  /** True only on the first fixed step after the key went down. */
  wasPressed(action: string): boolean {
    const codes = this.bindings.get(action);
    if (!codes) return false;
    for (let i = 0; i < codes.length; i++) {
      if (this.justPressedCodes.has(codes[i]!)) return true;
    }
    return false;
  }

  isMouseDown(button: number): boolean {
    return this.mouseButtons.has(button);
  }

  get isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  consumePointerDelta(out: PointerDelta): void {
    out.x = this.pointerDeltaX;
    out.y = this.pointerDeltaY;
    this.pointerDeltaX = 0;
    this.pointerDeltaY = 0;
  }

  consumeWheelDelta(): number {
    const delta = this.wheelDelta;
    this.wheelDelta = 0;
    return delta;
  }

  /** Called once per fixed simulation step to expire edge-triggered input. */
  endFixedStep(): void {
    this.justPressedCodes.clear();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('pointerlockerror', this.onPointerLockError);
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.resetState();
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  private rebuildCodeMap(): void {
    this.codeToActions.clear();
    for (const [action, codes] of this.bindings) {
      for (const code of codes) {
        const actions = this.codeToActions.get(code);
        if (actions) actions.push(action);
        else this.codeToActions.set(code, [action]);
      }
    }
  }

  private requestPointerLock(): void {
    if (document.pointerLockElement === this.canvas) return;
    try {
      const request = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      request?.catch(() => {
        // Pointer lock can be rejected (iframe, automation, recent Esc); drag-look still works.
      });
    } catch {
      // Older browsers throw instead of rejecting.
    }
  }

  private resetState(): void {
    this.pressedCodes.clear();
    this.justPressedCodes.clear();
    this.mouseButtons.clear();
    this.dragging = false;
    this.dragButton = -1;
    this.pointerDeltaX = 0;
    this.pointerDeltaY = 0;
    this.wheelDelta = 0;
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (!this.codeToActions.has(event.code)) return;
    event.preventDefault();
    if (event.repeat) return;
    this.pressedCodes.add(event.code);
    this.justPressedCodes.add(event.code);
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    if (!this.codeToActions.has(event.code)) return;
    this.pressedCodes.delete(event.code);
  };

  private onWindowBlur = (): void => {
    this.resetState();
    this.pointerLocked = false;
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) this.resetState();
  };

  private onMouseDown = (event: MouseEvent): void => {
    this.mouseButtons.add(event.button);
    if (this.pointerLocked) return;
    if (event.button !== 0 && event.button !== 2) return;
    this.dragging = true;
    this.dragButton = event.button;
    this.dragDistance = 0;
    this.lastDragX = event.clientX;
    this.lastDragY = event.clientY;
  };

  private onMouseMove = (event: MouseEvent): void => {
    if (this.pointerLocked) {
      this.pointerDeltaX += event.movementX;
      this.pointerDeltaY += event.movementY;
      return;
    }
    if (!this.dragging) return;

    let dx = event.movementX;
    let dy = event.movementY;
    if (dx === 0 && dy === 0) {
      dx = event.clientX - this.lastDragX;
      dy = event.clientY - this.lastDragY;
    }
    this.lastDragX = event.clientX;
    this.lastDragY = event.clientY;
    this.dragDistance += Math.abs(dx) + Math.abs(dy);
    this.pointerDeltaX += dx;
    this.pointerDeltaY += dy;
  };

  private onMouseUp = (event: MouseEvent): void => {
    this.mouseButtons.delete(event.button);
    if (!this.dragging || event.button !== this.dragButton) return;

    const wasClick = this.dragDistance < 5 && event.button === 0;
    this.dragging = false;
    this.dragButton = -1;
    if (wasClick && !this.pointerLocked && event.target === this.canvas) {
      this.requestPointerLock();
    }
  };

  private onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    let delta = event.deltaY;
    if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) delta *= 33;
    else if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) delta *= 100;
    this.wheelDelta += Math.max(-240, Math.min(240, delta));
  };

  private onContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };

  private onPointerLockChange = (): void => {
    const locked = document.pointerLockElement === this.canvas;
    if (locked !== this.pointerLocked) {
      this.pointerLocked = locked;
      this.pointerDeltaX = 0;
      this.pointerDeltaY = 0;
    }
    if (locked) {
      this.dragging = false;
      this.dragButton = -1;
    }
  };

  private onPointerLockError = (): void => {
    this.pointerLocked = false;
  };
}
