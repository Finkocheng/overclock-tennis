// 仅调用标准 dual-rumble 握把双马达接口，内置 35ms 下发节流队列与 9 套震动包络预设
export type RumblePreset =
  | 'lightTap'
  | 'heavySmash'
  | 'iceCrackle'
  | 'engineRev'
  | 'laserPulse'
  | 'blockImpact'
  | 'iceSlide'
  | 'bombHeartbeat'
  | 'parryResonance';

interface RumbleStep {
  delayMs: number;
  durationMs: number;
  strong: number;
  weak: number;
}

const THROTTLE_MS = 35;

const PRESETS: Record<RumblePreset, RumbleStep[]> = {
  lightTap: [{ delayMs: 0, durationMs: 55, strong: 0.18, weak: 0.35 }],
  heavySmash: [{ delayMs: 0, durationMs: 140, strong: 0.82, weak: 0.65 }],
  iceCrackle: [
    { delayMs: 0, durationMs: 40, strong: 0.12, weak: 0.72 },
    { delayMs: 55, durationMs: 40, strong: 0.08, weak: 0.86 },
    { delayMs: 110, durationMs: 45, strong: 0.15, weak: 0.95 },
    { delayMs: 170, durationMs: 60, strong: 0.25, weak: 0.65 },
  ],
  engineRev: [
    { delayMs: 0, durationMs: 65, strong: 0.3, weak: 0.12 },
    { delayMs: 70, durationMs: 65, strong: 0.55, weak: 0.25 },
    { delayMs: 140, durationMs: 75, strong: 0.78, weak: 0.42 },
    { delayMs: 220, durationMs: 120, strong: 1.0, weak: 0.68 },
  ],
  laserPulse: [
    { delayMs: 0, durationMs: 45, strong: 0.2, weak: 0.5 },
    { delayMs: 65, durationMs: 45, strong: 0.42, weak: 0.75 },
    { delayMs: 130, durationMs: 55, strong: 0.65, weak: 0.95 },
    { delayMs: 195, durationMs: 90, strong: 0.88, weak: 1.0 },
  ],
  blockImpact: [
    { delayMs: 0, durationMs: 160, strong: 1.0, weak: 0.92 },
    { delayMs: 165, durationMs: 90, strong: 0.48, weak: 0.55 },
  ],
  iceSlide: [{ delayMs: 0, durationMs: 42, strong: 0.06, weak: 0.44 }],
  bombHeartbeat: [
    { delayMs: 0, durationMs: 48, strong: 0.48, weak: 0.16 },
    { delayMs: 90, durationMs: 65, strong: 0.78, weak: 0.30 },
  ],
  parryResonance: [
    { delayMs: 0, durationMs: 110, strong: 1.0, weak: 0.95 },
    { delayMs: 115, durationMs: 70, strong: 0.48, weak: 0.85 },
    { delayMs: 195, durationMs: 65, strong: 0.18, weak: 0.55 },
  ],
};

interface DualRumbleActuator {
  type?: string;
  playEffect?: (
    type: string,
    params: {
      startDelay?: number;
      duration: number;
      weakMagnitude: number;
      strongMagnitude: number;
    },
  ) => Promise<unknown>;
}

interface GamepadWithActuator extends Omit<Gamepad, 'vibrationActuator'> {
  vibrationActuator?: DualRumbleActuator | null;
}

export class RumbleManager {
  private lastSentAt = new Map<number, number>();
  private timers = new Map<number, number[]>();

  public isSupported(gamepadIndex: number): boolean {
    if (gamepadIndex < 0) return false;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads[gamepadIndex] as GamepadWithActuator | null;
    if (!pad || !pad.vibrationActuator) return false;
    return typeof pad.vibrationActuator.playEffect === 'function';
  }

  public trigger(gamepadIndex: number, preset: RumblePreset, scale = 1.0): void {
    if (!this.isSupported(gamepadIndex)) return;
    const steps = PRESETS[preset];
    if (!steps || steps.length === 0) return;

    this.clearScheduled(gamepadIndex);
    const created: number[] = [];

    for (const step of steps) {
      const strong = Math.min(1, Math.max(0, step.strong * scale));
      const weak = Math.min(1, Math.max(0, step.weak * scale));
      if (step.delayMs === 0) {
        this.sendImmediate(gamepadIndex, step.durationMs, strong, weak);
      } else {
        const id = window.setTimeout(() => {
          this.sendImmediate(gamepadIndex, step.durationMs, strong, weak);
        }, step.delayMs);
        created.push(id);
      }
    }
    this.timers.set(gamepadIndex, created);
  }

  public triggerCustom(gamepadIndex: number, durationMs: number, strong: number, weak: number): void {
    if (!this.isSupported(gamepadIndex)) return;
    this.sendImmediate(
      gamepadIndex,
      Math.max(20, Math.min(350, durationMs)),
      Math.min(1, Math.max(0, strong)),
      Math.min(1, Math.max(0, weak)),
    );
  }

  public clearAll(): void {
    for (const list of this.timers.values()) {
      for (const id of list) window.clearTimeout(id);
    }
    this.timers.clear();
  }

  private clearScheduled(gamepadIndex: number): void {
    const prev = this.timers.get(gamepadIndex);
    if (prev) {
      for (const id of prev) window.clearTimeout(id);
      this.timers.delete(gamepadIndex);
    }
  }

  private sendImmediate(gamepadIndex: number, durationMs: number, strong: number, weak: number): void {
    const now = performance.now();
    const last = this.lastSentAt.get(gamepadIndex) ?? 0;
    if (now - last < THROTTLE_MS) return;

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads[gamepadIndex] as GamepadWithActuator | null;
    const actuator = pad?.vibrationActuator;
    if (!actuator || typeof actuator.playEffect !== 'function') return;

    this.lastSentAt.set(gamepadIndex, now);
    try {
      const result = actuator.playEffect('dual-rumble', {
        startDelay: 0,
        duration: durationMs,
        strongMagnitude: strong,
        weakMagnitude: weak,
      });
      if (result && typeof (result as Promise<unknown>).catch === 'function') {
        (result as Promise<unknown>).catch(() => {});
      }
    } catch {
      // 浏览器/蓝牙不支持时静默降级
    }
  }
}
