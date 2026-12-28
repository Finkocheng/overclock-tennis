import * as THREE from 'three';
import { AudioEngine } from './audio';
import { AiController } from './ai';
import { BallSpecialType, TennisBall } from './ball';
import { CharacterRig, ModelRepository } from './characters';
import { InputManager } from './input';
import { RumbleManager } from './rumble';
import { SceneManager } from './scene';
import {
  AI_CONFIGS,
  AiDifficulty,
  BACK_WALL_Z,
  BASE_SWEET_RADIUS,
  CHARACTER_ORDER,
  CHARACTERS,
  CHIP_ORDER,
  CHIPS,
  CalloutState,
  CharacterId,
  ChipId,
  ControlMode,
  GameHUDState,
  HALF_L,
  HALF_W,
  PlayMode,
  PlayerIndex,
  PlayerInputSnapshot,
  Ruleset,
  SAFE_MARGIN,
  ScreenMode,
  SwingSide,
} from './types';

interface FighterState {
  idx: PlayerIndex;
  charId: CharacterId;
  controlMode: ControlMode;
  motionSensitivity: number;
  ready: boolean;
  x: number;
  z: number;
  vx: number;
  vz: number;
  aimX: number;
  aimZ: number;
  score: number;
  energy: number;
  heat: number;
  coolTimer: number;
  overheated: boolean;
  overheatTimer: number;
  overheatSmokeAccum: number;
  chips: ChipId[];
  // 状态机
  frozenTimer: number;
  frozenShakeAccum: number;
  hitWallTimer: number;
  hitWallStartZ: number;
  shockTimer: number;
  knockbackTimer: number;
  statusTag: string;
  rig: CharacterRig;
  lastInput: PlayerInputSnapshot;
  // 用于 60ms 取消窗和镜头推拉缓动
  lastSwingAtMs: number;
  fovPunch: number;
  camZoomCur: number;
}

interface ServeTossState {
  active: boolean;
  timer: number;
  duration: number;
  side: SwingSide;
  depth: number;
  serverIdx: PlayerIndex;
  targetX: number;
  targetZ: number;
}

function emptyInput(): PlayerInputSnapshot {
  return {
    source: 'none',
    gamepadIndex: -1,
    gamepadName: '未连接手柄',
    rumbleSupported: false,
    ls: { x: 0, y: 0 },
    rs: { x: 0, y: 0 },
    lsTrail: [],
    rsTrail: [],
    lt: 0,
    rt: 0,
    flickSpeed: 0,
    motionCalibrated: false,
    motionHintVisible: false,
    lastSampleLabel: '',
    lastSampleAt: 0,
    buttonAPressed: false,
    buttonBPressed: false,
    buttonLBPressed: false,
    buttonRBPressed: false,
    buttonStartPressed: false,
    dpadLeft: false,
    dpadRight: false,
    dpadUp: false,
    dpadDown: false,
    chargingSide: null,
    chargeDepth: 0,
    dualHeld: false,
    motionCooldownLeft: 0,
    swingTrigger: null,
    cancelToDual: false,
    releaseHit: null,
  };
}

export class GameController {
  private sceneMgr: SceneManager;
  private inputMgr: InputManager;
  private rumble: RumbleManager;
  private audio: AudioEngine;
  private modelRepo: ModelRepository;
  private ai = new AiController();
  private onHudUpdate: (state: GameHUDState) => void;

  private cam1 = new THREE.PerspectiveCamera(48, 16 / 9, 0.2, 120);
  private cam2 = new THREE.PerspectiveCamera(48, 16 / 9, 0.2, 120);
  private tmpVec = new THREE.Vector3();

  private screen: ScreenMode = 'home';
  private homeCursor: 0 | 1 = 0;
  private playMode: PlayMode = '1p';
  private ruleset: Ruleset = 'classic';
  private targetScore = 5;
  private aiDifficulty: AiDifficulty = 'novice';
  private paused = false;
  private pauseCursor = 0;

  private players: [FighterState, FighterState];
  private balls: TennisBall[] = [];
  private ballIdSeq = 1;
  private previewModelsMode = false;
  private previewExtraRig: CharacterRig | null = null;

  private rallyCount = 0;
  private serverIndex: PlayerIndex = 0;
  private waitingForServe = false;
  private serveBounceTime = 0;
  private serveToss: ServeTossState | null = null;
  private roundEndTimer = 0;
  private totalPointsScored = 0;
  private lastChipPoint = 0;
  private winnerIndex: PlayerIndex | null = null;

  // 特效节奏与提示状态
  private hitstopTimer = 0;
  private shakeAmp = 0;
  private bulletTimeTimer = 0;
  private bulletTimeOwner: PlayerIndex | null = null;
  private bulletTimeIsMotion = false;
  private alertDefenderIndex: PlayerIndex | null = null;
  private goldenZone: { active: boolean; x: number; z: number; owner: PlayerIndex } | null = null;
  private bannerText = '';
  private bannerColor = '#00d4ff';
  private bannerTimer = 0;

  // 线性扳机大字爆评（短视频出片强化）
  private calloutSeq = 1;
  private callout: CalloutState | null = null;

  // 首次进局 3 秒极简操作提示
  private hasShownFirstMatchTip = false;
  private firstMatchTipActive = false;
  private firstMatchTipTimer = 0;
  private firstMatchTipFading = false;
  private firstMatchTipOpacity = 0;

  // 芯片选牌状态
  private chipSelectTimer = 0;
  private chipChoices: [ChipId[], ChipId[]] = [[], []];
  private chipCursor: [number, number] = [0, 0];
  private chipPicked: [ChipId | null, ChipId | null] = [null, null];

  // 主循环与 FPS 计数
  private rafId = 0;
  private lastTime = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private fpsValue = 60;
  private hudEmitAccum = 0;
  private disposed = false;

  constructor(
    sceneMgr: SceneManager,
    inputMgr: InputManager,
    rumble: RumbleManager,
    audio: AudioEngine,
    onHudUpdate: (state: GameHUDState) => void,
  ) {
    this.sceneMgr = sceneMgr;
    this.inputMgr = inputMgr;
    this.rumble = rumble;
    this.audio = audio;
    this.onHudUpdate = onHudUpdate;
    this.modelRepo = new ModelRepository();

    this.players = [
      this.createFighter(0, 'penguin', 'stick'),
      this.createFighter(1, 'lion', 'stick'),
    ];
    this.sceneMgr.scene.add(this.players[0].rig.root, this.players[1].rig.root);

    this.previewModelsMode = new URLSearchParams(window.location.search).get('preview') === 'models';
    if (this.previewModelsMode) {
      this.previewExtraRig = new CharacterRig(0, 'mecha');
      this.sceneMgr.scene.add(this.previewExtraRig.root);
      this.players[0].rig.root.position.set(-2.35, 0, 2.2);
      this.players[0].rig.root.rotation.y = 0;
      this.players[1].rig.root.position.set(0, 0, 2.2);
      this.players[1].rig.root.rotation.y = 0;
      this.previewExtraRig.root.position.set(2.35, 0, 2.2);
      this.previewExtraRig.root.rotation.y = 0;
      const uiRootEl = document.getElementById('ui-root');
      if (uiRootEl) uiRootEl.style.display = 'none';
    }

    // 异步探测并热加载 assets/models/*.glb（无文件时自动保持潮玩程序化模型）
    void this.modelRepo.preloadAvailable((charId) => {
      for (const p of this.players) {
        if (p.charId === charId) {
          this.modelRepo.applyIfLoaded(p.rig);
        }
      }
      if (this.previewExtraRig && this.previewExtraRig.charId === charId) {
        this.modelRepo.applyIfLoaded(this.previewExtraRig);
      }
    });

    this.exposeDebugApi();
    this.lastTime = performance.now();
    this.emitHud();
    this.loop(this.lastTime);
  }

  private createFighter(idx: PlayerIndex, charId: CharacterId, controlMode: ControlMode): FighterState {
    const rig = new CharacterRig(idx, charId);
    const z = idx === 0 ? 7.8 : -7.8;
    rig.root.position.set(0, 0, z);
    rig.root.rotation.y = idx === 0 ? Math.PI : 0;
    return {
      idx,
      charId,
      controlMode,
      motionSensitivity: 1.0,
      ready: false,
      x: 0,
      z,
      vx: 0,
      vz: 0,
      aimX: 0,
      aimZ: idx === 0 ? -6.5 : 6.5,
      score: 0,
      energy: 0,
      heat: 0,
      coolTimer: 0,
      overheated: false,
      overheatTimer: 0,
      overheatSmokeAccum: 0,
      chips: [],
      frozenTimer: 0,
      frozenShakeAccum: 0,
      hitWallTimer: 0,
      hitWallStartZ: 0,
      shockTimer: 0,
      knockbackTimer: 0,
      statusTag: '',
      rig,
      lastInput: emptyInput(),
      lastSwingAtMs: 0,
      fovPunch: 0,
      camZoomCur: 0,
    };
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.clearBalls();
    this.rumble.clearAll();
  }

  public getPlayMode(): PlayMode {
    return this.playMode;
  }

  // ===== 外部 UI 操作入口 =====
  public goHome(): void {
    this.audio.unlock();
    this.audio.playUiSelect();
    this.screen = 'home';
    this.paused = false;
    this.pauseCursor = 0;
    this.callout = null;
    this.firstMatchTipActive = false;
    this.clearBalls();
    this.sceneMgr.clearRoundDecals();
    this.resetFighterVisuals(false);
    this.emitHud();
  }

  public enterReady(playMode: PlayMode): void {
    this.audio.unlock();
    this.audio.playUiSelect();
    this.playMode = playMode;
    this.screen = 'ready';
    this.paused = false;
    this.pauseCursor = 0;
    this.callout = null;
    this.firstMatchTipActive = false;
    this.players[0].ready = false;
    this.players[1].ready = playMode === '1p';
    this.inputMgr.resetMotionCalibration(0);
    this.inputMgr.resetMotionCalibration(1);
    this.clearBalls();
    this.sceneMgr.clearRoundDecals();
    this.resetFighterVisuals(true);
    this.emitHud();
  }

  public setRuleset(ruleset: Ruleset): void {
    this.audio.unlock();
    this.audio.playUiSelect();
    this.ruleset = ruleset;
    this.targetScore = ruleset === 'classic' ? 5 : 7;
    this.emitHud();
  }

  public setTargetScore(score: number): void {
    this.audio.unlock();
    this.audio.playUiSelect();
    this.targetScore = score;
    this.emitHud();
  }

  public setAiDifficulty(diff: AiDifficulty): void {
    this.audio.unlock();
    this.audio.playUiSelect();
    this.aiDifficulty = diff;
    this.emitHud();
  }

  public selectCharacter(idx: PlayerIndex, charId: CharacterId): void {
    this.audio.unlock();
    this.audio.playUiSelect();
    const p = this.players[idx];
    p.charId = charId;
    p.rig.setCharacter(charId);
    this.modelRepo.applyIfLoaded(p.rig);
    if (this.screen === 'ready') {
      // 切人时回正至微偏正面朝向相机，并触发一次欢呼小跳
      p.rig.root.rotation.y = idx === 0 ? -0.18 : Math.PI - 0.18;
    }
    p.rig.playAnim('Win', 0.56);
    this.emitHud();
  }

  public setControlMode(idx: PlayerIndex, mode: ControlMode): void {
    this.audio.unlock();
    this.audio.playUiSelect();
    const p = this.players[idx];
    p.controlMode = mode;
    p.ready = false;
    if (mode === 'motion') {
      this.inputMgr.resetMotionCalibration(idx);
    }
    this.emitHud();
  }

  public setMotionSensitivity(idx: PlayerIndex, value: number): void {
    this.players[idx].motionSensitivity = Math.max(0.5, Math.min(2.0, value));
    this.emitHud();
  }

  public togglePlayerReady(idx: PlayerIndex): void {
    this.audio.unlock();
    const p = this.players[idx];
    if (p.controlMode === 'motion' && !p.lastInput.motionCalibrated && p.lastInput.source === 'gamepad') {
      this.showBanner('请先左右轻甩手柄完成体感校准', '#f59e0b', 1.6);
      return;
    }
    p.ready = !p.ready;
    this.audio.playUiSelect();
    if (this.players[0].ready && (this.playMode === '1p' || this.players[1].ready)) {
      this.startMatch();
    }
    this.emitHud();
  }

  public skipMotionCalibration(idx: PlayerIndex): void {
    this.inputMgr.forceMotionCalibrated(idx);
    this.audio.playCalibrateOk();
    this.emitHud();
  }

  public toggleMute(): void {
    this.audio.unlock();
    this.audio.toggleMute();
    this.emitHud();
  }

  public togglePause(): void {
    if (this.screen !== 'playing') return;
    this.audio.unlock();
    this.audio.playUiSelect();
    this.paused = !this.paused;
    this.pauseCursor = 0;
    if (this.paused) {
      this.rumble.clearAll();
    }
    this.emitHud();
  }

  public resumeMatch(): void {
    if (!this.paused) return;
    this.audio.unlock();
    this.audio.playUiSelect();
    this.paused = false;
    this.emitHud();
  }

  public pickChip(idx: PlayerIndex, chipId: ChipId): void {
    if (this.screen !== 'chip_select') return;
    if (this.chipPicked[idx] !== null) return;
    this.audio.playUiSelect();
    this.chipPicked[idx] = chipId;
    if (!this.players[idx].chips.includes(chipId)) {
      this.players[idx].chips.push(chipId);
    }
    this.syncChipVisuals();
    this.checkFinishChipSelect();
    this.emitHud();
  }

  public startMatch(): void {
    this.audio.unlock();
    this.screen = 'playing';
    this.paused = false;
    this.pauseCursor = 0;
    this.winnerIndex = null;
    this.totalPointsScored = 0;
    this.lastChipPoint = 0;
    this.serverIndex = 0;
    this.callout = null;
    this.ai.reset();
    for (const p of this.players) {
      p.score = 0;
      p.energy = 0;
      p.heat = 0;
      p.coolTimer = 0;
      p.overheated = false;
      p.overheatTimer = 0;
      p.overheatSmokeAccum = 0;
      p.chips = [];
      p.fovPunch = 0;
      p.camZoomCur = 0;
      p.rig.setRacketScale(1.0);
    }

    // 首次进局底部轻显 3 秒极简提示条
    if (!this.hasShownFirstMatchTip) {
      this.hasShownFirstMatchTip = true;
      this.firstMatchTipActive = true;
      this.firstMatchTipTimer = 3.0;
      this.firstMatchTipFading = false;
      this.firstMatchTipOpacity = 1;
    } else {
      this.firstMatchTipActive = false;
      this.firstMatchTipOpacity = 0;
    }

    this.prepareNextPoint();
    this.showBanner('比赛开始！按扳机或 A 键发球', '#00d4ff', 1.8);
    this.sceneMgr.updateScoreboard(0, 0, 0, this.ruleset === 'classic' ? '经典竞技' : '超频乱斗');
    this.emitHud();
  }

  private resetFighterVisuals(faceCameraForReady: boolean): void {
    for (const p of this.players) {
      p.x = 0;
      p.z = p.idx === 0 ? 7.8 : -7.8;
      p.vx = 0;
      p.vz = 0;
      p.frozenTimer = 0;
      p.hitWallTimer = 0;
      p.shockTimer = 0;
      p.knockbackTimer = 0;
      p.camZoomCur = 0;
      p.statusTag = '';
      p.rig.root.position.set(p.x, 0, p.z);
      // 准备页让角色正面朝向各自展示相机（P1 面朝 +Z，P2 面朝 -Z），再缓慢自转
      if (faceCameraForReady) {
        p.rig.root.rotation.y = p.idx === 0 ? 0 : Math.PI;
      } else {
        p.rig.root.rotation.y = p.idx === 0 ? Math.PI : 0;
      }
      p.rig.setRacketScale(1.0);
      p.rig.setAimArrow(false);
    }
  }

  private syncChipVisuals(): void {
    for (const p of this.players) {
      const giant = p.chips.includes('giant_racket');
      p.rig.setRacketScale(giant ? 2.5 : 1.0);
    }
  }

  private prepareNextPoint(): void {
    this.clearBalls();
    this.sceneMgr.clearRoundDecals();
    this.rallyCount = 0;
    this.goldenZone = null;
    this.bulletTimeTimer = 0;
    this.bulletTimeOwner = null;
    this.alertDefenderIndex = null;
    this.roundEndTimer = 0;
    this.waitingForServe = true;
    this.serveBounceTime = 0;
    this.serveToss = null;

    for (const p of this.players) {
      p.x = p.idx === this.serverIndex ? 0.8 : 0;
      p.z = p.idx === 0 ? 7.8 : -7.8;
      p.vx = 0;
      p.vz = 0;
      p.frozenTimer = 0;
      p.hitWallTimer = 0;
      p.shockTimer = 0;
      p.knockbackTimer = 0;
      p.statusTag = '';
      p.rig.root.position.set(p.x, 0, p.z);
      p.rig.root.rotation.y = p.idx === 0 ? Math.PI : 0;
    }

    const ball = this.spawnBall();
    const server = this.players[this.serverIndex];
    ball.setIdlePosition(
      server.x + (server.idx === 0 ? 0.5 : -0.5),
      1.25,
      server.z + (server.idx === 0 ? -0.55 : 0.55),
    );
    ball.lastHitter = this.serverIndex;
    this.syncChipVisuals();
  }

  private spawnBall(): TennisBall {
    const b = new TennisBall(this.ballIdSeq++, this.sceneMgr.scene);
    this.balls.push(b);
    return b;
  }

  private clearBalls(): void {
    for (const b of this.balls) {
      b.dispose(this.sceneMgr.scene);
    }
    this.balls = [];
  }

  private showBanner(text: string, color: string, duration = 1.3): void {
    this.bannerText = text;
    this.bannerColor = color;
    this.bannerTimer = duration;
  }

  private triggerCallout(text: string, subText: string, color: string, accentBg: string, duration = 0.88): void {
    this.callout = {
      id: this.calloutSeq++,
      text,
      subText,
      color,
      accentBg,
      remaining: duration,
      duration,
    };
  }

  private getSweetRadius(p: FighterState): number {
    const spec = CHARACTERS[p.charId];
    const giantBoost = p.chips.includes('giant_racket') ? 1.55 : 1.0;
    return BASE_SWEET_RADIUS * spec.sweetMultiplier * giantBoost;
  }

  private isBallInSweetZone(p: FighterState): boolean {
    if (this.waitingForServe && this.serverIndex === p.idx) return true;
    const sr = this.getSweetRadius(p);
    for (const b of this.balls) {
      if (!b.active || b.hitCooldown > 0) continue;
      if (p.idx === 0 && b.position.z < -0.5) continue;
      if (p.idx === 1 && b.position.z > 0.5) continue;
      if (b.lastHitter === p.idx && b.crossedNet === false) continue;
      const dist = Math.hypot(b.position.x - p.x, b.position.z - p.z);
      if (dist <= sr && b.position.y <= 3.6) return true;
    }
    return false;
  }

  private getRallyTier(): number {
    if (this.rallyCount >= 12) return 3; // 太阳陨石球
    if (this.rallyCount >= 8) return 2; // 闪电球
    if (this.rallyCount >= 4) return 1; // 火焰球
    return 0; // 普通球
  }

  // ===== 主循环 =====
  private loop = (now: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    // FPS 统计
    this.fpsAccum += rawDt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.5) {
      this.fpsValue = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    const inSweet: [boolean, boolean] = [
      this.isBallInSweetZone(this.players[0]),
      this.isBallInSweetZone(this.players[1]),
    ];
    const inputs = this.inputMgr.poll(
      rawDt,
      [this.players[0].controlMode, this.players[1].controlMode],
      [this.players[0].motionSensitivity, this.players[1].motionSensitivity],
      inSweet,
      this.screen === 'ready',
    );
    this.players[0].lastInput = inputs[0];
    this.players[1].lastInput = inputs[1];

    // 横幅与爆评计时（非暂停时推进）
    if (!this.paused) {
      if (this.bannerTimer > 0) {
        this.bannerTimer = Math.max(0, this.bannerTimer - rawDt);
        if (this.bannerTimer === 0) this.bannerText = '';
      }
      if (this.callout) {
        this.callout.remaining -= rawDt;
        if (this.callout.remaining <= 0) {
          this.callout = null;
        }
      }
      // 首次进局 3 秒极简操作提示（移动摇杆或 3 秒后淡出）
      if (this.firstMatchTipActive && this.screen === 'playing') {
        const movedStick =
          Math.hypot(inputs[0].ls.x, inputs[0].ls.y) > 0.35 ||
          Math.hypot(inputs[0].rs.x, inputs[0].rs.y) > 0.35 ||
          (this.playMode === '2p' &&
            (Math.hypot(inputs[1].ls.x, inputs[1].ls.y) > 0.35 || Math.hypot(inputs[1].rs.x, inputs[1].rs.y) > 0.35));
        if (!this.firstMatchTipFading) {
          this.firstMatchTipTimer -= rawDt;
          if (this.firstMatchTipTimer <= 0 || movedStick) {
            this.firstMatchTipFading = true;
          }
        } else {
          this.firstMatchTipOpacity = Math.max(0, this.firstMatchTipOpacity - rawDt * 2.8);
          if (this.firstMatchTipOpacity <= 0) {
            this.firstMatchTipActive = false;
          }
        }
      }
    }

    // 顿帧冻结
    let simDt = this.paused ? 0 : rawDt;
    if (!this.paused) {
      if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - rawDt);
        simDt = 0;
      } else if (this.bulletTimeTimer > 0) {
        simDt = rawDt * 0.22;
        this.updateBulletTime(rawDt);
      }
    }

    this.handleUiInput(inputs);

    if (this.screen === 'playing' && !this.paused) {
      this.updateGameplay(simDt, rawDt, inputs);
    } else if (this.screen === 'playing' && this.paused) {
      // 暂停时冻结对局逻辑与场内动画
    } else if (this.screen === 'chip_select') {
      this.updateChipSelect(rawDt, inputs);
      this.players[0].rig.setAimArrow(false);
      this.players[1].rig.setAimArrow(false);
    } else if (this.previewModelsMode) {
      this.players[0].rig.updateVisuals(rawDt, 0, null, 0, false, 0, false, false, false, false);
      this.players[1].rig.updateVisuals(rawDt, 0, null, 0, false, 0, false, false, false, false);
      this.previewExtraRig?.updateVisuals(rawDt, 0, null, 0, false, 0, false, false, false, false);
      this.sceneMgr.setAimMarker(0, false);
      this.sceneMgr.setAimMarker(1, false);
    } else {
      // 首页 / 准备页 / 结算页 3D 展示缓慢旋转
      for (const p of this.players) {
        if (this.screen === 'ready') {
          p.rig.root.rotation.y += rawDt * 0.55;
        }
        p.rig.setAimArrow(false);
        p.rig.updateVisuals(rawDt, 0, null, 0, false, 0, false, false, false, false);
      }
      this.sceneMgr.setAimMarker(0, false);
      this.sceneMgr.setAimMarker(1, false);
    }

    if (!this.paused) {
      this.sceneMgr.update(simDt > 0 ? simDt : rawDt * 0.15);
      this.updateCameras(rawDt);
    }

    // 双人模式下，准备页同样开启左右双相机分屏展示 P1 / P2 各自 3D 角色
    const isSplit =
      this.playMode === '2p' &&
      (this.screen === 'ready' || this.screen === 'playing' || this.screen === 'chip_select' || this.screen === 'match_over');
    this.sceneMgr.renderFrame(isSplit, this.cam1, this.cam2);

    this.hudEmitAccum += rawDt;
    if (this.hudEmitAccum >= 0.05) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }
  };

  private handleUiInput(inputs: [PlayerInputSnapshot, PlayerInputSnapshot]): void {
    const p1 = inputs[0];
    const p2 = inputs[1];

    if (this.screen === 'home') {
      if (p1.dpadLeft || p1.dpadRight || p2.dpadLeft || p2.dpadRight) {
        this.homeCursor = this.homeCursor === 0 ? 1 : 0;
        this.audio.unlock();
        this.audio.playUiSelect();
        this.emitHud();
      } else if (p1.buttonAPressed || p2.buttonAPressed || p1.swingTrigger?.side === 'dual' || p1.dualHeld) {
        this.enterReady(this.homeCursor === 0 ? '1p' : '2p');
      }
      return;
    }

    if (this.screen === 'ready') {
      const checkPlayer = (idx: PlayerIndex, inp: PlayerInputSnapshot) => {
        const p = this.players[idx];
        if (inp.dpadLeft) {
          const cur = CHARACTER_ORDER.indexOf(p.charId);
          this.selectCharacter(idx, CHARACTER_ORDER[(cur + CHARACTER_ORDER.length - 1) % CHARACTER_ORDER.length]);
        } else if (inp.dpadRight) {
          const cur = CHARACTER_ORDER.indexOf(p.charId);
          this.selectCharacter(idx, CHARACTER_ORDER[(cur + 1) % CHARACTER_ORDER.length]);
        }
        if (inp.buttonLBPressed || inp.buttonRBPressed) {
          this.setControlMode(idx, p.controlMode === 'stick' ? 'motion' : 'stick');
        }
        if (inp.buttonAPressed) {
          this.togglePlayerReady(idx);
        }
        if (inp.buttonBPressed && idx === 0) {
          this.goHome();
        }
      };
      checkPlayer(0, p1);
      if (this.playMode === '2p') checkPlayer(1, p2);
      return;
    }

    if (this.screen === 'playing') {
      if (!this.paused) {
        if (p1.buttonStartPressed || p2.buttonStartPressed) {
          this.togglePause();
        }
      } else {
        if (p1.buttonStartPressed || p2.buttonStartPressed || p1.buttonBPressed || p2.buttonBPressed) {
          this.resumeMatch();
          return;
        }
        if (p1.dpadUp || p2.dpadUp) {
          this.pauseCursor = (this.pauseCursor + 3) % 4;
          this.audio.playUiSelect();
          this.emitHud();
        } else if (p1.dpadDown || p2.dpadDown) {
          this.pauseCursor = (this.pauseCursor + 1) % 4;
          this.audio.playUiSelect();
          this.emitHud();
        } else if (p1.buttonAPressed || p2.buttonAPressed) {
          if (this.pauseCursor === 0) this.resumeMatch();
          else if (this.pauseCursor === 1) this.startMatch();
          else if (this.pauseCursor === 2) this.enterReady(this.playMode);
          else this.goHome();
        }
      }
      return;
    }

    if (this.screen === 'match_over') {
      if (p1.buttonAPressed || p2.buttonAPressed) {
        this.startMatch();
      } else if (p1.buttonBPressed || p2.buttonBPressed) {
        this.enterReady(this.playMode);
      }
    }
  }

  private updateBulletTime(realDt: number): void {
    this.bulletTimeTimer -= realDt;
    if (this.bulletTimeOwner !== null) {
      const owner = this.players[this.bulletTimeOwner];
      const sideSign = owner.idx === 0 ? 1 : -1;
      // 子弹时间中允许摇杆自由瞄准全场甚至直接瞄准对手本体
      if (owner.controlMode === 'stick') {
        owner.aimX = Math.max(-HALF_W + 0.35, Math.min(HALF_W - 0.35, owner.lastInput.rs.x * sideSign * (HALF_W - 0.2)));
        const targetSideZ = owner.idx === 0 ? -1 : 1;
        owner.aimZ = targetSideZ * (4.0 + Math.max(-1, owner.lastInput.rs.y * sideSign) * 4.8);
      }
      const release = !owner.lastInput.dualHeld && this.bulletTimeTimer < (this.bulletTimeIsMotion ? 0.2 : 0.35);
      if (this.bulletTimeTimer <= 0 || release) {
        const opp = this.players[owner.idx === 0 ? 1 : 0];
        this.fireUltimateBall(owner, opp);
        this.bulletTimeTimer = 0;
        this.bulletTimeOwner = null;
        this.alertDefenderIndex = null;
      }
    }
  }

  private fireUltimateBall(hitter: FighterState, _defender: FighterState): void {
    let ball = this.balls.find((b) => b.active && b.hitCooldown <= 0 && (hitter.idx === 0 ? b.position.z > -1.0 : b.position.z < 1.0));
    if (!ball) ball = this.balls[0];
    if (!ball) return;

    hitter.energy = 0;
    const targetX = hitter.aimX;
    const targetZ = Math.max(-(HALF_L - 0.35), Math.min(HALF_L - 0.35, hitter.aimZ));
    const start = new THREE.Vector3(hitter.x, 1.35, hitter.z + (hitter.idx === 0 ? -0.6 : 0.6));
    const facingSign: 1 | -1 = hitter.idx === 0 ? 1 : -1;

    if (hitter.charId === 'penguin') {
      this.audio.playIceCast();
      this.rumble.trigger(hitter.lastInput.gamepadIndex, 'iceCrackle', 1.0);
      ball.launchArc({
        start,
        targetX,
        targetZ,
        duration: 0.66,
        arcHeight: 1.5,
        lastHitter: hitter.idx,
        special: 'ice_ult',
        tier: Math.max(1, this.getRallyTier()),
      });
      this.sceneMgr.spawnSwingSlash(start, facingSign, 'dual', 0x7dd3fc, 1.45);
      this.sceneMgr.spawnShockwave(start, 0x22d3ee, 3.0);
      this.sceneMgr.spawnBurst(start, 0x7dd3fc, 16, 6, 1.3, -4);
      this.showBanner('绝对零度·冰川爆裂！', '#22d3ee', 1.2);
    } else if (hitter.charId === 'lion') {
      this.audio.playMeteorLaunch();
      this.rumble.trigger(hitter.lastInput.gamepadIndex, 'engineRev', 1.0);
      ball.launchArc({
        start,
        targetX,
        targetZ,
        duration: 0.88,
        arcHeight: 7.2, // 高空抛物线 + 0.6s 收缩红爆炸准星
        lastHitter: hitter.idx,
        special: 'meteor_ult',
        tier: 3,
      });
      this.sceneMgr.spawnSwingSlash(start, facingSign, 'dual', 0xf55b00, 1.5);
      this.sceneMgr.spawnShockwave(start, 0xf55b00, 3.2);
      this.sceneMgr.spawnBurst(start, 0xf55b00, 20, 7, 1.4, -3);
      this.showBanner('陨石天降·破墙重炮！', '#f55b00', 1.2);
    } else {
      this.audio.playLaserCast();
      this.rumble.trigger(hitter.lastInput.gamepadIndex, 'laserPulse', 1.0);
      ball.launchLaser(start, targetX, targetZ, hitter.idx);
      this.sceneMgr.spawnSwingSlash(start, facingSign, 'dual', 0x00d4ff, 1.45);
      this.sceneMgr.spawnShockwave(start, 0x00d4ff, 3.1);
      this.sceneMgr.spawnBurst(start, 0x00d4ff, 18, 8, 1.3, 0);
      this.showBanner('轨道激光·折线脉冲炮！', '#00d4ff', 1.2);
    }

    hitter.rig.playAnim(hitter.idx === 0 ? 'Swing_R' : 'Swing_L', 0.36);
    this.shakeAmp = Math.max(this.shakeAmp, 0.25);
    this.hitstopTimer = 0.055;
  }

  private updateGameplay(dt: number, realDt: number, inputs: [PlayerInputSnapshot, PlayerInputSnapshot]): void {
    // 得分后的短暂停顿
    if (this.roundEndTimer > 0) {
      this.roundEndTimer -= realDt;
      for (const p of this.players) {
        p.rig.setAimArrow(false);
        if (p.hitWallTimer > 0) {
          p.hitWallTimer = Math.max(0, p.hitWallTimer - realDt);
          const wallZ = p.idx === 0 ? BACK_WALL_Z - 0.55 : -(BACK_WALL_Z - 0.55);
          if (p.hitWallTimer > 0.45) {
            p.z += (wallZ - p.z) * Math.min(1, realDt * 18);
          }
        }
        p.rig.root.position.set(p.x, 0, p.z);
        p.rig.updateVisuals(
          realDt,
          0,
          null,
          0,
          p.energy >= 100,
          p.heat,
          p.overheated,
          p.frozenTimer > 0,
          p.hitWallTimer > 0,
          p.shockTimer > 0,
          false,
        );
      }
      if (this.roundEndTimer <= 0) {
        this.afterPointDelay();
      }
      return;
    }

    if (dt <= 0) return;

    // 1. 玩家输入与单人 AI 驱动
    for (const p of this.players) {
      // 过热冷却计时 + 2.5s 禁用期持续从球拍冒黑烟
      if (p.overheated) {
        p.overheatTimer -= dt;
        p.overheatSmokeAccum += dt;
        if (p.overheatSmokeAccum >= 0.065) {
          p.overheatSmokeAccum = 0;
          p.rig.getRacketWorldPosition(this.tmpVec);
          this.sceneMgr.spawnSmoke(this.tmpVec, 2, 0x18181b, 1.35);
        }
        if (p.overheatTimer <= 0) {
          p.overheated = false;
          p.heat = 0;
          p.coolTimer = 0;
          p.overheatSmokeAccum = 0;
        }
      } else if (p.heat > 0) {
        p.coolTimer += dt;
        if (p.coolTimer >= 2.5) {
          p.coolTimer = 0;
          p.heat = Math.max(0, p.heat - 1);
        }
      }

      if (p.frozenTimer > 0) {
        p.frozenTimer -= dt;
        p.statusTag = '已冻结';
        p.rig.setAimArrow(false);
        if (Math.hypot(p.lastInput.ls.x, p.lastInput.ls.y) > 0.65 || p.lastInput.flickSpeed > 0.5) {
          p.frozenShakeAccum += dt * 2.5;
          if (p.frozenShakeAccum >= 0.9) {
            p.frozenTimer = 0;
            p.frozenShakeAccum = 0;
            this.audio.playIceShatter();
            this.sceneMgr.spawnBurst(new THREE.Vector3(p.x, 1.0, p.z), 0x7dd3fc, 16, 6, 1.1);
            this.rumble.trigger(p.lastInput.gamepadIndex, 'iceCrackle', 0.8);
          }
        }
        p.rig.root.position.set(p.x, 0, p.z);
        p.rig.updateVisuals(dt, 0, null, 0, p.energy >= 100, p.heat, p.overheated, true, false, false, false);
        continue;
      }

      if (p.shockTimer > 0 || p.hitWallTimer > 0) {
        p.shockTimer = Math.max(0, p.shockTimer - dt);
        p.hitWallTimer = Math.max(0, p.hitWallTimer - dt);
        p.rig.setAimArrow(false);
        p.rig.root.position.set(p.x, 0, p.z);
        p.rig.updateVisuals(dt, 0, null, 0, p.energy >= 100, p.heat, p.overheated, false, p.hitWallTimer > 0, p.shockTimer > 0, false);
        continue;
      }

      p.statusTag = p.overheated ? '球拍过热' : '';
      p.fovPunch = Math.max(0, p.fovPunch - realDt * 4.5);

      const isAi = this.playMode === '1p' && p.idx === 1;
      const sideSign = p.idx === 0 ? 1 : -1;
      let moveX = 0;
      let moveZ = 0;
      let actionSwing: { side: SwingSide; depth: number; fromMotion: boolean } | null = null;
      let chargeSide: 'left' | 'right' | 'dual' | null = null;
      let chargeDepth = 0;

      if (isAi) {
        const aiCmd = this.ai.update(
          dt,
          this.aiDifficulty,
          p.x,
          p.z,
          CHARACTERS[p.charId].moveSpeed,
          this.balls,
          this.rallyCount,
          p.energy >= 100,
          p.overheated,
          this.getSweetRadius(p),
          this.waitingForServe && this.serverIndex === 1 && !this.serveToss,
          this.goldenZone,
        );
        moveX = aiCmd.moveX;
        moveZ = aiCmd.moveZ;
        p.aimX = aiCmd.aimX;
        p.aimZ = aiCmd.aimZ;
        p.rig.setAimArrow(false);
        if (aiCmd.swing) {
          actionSwing = { side: aiCmd.swing.side, depth: aiCmd.swing.depth, fromMotion: false };
        }
      } else {
        const inp = inputs[p.idx];
        moveX = inp.ls.x * sideSign;
        moveZ = inp.ls.y * sideSign;
        chargeSide = inp.chargingSide;
        chargeDepth = inp.chargeDepth;

        // 体感轻度自动接球站位辅助
        if (p.controlMode === 'motion' && !this.waitingForServe) {
          const incoming = this.balls.find((b) => b.active && b.lastHitter !== p.idx);
          if (incoming) {
            const targetX = incoming.linearMode ? incoming.position.x : incoming.targetPos.x;
            const autoDx = targetX - p.x;
            if (Math.abs(autoDx) > 0.35 && Math.hypot(moveX, moveZ) < 0.25) {
              moveX += Math.sign(autoDx) * 0.42;
            }
          }
        }

        // 瞄准锁定在面向球网 180° 扇形内
        const oppSign = p.idx === 0 ? -1 : 1;
        if (p.controlMode === 'stick') {
          p.aimX = Math.max(-(HALF_W - SAFE_MARGIN), Math.min(HALF_W - SAFE_MARGIN, inp.rs.x * sideSign * (HALF_W - 0.1)));
          const depthAim = Math.max(-0.2, Math.min(1, (-inp.rs.y * sideSign + 1) * 0.5));
          p.aimZ = oppSign * (2.6 + depthAim * 6.4);
        } else {
          p.aimX = Math.max(-(HALF_W - 0.8), Math.min(HALF_W - 0.8, p.x * 0.5 + moveX * 2.5));
          p.aimZ = oppSign * 6.8;
        }

        // 地面瞄准落点圈 + 脚下 180° 发光指向箭头联动
        const showAim = p.controlMode === 'stick' && (!this.waitingForServe || this.serverIndex === p.idx);
        this.sceneMgr.setAimMarker(p.idx, showAim, p.aimX, p.aimZ);
        p.rig.setAimArrow(showAim, p.aimX, p.aimZ, p.x, p.z);

        // 触发挥拍：急按 / 60ms 取消转双手 / 松手击出 / 发球
        if (inp.cancelToDual) {
          actionSwing = { side: 'dual', depth: Math.max(inp.lt, inp.rt), fromMotion: false };
        } else if (inp.swingTrigger) {
          const peakDepth = inp.swingTrigger.fromPeakSample
            ? this.inputMgr.getPeakSampleDepth(p.idx, inp.swingTrigger.depth)
            : inp.swingTrigger.depth;
          actionSwing = {
            side: inp.swingTrigger.side,
            depth: peakDepth,
            fromMotion: inp.swingTrigger.fromMotion,
          };
        } else if (inp.releaseHit) {
          actionSwing = {
            side: inp.releaseHit.side,
            depth: inp.releaseHit.depth,
            fromMotion: false,
          };
        } else if (this.waitingForServe && this.serverIndex === p.idx && inp.buttonAPressed) {
          actionSwing = { side: 'right', depth: 0.62, fromMotion: false };
        } else if (!this.waitingForServe && inp.chargingSide && inp.chargingSide !== 'dual' && p.controlMode === 'stick') {
          // 一直捏着不松，到达甜区中心时自动按当前实时深度击出
          const autoBall = this.balls.find((b) => {
            if (!b.active || b.hitCooldown > 0 || b.lastHitter === p.idx) return false;
            return Math.hypot(b.position.x - p.x, b.position.z - p.z) <= 1.1 && b.position.y < 2.2;
          });
          if (autoBall) {
            actionSwing = { side: inp.chargingSide, depth: inp.chargeDepth, fromMotion: false };
          }
        }
      }

      // 移动与冰面 10% 低摩擦打滑物理
      const baseSpeed = CHARACTERS[p.charId].moveSpeed;
      const onIce = this.sceneMgr.isPointOnIce(p.x, p.z);
      const targetVx = moveX * baseSpeed;
      const targetVz = moveZ * baseSpeed;
      const accel = onIce ? 1.8 : 16.0;
      p.vx += (targetVx - p.vx) * Math.min(1, dt * accel);
      p.vz += (targetVz - p.vz) * Math.min(1, dt * accel);

      if (onIce && Math.hypot(p.vx, p.vz) > 1.8 && Math.random() < 0.35) {
        this.sceneMgr.spawnBurst(new THREE.Vector3(p.x, 0.12, p.z), 0xbae6fd, 1, 2.2, 0.65);
      }

      p.x += p.vx * dt;
      p.z += p.vz * dt;

      // 场内活动范围钳位
      p.x = Math.max(-(HALF_W + 0.9), Math.min(HALF_W + 0.9, p.x));
      if (p.idx === 0) {
        p.z = Math.max(1.25, Math.min(HALF_L + 1.0, p.z));
      } else {
        p.z = Math.max(-(HALF_L + 1.0), Math.min(-1.25, p.z));
      }

      if (actionSwing) {
        this.executeSwing(p, actionSwing.side, actionSwing.depth, actionSwing.fromMotion);
      }

      const moveLen = Math.hypot(p.vx, p.vz) / baseSpeed;
      const isChannelingUlt = this.bulletTimeTimer > 0 && this.bulletTimeOwner === p.idx;
      p.rig.root.position.set(p.x, 0, p.z);
      p.rig.root.rotation.y = p.idx === 0 ? Math.PI : 0;
      p.rig.updateVisuals(
        dt,
        moveLen,
        chargeSide,
        chargeDepth,
        p.energy >= 100,
        p.heat,
        p.overheated,
        false,
        false,
        false,
        isChannelingUlt,
      );
    }

    // 2. 待发球节奏轻弹 / 发球抛打动作 / 正常网球物理更新
    if (this.waitingForServe) {
      this.updateServeState(dt);
    } else {
      this.updateBalls(dt);
    }

    // 3. 同步金色扣杀圈提示
    if (this.goldenZone?.active) {
      this.sceneMgr.setGoldenSmashZone(true, this.goldenZone.x, this.goldenZone.z);
    } else {
      this.sceneMgr.setGoldenSmashZone(false);
    }
  }

  private updateServeState(dt: number): void {
    const server = this.players[this.serverIndex];
    const ball = this.balls[0];
    if (!ball) return;

    const sideOff = server.idx === 0 ? 0.5 : -0.5;
    const fwdOff = server.idx === 0 ? -0.55 : 0.55;

    if (this.serveToss?.active) {
      this.serveToss.timer += dt;
      const prog = Math.min(1, this.serveToss.timer / this.serveToss.duration);
      // 抛球上扬至击球高点，再衔接清晰挥拍发球
      const tossY = 1.18 + Math.sin(prog * Math.PI * 0.68) * 1.38;
      ball.setIdlePosition(server.x + sideOff * (1 - prog * 0.55), tossY, server.z + fwdOff);

      if (prog >= 1) {
        const toss = this.serveToss;
        this.serveToss = null;
        this.waitingForServe = false;
        const start = new THREE.Vector3(server.x + sideOff * 0.35, 2.25, server.z + fwdOff);
        ball.launchArc({
          start,
          targetX: toss.targetX,
          targetZ: toss.targetZ,
          duration: 0.92 - toss.depth * 0.16,
          arcHeight: 2.15,
          lastHitter: server.idx,
          special: 'normal',
          tier: 0,
          fromServe: true,
        });
        const facingSign: 1 | -1 = server.idx === 0 ? 1 : -1;
        const swingSide = toss.side === 'left' ? 'left' : 'right';
        server.rig.playAnim(swingSide === 'left' ? 'Swing_L' : 'Swing_R', 0.28);
        this.sceneMgr.spawnSwingSlash(
          start,
          facingSign,
          swingSide,
          toss.depth >= 0.85 ? 0xf55b00 : 0xe0f2fe,
          1.05,
        );
        this.sceneMgr.spawnBurst(start, 0xfde047, 8, 4.5, 0.85);
        this.audio.playHit(toss.depth, 0, swingSide === 'left');
        this.rumble.trigger(server.lastInput.gamepadIndex, toss.depth >= 0.7 ? 'heavySmash' : 'lightTap', 0.65);
      }
      return;
    }

    // 待发球状态：网球在发球方身前有节奏上下轻弹
    this.serveBounceTime += dt;
    const bounceY = 0.24 + Math.abs(Math.sin(this.serveBounceTime * 4.4)) * 1.12;
    ball.setIdlePosition(server.x + sideOff, bounceY, server.z + fwdOff);
  }

  private executeSwing(p: FighterState, side: SwingSide, depth: number, fromMotion: boolean): void {
    const nowMs = performance.now();
    if (nowMs - p.lastSwingAtMs < 110 && side !== 'dual') return;
    p.lastSwingAtMs = nowMs;

    const opp = this.players[p.idx === 0 ? 1 : 0];
    this.inputMgr.recordHitSample(p.idx, side, depth);

    // 1. 发球逻辑：先起抛球动作，0.18s 后衔接挥拍击出
    if (this.waitingForServe && this.serverIndex === p.idx) {
      if (this.serveToss?.active) return;
      const targetX = p.aimX;
      const targetZ = (p.idx === 0 ? -1 : 1) * (4.6 + Math.min(3.5, depth * 3.5));
      this.serveToss = {
        active: true,
        timer: 0,
        duration: 0.18,
        side,
        depth,
        serverIdx: p.idx,
        targetX,
        targetZ,
      };
      p.rig.playAnim('ServeToss', 0.2);
      this.audio.playBounce(false);
      return;
    }

    // 2. 寻找甜区内可击打球
    const sr = this.getSweetRadius(p);
    const candidate = this.balls.find((b) => {
      if (!b.active || b.hitCooldown > 0) return false;
      if (b.lastHitter === p.idx) return false;
      const dist = Math.hypot(b.position.x - p.x, b.position.z - p.z);
      return dist <= sr && b.position.y <= 3.7;
    });

    const facingSign: 1 | -1 = p.idx === 0 ? 1 : -1;

    if (!candidate) {
      p.rig.playAnim(side === 'dual' ? 'Block' : side === 'left' ? 'Swing_L' : 'Swing_R', 0.2);
      p.rig.getRacketWorldPosition(this.tmpVec);
      this.sceneMgr.spawnSwingSlash(this.tmpVec, facingSign, side, 0xcbd5e1, 0.78);
      return;
    }

    // 磁吸小步吸附贴近球
    p.x += (candidate.position.x - p.x) * 0.26;

    // 3. 双扳机（LT + RT）：满能必杀 or 3 格过热格挡
    if (side === 'dual') {
      if (p.energy >= 100 && candidate.special !== 'meteor_ult' && candidate.special !== 'ice_ult' && candidate.special !== 'laser_ult') {
        this.audio.playUltStart();
        this.bulletTimeOwner = p.idx;
        this.bulletTimeIsMotion = fromMotion;
        this.bulletTimeTimer = fromMotion ? 0.35 : 0.5;
        this.alertDefenderIndex = opp.idx;
        this.showBanner(`${CHARACTERS[p.charId].ultName}`, CHARACTERS[p.charId].accentHex, 0.9);
        return;
      }

      if (p.overheated) {
        this.showBanner('球拍过热，无法格挡！', '#ef4444', 0.9);
        this.audio.playBlock(true);
        return;
      }

      this.handleBlockReturn(p, opp, candidate);
      return;
    }

    // 4. 检测错手滑稽劈叉救球
    const sideSign = p.idx === 0 ? 1 : -1;
    const relX = (candidate.position.x - p.x) * sideSign;
    const isWrongHand = p.controlMode === 'stick' && ((side === 'left' && relX > 0.38) || (side === 'right' && relX < -0.38));

    // 5. 正常击球与角色常规特性（按扳机深度区间触发，不锁左右手）
    this.rallyCount++;
    p.energy = Math.min(100, p.energy + 20);
    const tier = this.getRallyTier();
    const pct = Math.round(Math.max(0, Math.min(1, depth)) * 100);

    let special: BallSpecialType = 'normal';
    let speedFactor = 1.0 + tier * 0.08 + depth * 0.28;
    let curveX = 0;

    // 金色扣杀靶标判定
    const hitGolden =
      this.goldenZone?.active &&
      this.goldenZone.owner === p.idx &&
      depth >= 0.85 &&
      Math.hypot(p.x - this.goldenZone.x, p.z - this.goldenZone.z) <= 1.8;

    if (hitGolden) {
      special = 'golden_smash';
      speedFactor *= 1.3;
      this.goldenZone = null;
      this.audio.playGoldenSmash();
      this.hitstopTimer = 0.07;
      this.shakeAmp = Math.max(this.shakeAmp, 0.28);
      this.rumble.trigger(p.lastInput.gamepadIndex, 'heavySmash', 1.0);
      this.showBanner('金色绝杀扣球！', '#facc15', 1.0);
      this.triggerCallout(`${pct}% 绝杀扣球!`, '金色靶标 · 球速 +30%', '#fef08a', 'rgba(202, 138, 4, 0.92)', 0.95);
    } else if (p.charId === 'penguin' && depth >= 0.3 && depth <= 0.65) {
      special = 'ice_slice';
      curveX = (side === 'left' ? -1 : 1) * 1.15;
      this.triggerCallout(`${pct}% 冰霜切削`, '精准半程 · 落点生冰', '#e0f2fe', 'rgba(8, 145, 178, 0.9)', 0.85);
    } else if (p.charId === 'lion' && depth >= 0.85) {
      special = 'flame_power';
      speedFactor *= 1.15;
      this.triggerCallout(`${pct}% 满程暴扣`, '烈焰爆抽 · 球速 +15% + 震退', '#fff7ed', 'rgba(234, 88, 12, 0.92)', 0.88);
    } else if (depth >= 0.85 && !isWrongHand) {
      this.triggerCallout(`${pct}% 满程暴扣`, '霍尔满程爆发', '#fff7ed', 'rgba(245, 91, 0, 0.88)', 0.82);
    }

    // 对方上一拍是烈焰墨墨姬炽热爆抽且玩家单手硬接 → 震退 1.5 身位 + 红橙受击瞬闪
    if (candidate.special === 'flame_power') {
      p.z += (p.idx === 0 ? 1 : -1) * 1.65;
      p.z = Math.max(-(HALF_L + 1.0), Math.min(HALF_L + 1.0, p.z));
      p.rig.triggerHitFlash(0xf55b00, 0.065);
      this.rumble.trigger(p.lastInput.gamepadIndex, 'heavySmash', 0.9);
      this.sceneMgr.spawnShockwave(new THREE.Vector3(p.x, 1.05, p.z), 0xf55b00, 2.3);
      this.sceneMgr.spawnBurst(new THREE.Vector3(p.x, 1.0, p.z), 0xf55b00, 10, 4);
    }

    // 扳机超载芯片：4 帧短顿帧 (~65ms) + 施放方瞬时 FOV 推进回弹 + 必带击飞判定（不触发全屏慢动作）
    const triggerOverload = p.chips.includes('trigger_overload') && depth >= 0.85;
    if (triggerOverload) {
      this.hitstopTimer = 0.065;
      p.fovPunch = 1.0;
      this.shakeAmp = Math.max(this.shakeAmp, 0.22);
    }

    const baseDuration = isWrongHand ? 1.12 : 0.94 / speedFactor;
    const arcHeight = isWrongHand ? 3.8 : special === 'ice_slice' ? 2.6 : 1.75;
    const startPos = candidate.position.clone();
    const targetX = isWrongHand ? opp.x * 0.4 : p.aimX;
    const targetZ = isWrongHand ? (opp.idx === 0 ? 5.2 : -5.2) : p.aimZ;

    candidate.launchArc({
      start: startPos,
      targetX,
      targetZ,
      duration: Math.max(0.36, baseDuration),
      arcHeight,
      lastHitter: p.idx,
      special,
      tier,
      curveX,
      fromOverload: triggerOverload,
    });

    // 巨型炸弹芯片：每满 3 拍变身 4s 引信炸弹
    if (this.ruleset === 'chaos' && (p.chips.includes('mega_bomb') || opp.chips.includes('mega_bomb')) && this.rallyCount > 0 && this.rallyCount % 3 === 0) {
      candidate.setBomb(true, 4.0);
      this.showBanner('巨型炸弹激活！4 秒倒计时', '#ef4444', 1.1);
    }

    // 三球齐发芯片：满力击球分裂为 3 颗实体球
    if (p.chips.includes('triple_ball') && depth >= 0.85 && this.balls.length < 3) {
      for (const offset of [-2.4, 2.4]) {
        const extra = this.spawnBall();
        extra.launchArc({
          start: startPos.clone(),
          targetX: targetX + offset,
          targetZ,
          duration: Math.max(0.4, baseDuration * (offset < 0 ? 0.95 : 1.06)),
          arcHeight: arcHeight + 0.35,
          lastHitter: p.idx,
          special,
          tier,
        });
      }
      this.showBanner('三球齐发！', '#38bdf8', 0.9);
    }

    // 动画、弧光斩痕、冲击波、粒子、音效、震动反馈
    if (isWrongHand) {
      p.rig.playAnim('Dive_MissHand', 0.42);
      this.showBanner('滑稽劈叉救球！', '#facc15', 0.75);
    } else {
      p.rig.playAnim(side === 'left' ? 'Swing_L' : 'Swing_R', 0.26);
    }
    const slashColor =
      special === 'golden_smash'
        ? 0xfacc15
        : special === 'ice_slice'
          ? 0x38bdf8
          : special === 'flame_power' || depth >= 0.85
            ? 0xf55b00
            : tier >= 2
              ? 0x00d4ff
              : 0xf8fafc;
    const slashScale = p.chips.includes('giant_racket') ? 1.55 : depth >= 0.85 ? 1.2 : 0.98;
    this.sceneMgr.spawnSwingSlash(startPos, facingSign, side, slashColor, slashScale);

    if (hitGolden || depth >= 0.85 || triggerOverload) {
      this.sceneMgr.spawnShockwave(startPos, slashColor, hitGolden ? 3.2 : 2.35);
    }

    this.audio.playHit(depth, tier, special === 'ice_slice');
    if (depth >= 0.85) {
      this.rumble.trigger(p.lastInput.gamepadIndex, 'heavySmash', 0.95);
    } else {
      this.rumble.trigger(p.lastInput.gamepadIndex, 'lightTap', 0.4 + depth * 0.45);
    }
    const burstColor = special === 'ice_slice' ? 0x38bdf8 : special === 'flame_power' ? 0xf55b00 : tier >= 2 ? 0x00d4ff : 0xfde047;
    this.sceneMgr.spawnBurst(startPos, burstColor, 10 + tier * 3, 5 + tier, 0.95);

    this.sceneMgr.updateScoreboard(
      this.players[0].score,
      this.players[1].score,
      this.rallyCount,
      tier >= 3 ? '太阳陨石球!' : tier === 2 ? '闪电升温!' : tier === 1 ? '火焰升温!' : '超频网球',
    );
  }

  private handleBlockReturn(defender: FighterState, attacker: FighterState, ball: TennisBall): void {
    defender.heat++;
    defender.coolTimer = 0;
    defender.energy = Math.min(100, defender.energy + 15);
    defender.rig.playAnim('Block', 0.35);
    defender.rig.triggerHitFlash(0xffffff, 0.055);

    let overheatedNow = false;
    if (defender.heat >= 3) {
      defender.overheated = true;
      defender.overheatTimer = 2.5;
      defender.overheatSmokeAccum = 0;
      overheatedNow = true;
      this.showBanner('球拍过热！2.5s 无法格挡', '#ef4444', 1.3);
      defender.rig.getRacketWorldPosition(this.tmpVec);
      this.sceneMgr.spawnSmoke(this.tmpVec, 10, 0x111827, 1.55);
    }

    this.audio.playBlock(overheatedNow);
    this.rumble.trigger(defender.lastInput.gamepadIndex, 'blockImpact', 1.0);
    this.rumble.trigger(attacker.lastInput.gamepadIndex, 'blockImpact', 0.75);

    const pushSign = defender.idx === 0 ? 1 : -1;
    const facingSign: 1 | -1 = defender.idx === 0 ? 1 : -1;
    const impactPos = ball.position.clone();
    this.sceneMgr.spawnSwingSlash(impactPos, facingSign, 'dual', 0x00d4ff, 1.25);

    // 针对 3 种必杀的专属格挡结算 + 双层扩散冲击波环 + 拼刀爆评
    if (ball.special === 'ice_ult') {
      this.sceneMgr.addIceZone(defender.x, defender.z, 1.45, attacker.idx, 3.0, false);
      defender.z = Math.max(-(HALF_L + 0.8), Math.min(HALF_L + 0.8, defender.z + pushSign * 1.4));
      this.audio.playIceShatter();
      this.sceneMgr.spawnShockwave(impactPos, 0x7dd3fc, 2.9);
      this.sceneMgr.spawnBurst(new THREE.Vector3(defender.x, 1.1, defender.z), 0x7dd3fc, 18, 6);
      this.triggerCallout('拼刀格挡!', '震碎冰川必杀 · 反挑金色高球', '#e0f2fe', 'rgba(14, 165, 233, 0.92)', 0.95);
    } else if (ball.special === 'meteor_ult') {
      const startZ = defender.z;
      const endZ = pushSign * (HALF_L - 0.3);
      defender.z = endZ;
      this.sceneMgr.addSkidMarks(defender.x, startZ, endZ);
      this.hitstopTimer = 0.4; // 0.4s 拼刀对波顿帧
      this.shakeAmp = 0.42;
      defender.rig.triggerHitFlash(0xf55b00, 0.08);
      this.sceneMgr.spawnShockwave(impactPos, 0xf97316, 3.6);
      this.sceneMgr.spawnBurst(new THREE.Vector3(defender.x, 1.1, defender.z), 0xf97316, 26, 8);
      this.showBanner('拼刀挡回陨石炮！', '#facc15', 1.1);
      this.triggerCallout('拼刀格挡!', '极限弹反陨石重炮!', '#fef08a', 'rgba(234, 88, 12, 0.94)', 1.0);
    } else if (ball.special === 'laser_ult') {
      defender.z = Math.max(-(HALF_L + 0.8), Math.min(HALF_L + 0.8, defender.z + pushSign * 0.8));
      attacker.energy = Math.min(100, attacker.energy + 20); // 返还 20% 能量
      this.sceneMgr.spawnShockwave(impactPos, 0x00d4ff, 3.0);
      this.sceneMgr.spawnBurst(new THREE.Vector3(defender.x, 1.1, defender.z), 0x00d4ff, 18, 7);
      this.showBanner('激光折射！机甲返能 20%', '#00d4ff', 1.0);
      this.triggerCallout('拼刀格挡!', '折射轨道激光 · 返能 20%', '#e0f2fe', 'rgba(2, 132, 199, 0.92)', 0.95);
    } else {
      this.sceneMgr.spawnShockwave(impactPos, 0xf8fafc, 2.4);
      this.sceneMgr.spawnBurst(ball.position, 0xf8fafc, 12, 5);
      this.triggerCallout('拼刀格挡!', '挑起高球 · 生成金色扣杀圈', '#ffffff', 'rgba(15, 118, 110, 0.9)', 0.85);
    }

    // 挑回高慢球并在对方半场生成金色扣杀靶标
    const targetX = (Math.random() - 0.5) * 4.5;
    const targetZ = (attacker.idx === 0 ? 1 : -1) * (4.2 + Math.random() * 2.2);
    ball.launchArc({
      start: ball.position.clone(),
      targetX,
      targetZ,
      duration: 1.25,
      arcHeight: 4.3,
      lastHitter: defender.idx,
      special: 'normal',
      tier: this.getRallyTier(),
      fromBlock: true,
    });
    this.goldenZone = { active: true, x: targetX, z: targetZ, owner: attacker.idx };
    this.rallyCount++;
  }

  private updateBalls(dt: number): void {
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      if (!b.active) continue;

      const ev = b.step(dt);

      // 已有连贯 3D 丝带拖尾，此处仅给必杀/炸弹/高档位点缀少量火星冰晶
      if ((b.special.includes('ult') || b.tier >= 2 || b.isBomb) && Math.random() < 0.28) {
        const c =
          b.isBomb
            ? 0xef4444
            : b.special === 'ice_ult'
              ? 0x7dd3fc
              : b.special === 'laser_ult'
                ? 0x00d4ff
                : b.tier === 2
                  ? 0x38bdf8
                  : 0xf55b00;
        this.sceneMgr.spawnBurst(b.position, c, 1, 1.3, b.special.includes('ult') ? 0.95 : 0.65, 0);
      }

      // 狂狮陨石 0.6s 收缩红色爆炸准星
      if (b.special === 'meteor_ult' && !b.postBounce) {
        this.sceneMgr.setMeteorWarning(true, b.targetPos.x, b.targetPos.z, b.getProgress());
      } else if (b.special === 'meteor_ult' && b.postBounce) {
        this.sceneMgr.setMeteorWarning(false);
      }

      if (ev.hitNetTop) {
        this.sceneMgr.triggerNetRipple(b.position.x);
      }

      if (ev.laserWallBounce) {
        this.audio.playLaserBounce();
        this.sceneMgr.addLaserTrail(b.laserOrigin, ev.laserWallBounce, 1.0);
        b.laserOrigin.copy(ev.laserWallBounce);
        this.sceneMgr.spawnShockwave(ev.laserWallBounce, 0x00d4ff, 2.4);
        this.sceneMgr.spawnBurst(ev.laserWallBounce, 0x00d4ff, 16, 7, 1.1, 0);
      }

      if (ev.bombTick) {
        this.audio.playBombTick(ev.bombTick === 'urgent');
      }

      // 巨型炸弹归零引爆：按当前球所在半场归属方炸飞丢 1 分（压网正中判上一击球方的对手）
      if (ev.bombExploded) {
        this.audio.playBombExplode();
        this.shakeAmp = 0.45;
        this.sceneMgr.spawnShockwave(b.position, 0xef4444, 3.8, true);
        this.sceneMgr.spawnBurst(b.position, 0xf97316, 30, 9, 1.4);
        let loserIdx: PlayerIndex;
        if (Math.abs(b.position.z) < 0.25) {
          loserIdx = b.lastHitter === 0 ? 1 : 0;
        } else {
          loserIdx = b.position.z >= 0 ? 0 : 1;
        }
        this.players[loserIdx].rig.triggerHitFlash(0xf55b00, 0.08);
        this.scorePoint(loserIdx === 0 ? 1 : 0, '巨型炸弹引爆！', '#ef4444');
        return;
      }

      // 检测直接砸中对手本体（未格挡）
      const targetPlayer = this.players[b.lastHitter === 0 ? 1 : 0];
      if (b.hitCooldown <= 0 && b.position.z * (targetPlayer.idx === 0 ? 1 : -1) > 0) {
        const hitDist = Math.hypot(b.position.x - targetPlayer.x, b.position.z - targetPlayer.z);
        const bodyHitRadius = b.special === 'laser_ult' ? 1.0 : 0.72;
        if (hitDist <= bodyHitRadius && b.position.y >= 0.4 && b.position.y <= 1.85) {
          const isStrongHit =
            b.special === 'ice_ult' ||
            b.special === 'meteor_ult' ||
            b.special === 'laser_ult' ||
            b.special === 'golden_smash' ||
            b.fromOverload ||
            b.isBomb;
          if (isStrongHit) {
            if (b.isBomb) {
              this.audio.playBombExplode();
              targetPlayer.rig.triggerHitFlash(0xf55b00, 0.075);
              this.sceneMgr.spawnShockwave(b.position, 0xef4444, 3.5);
              this.sceneMgr.spawnBurst(b.position, 0xf97316, 28, 9, 1.35);
              this.scorePoint(b.lastHitter, '炸弹直击！', '#ef4444');
              return;
            }
            if (b.special === 'ice_ult') {
              targetPlayer.frozenTimer = 1.2;
              targetPlayer.rig.playAnim('Frozen', 1.2);
              targetPlayer.rig.triggerHitFlash(0xffffff, 0.065);
              this.audio.playIceCast();
              this.sceneMgr.spawnShockwave(b.position, 0x38bdf8, 3.0);
              this.sceneMgr.spawnBurst(b.position, 0x7dd3fc, 22, 6);
              if (this.balls.filter((x) => x.active).length <= 1) {
                this.scorePoint(b.lastHitter, '冰川冻结直击！', '#22d3ee');
                return;
              }
              b.active = false;
              continue;
            }
            if (b.special === 'meteor_ult') {
              targetPlayer.hitWallTimer = 0.95;
              targetPlayer.rig.playAnim('HitWall', 0.95);
              targetPlayer.rig.triggerHitFlash(0xf55b00, 0.075);
              this.audio.playWallSlap();
              this.shakeAmp = 0.48;
              this.sceneMgr.spawnShockwave(b.position, 0xf55b00, 3.8);
              this.scorePoint(b.lastHitter, '轰飞拍墙！', '#f55b00');
              return;
            }
            if (b.special === 'laser_ult') {
              targetPlayer.shockTimer = 0.95;
              targetPlayer.rig.playAnim('Shock', 0.95);
              targetPlayer.rig.triggerHitFlash(0xffffff, 0.065);
              this.audio.playShock();
              this.sceneMgr.spawnShockwave(b.position, 0x00d4ff, 3.2);
              this.sceneMgr.addLaserTrail(b.laserOrigin, b.position, 1.0);
              this.scorePoint(b.lastHitter, '轨道激光触电直击！', '#00d4ff');
              return;
            }
            // 金色扣杀 / 扳机超载击飞
            targetPlayer.hitWallTimer = 0.85;
            targetPlayer.rig.playAnim('HitWall', 0.85);
            targetPlayer.rig.triggerHitFlash(0xffffff, 0.065);
            this.audio.playWallSlap();
            this.sceneMgr.spawnShockwave(b.position, 0xfacc15, 3.2);
            this.scorePoint(b.lastHitter, '击飞得分！', '#f55b00');
            return;
          }
        }
      }

      // 落地事件
      if (ev.bounced) {
        if (b.bounceCount === 1) {
          this.audio.playBounce(b.special === 'ice_slice' || b.special === 'ice_ult');
          if (b.special === 'ice_slice') {
            this.sceneMgr.addIceZone(b.position.x, b.position.z, 1.65, b.lastHitter, 4.0, false);
          } else if (b.special === 'ice_ult') {
            this.sceneMgr.addIceZone(b.position.x, b.position.z, 3.8, b.lastHitter, 6.0, true);
            this.audio.playIceShatter();
            this.sceneMgr.spawnShockwave(b.position, 0x38bdf8, 4.0, true);
            this.sceneMgr.spawnBurst(b.position, 0x7dd3fc, 24, 7);
          } else if (b.special === 'meteor_ult') {
            this.sceneMgr.setMeteorWarning(false);
            this.sceneMgr.addCrater(b.position.x, b.position.z, 5.0);
            this.audio.playMeteorImpact();
            this.hitstopTimer = 0.1; // 6 帧顿帧
            this.shakeAmp = 0.48;
            this.sceneMgr.spawnShockwave(b.position, 0xf55b00, 4.2, true);
            this.sceneMgr.spawnBurst(b.position, 0xf55b00, 28, 9, 1.3);
          }
        } else if (b.bounceCount >= 2) {
          if (b.isBomb) {
            this.audio.playBombExplode();
            this.sceneMgr.spawnShockwave(b.position, 0xef4444, 3.6, true);
            this.sceneMgr.spawnBurst(b.position, 0xf97316, 28, 8);
          }
          const loserIdx: PlayerIndex = b.position.z >= 0 ? 0 : 1;
          this.scorePoint(loserIdx === 0 ? 1 : 0, b.isBomb ? '炸弹落地爆炸！' : '得分！', loserIdx === 0 ? '#f55b00' : '#00d4ff');
          return;
        }
      }

      if (ev.outBackLine) {
        if (b.special === 'laser_ult') {
          this.sceneMgr.addLaserTrail(b.laserOrigin, b.position, 1.0);
          this.scorePoint(b.lastHitter, '激光贯穿得分！', '#00d4ff');
          return;
        }
        const loserIdx: PlayerIndex = b.position.z >= 0 ? 0 : 1;
        this.scorePoint(loserIdx === 0 ? 1 : 0, '得分！', loserIdx === 0 ? '#f55b00' : '#00d4ff');
        return;
      }
    }
  }

  private scorePoint(winnerIdx: PlayerIndex, reason: string, color: string): void {
    this.players[winnerIdx].score++;
    this.totalPointsScored++;
    this.serverIndex = winnerIdx;
    this.players[winnerIdx].rig.playAnim('Win', 1.1);
    this.sceneMgr.triggerCrowdCheer(1.5);
    this.audio.playScore(winnerIdx === 0);
    this.goldenZone = null;
    this.sceneMgr.setMeteorWarning(false);
    this.showBanner(`P${winnerIdx + 1} ${reason}`, color, 1.2);
    this.sceneMgr.updateScoreboard(
      this.players[0].score,
      this.players[1].score,
      0,
      `P${winnerIdx + 1} 得分`,
    );
    this.roundEndTimer = 1.2;
    this.emitHud();
  }

  private afterPointDelay(): void {
    if (this.players[0].score >= this.targetScore) {
      this.finishMatch(0);
      return;
    }
    if (this.players[1].score >= this.targetScore) {
      this.finishMatch(1);
      return;
    }

    if (this.ruleset === 'chaos' && this.totalPointsScored - this.lastChipPoint >= 2) {
      this.lastChipPoint = this.totalPointsScored;
      this.enterChipSelect();
      return;
    }

    this.prepareNextPoint();
  }

  private finishMatch(winner: PlayerIndex): void {
    this.winnerIndex = winner;
    this.screen = 'match_over';
    this.paused = false;
    this.clearBalls();
    this.players[winner].rig.playAnim('Win', 4.0);
    this.audio.playMatchWin();
    this.sceneMgr.triggerCrowdCheer(3.0);
    this.emitHud();
  }

  private enterChipSelect(): void {
    this.screen = 'chip_select';
    this.clearBalls();
    this.chipSelectTimer = 8.0;
    this.chipPicked = [null, null];
    this.chipCursor = [0, 0];

    const shuffleThree = (): ChipId[] => {
      const pool = [...CHIP_ORDER];
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      return pool.slice(0, 3);
    };
    this.chipChoices = [shuffleThree(), shuffleThree()];
    if (this.playMode === '1p') {
      const aiPick = this.chipChoices[1][Math.floor(Math.random() * 3)];
      this.chipPicked[1] = aiPick;
      if (!this.players[1].chips.includes(aiPick)) this.players[1].chips.push(aiPick);
    }
    this.showBanner('超频芯片三选一！', '#00d4ff', 1.2);
    this.emitHud();
  }

  private updateChipSelect(dt: number, inputs: [PlayerInputSnapshot, PlayerInputSnapshot]): void {
    this.chipSelectTimer -= dt;
    const handle = (idx: PlayerIndex, inp: PlayerInputSnapshot) => {
      if (this.chipPicked[idx] !== null) return;
      if (inp.dpadLeft) {
        this.chipCursor[idx] = (this.chipCursor[idx] + 2) % 3;
        this.audio.playUiSelect();
      } else if (inp.dpadRight) {
        this.chipCursor[idx] = (this.chipCursor[idx] + 1) % 3;
        this.audio.playUiSelect();
      } else if (inp.buttonAPressed) {
        const chosen = this.chipChoices[idx][this.chipCursor[idx]];
        this.pickChip(idx, chosen);
      }
    };
    handle(0, inputs[0]);
    if (this.playMode === '2p') handle(1, inputs[1]);

    if (this.chipSelectTimer <= 0) {
      for (const idx of [0, 1] as PlayerIndex[]) {
        if (this.chipPicked[idx] === null) {
          const fallback = this.chipChoices[idx][this.chipCursor[idx]] ?? 'giant_racket';
          this.pickChip(idx, fallback);
        }
      }
    }
  }

  private checkFinishChipSelect(): void {
    if (this.chipPicked[0] !== null && this.chipPicked[1] !== null) {
      this.screen = 'playing';
      this.prepareNextPoint();
      this.showBanner(`芯片已装备！继续对局`, '#22c55e', 1.0);
    }
  }

  private updateCameras(dt: number): void {
    this.shakeAmp = Math.max(0, this.shakeAmp - dt * 1.4);
    const sx = (Math.random() - 0.5) * this.shakeAmp * 0.9;
    const sy = (Math.random() - 0.5) * this.shakeAmp * 0.6;

    if (this.previewModelsMode) {
      this.cam1.position.set(0, 1.85, 8.5);
      this.cam1.lookAt(0, 0.85, 2.2);
      this.cam1.fov = 38;
      return;
    }

    if (this.screen === 'home') {
      const t = performance.now() * 0.00025;
      this.cam1.position.set(Math.sin(t) * 14.5, 9.2, Math.cos(t) * 14.5);
      this.cam1.lookAt(0, 1.0, 0);
      this.cam1.fov = 48;
      return;
    }

    if (this.screen === 'ready') {
      // 准备页：将角色构图置入上半屏主视窗，完全避开下沉的底部配置卡片
      const is2p = this.playMode === '2p';
      const dist = is2p ? 4.65 : 4.15;
      const camY = is2p ? 1.56 : 1.48;
      const lookY = is2p ? 0.28 : 0.34;
      const fov = is2p ? 44 : 40;

      this.cam1.position.set(0, camY, 7.8 + dist);
      this.cam1.lookAt(0, lookY, 7.8);
      this.cam1.fov = fov;

      this.cam2.position.set(0, camY, -7.8 - dist);
      this.cam2.lookAt(0, lookY, -7.8);
      this.cam2.fov = fov;
      return;
    }

    const p1 = this.players[0];
    const p2 = this.players[1];

    // 必杀技子弹时间平滑缓动推拉镜头（替代瞬移跳切）
    const p1ZoomTarget = this.bulletTimeOwner === 0 ? 1 : 0;
    const p2ZoomTarget = this.bulletTimeOwner === 1 ? 1 : 0;
    p1.camZoomCur += (p1ZoomTarget - p1.camZoomCur) * Math.min(1, dt * (p1ZoomTarget > 0 ? 9.5 : 6.2));
    p2.camZoomCur += (p2ZoomTarget - p2.camZoomCur) * Math.min(1, dt * (p2ZoomTarget > 0 ? 9.5 : 6.2));

    // P1 视角（始终位于屏幕下方，面向 -Z 球网）
    const p1CamX = THREE.MathUtils.lerp(p1.x * 0.42, p1.x * 0.78, p1.camZoomCur);
    const p1CamY = THREE.MathUtils.lerp(7.6, 4.9, p1.camZoomCur);
    const p1CamZ = THREE.MathUtils.lerp(16.4, 12.6, p1.camZoomCur);
    const p1LookX = THREE.MathUtils.lerp(p1.x * 0.25, p1.x * 0.85, p1.camZoomCur);
    const p1LookY = THREE.MathUtils.lerp(0.7, 1.08, p1.camZoomCur);
    const p1LookZ = THREE.MathUtils.lerp(-1.2, p1.z - 2.6, p1.camZoomCur);
    this.cam1.position.set(p1CamX + sx, p1CamY + sy, p1CamZ);
    this.cam1.lookAt(p1LookX, p1LookY, p1LookZ);
    this.cam1.fov = THREE.MathUtils.lerp(48, 40, p1.camZoomCur) - p1.fovPunch * 5.5;

    // P2 视角（始终位于右半屏下方，面向 +Z 球网，彻底杜绝上下反转）
    const p2CamX = THREE.MathUtils.lerp(p2.x * 0.42, p2.x * 0.78, p2.camZoomCur);
    const p2CamY = THREE.MathUtils.lerp(7.6, 4.9, p2.camZoomCur);
    const p2CamZ = THREE.MathUtils.lerp(-16.4, -12.6, p2.camZoomCur);
    const p2LookX = THREE.MathUtils.lerp(p2.x * 0.25, p2.x * 0.85, p2.camZoomCur);
    const p2LookY = THREE.MathUtils.lerp(0.7, 1.08, p2.camZoomCur);
    const p2LookZ = THREE.MathUtils.lerp(1.2, p2.z + 2.6, p2.camZoomCur);
    this.cam2.position.set(p2CamX + sx, p2CamY + sy, p2CamZ);
    this.cam2.lookAt(p2LookX, p2LookY, p2LookZ);
    this.cam2.fov = THREE.MathUtils.lerp(48, 40, p2.camZoomCur) - p2.fovPunch * 5.5;
  }

  private emitHud(): void {
    const activeBomb = this.balls.find((b) => b.active && b.isBomb);
    const makePlayerHud = (idx: PlayerIndex) => {
      const p = this.players[idx];
      return {
        charId: p.charId,
        score: p.score,
        energy: p.energy,
        heat: p.heat,
        overheated: p.overheated,
        overheatTimer: p.overheatTimer,
        chips: p.chips.slice(),
        controlMode: p.controlMode,
        motionSensitivity: p.motionSensitivity,
        ready: p.ready,
        input: p.lastInput,
        ultReady: p.energy >= 100,
        statusTag: p.statusTag,
        isAi: this.playMode === '1p' && idx === 1,
      };
    };

    this.onHudUpdate({
      screen: this.screen,
      homeCursor: this.homeCursor,
      playMode: this.playMode,
      ruleset: this.ruleset,
      targetScore: this.targetScore,
      aiDifficulty: this.aiDifficulty,
      rallyCount: this.rallyCount,
      ballTier: this.getRallyTier(),
      serverIndex: this.serverIndex,
      winnerIndex: this.winnerIndex,
      paused: this.paused,
      pauseCursor: this.pauseCursor,
      muted: this.audio.isMuted(),
      fps: this.fpsValue,
      bannerText: this.bannerText,
      bannerColor: this.bannerColor,
      callout: this.callout ? { ...this.callout } : null,
      showFirstMatchTip: this.firstMatchTipActive,
      firstMatchTipOpacity: this.firstMatchTipOpacity,
      alertDefenderIndex: this.alertDefenderIndex,
      bulletTimeActive: this.bulletTimeTimer > 0,
      bombCountdown: activeBomb ? Math.max(0, activeBomb.bombTimer) : null,
      chipSelectTimer: Math.max(0, this.chipSelectTimer),
      chipChoices: [this.chipChoices[0].slice(), this.chipChoices[1].slice()],
      chipCursor: [this.chipCursor[0], this.chipCursor[1]],
      chipPicked: [this.chipPicked[0], this.chipPicked[1]],
      players: [makePlayerHud(0), makePlayerHud(1)],
      connectedGamepads: this.inputMgr.getConnectedGamepadCount(),
      modelsLoaded: { ...this.modelRepo.loadedMap },
    });
  }

  private exposeDebugApi(): void {
    (window as unknown as Record<string, unknown>).__TENNIS_DEBUG__ = {
      getState: () => ({
        screen: this.screen,
        playMode: this.playMode,
        ruleset: this.ruleset,
        paused: this.paused,
        fps: this.fpsValue,
        rally: this.rallyCount,
        p1Score: this.players[0].score,
        p2Score: this.players[1].score,
        modelsLoaded: { ...this.modelRepo.loadedMap },
      }),
      enterReady: (mode: PlayMode) => this.enterReady(mode),
      startMatch: () => this.startMatch(),
      togglePause: () => this.togglePause(),
      setRuleset: (r: Ruleset) => this.setRuleset(r),
      setCharacter: (idx: PlayerIndex, c: CharacterId) => this.selectCharacter(idx, c),
      setControlMode: (idx: PlayerIndex, m: ControlMode) => this.setControlMode(idx, m),
      chipMeta: CHIPS,
    };
  }
}
