export interface InputCallbacks {
  onFireShot: (powerNorm: number) => void;
  onToggleOverhead: () => void;
  onTogglePowerup: (slot: number) => void;
  onToggleMenu: () => void;
  onToggleMusic: () => void;
  onConfirmIntro: () => void;
  onConfirmPlacement: () => void;
  onMoveCuePlacement: (x: number, z: number) => void;
  onPowerChange: (powerNorm: number) => void;
  onResetOrbit: () => void;
  onUserInteract: () => void;
}

export class InputManager {
  private keys = new Set<string>();
  private canvas: HTMLCanvasElement;
  private cb: InputCallbacks;
  private screenToFelt: (x: number, y: number) => { x: number; z: number } | null;

  // Mouse drag state
  private draggingAim = false;
  private draggingOrbit = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private lastRightClickAt = 0;

  // Power charging state (Space / Gamepad Cross / UI button)
  isCharging = false;
  chargeValue = 0;
  private chargeDir = 1;
  private prevGamepadButtons: boolean[] = [];

  // External state flags provided by main loop
  canAim = false;
  placingCue = false;
  overheadMode = false;
  inIntro = true;

  // Outputs applied each frame
  aimYawDelta = 0;
  orbitYawDelta = 0;
  zoomDelta = 0;
  pitchDelta = 0;

  constructor(
    canvas: HTMLCanvasElement,
    screenToFelt: (x: number, y: number) => { x: number; z: number } | null,
    callbacks: InputCallbacks,
  ) {
    this.canvas = canvas;
    this.screenToFelt = screenToFelt;
    this.cb = callbacks;
    this.bindEvents();
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', this.onContextMenu);
  }

  private onBlur = (): void => {
    this.keys.clear();
  };

  private getPrecisionMultiplier(e?: PointerEvent): number {
    const ctrl =
      this.keys.has('ControlLeft') || this.keys.has('ControlRight') || Boolean(e?.ctrlKey);
    const shift =
      this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || Boolean(e?.shiftKey);
    if (ctrl && shift) return 0.04;
    if (ctrl) return 0.08;
    if (shift) return 0.22;
    return 1.0;
  }

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    this.cb.onUserInteract();
    if (this.inIntro && (e.code === 'Enter' || e.code === 'Space')) {
      e.preventDefault();
      this.cb.onConfirmIntro();
      return;
    }

    if (
      ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code) ||
      (e.ctrlKey && ['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight'].includes(e.code))
    ) {
      e.preventDefault();
    }

    if (e.repeat) {
      this.keys.add(e.code);
      return;
    }

    this.keys.add(e.code);
    if (e.code === 'KeyV') this.cb.onToggleOverhead();
    else if (e.code === 'KeyR') this.cb.onResetOrbit();
    else if (e.code === 'Escape') this.cb.onToggleMenu();
    else if (e.code === 'KeyM') this.cb.onToggleMusic();
    else if (e.code === 'Digit1') this.cb.onTogglePowerup(0);
    else if (e.code === 'Digit2') this.cb.onTogglePowerup(1);
    else if (e.code === 'Digit3') this.cb.onTogglePowerup(2);
    else if (e.code === 'Enter' && this.placingCue) {
      this.cb.onConfirmPlacement();
    } else if (e.code === 'Space' && this.canAim && !this.placingCue) {
      this.startCharging();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    if (e.code === 'Space' && this.isCharging) {
      this.releaseCharge();
    }
  };

  private onPointerDown = (e: PointerEvent): void => {
    this.cb.onUserInteract();
    if (this.inIntro) {
      this.cb.onConfirmIntro();
      return;
    }
    if (this.placingCue && e.button === 0) {
      const pt = this.screenToFelt(e.clientX, e.clientY);
      if (pt) {
        this.cb.onMoveCuePlacement(pt.x, pt.z);
        this.cb.onConfirmPlacement();
      }
      return;
    }
    if (e.button === 2) {
      const now = performance.now();
      if (now - this.lastRightClickAt < 320) {
        this.cb.onResetOrbit();
        this.lastRightClickAt = 0;
      } else {
        this.lastRightClickAt = now;
      }
      this.draggingOrbit = true;
    } else if (e.button === 0 && this.canAim) {
      this.draggingAim = true;
    }
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.placingCue) {
      const pt = this.screenToFelt(e.clientX, e.clientY);
      if (pt) this.cb.onMoveCuePlacement(pt.x, pt.z);
      return;
    }
    if (!this.draggingAim && !this.draggingOrbit) return;

    const dx = e.clientX - this.lastMouseX;
    const dy = e.clientY - this.lastMouseY;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;

    const precision = this.getPrecisionMultiplier(e);
    if (this.draggingAim) {
      this.aimYawDelta += dx * 0.0055 * precision;
    } else if (this.draggingOrbit) {
      this.orbitYawDelta += dx * 0.007 * precision;
      this.pitchDelta = Math.max(-0.5, Math.min(0.5, this.pitchDelta + dy * 0.004));
    }
  };

  private onPointerUp = (): void => {
    this.draggingAim = false;
    this.draggingOrbit = false;
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.zoomDelta += e.deltaY * 0.0014;
  };

  startCharging(): void {
    if (!this.canAim || this.placingCue) return;
    this.isCharging = true;
    this.chargeValue = 0.06;
    this.chargeDir = 1;
    this.cb.onPowerChange(this.chargeValue);
  }

  setManualPower(norm: number): void {
    this.chargeValue = Math.max(0.06, Math.min(1, norm));
    this.cb.onPowerChange(this.chargeValue);
  }

  releaseCharge(): void {
    if (!this.isCharging) return;
    this.isCharging = false;
    const power = Math.max(0.08, this.chargeValue);
    this.chargeValue = 0;
    this.cb.onPowerChange(0);
    this.cb.onFireShot(power);
  }

  update(dt: number): void {
    const precision = this.getPrecisionMultiplier();
    const aimSpeed = 1.65 * precision;

    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) this.aimYawDelta -= aimSpeed * dt;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) this.aimYawDelta += aimSpeed * dt;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) this.zoomDelta -= 1.35 * dt;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) this.zoomDelta += 1.35 * dt;

    // Oscillating shot power meter (authentic to 2004 InputSystem.cpp!)
    if (this.isCharging) {
      this.chargeValue += this.chargeDir * 1.18 * dt;
      if (this.chargeValue >= 1.0) {
        this.chargeValue = 1.0;
        this.chargeDir = -1;
      } else if (this.chargeValue <= 0.06) {
        this.chargeValue = 0.06;
        this.chargeDir = 1;
      }
      this.cb.onPowerChange(this.chargeValue);
    }

    // Native Browser Gamepad API (PS2 DualShock mapping!)
    this.pollGamepad(dt, precision);
  }

  private pollGamepad(dt: number, precision: number): void {
    const pads = navigator.getGamepads?.();
    if (!pads) return;
    const pad = pads.find((p) => p !== null);
    if (!pad) return;

    const deadzone = 0.16;
    const lx = Math.abs(pad.axes[0] ?? 0) > deadzone ? pad.axes[0] : 0;
    const ry = Math.abs(pad.axes[3] ?? 0) > deadzone ? pad.axes[3] : 0;
    if (lx !== 0) {
      this.aimYawDelta += lx * Math.abs(lx) * 2.1 * precision * dt;
    }
    if (ry !== 0) {
      this.zoomDelta += ry * 1.6 * dt;
    }

    const pressed = (idx: number) => !!pad.buttons[idx]?.pressed;
    const justPressed = (idx: number) => pressed(idx) && !this.prevGamepadButtons[idx];
    const justReleased = (idx: number) => !pressed(idx) && !!this.prevGamepadButtons[idx];

    if (this.inIntro && (justPressed(9) || justPressed(0))) {
      this.cb.onConfirmIntro();
    } else if (justPressed(9)) {
      this.cb.onToggleMenu();
    }
    if (justPressed(3)) this.cb.onToggleOverhead(); // Triangle / Y
    if (justPressed(2)) this.cb.onTogglePowerup(0);   // Square / X

    if (this.canAim && !this.placingCue) {
      if (justPressed(0)) this.startCharging();       // Cross / A
      if (justReleased(0) && this.isCharging) this.releaseCharge();
    } else if (this.placingCue && justPressed(0)) {
      this.cb.onConfirmPlacement();
    }

    this.prevGamepadButtons = pad.buttons.map((b) => b.pressed);
  }

  consumeDeltas() {
    const out = {
      yaw: this.aimYawDelta,
      orbitYaw: this.orbitYawDelta,
      zoom: this.zoomDelta,
      pitch: this.pitchDelta,
    };
    this.aimYawDelta = 0;
    this.orbitYawDelta = 0;
    this.zoomDelta = 0;
    this.pitchDelta = 0;
    return out;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
  }
}
