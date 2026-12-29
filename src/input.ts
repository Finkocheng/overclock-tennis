import { RumbleManager } from './rumble';
import { NsGyroManager } from './nsGyro';
import type { ControlMode, PlayerIndex, PlayerInputSnapshot, SwingSide, Vec2 } from './types';

const DEADZONE = 0.12;
const TRAIL_LEN = 14;
const SINGLE_TRIGGER_THRESHOLD = 0.18;
const CANCEL_OTHER_THRESHOLD = 0.30;
const DUAL_SIMULTANEOUS_THRESHOLD = 0.35;
const CANCEL_WINDOW_MS = 95;
const PEAK_SAMPLE_MS = 45;
const MOTION_COOLDOWN_S = 0.13;
const MOTION_REARM_RATIO = 0.56;
const MOTION_REARM_MAX_S = 0.22;
const MOTION_FLICK_BASE_THRESHOLD = 2.6; // RS 每秒变化量基准
const MOTION_CALIBRATE_SECONDS = 3.0;
const NS_SWING_THRESHOLD_DPS = 155; // NS 原生陀螺仪甩拍触发阈值 (deg/s)
const NS_PEAK_WINDOW_MS = 20; // 方向峰值采样窗口（区分左右甩 vs 上下甩）

interface PerPlayerInputState {
  prevA: boolean;
  prevB: boolean;
  prevX: boolean;
  prevY: boolean;
  prevBack: boolean;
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
  prevRsY: number;
  smoothRs: Vec2;
  lsTrail: Vec2[];
  rsTrail: Vec2[];
  flickSpeed: number;
  motionHorizNorm: number;
  motionVertNorm: number;
  motionLastGesture: 'horiz' | 'vert' | 'ult' | null;
  motionPending: boolean;
  motionPendingAtMs: number;
  motionPeakHoriz: number;
  motionPeakVert: number;
  motionPeakRtHeld: boolean;
  motionCooldown: number;
  motionNeedRearm: boolean;
  motionRearmTimer: number;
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
    prevX: false,
    prevY: false,
    prevBack: false,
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
    prevRsY: 0,
    smoothRs: { x: 0, y: 0 },
    lsTrail: [],
    rsTrail: [],
    flickSpeed: 0,
    motionHorizNorm: 0,
    motionVertNorm: 0,
    motionLastGesture: null,
    motionPending: false,
    motionPendingAtMs: 0,
    motionPeakHoriz: 0,
    motionPeakVert: 0,
    motionPeakRtHeld: false,
    motionCooldown: 0,
    motionNeedRearm: false,
    motionRearmTimer: 0,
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
  private nsGyro = new NsGyroManager();
  private connectedCount = 0;

  constructor(rumble: RumbleManager) {
    this.rumble = rumble;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('blur', this.onBlur);
    void this.nsGyro.tryAutoReconnect();
  }

  public isNsGyroSupported(): boolean {
    return this.nsGyro.isSupported();
  }

  public connectNsGyro(playerIdx: PlayerIndex, allowAnyHid = false): Promise<{ ok: boolean; message: string }> {
    return this.nsGyro.connect(playerIdx, allowAnyHid);
  }

  public disconnectNsGyro(playerIdx: PlayerIndex): Promise<void> {
    return this.nsGyro.disconnect(playerIdx);
  }

  public recalibrateNsGyro(playerIdx: PlayerIndex): void {
    this.nsGyro.recalibrate(playerIdx);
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
    let xNow = false;
    let yNow = false;
    let backNow = false;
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
      xNow = !!pad.buttons[2]?.pressed;
      yNow = !!pad.buttons[3]?.pressed;
      lbNow = !!pad.buttons[4]?.pressed;
      rbNow = !!pad.buttons[5]?.pressed;
      backNow = !!pad.buttons[8]?.pressed;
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
      if (this.keyEdges.has('KeyX')) xNow = true;
      if (this.keyEdges.has('KeyR')) yNow = true;
      if (this.keyEdges.has('Backquote') || this.keyEdges.has('KeyV')) backNow = true;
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

    // 体感模式：优先读取 NS 原生 180Hz WebHID 陀螺仪，未连接时回退全局映射 RS 差分
    const nsSnap = this.nsGyro.getSnapshot(idx);
    const useNsGyro = nsSnap.connected && nsSnap.packetRateHz > 0;
    const rsDeltaX = rawRs.x - st.prevRsX;
    const rsDeltaY = rawRs.y - st.prevRsY;
    st.prevRsX = rawRs.x;
    st.prevRsY = rawRs.y;

    const rsVelX = dt > 0.001 ? Math.abs(rsDeltaX) / dt : 0;
    const rsVelY = dt > 0.001 ? Math.abs(rsDeltaY) / dt : 0;
    const scaledRsH = rsVelX * sensitivity;
    const scaledRsV = rsVelY * sensitivity;
    const scaledNsH = nsSnap.horizDps * sensitivity;
    const scaledNsV = nsSnap.vertDps * sensitivity;
    const trigNsH = (nsSnap.instHorizDps ?? nsSnap.horizDps) * sensitivity;
    const trigNsV = (nsSnap.instVertDps ?? nsSnap.vertDps) * sensitivity;

    const instHorizNorm = useNsGyro
      ? Math.min(1.5, scaledNsH / (NS_SWING_THRESHOLD_DPS * 1.45))
      : Math.min(1.5, scaledRsH / (MOTION_FLICK_BASE_THRESHOLD * 1.4));
    const instVertNorm = useNsGyro
      ? Math.min(1.5, scaledNsV / (NS_SWING_THRESHOLD_DPS * 1.45))
      : Math.min(1.5, scaledRsV / (MOTION_FLICK_BASE_THRESHOLD * 1.4));

    const decay = Math.exp(-dt / 0.085);
    st.motionHorizNorm = Math.max(instHorizNorm, st.motionHorizNorm * decay);
    st.motionVertNorm = Math.max(instVertNorm, st.motionVertNorm * decay);
    st.flickSpeed = Math.max(st.motionHorizNorm, st.motionVertNorm);
    st.motionCooldown = Math.max(0, st.motionCooldown - dt);
    st.motionRearmTimer = Math.max(0, st.motionRearmTimer - dt);

    if (controlMode === 'motion' && useNsGyro) {
      st.motionCalibrated = true;
      st.motionActiveSeconds = 0;
    } else if (controlMode === 'motion' && isReadyScreen) {
      st.motionActiveSeconds += dt;
      if (
        !st.motionCalibrated &&
        (Math.max(scaledRsH, scaledRsV) > MOTION_FLICK_BASE_THRESHOLD * 0.72 ||
          (st.activeSource === 'keyboard' && this.keyEdges.has('KeyF')))
      ) {
        st.motionCalibrated = true;
        if (pad) this.rumble.trigger(pad.index, 'lightTap', 0.9);
      }
    } else if (controlMode !== 'motion') {
      st.motionActiveSeconds = 0;
      st.motionPending = false;
      st.motionNeedRearm = false;
      st.motionRearmTimer = 0;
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
    const xPressed = xNow && !st.prevX;
    const yPressed = yNow && !st.prevY;
    const backPressed = backNow && !st.prevBack;
    const lbPressed = lbNow && !st.prevLB;
    const rbPressed = rbNow && !st.prevRB;
    const startPressed = startNow && !st.prevStart;
    const dpadLPressed = (dpadL && !st.prevDpadL) || lsNavLPressed;
    const dpadRPressed = (dpadR && !st.prevDpadR) || lsNavRPressed;
    const dpadUPressed = (dpadU && !st.prevDpadU) || lsNavUPressed;
    const dpadDPressed = (dpadD && !st.prevDpadD) || lsNavDPressed;

    st.prevA = aNow;
    st.prevB = bNow;
    st.prevX = xNow;
    st.prevY = yNow;
    st.prevBack = backNow;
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
          if (inSweet) {
            if (allowDualUlt) {
              // 满能时预留 45ms 合拍/采样窗，避免左手 LT 早 1 帧抢拍打出普通切削吞掉必杀
              st.peakSamplingActive = true;
            } else {
              st.peakSamplingActive = false;
              swingTrigger = {
                side: 'left',
                depth: lt,
                fromMotion: false,
                fromPeakSample: false,
                atMs: nowMs,
              };
            }
          } else {
            st.peakSamplingActive = false;
          }
        } else if (rtCrossedUp) {
          st.pendingSingleSide = 'right';
          st.pendingSingleAtMs = nowMs;
          st.pendingPeakDepth = rt;
          if (inSweet) {
            if (rt >= 0.8 && !(allowDualUlt && lt >= 0.15)) {
              // 极快踩底 ≥80%，且非满能同按蓄势时，0ms 当帧直接触发满程暴扣
              st.peakSamplingActive = false;
              swingTrigger = {
                side: 'right',
                depth: rt,
                fromMotion: false,
                fromPeakSample: true,
                atMs: nowMs,
              };
            } else {
              // 等待 45ms 峰值采样/合拍窗口（或提前冲破 80% / 松手）再结算 RT 力度
              st.peakSamplingActive = true;
            }
          } else {
            st.peakSamplingActive = false;
          }
        }
      }

      // 甜区内 RT 急按或满能 LT 预留 45ms 合拍/峰值采样：保留首次按压时间戳
      if (!dualUltTriggered && !cancelToDual && st.peakSamplingActive && st.pendingSingleSide !== null) {
        const cur = st.pendingSingleSide === 'left' ? lt : rt;
        if (cur > st.pendingPeakDepth) st.pendingPeakDepth = cur;
        const earlySmash = st.pendingSingleSide === 'right' && cur >= 0.8 && !(allowDualUlt && lt >= 0.15);
        if (earlySmash || cur < 0.1 || nowMs - st.pendingSingleAtMs >= PEAK_SAMPLE_MS) {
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
      // 体感模式：左右甩 = 青蓝高弧切削，上下甩 = 橙红扣杀，按住 RT(ZR) 甩 = 满能必杀
      const rtHeldForUlt = rt >= 0.35 || (useNsGyro && nsSnap.zrHeld);
      if (allowDualUlt && rtHeldForUlt) {
        st.chargingSide = 'dual';
        st.chargeDepth = Math.max(rt, nsSnap.zrHeld ? 1.0 : 0);
      } else if (st.motionHorizNorm > 0.25 && st.motionHorizNorm >= st.motionVertNorm) {
        st.chargingSide = 'left';
        st.chargeDepth = Math.min(1, st.motionHorizNorm);
      } else if (st.motionVertNorm > 0.25) {
        st.chargingSide = 'right';
        st.chargeDepth = Math.min(1, st.motionVertNorm);
      } else if (lt >= 0.2) {
        st.chargingSide = 'left';
        st.chargeDepth = lt;
      } else if (rt >= 0.2) {
        st.chargingSide = 'right';
        st.chargeDepth = rt;
      } else {
        st.chargingSide = null;
        st.chargeDepth = 0;
      }

      const curH = useNsGyro ? trigNsH : scaledRsH;
      const curV = useNsGyro ? trigNsV : scaledRsV;
      const thresh = useNsGyro ? NS_SWING_THRESHOLD_DPS : MOTION_FLICK_BASE_THRESHOLD;
      const rawOver = Math.max(curH, curV) >= thresh;
      if (st.motionNeedRearm && (Math.max(curH, curV) < thresh * MOTION_REARM_RATIO || st.motionRearmTimer <= 0)) {
        st.motionNeedRearm = false;
      }
      const kbFlick =
        st.activeSource === 'keyboard' &&
        (this.keyEdges.has('KeyQ') || this.keyEdges.has('KeyE') || this.keyEdges.has('Space'));

      if (st.motionCooldown <= 0 && !isReadyScreen) {
        if (kbFlick) {
          if (this.keyEdges.has('Space') && allowDualUlt) {
            dualUltTriggered = true;
            st.motionLastGesture = 'ult';
            swingTrigger = { side: 'dual', depth: 1.0, fromMotion: true, fromPeakSample: false, atMs: nowMs };
          } else if (this.keyEdges.has('KeyQ')) {
            freshSwingEdge = 'left';
            freshSwingAtMs = nowMs;
            st.motionLastGesture = 'horiz';
            swingTrigger = { side: 'left', depth: 0.55, fromMotion: true, fromPeakSample: false, atMs: nowMs };
          } else {
            freshSwingEdge = 'right';
            freshSwingAtMs = nowMs;
            st.motionLastGesture = 'vert';
            swingTrigger = { side: 'right', depth: 0.9, fromMotion: true, fromPeakSample: false, atMs: nowMs };
          }
          st.motionCooldown = MOTION_COOLDOWN_S;
        } else if (st.motionPending) {
          if (curH > st.motionPeakHoriz) st.motionPeakHoriz = curH;
          if (curV > st.motionPeakVert) st.motionPeakVert = curV;
          if (rtHeldForUlt) st.motionPeakRtHeld = true;

          const done = nowMs - st.motionPendingAtMs >= NS_PEAK_WINDOW_MS || (allowDualUlt && st.motionPeakRtHeld);
          if (done) {
            st.motionPending = false;
            st.motionCooldown = MOTION_COOLDOWN_S;
            st.motionNeedRearm = true;
            st.motionRearmTimer = MOTION_REARM_MAX_S;
            if (allowDualUlt && st.motionPeakRtHeld) {
              dualUltTriggered = true;
              st.motionLastGesture = 'ult';
              swingTrigger = { side: 'dual', depth: 1.0, fromMotion: true, fromPeakSample: false, atMs: st.motionPendingAtMs };
            } else if (st.motionPeakVert >= st.motionPeakHoriz * 0.88) {
              const powerNormV = Math.max(0, Math.min(1, (st.motionPeakVert - thresh) / (thresh * 2.2)));
              const depth =
                powerNormV < 0.35
                  ? 0.38 + (powerNormV / 0.35) * 0.2
                  : 0.8 + ((powerNormV - 0.35) / 0.65) * 0.2;
              st.motionLastGesture = 'vert';
              swingTrigger = { side: 'right', depth, fromMotion: true, fromPeakSample: false, atMs: st.motionPendingAtMs };
            } else {
              const powerNormH = Math.max(0, Math.min(1, (st.motionPeakHoriz - thresh) / (thresh * 2.2)));
              st.motionLastGesture = 'horiz';
              swingTrigger = {
                side: 'left',
                depth: Math.max(0.42, Math.min(0.9, 0.42 + powerNormH * 0.48)),
                fromMotion: true,
                fromPeakSample: false,
                atMs: st.motionPendingAtMs,
              };
            }
          }
        } else if (rawOver && !st.motionNeedRearm) {
          // 首帧开启 20ms 方向峰值采样窗口，同时立刻上报 0ms 精确边沿（保障 180ms 必杀弹反无延迟）
          st.motionPending = true;
          st.motionPendingAtMs = nowMs;
          st.motionPeakHoriz = curH;
          st.motionPeakVert = curV;
          st.motionPeakRtHeld = rtHeldForUlt;
          freshSwingEdge = curV >= curH * 0.88 ? 'right' : 'left';
          freshSwingAtMs = nowMs;
        }
      } else {
        st.motionPending = false;
      }
    }

    st.prevLt = lt;
    st.prevRt = rt;

    return {
      source: useNsGyro ? 'gamepad' : st.activeSource,
      gamepadIndex: pad ? pad.index : -1,
      gamepadName: useNsGyro ? nsSnap.deviceName : pad ? pad.id : st.activeSource === 'keyboard' ? '键盘兜底' : '未连接手柄',
      rumbleSupported: pad ? this.rumble.isSupported(pad.index) : false,
      ls: rawLs,
      rs: { x: st.smoothRs.x, y: st.smoothRs.y },
      rsActive,
      rsFromMouse,
      lsTrail: st.lsTrail.slice(),
      rsTrail: st.rsTrail.slice(),
      lt: useNsGyro && nsSnap.zlHeld ? Math.max(lt, 1.0) : lt,
      rt: useNsGyro && nsSnap.zrHeld ? Math.max(rt, 1.0) : rt,
      flickSpeed: Math.min(1, st.flickSpeed),
      motionHorizNorm: Math.min(1, st.motionHorizNorm),
      motionVertNorm: Math.min(1, st.motionVertNorm),
      motionLastGesture: st.motionLastGesture,
      nsGyro: nsSnap,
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
      buttonXPressed: xPressed,
      buttonYPressed: yPressed,
      buttonBackPressed: backPressed,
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
