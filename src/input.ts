import { RumbleManager } from './rumble';
import type { ControlMode, PlayerIndex, PlayerInputSnapshot, SwingSide, Vec2 } from './types';

const DEADZONE = 0.12;
const TRAIL_LEN = 14;
const SINGLE_TRIGGER_THRESHOLD = 0.18;
const CANCEL_OTHER_THRESHOLD = 0.50;
const DUAL_SIMULTANEOUS_THRESHOLD = 0.55;
const CANCEL_WINDOW_MS = 60;
const PEAK_SAMPLE_MS = 45;
const MOTION_COOLDOWN_S = 0.35;
const MOTION_FLICK_BASE_THRESHOLD = 2.6; // RS 每秒横向变化量基准
const MOTION_CALIBRATE_SECONDS = 3.0;

interface PerPlayerInputState {
  prevA: boolean;
  prevB: boolean;
  prevLB: boolean;
  prevRB: boolean;
  prevStart: boolean;
  prevDpadL: boolean;
  prevDpadR: boolean;
  prevDpadU: boolean;
  prevDpadD: boolean;
  prevLsNavL: boolean;
  prevLsNavR: boolean;
  prevLsNavU: boolean;
  prevLsNavD: boolean;
  prevRsX: number;
  smoothRs: Vec2;
  lsTrail: Vec2[];
  rsTrail: Vec2[];
  flickSpeed: number;
  motionCooldown: number;
  motionCalibrated: boolean;
  motionActiveSeconds: number;
  // 双轨扳机状态
  kbLtRamp: number;
  kbRtRamp: number;
  prevLt: number;
  prevRt: number;
  pendingSingleSide: 'left' | 'right' | null;
  pendingSingleAtMs: number;
  pendingPeakDepth: number;
  peakSamplingActive: boolean;
  dualLatched: boolean;
  chargingSide: 'left' | 'right' | 'dual' | null;
  chargeDepth: number;
  lastSampleLabel: string;
  lastSampleAt: number;
  activeSource: 'gamepad' | 'keyboard' | 'none';
}

function createInitialState(): PerPlayerInputState {
  return {
    prevA: false,
    prevB: false,
    prevLB: false,
    prevRB: false,
    prevStart: false,
    prevDpadL: false,
    prevDpadR: false,
    prevDpadU: false,
    prevDpadD: false,
    prevLsNavL: false,
    prevLsNavR: false,
    prevLsNavU: false,
    prevLsNavD: false,
    prevRsX: 0,
    smoothRs: { x: 0, y: 0 },
    lsTrail: [],
    rsTrail: [],
    flickSpeed: 0,
    motionCooldown: 0,
    motionCalibrated: false,
    motionActiveSeconds: 0,
    kbLtRamp: 0,
    kbRtRamp: 0,
    prevLt: 0,
    prevRt: 0,
    pendingSingleSide: null,
    pendingSingleAtMs: 0,
    pendingPeakDepth: 0,
    peakSamplingActive: false,
    dualLatched: false,
    chargingSide: null,
    chargeDepth: 0,
    lastSampleLabel: '',
    lastSampleAt: 0,
    activeSource: 'none',
  };
}

function applyDeadzone(x: number, y: number): Vec2 {
  const len = Math.hypot(x, y);
  if (len <= DEADZONE) return { x: 0, y: 0 };
  const scale = (Math.min(1, len) - DEADZONE) / (1 - DEADZONE);
  return { x: (x / len) * scale, y: (y / len) * scale };
}

export class InputManager {
  private keys = new Set<string>();
  private keyEdges = new Set<string>();
  private mouseNorm: Vec2 = { x: 0, y: 0 };
  private mouseActive = false;
  private states: [PerPlayerInputState, PerPlayerInputState] = [createInitialState(), createInitialState()];
  private rumble: RumbleManager;
  private connectedCount = 0;

  constructor(rumble: RumbleManager) {
    this.rumble = rumble;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('blur', this.onBlur);
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('blur', this.onBlur);
  }

  public getConnectedGamepadCount(): number {
    return this.connectedCount;
  }

  public resetMotionCalibration(playerIdx: PlayerIndex): void {
    const st = this.states[playerIdx];
    st.motionCalibrated = false;
    st.motionActiveSeconds = 0;
  }

  public forceMotionCalibrated(playerIdx: PlayerIndex): void {
    this.states[playerIdx].motionCalibrated = true;
    this.states[playerIdx].motionActiveSeconds = 0;
  }

  public recordHitSample(playerIdx: PlayerIndex, side: SwingSide, depth: number): void {
    const st = this.states[playerIdx];
    const pct = Math.round(Math.max(0, Math.min(1, depth)) * 100);
    const label = side === 'left' ? `LT ${pct}%` : side === 'right' ? `RT ${pct}%` : `必杀 ${pct}%`;
    st.lastSampleLabel = label;
    st.lastSampleAt = performance.now();
  }

  public poll(
    dt: number,
    controlModes: [ControlMode, ControlMode],
    sensitivities: [number, number],
    ballInSweetZone: [boolean, boolean],
    isReadyScreen: boolean,
    ultReady: [boolean, boolean] = [true, true],
  ): [PlayerInputSnapshot, PlayerInputSnapshot] {
    const nowMs = performance.now();
    const rawPads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
    const connected = rawPads.filter((p): p is Gamepad => p !== null && p.connected);
    this.connectedCount = connected.length;

    const p1 = this.pollPlayer(
      0,
      connected[0] ?? null,
      dt,
      nowMs,
      controlModes[0],
      sensitivities[0],
      ballInSweetZone[0],
      isReadyScreen,
      ultReady[0],
    );
    const p2 = this.pollPlayer(
      1,
      connected[1] ?? null,
      dt,
      nowMs,
      controlModes[1],
      sensitivities[1],
      ballInSweetZone[1],
      isReadyScreen,
      ultReady[1],
    );

    this.keyEdges.clear();
    return [p1, p2];
  }

  private pollPlayer(
    idx: PlayerIndex,
    pad: Gamepad | null,
    dt: number,
    nowMs: number,
    controlMode: ControlMode,
    sensitivity: number,
    inSweet: boolean,
    isReadyScreen: boolean,
    allowDualUlt: boolean,
  ): PlayerInputSnapshot {
    const st = this.states[idx];
    let rawLs: Vec2 = { x: 0, y: 0 };
    let rawRs: Vec2 = { x: 0, y: 0 };
    let rsFromMouse = false;
    let lt = 0;
    let rt = 0;
    let aNow = false;
    let bNow = false;
    let lbNow = false;
    let rbNow = false;
    let startNow = false;
    let dpadL = false;
    let dpadR = false;
    let dpadU = false;
    let dpadD = false;

    const padUsed =
      pad !== null &&
      (Math.hypot(pad.axes[0] ?? 0, pad.axes[1] ?? 0) > DEADZONE ||
        Math.hypot(pad.axes[2] ?? 0, pad.axes[3] ?? 0) > DEADZONE ||
        (pad.buttons[6]?.value ?? 0) > 0.06 ||
        (pad.buttons[7]?.value ?? 0) > 0.06 ||
        pad.buttons.some((b) => b.pressed));

    if (padUsed && pad) {
      st.activeSource = 'gamepad';
    }

    if (pad) {
      rawLs = applyDeadzone(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
      rawRs = applyDeadzone(pad.axes[2] ?? 0, pad.axes[3] ?? 0);
      if (idx === 0 && (rawRs.x !== 0 || rawRs.y !== 0)) {
        this.mouseActive = false;
      }
      lt = Math.max(0, Math.min(1, pad.buttons[6]?.value ?? 0));
      rt = Math.max(0, Math.min(1, pad.buttons[7]?.value ?? 0));
      aNow = !!pad.buttons[0]?.pressed;
      bNow = !!pad.buttons[1]?.pressed;
      lbNow = !!pad.buttons[4]?.pressed;
      rbNow = !!pad.buttons[5]?.pressed;
      startNow = !!pad.buttons[9]?.pressed;
      dpadU = !!pad.buttons[12]?.pressed;
      dpadD = !!pad.buttons[13]?.pressed;
      dpadL = !!pad.buttons[14]?.pressed;
      dpadR = !!pad.buttons[15]?.pressed;
    }

    // 键盘兜底（仅无真实手柄活动时补充或叠加输入）
    let kbActive = false;
    if (idx === 0) {
      const mx = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
      const my = (this.keys.has('KeyS') ? 1 : 0) - (this.keys.has('KeyW') ? 1 : 0);
      if (mx !== 0 || my !== 0) {
        const len = Math.hypot(mx, my);
        rawLs = { x: mx / len, y: my / len };
        kbActive = true;
      }

      const ax = (this.keys.has('KeyL') ? 1 : 0) - (this.keys.has('KeyJ') ? 1 : 0);
      const ay = (this.keys.has('KeyK') ? 1 : 0) - (this.keys.has('KeyI') ? 1 : 0);
      if (ax !== 0 || ay !== 0) {
        const len = Math.hypot(ax, ay);
        rawRs = { x: ax / len, y: ay / len };
        kbActive = true;
        this.mouseActive = false;
      } else if (this.mouseActive && !padUsed) {
        rawRs = { x: this.mouseNorm.x, y: this.mouseNorm.y };
        rsFromMouse = true;
      }

      // 按住 Q/E 时长模拟 0% ~ 100% 霍尔线性扳机
      if (this.keys.has('KeyQ')) {
        st.kbLtRamp = Math.min(1, st.kbLtRamp + dt * 3.1);
        lt = Math.max(lt, st.kbLtRamp);
        kbActive = true;
      } else {
        st.kbLtRamp = 0;
      }
      if (this.keys.has('KeyE')) {
        st.kbRtRamp = Math.min(1, st.kbRtRamp + dt * 3.1);
        rt = Math.max(rt, st.kbRtRamp);
        kbActive = true;
      } else {
        st.kbRtRamp = 0;
      }
      if (this.keys.has('Space')) {
        lt = 1;
        rt = 1;
        kbActive = true;
      }
      if (this.keys.has('Enter') || this.keyEdges.has('Enter')) {
        aNow = true;
        kbActive = true;
      }
      if (this.keys.has('Escape') || this.keyEdges.has('Escape')) {
        bNow = true;
        startNow = true;
        kbActive = true;
      }
      if (this.keyEdges.has('ArrowLeft') || this.keyEdges.has('KeyA')) dpadL = true;
      if (this.keyEdges.has('ArrowRight') || this.keyEdges.has('KeyD')) dpadR = true;
      if (this.keyEdges.has('ArrowUp') || this.keyEdges.has('KeyW')) dpadU = true;
      if (this.keyEdges.has('ArrowDown') || this.keyEdges.has('KeyS')) dpadD = true;
      if (this.keyEdges.has('KeyZ')) lbNow = true;
      if (this.keyEdges.has('KeyC')) rbNow = true;
    } else if (!pad) {
      // 无二手柄时的双人本地调试键位
      const mx = (this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('ArrowLeft') ? 1 : 0);
      const my = (this.keys.has('ArrowDown') ? 1 : 0) - (this.keys.has('ArrowUp') ? 1 : 0);
      if (mx !== 0 || my !== 0) {
        const len = Math.hypot(mx, my);
        rawLs = { x: mx / len, y: my / len };
        kbActive = true;
      }
      if (this.keys.has('KeyN')) {
        st.kbLtRamp = Math.min(1, st.kbLtRamp + dt * 3.1);
        lt = Math.max(lt, st.kbLtRamp);
        kbActive = true;
      } else {
        st.kbLtRamp = 0;
      }
      if (this.keys.has('KeyM')) {
        st.kbRtRamp = Math.min(1, st.kbRtRamp + dt * 3.1);
        rt = Math.max(rt, st.kbRtRamp);
        kbActive = true;
      } else {
        st.kbRtRamp = 0;
      }
      if (this.keys.has('ShiftRight')) {
        lt = 1;
        rt = 1;
        kbActive = true;
      }
    }

    if (kbActive && !padUsed) {
      st.activeSource = 'keyboard';
    } else if (!pad && st.activeSource === 'gamepad') {
      st.activeSource = kbActive ? 'keyboard' : 'none';
    }

    // 摇杆 RS 轻度指数平滑（2D 地面落点光标提速至更跟手，同时过滤微小抖动）
    const smoothFactor = Math.min(1, dt * 22);
    st.smoothRs.x += (rawRs.x - st.smoothRs.x) * smoothFactor;
    st.smoothRs.y += (rawRs.y - st.smoothRs.y) * smoothFactor;
    const rsActive = rsFromMouse || Math.hypot(rawRs.x, rawRs.y) > 0.01;

    // 轨迹残影（最多 14 帧）
    st.lsTrail.push({ x: rawLs.x, y: rawLs.y });
    if (st.lsTrail.length > TRAIL_LEN) st.lsTrail.shift();
    st.rsTrail.push({ x: st.smoothRs.x, y: st.smoothRs.y });
    if (st.rsTrail.length > TRAIL_LEN) st.rsTrail.shift();

    // 体感模式：帧间差分估算横向角速度 + 准备页校准
    const rsDeltaX = rawRs.x - st.prevRsX;
    st.prevRsX = rawRs.x;
    const rawFlickSpeed = dt > 0.001 ? Math.abs(rsDeltaX) / dt : 0;
    const scaledFlick = rawFlickSpeed * sensitivity;
    st.flickSpeed = Math.max(scaledFlick, st.flickSpeed * Math.max(0, 1 - dt * 6));
    st.motionCooldown = Math.max(0, st.motionCooldown - dt);

    if (controlMode === 'motion' && isReadyScreen) {
      st.motionActiveSeconds += dt;
      if (
        !st.motionCalibrated &&
        (scaledFlick > MOTION_FLICK_BASE_THRESHOLD * 0.72 ||
          (st.activeSource === 'keyboard' && this.keyEdges.has('KeyF')))
      ) {
        st.motionCalibrated = true;
        if (pad) this.rumble.trigger(pad.index, 'lightTap', 0.9);
      }
    } else if (controlMode !== 'motion') {
      st.motionActiveSeconds = 0;
    }

    // 边沿检测（合并左摇杆四向越阈边沿，方便菜单与暂停项切换）
    const lsNavL = rawLs.x < -0.55;
    const lsNavR = rawLs.x > 0.55;
    const lsNavU = rawLs.y < -0.55;
    const lsNavD = rawLs.y > 0.55;
    const lsNavLPressed = lsNavL && !st.prevLsNavL;
    const lsNavRPressed = lsNavR && !st.prevLsNavR;
    const lsNavUPressed = lsNavU && !st.prevLsNavU;
    const lsNavDPressed = lsNavD && !st.prevLsNavD;

    const aPressed = aNow && !st.prevA;
    const bPressed = bNow && !st.prevB;
    const lbPressed = lbNow && !st.prevLB;
    const rbPressed = rbNow && !st.prevRB;
    const startPressed = startNow && !st.prevStart;
    const dpadLPressed = (dpadL && !st.prevDpadL) || lsNavLPressed;
    const dpadRPressed = (dpadR && !st.prevDpadR) || lsNavRPressed;
    const dpadUPressed = (dpadU && !st.prevDpadU) || lsNavUPressed;
    const dpadDPressed = (dpadD && !st.prevDpadD) || lsNavDPressed;

    st.prevA = aNow;
    st.prevB = bNow;
    st.prevLB = lbNow;
    st.prevRB = rbNow;
    st.prevStart = startNow;
    st.prevDpadL = dpadL;
    st.prevDpadR = dpadR;
    st.prevDpadU = dpadU;
    st.prevDpadD = dpadD;
    st.prevLsNavL = lsNavL;
    st.prevLsNavR = lsNavR;
    st.prevLsNavU = lsNavU;
    st.prevLsNavD = lsNavD;

    // 双轨霍尔线性扳机：已移除双扳机格挡，LT+RT 仅在满能（allowDualUlt）时释放必杀技；
    // 单侧 LT / RT 同步输出 0ms freshSwingEdge 供极窄窗口精确时机回击反制必杀技判定
    let swingTrigger: PlayerInputSnapshot['swingTrigger'] = null;
    let cancelToDual = false;
    let dualUltTriggered = false;
    let releaseHit: PlayerInputSnapshot['releaseHit'] = null;
    let freshSwingEdge: 'left' | 'right' | null = null;
    let freshSwingAtMs = 0;
    const dualHeld = lt >= DUAL_SIMULTANEOUS_THRESHOLD && rt >= DUAL_SIMULTANEOUS_THRESHOLD;

    if (controlMode === 'stick') {
      const ltCrossedUp = lt >= SINGLE_TRIGGER_THRESHOLD && st.prevLt < SINGLE_TRIGGER_THRESHOLD;
      const rtCrossedUp = rt >= SINGLE_TRIGGER_THRESHOLD && st.prevRt < SINGLE_TRIGGER_THRESHOLD;
      const ltReleased = lt < 0.1 && st.prevLt >= SINGLE_TRIGGER_THRESHOLD;
      const rtReleased = rt < 0.1 && st.prevRt >= SINGLE_TRIGGER_THRESHOLD;
      const bothCrossedSameFrame = ltCrossedUp && rtCrossedUp;

      // 记录 0ms 单侧新鲜按压边沿（防同时按 Space 误触发单侧挥拍）
      if (!(allowDualUlt && dualHeld) && !bothCrossedSameFrame) {
        if (ltCrossedUp) {
          freshSwingEdge = 'left';
          freshSwingAtMs = nowMs;
        } else if (rtCrossedUp) {
          freshSwingEdge = 'right';
          freshSwingAtMs = nowMs;
        }
      }

      // 仅满能时允许双扳机（LT+RT）释放超频必杀技，不再作为格挡触发
      if (allowDualUlt && dualHeld && !st.dualLatched) {
        if (st.pendingSingleSide !== null && nowMs - st.pendingSingleAtMs <= CANCEL_WINDOW_MS) {
          cancelToDual = true;
        }
        st.dualLatched = true;
        st.pendingSingleSide = null;
        st.peakSamplingActive = false;
        dualUltTriggered = true;
        swingTrigger = {
          side: 'dual',
          depth: Math.max(lt, rt),
          fromMotion: false,
          fromPeakSample: false,
          atMs: nowMs,
        };
      } else if (allowDualUlt && st.pendingSingleSide !== null && nowMs - st.pendingSingleAtMs <= CANCEL_WINDOW_MS) {
        const other = st.pendingSingleSide === 'left' ? rt : lt;
        if (other >= CANCEL_OTHER_THRESHOLD) {
          cancelToDual = true;
          st.dualLatched = true;
          st.pendingSingleSide = null;
          st.peakSamplingActive = false;
          dualUltTriggered = true;
          swingTrigger = {
            side: 'dual',
            depth: Math.max(lt, rt),
            fromMotion: false,
            fromPeakSample: false,
            atMs: nowMs,
          };
        }
      }

      if (!dualUltTriggered && !cancelToDual && !bothCrossedSameFrame && !(allowDualUlt && dualHeld)) {
        if (ltCrossedUp) {
          st.pendingSingleSide = 'left';
          st.pendingSingleAtMs = nowMs;
          st.pendingPeakDepth = lt;
          st.peakSamplingActive = false;
          // LT 切削 0ms 即时干脆出拍
          if (inSweet) {
            swingTrigger = {
              side: 'left',
              depth: lt,
              fromMotion: false,
              fromPeakSample: false,
              atMs: nowMs,
            };
          }
        } else if (rtCrossedUp) {
          st.pendingSingleSide = 'right';
          st.pendingSingleAtMs = nowMs;
          st.pendingPeakDepth = rt;
          if (inSweet) {
            if (rt >= 0.8) {
              // 极快踩底 ≥80%，0ms 当帧直接触发满程暴扣
              st.peakSamplingActive = false;
              swingTrigger = {
                side: 'right',
                depth: rt,
                fromMotion: false,
                fromPeakSample: true,
                atMs: nowMs,
              };
            } else {
              // 等待 45ms 峰值采样窗口（或提前冲破 80% / 松手）再结算 RT 力度
              st.peakSamplingActive = true;
            }
          } else {
            st.peakSamplingActive = false;
          }
        }
      }

      // 甜区内 RT 急按 45ms 峰值采样：冲破 80% / 提前松手 / 满 45ms 时结算触发，保留首次按压时间戳
      if (!dualUltTriggered && !cancelToDual && st.peakSamplingActive && st.pendingSingleSide !== null) {
        const cur = st.pendingSingleSide === 'left' ? lt : rt;
        if (cur > st.pendingPeakDepth) st.pendingPeakDepth = cur;
        if (cur >= 0.8 || cur < 0.1 || nowMs - st.pendingSingleAtMs >= PEAK_SAMPLE_MS) {
          st.peakSamplingActive = false;
          swingTrigger = {
            side: st.pendingSingleSide,
            depth: st.pendingPeakDepth,
            fromMotion: false,
            fromPeakSample: true,
            atMs: st.pendingSingleAtMs,
          };
        }
      }

      // 预按蓄力显示状态（未满能同按双扳机不再摆格挡姿态）
      if (allowDualUlt && dualHeld) {
        st.chargingSide = 'dual';
        st.chargeDepth = Math.max(lt, rt);
      } else if (!dualHeld && lt >= 0.12 && lt >= rt) {
        st.chargingSide = 'left';
        st.chargeDepth = lt;
      } else if (!dualHeld && rt >= 0.12) {
        st.chargingSide = 'right';
        st.chargeDepth = rt;
      } else {
        st.chargingSide = null;
        st.chargeDepth = 0;
      }

      // 提前捏住蓄力，松手结算
      if (!st.dualLatched) {
        if (ltReleased && st.prevLt >= 0.18 && inSweet) {
          releaseHit = { side: 'left', depth: st.peakSamplingActive ? st.pendingPeakDepth : st.prevLt };
        } else if (rtReleased && st.prevRt >= 0.18 && inSweet) {
          releaseHit = { side: 'right', depth: st.peakSamplingActive ? st.pendingPeakDepth : st.prevRt };
        }
      }

      if (lt < 0.25 && rt < 0.25) {
        st.dualLatched = false;
        st.pendingSingleSide = null;
      }
    } else {
      // 体感模式：未按扳机绝不误触；按住 LT/RT + 横甩触发，并锁定 0.35s 回手冷却
      if (allowDualUlt && dualHeld) {
        st.chargingSide = 'dual';
        st.chargeDepth = Math.max(lt, rt);
      } else if (!dualHeld && lt >= 0.2) {
        st.chargingSide = 'left';
        st.chargeDepth = lt;
      } else if (!dualHeld && rt >= 0.2) {
        st.chargingSide = 'right';
        st.chargeDepth = rt;
      } else {
        st.chargingSide = null;
        st.chargeDepth = 0;
      }

      const flickTriggered =
        st.motionCooldown <= 0 &&
        (scaledFlick >= MOTION_FLICK_BASE_THRESHOLD ||
          (st.activeSource === 'keyboard' &&
            (this.keyEdges.has('KeyQ') || this.keyEdges.has('KeyE') || this.keyEdges.has('Space'))));

      if (flickTriggered) {
        if (allowDualUlt && dualHeld) {
          dualUltTriggered = true;
          swingTrigger = {
            side: 'dual',
            depth: Math.max(lt, rt),
            fromMotion: true,
            fromPeakSample: false,
            atMs: nowMs,
          };
          st.motionCooldown = MOTION_COOLDOWN_S;
        } else if (!dualHeld && lt >= 0.25) {
          freshSwingEdge = 'left';
          freshSwingAtMs = nowMs;
          swingTrigger = {
            side: 'left',
            depth: Math.min(0.62, Math.max(0.32, lt)), // 按住 LT + 横甩默认偏切削/弧线控力
            fromMotion: true,
            fromPeakSample: false,
            atMs: nowMs,
          };
          st.motionCooldown = MOTION_COOLDOWN_S;
        } else if (!dualHeld && rt >= 0.25) {
          freshSwingEdge = 'right';
          freshSwingAtMs = nowMs;
          swingTrigger = {
            side: 'right',
            depth: rt >= 0.85 ? 1.0 : Math.max(0.65, rt), // 按住 RT + 横甩偏暴力平击/重扣
            fromMotion: true,
            fromPeakSample: false,
            atMs: nowMs,
          };
          st.motionCooldown = MOTION_COOLDOWN_S;
        }
      }
    }

    st.prevLt = lt;
    st.prevRt = rt;

    return {
      source: st.activeSource,
      gamepadIndex: pad ? pad.index : -1,
      gamepadName: pad ? pad.id : st.activeSource === 'keyboard' ? '键盘兜底' : '未连接手柄',
      rumbleSupported: pad ? this.rumble.isSupported(pad.index) : false,
      ls: rawLs,
      rs: { x: st.smoothRs.x, y: st.smoothRs.y },
      rsActive,
      rsFromMouse,
      lsTrail: st.lsTrail.slice(),
      rsTrail: st.rsTrail.slice(),
      lt,
      rt,
      flickSpeed: Math.min(1, st.flickSpeed / (MOTION_FLICK_BASE_THRESHOLD * 1.4)),
      motionCalibrated: st.motionCalibrated,
      motionHintVisible:
        controlMode === 'motion' &&
        isReadyScreen &&
        !st.motionCalibrated &&
        st.motionActiveSeconds >= MOTION_CALIBRATE_SECONDS,
      lastSampleLabel: st.lastSampleLabel,
      lastSampleAt: st.lastSampleAt,
      buttonAPressed: aPressed,
      buttonBPressed: bPressed,
      buttonLBPressed: lbPressed,
      buttonRBPressed: rbPressed,
      buttonStartPressed: startPressed,
      dpadLeft: dpadLPressed,
      dpadRight: dpadRPressed,
      dpadUp: dpadUPressed,
      dpadDown: dpadDPressed,
      chargingSide: st.chargingSide,
      chargeDepth: st.chargeDepth,
      dualHeld,
      dualUltTriggered,
      motionCooldownLeft: st.motionCooldown,
      freshSwingEdge,
      freshSwingAtMs,
      swingTrigger,
      cancelToDual,
      releaseHit,
    };
  }

  public getPeakSampleDepth(idx: PlayerIndex, fallback: number): number {
    const st = this.states[idx];
    if (st.pendingSingleSide !== null) {
      return Math.max(fallback, st.pendingPeakDepth);
    }
    return fallback;
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      e.preventDefault();
    }
    if (!this.keys.has(e.code)) {
      this.keyEdges.add(e.code);
    }
    this.keys.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onMouseMove = (e: MouseEvent): void => {
    const stage = document.getElementById('stage');
    const rect = stage ? stage.getBoundingClientRect() : null;
    const left = rect ? rect.left : 0;
    const top = rect ? rect.top : 0;
    const w = rect && rect.width > 0 ? rect.width : window.innerWidth || 1;
    const h = rect && rect.height > 0 ? rect.height : window.innerHeight || 1;
    const nx = ((e.clientX - left) / w) * 2 - 1;
    const ny = ((e.clientY - top) / h) * 2 - 1;
    this.mouseNorm = { x: Math.max(-1, Math.min(1, nx)), y: Math.max(-1, Math.min(1, ny)) };
    this.mouseActive = true;
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.keyEdges.clear();
  };
}
