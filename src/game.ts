import * as THREE from 'three';
import { AudioEngine } from './audio';
import { renderMatchPosterDataUrl } from './poster';
import { AiController } from './ai';
import { BallSpecialType, TennisBall } from './ball';
import { CharacterRig, ClipPenetrationEntry, ModelRepository, SwingHand } from './characters';
import { InputManager } from './input';
import { RumbleManager } from './rumble';
import { SceneManager } from './scene';
import {
  AI_CONFIGS,
  AI_ORDER,
  AIM_CURSOR_SPEED_X,
  AIM_CURSOR_SPEED_Z,
  AIM_DEFAULT_Z,
  AIM_MAX_X,
  AIM_MAX_Z,
  AIM_MIN_Z,
  AiDifficulty,
  BACK_WALL_Z,
  BASE_SWEET_RADIUS,
  CHARACTER_ORDER,
  CHARACTERS,
  CHIP_ORDER,
  CHIP_OVERLOAD_SPEED_STEP,
  CHIP_RARITY_META,
  CHIPS,
  CalloutState,
  CharacterId,
  ChipId,
  ChipRarity,
  ControlMode,
  COURT_EVENTS,
  COURT_THEME_ORDER,
  CourtEventType,
  CourtThemeId,
  DebuffType,
  EnergyPopItem,
  GameHUDState,
  HALF_L,
  HALF_W,
  MatchStatsSummary,
  PARRY_EARLY_LATE_RADIUS,
  PARRY_PERFECT_RADIUS,
  PARRY_PERFECT_WINDOW_S,
  PARRY_WHIFF_COOLDOWN_S,
  PlayMode,
  PlayerIndex,
  PlayerInputSnapshot,
  ReadyFocusRow,
  Ruleset,
  ScreenMode,
  SwingSide,
  SYNERGIES,
  TutorialHUDState,
  TutorialStepId,
  UltCinematicHUD,
  UltCinematicPhase,
  WALL_HALF_W,
  getActiveSynergies,
  getMegaBombDuration,
  getMegaBombRallyInterval,
  getRacketScaleMultiplier,
  getSweetRadiusMultiplier,
  getTripleBallCount,
  hasChip,
} from './types';

const RECORDS_STORAGE_KEY = 'overclock_tennis_records_v1';

interface LocalRecords {
  bestMaxRally: number;
  bestMaxSpeedKmh: number;
  bestEndlessScore: number;
}

interface PendingDelayedBall {
  delay: number;
  owner: PlayerIndex;
  targetX: number;
  targetZ: number;
  duration: number;
  arcHeight: number;
  special: BallSpecialType;
  tier: number;
  isGhost: boolean;
  gravityDrop: boolean;
  isDecoy: boolean;
  lowGravity: boolean;
  windCurve: number;
  burstRole: 'none' | 'shatter' | 'final';
}

const TUTORIAL_DONE_KEY = 'overclock_tennis_tutorial_done_v2';

type TutorialPhase =
  | 'serve_in'
  | 'move'
  | 'move_run'
  | 'aim'
  | 'aim_watch'
  | 'slice_hit'
  | 'slice_watch'
  | 'power_smash'
  | 'smash_watch'
  | 'parry'
  | 'parry_watch'
  | 'ultimate'
  | 'ult_watch'
  | 'free_practice';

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
  chips: ChipId[];
  // 负面状态与反制冷却状态机
  frozenTimer: number;
  frozenShakeAccum: number;
  burnTimer: number;
  burnSmokeAccum: number;
  hitWallTimer: number;
  hitWallStartZ: number;
  shockTimer: number;
  knockbackTimer: number;
  parryWhiffTimer: number;
  parryWindowActive: boolean;
  parryProgress: number;
  statusTag: string;
  rig: CharacterRig;
  lastInput: PlayerInputSnapshot;
  lastSwingAtMs: number;
  motionSwingBuffer: { side: 'left' | 'right'; depth: number; remaining: number } | null;
  ultArmedTimer: number;
  blinkCooldown: number;
  chronoUsedThisPoint: boolean;
  chronoTimer: number;
  diveCooldown: number;
  diveRecoverTimer: number;
  diveFlightTimer: number;
  diveFlightDur: number;
  diveStartX: number;
  diveStartZ: number;
  diveEndX: number;
  diveEndZ: number;
  diveTrailAccum: number;
  slimeTimer: number;
  slimeParticleAccum: number;
  tripleBallUsedThisPoint: boolean;
  iceRumbleCooldown: number;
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

interface UltCinematicState {
  active: boolean;
  owner: PlayerIndex;
  phase: Exclude<UltCinematicPhase, 'none'>;
  timer: number;
  fromMotion: boolean;
  fired: boolean;
  particleAccum: number;
  startCamPos: THREE.Vector3;
  startCamLook: THREE.Vector3;
  startCamFov: number;
  fpvEndPos: THREE.Vector3;
  fpvEndLook: THREE.Vector3;
  fpvEndFov: number;
}

const ULT_INTRO_S = 0.24;
const ULT_CHANNEL_STICK_S = 0.56;
const ULT_CHANNEL_MOTION_S = 0.34;
const ULT_RELEASE_S = 0.22;
const ULT_RECOVER_S = 0.38;

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function emptyInput(): PlayerInputSnapshot {
  return {
    source: 'none',
    gamepadIndex: -1,
    gamepadName: '未连接手柄',
    rumbleSupported: false,
    ls: { x: 0, y: 0 },
    rs: { x: 0, y: 0 },
    rsActive: false,
    rsFromMouse: false,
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
    buttonXPressed: false,
    buttonYPressed: false,
    buttonBackPressed: false,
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
    dualUltTriggered: false,
    motionCooldownLeft: 0,
    freshSwingEdge: null,
    freshSwingAtMs: 0,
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
  private tmpCamPos = new THREE.Vector3();
  private tmpCamLook = new THREE.Vector3();

  private screen: ScreenMode = 'home';
  private onboardingCursor: 0 | 1 = 0;
  private homeCursor: 0 | 1 | 2 | 3 = 0;
  private playMode: PlayMode = '1p';
  private ruleset: Ruleset = 'classic';
  private targetScore = 5;
  private aiDifficulty: AiDifficulty = 'novice';
  private courtTheme: CourtThemeId = 'neon';
  private courtEvent: CourtEventType = 'none';
  private courtWindDir: -1 | 0 | 1 = 0;
  private matchPointEventDone = false;
  private feverLevel: 0 | 1 | 2 = 0;
  private feverBeatAccum = 0;
  private scoreSlowmoTimer = 0;
  private homeShowcaseTimer = 0;
  private homeShowcaseIdx = 0;
  private lastHomeShowcasePairs: Array<[CharacterId, CharacterId]> = [
    ['frog', 'whale'],
    ['penguin', 'lion'],
    ['mecha', 'whale'],
    ['frog', 'mecha'],
    ['lion', 'penguin'],
  ];
  private cachedRecords: LocalRecords = { bestMaxRally: 0, bestMaxSpeedKmh: 0, bestEndlessScore: 0 };
  private lastSpeedKmh = 0;
  private lastSpeedHot = false;
  private lastSpeedSeq = 0;
  private matchMaxRally = 0;
  private matchMaxSpeedKmh = 0;
  private matchParryCount: [number, number] = [0, 0];
  private matchUltHits: [number, number] = [0, 0];
  private matchSmashCount: [number, number] = [0, 0];
  private matchStats: MatchStatsSummary | null = null;
  private endlessLives = 3;
  private endlessScore = 0;
  private endlessRallies = 0;
  private endlessWave = 1;
  private endlessLastChipRally = 0;
  private tripleBurst: { attacker: PlayerIndex; defender: PlayerIndex; missed: number; blocked: number; remaining: number } | null = null;
  private pendingDelayedBalls: PendingDelayedBall[] = [];
  private paused = false;
  private pauseCursor = 0;
  private readyFocusRow: [ReadyFocusRow, ReadyFocusRow] = ['char', 'char'];
  private matchOverCursor: 0 | 1 | 2 = 1;
  private posterExporter: (() => void) | null = null;

  private players: [FighterState, FighterState];
  private balls: TennisBall[] = [];
  private ballIdSeq = 1;
  private previewModelsMode = false;
  private previewExtraRig: CharacterRig | null = null;
  private posePreviewState: {
    active: boolean;
    charId: CharacterId;
    clip: string;
    t: number;
    view: 'front' | 'side';
    ultReady?: boolean;
    savedScreen: ScreenMode;
    savedP1Char: CharacterId;
    savedP2Char: CharacterId;
    savedP2Visible: boolean;
  } | null = null;

  private rallyCount = 0;
  private serverIndex: PlayerIndex = 0;
  private waitingForServe = false;
  private serveBounceTime = 0;
  private serveToss: ServeTossState | null = null;
  private roundEndTimer = 0;
  private totalPointsScored = 0;
  private lastChipPoint = 0;
  private winnerIndex: PlayerIndex | null = null;

  // 特效节奏、第一视角必杀特写与提示状态
  private hitstopTimer = 0;
  private shakeAmp = 0;
  private ultCinematic: UltCinematicState | null = null;
  private alertDefenderIndex: PlayerIndex | null = null;
  private parryAlertProgress = 0;
  private goldenZone: { active: boolean; x: number; z: number; owner: PlayerIndex } | null = null;
  private bannerText = '';
  private bannerColor = '#00d4ff';
  private bannerTimer = 0;

  // 线性扳机大字爆评与涨能飘字
  private calloutSeq = 1;
  private callout: CalloutState | null = null;
  private energyPopSeq = 1;
  private energyPops: EnergyPopItem[] = [];

  // 首次进局 3 秒极简操作提示
  private hasShownFirstMatchTip = false;
  private firstMatchTipActive = false;
  private firstMatchTipTimer = 0;
  private firstMatchTipFading = false;
  private firstMatchTipOpacity = 0;

  // 实战全黑聚光蒙版 6 步新手教学状态
  private tutorialActive = false;
  private tutorialMaskOpen = false;
  private tutorialPhase: TutorialPhase = 'serve_in';
  private tutorialPhaseTimer = 0;
  private tutorialUnlockCooldown = 0;
  private tutorialAimRef: { x: number; z: number } = { x: 0, z: -AIM_DEFAULT_Z };
  private tutorialTargetPt = new THREE.Vector3(2.4, 0, 6.4);
  private tutorialBallWaitRefire = false;
  private tutorialLiveDepth = 0;
  private tutorialHitDone = false;
  private tutorialCrowdCheered = false;
  private tutorialSavedChar: [CharacterId, CharacterId] = ['penguin', 'lion'];

  // 芯片选牌状态
  private chipSelectTimer = 0;
  private chipChoices: [ChipId[], ChipId[]] = [[], []];
  private chipCursor: [number, number] = [0, 0];
  private chipPicked: [ChipId | null, ChipId | null] = [null, null];
  private chipRerollsLeft: [number, number] = [2, 2];
  private chipComebackTier: [0 | 1 | 2, 0 | 1 | 2] = [0, 0];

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

    const params = new URLSearchParams(window.location.search);
    this.previewModelsMode = params.get('preview') === 'models';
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
    } else {
      let done = false;
      try {
        done = window.localStorage.getItem(TUTORIAL_DONE_KEY) === '1';
      } catch {
        done = false;
      }
      if (!done && params.get('skipTutorial') !== '1') {
        this.screen = 'onboarding';
      }
      this.applyHomeShowcasePose();
    }

    // 异步探测并热加载 assets/models/*.glb（无文件时自动保持潮玩程序化模型）
    void this.modelRepo.preloadAvailable((charId) => {
      for (const p of this.players) {
        if (p.charId === charId) {
          this.modelRepo.applyIfLoaded(p.rig);
          this.syncChipVisuals();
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
      aimZ: idx === 0 ? -AIM_DEFAULT_Z : AIM_DEFAULT_Z,
      score: 0,
      energy: 0,
      chips: [],
      frozenTimer: 0,
      frozenShakeAccum: 0,
      burnTimer: 0,
      burnSmokeAccum: 0,
      hitWallTimer: 0,
      hitWallStartZ: 0,
      shockTimer: 0,
      knockbackTimer: 0,
      parryWhiffTimer: 0,
      parryWindowActive: false,
      parryProgress: 0,
      statusTag: '',
      rig,
      lastInput: emptyInput(),
      lastSwingAtMs: 0,
      motionSwingBuffer: null,
      ultArmedTimer: 0,
      blinkCooldown: 0,
      chronoUsedThisPoint: false,
      chronoTimer: 0,
      diveCooldown: 0,
      diveRecoverTimer: 0,
      diveFlightTimer: 0,
      diveFlightDur: 0.36,
      diveStartX: 0,
      diveStartZ: 0,
      diveEndX: 0,
      diveEndZ: 0,
      diveTrailAccum: 0,
      slimeTimer: 0,
      slimeParticleAccum: 0,
      tripleBallUsedThisPoint: false,
      iceRumbleCooldown: 0,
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

  public isTutorialActive(): boolean {
    return this.tutorialActive;
  }

  private clearUltCinematic(): void {
    if (this.ultCinematic) {
      this.players[this.ultCinematic.owner].rig.setFpvBodyHidden(false);
    }
    this.ultCinematic = null;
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
    this.clearUltCinematic();
    this.exitTutorialState();
    this.clearBalls();
    this.sceneMgr.clearConfetti();
    this.sceneMgr.clearRoundDecals();
    this.resetFighterVisuals(false);
    this.cachedRecords = this.loadRecords();
    this.applyHomeShowcasePose();
    this.emitHud();
  }

  private applyHomeShowcasePose(): void {
    // 首页 / 引导页：右侧左右错位双角色同台，绝不前后重合遮挡
    this.players[0].rig.root.position.set(0.65, 0, 4.1);
    this.players[0].rig.root.rotation.y = -0.22;
    this.players[0].rig.setRacketScale(1.0);
    this.players[0].rig.setAimArrow(false);

    this.players[1].rig.root.position.set(3.15, 0, 2.55);
    this.players[1].rig.root.rotation.y = -0.52;
    this.players[1].rig.setRacketScale(1.0);
    this.players[1].rig.setAimArrow(false);
  }

  public startTutorial(): void {
    this.audio.unlock();
    this.audio.playUiSelect();
    this.tutorialSavedChar = [this.players[0].charId, this.players[1].charId];
    this.tutorialActive = true;
    this.tutorialMaskOpen = false;
    this.tutorialPhase = 'serve_in';
    this.tutorialPhaseTimer = 0;
    this.tutorialUnlockCooldown = 0.2;
    this.tutorialBallWaitRefire = false;
    this.tutorialLiveDepth = 0;
    this.tutorialHitDone = false;
    this.tutorialCrowdCheered = false;
    this.tutorialTargetPt.set(2.4, 0, 6.4);

    this.playMode = '1p';
    this.ruleset = 'classic';
    this.screen = 'playing';
    this.paused = false;
    this.pauseCursor = 0;
    this.winnerIndex = null;
    this.callout = null;
    this.firstMatchTipActive = false;
    this.firstMatchTipOpacity = 0;
    this.waitingForServe = false;
    this.serveToss = null;
    this.roundEndTimer = 0;
    this.clearUltCinematic();
    this.alertDefenderIndex = null;
    this.parryAlertProgress = 0;
    this.goldenZone = null;
    this.rallyCount = 0;

    this.clearBalls();
    this.sceneMgr.clearConfetti();
    this.sceneMgr.clearRoundDecals();

    this.players[0].charId = 'penguin';
    this.players[0].rig.setCharacter('penguin');
    this.modelRepo.applyIfLoaded(this.players[0].rig);
    this.players[1].charId = 'lion';
    this.players[1].rig.setCharacter('lion');
    this.modelRepo.applyIfLoaded(this.players[1].rig);

    for (const p of this.players) {
      p.score = 0;
      p.energy = 0;
      p.chips = [];
      p.vx = 0;
      p.vz = 0;
      p.frozenTimer = 0;
      p.frozenShakeAccum = 0;
      p.burnTimer = 0;
      p.burnSmokeAccum = 0;
      p.hitWallTimer = 0;
      p.shockTimer = 0;
      p.knockbackTimer = 0;
      p.parryWhiffTimer = 0;
      p.parryWindowActive = false;
      p.parryProgress = 0;
      p.fovPunch = 0;
      p.camZoomCur = 0;
      p.statusTag = '';
      p.controlMode = 'stick';
      p.rig.setFpvBodyHidden(false);
      p.rig.setRacketScale(1.0);
    }

    this.players[0].x = -1.2;
    this.players[0].z = 7.8;
    this.players[0].aimX = 0.0;
    this.players[0].aimZ = -AIM_DEFAULT_Z;
    this.players[0].rig.root.position.set(-1.2, 0, 7.8);
    this.players[0].rig.root.rotation.y = Math.PI;

    this.players[1].x = 0;
    this.players[1].z = -7.8;
    this.players[1].rig.root.position.set(0, 0, -7.8);
    this.players[1].rig.root.rotation.y = 0;

    const ball = this.spawnBall();
    ball.launchArc({
      start: new THREE.Vector3(-0.35, 1.55, -7.2),
      targetX: 2.4,
      targetZ: 6.4,
      duration: 1.65,
      arcHeight: 2.6,
      lastHitter: 1,
      special: 'normal',
      tier: 0,
      fromServe: true,
    });
    this.players[1].rig.playSwing('serve', 'fore', true);
    this.players[0].rig.playSplitStep();
    this.audio.playHit(0.5, 0, false);
    this.showBanner('陪练发球来袭！准备实战教学', '#00d4ff', 2.0);
    this.sceneMgr.updateScoreboard(0, 0, 0, '新手实战教学');
    this.emitHud();
  }

  public skipTutorial(goToReady = false): void {
    try {
      window.localStorage.setItem(TUTORIAL_DONE_KEY, '1');
    } catch {
      // ignore
    }
    this.clearUltCinematic();
    this.exitTutorialState();
    this.audio.unlock();
    this.audio.playUiSelect();
    this.clearBalls();
    this.sceneMgr.clearRoundDecals();
    this.players[0].charId = this.tutorialSavedChar[0];
    this.players[0].rig.setCharacter(this.tutorialSavedChar[0]);
    this.modelRepo.applyIfLoaded(this.players[0].rig);
    this.players[1].charId = this.tutorialSavedChar[1];
    this.players[1].rig.setCharacter(this.tutorialSavedChar[1]);
    this.modelRepo.applyIfLoaded(this.players[1].rig);
    if (goToReady) {
      this.enterReady('1p');
    } else {
      this.goHome();
    }
  }

  public switchPracticeCharacter(charId: CharacterId): void {
    if (!this.tutorialActive || this.tutorialPhase !== 'free_practice') return;
    this.audio.unlock();
    this.audio.playCharSwitch();
    const p1 = this.players[0];
    p1.charId = charId;
    p1.rig.setCharacter(charId);
    this.modelRepo.applyIfLoaded(p1.rig);
    this.syncChipVisuals();
    p1.rig.playAnim('Win', 0.45);
    this.showBanner(`已切换练习角色：${CHARACTERS[charId].name}`, CHARACTERS[charId].accentHex, 1.3);
    this.emitHud();
  }

  private loadRecords(): LocalRecords {
    try {
      const raw = window.localStorage.getItem(RECORDS_STORAGE_KEY);
      if (raw) {
        const obj = JSON.parse(raw) as Partial<LocalRecords>;
        return {
          bestMaxRally: Number(obj.bestMaxRally ?? 0) || 0,
          bestMaxSpeedKmh: Number(obj.bestMaxSpeedKmh ?? 0) || 0,
          bestEndlessScore: Number(obj.bestEndlessScore ?? 0) || 0,
        };
      }
    } catch {
      // 忽略存储读取异常
    }
    return { bestMaxRally: 0, bestMaxSpeedKmh: 0, bestEndlessScore: 0 };
  }

  private saveRecords(rec: LocalRecords): void {
    try {
      window.localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(rec));
    } catch {
      // 忽略存储写入异常
    }
  }

  private recordShotSpeed(shotDist: number, duration: number, bonusMul = 1.0): number {
    const kmh = Math.round(Math.max(92, Math.min(338, (shotDist / Math.max(0.24, duration)) * 10.6 * bonusMul)));
    this.lastSpeedKmh = kmh;
    this.lastSpeedHot = kmh >= 200;
    this.lastSpeedSeq++;
    if (kmh > this.matchMaxSpeedKmh) this.matchMaxSpeedKmh = kmh;
    return kmh;
  }

  private syncFeverFromRally(): void {
    this.matchMaxRally = Math.max(this.matchMaxRally, this.rallyCount);
    const nextLv: 0 | 1 | 2 = this.rallyCount >= 12 ? 2 : this.rallyCount >= 8 ? 1 : 0;
    if (nextLv !== this.feverLevel) {
      this.feverLevel = nextLv;
      this.sceneMgr.setFeverLevel(nextLv);
      if (nextLv === 1) {
        this.showBanner('🔥 连拍狂热！场馆灯带与鼓点加速', '#f97316', 1.1);
      } else if (nextLv === 2) {
        this.showBanner('⚡ 终极超频！全场沸腾', '#facc15', 1.2);
      }
    }
  }

  private addEnergy(p: FighterState, amount: number, reason: string): void {
    if (amount <= 0) return;
    if (hasChip(p.chips, 'turbo_charge')) {
      amount = Math.round(amount * 1.35);
    }
    if (getActiveSynergies(p.chips).includes('infinite_ult')) {
      amount = Math.round(amount * 1.15);
    }
    const prev = p.energy;
    p.energy = Math.min(100, p.energy + amount);
    const cam = p.idx === 0 ? this.cam1 : this.cam2;
    cam.updateMatrixWorld();
    const proj = this.tmpVec.set(p.x, 1.9, p.z).project(cam);
    const isSplit = this.playMode === '2p' && this.screen === 'playing';
    let xPct = (proj.x * 0.5 + 0.5) * 100;
    if (isSplit) {
      xPct = p.idx === 0 ? xPct * 0.5 : 50 + xPct * 0.5;
    }
    const yPct = (-proj.y * 0.5 + 0.5) * 100;
    this.energyPops.push({
      id: this.energyPopSeq++,
      playerIdx: p.idx,
      amount,
      label: `${reason} +${amount}`,
      xPct: Math.max(10, Math.min(90, xPct)),
      yPct: Math.max(16, Math.min(82, yPct)),
      remaining: 1.0,
      duration: 1.0,
      color: amount >= 14 ? '#facc15' : '#38bdf8',
    });
    if (this.energyPops.length > 6) this.energyPops.shift();
    if (prev < 100 && p.energy >= 100) {
      this.audio.playUltReady();
      this.showBanner(`⚡ P${p.idx + 1} 必杀就绪！同按 LT+RT 释放`, '#facc15', 1.8);
    } else if (p.energy > prev) {
      this.audio.playEnergyGain(amount >= 14);
    }
  }

  private exitTutorialState(): void {
    this.tutorialActive = false;
    this.tutorialMaskOpen = false;
    this.tutorialBallWaitRefire = false;
    this.alertDefenderIndex = null;
    this.parryAlertProgress = 0;
    this.energyPops = [];
    this.sceneMgr.setGoldenSmashZone(false);
    this.sceneMgr.setParryWindowIndicator(false);
    this.sceneMgr.setAimMarker(0, false);
    this.sceneMgr.setAimMarker(1, false);
  }

  public setPosterExporter(fn: () => void): void {
    this.posterExporter = fn;
  }

  public triggerPosterExport(): void {
    this.posterExporter?.();
  }

  private getReadyRows(idx: PlayerIndex): ReadyFocusRow[] {
    const rows: ReadyFocusRow[] = [];
    if (idx === 0) {
      rows.push('ruleset');
      if (this.ruleset !== 'endless') rows.push('score');
      if (this.playMode === '1p' && this.ruleset !== 'endless') rows.push('ai');
      rows.push('theme');
    }
    rows.push('char', 'control');
    if (this.players[idx].controlMode === 'motion') rows.push('calib');
    rows.push('ready');
    return rows;
  }

  private ensureValidReadyFocus(idx: PlayerIndex): void {
    const rows = this.getReadyRows(idx);
    if (!rows.includes(this.readyFocusRow[idx])) {
      this.readyFocusRow[idx] = 'char';
    }
  }

  public enterReady(playMode: PlayMode): void {
    this.audio.unlock();
    this.audio.playUiSelect();
    this.clearUltCinematic();
    this.exitTutorialState();
    this.playMode = playMode;
    if (playMode === '2p' && this.ruleset === 'endless') {
      this.ruleset = 'classic';
      this.targetScore = 5;
    }
    this.courtEvent = 'none';
    this.courtWindDir = 0;
    this.sceneMgr.setCourtEventVisual('none', 0);
    this.sceneMgr.setFeverLevel(0);
    this.feverLevel = 0;
    this.readyFocusRow = ['char', 'char'];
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
    this.sceneMgr.clearConfetti();
    this.sceneMgr.clearRoundDecals();
    for (const p of this.players) {
      p.rig.setCharacter(p.charId);
      this.modelRepo.applyIfLoaded(p.rig);
    }
    this.resetFighterVisuals(true);
    this.emitHud();
  }

  public enterEndless(): void {
    this.ruleset = 'endless';
    this.targetScore = 999;
    this.enterReady('1p');
  }

  public setCourtTheme(theme: CourtThemeId): void {
    this.audio.unlock();
    this.audio.playUiSelect();
    this.courtTheme = theme;
    this.sceneMgr.setCourtTheme(theme);
    this.emitHud();
  }

  public setRuleset(ruleset: Ruleset): void {
    this.audio.unlock();
    this.audio.playUiSelect();
    this.ruleset = ruleset;
    if (ruleset === 'endless') {
      this.playMode = '1p';
      this.players[1].ready = true;
      this.targetScore = 999;
    } else {
      this.targetScore = ruleset === 'classic' ? 5 : 15;
    }
    this.ensureValidReadyFocus(0);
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
    this.syncChipVisuals();
    if (this.screen === 'ready') {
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
    this.ensureValidReadyFocus(idx);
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

  public isNsGyroSupported(): boolean {
    return this.inputMgr.isNsGyroSupported();
  }

  public async connectNsGyro(idx: PlayerIndex, allowAnyHid = false): Promise<void> {
    this.audio.unlock();
    const res = await this.inputMgr.connectNsGyro(idx, allowAnyHid);
    if (res.ok) {
      this.audio.playCalibrateOk();
      this.setControlMode(idx, 'motion');
      this.showBanner(`🎮 P${idx + 1} ${res.message}（180Hz 原生陀螺仪）`, '#22c55e', 1.8);
    } else {
      this.showBanner(`⚠️ ${res.message}`, '#f59e0b', 2.4);
    }
    this.emitHud();
  }

  public async disconnectNsGyro(idx: PlayerIndex): Promise<void> {
    await this.inputMgr.disconnectNsGyro(idx);
    this.audio.playUiSelect();
    this.emitHud();
  }

  public recalibrateNsGyro(idx: PlayerIndex): void {
    this.inputMgr.recalibrateNsGyro(idx);
    this.audio.playUiSelect();
    this.showBanner(`已开始 P${idx + 1} 陀螺仪静置归零（保持静止约 0.5 秒）`, '#38bdf8', 1.5);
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

  // 海克斯单选不重复：已拥有直接跳过，按稀有度播报提示；凑齐组合羁绊额外触发特效
  public pickChip(idx: PlayerIndex, chipId: ChipId): void {
    if (this.screen !== 'chip_select') return;
    if (this.chipPicked[idx] !== null) return;
    if (this.players[idx].chips.includes(chipId)) return;
    this.audio.playUiSelect();
    const beforeSyn = getActiveSynergies(this.players[idx].chips);
    this.chipPicked[idx] = chipId;
    this.players[idx].chips.push(chipId);
    const afterSyn = getActiveSynergies(this.players[idx].chips);
    const unlocked = afterSyn.find((s) => !beforeSyn.includes(s));
    this.syncChipVisuals();
    const spec = CHIPS[chipId];
    const rMeta = CHIP_RARITY_META[spec.rarity];
    if (unlocked) {
      const syn = SYNERGIES[unlocked];
      this.audio.playSynergyUnlock();
      this.showBanner(`✦ 羁绊激活：【${syn.name}】${syn.desc}`, syn.color, 2.2);
    } else {
      this.showBanner(`P${idx + 1} 获得【${rMeta.label}】${spec.name}`, spec.color, 1.4);
    }
    this.checkFinishChipSelect();
    this.emitHud();
  }

  public setChipCursor(idx: PlayerIndex, cursorIdx: number): void {
    if (this.screen !== 'chip_select') return;
    if (this.chipPicked[idx] !== null) return;
    const len = this.chipChoices[idx].length;
    if (cursorIdx < 0 || cursorIdx >= len) return;
    if (this.chipCursor[idx] === cursorIdx) return;
    this.chipCursor[idx] = cursorIdx;
    this.audio.playUiSelect();
    this.emitHud();
  }

  public rerollChips(idx: PlayerIndex): void {
    if (this.screen !== 'chip_select') return;
    if (this.chipPicked[idx] !== null) return;
    if (this.chipRerollsLeft[idx] <= 0) return;
    this.chipRerollsLeft[idx]--;
    this.chipChoices[idx] = this.drawThreeChips(idx, this.chipChoices[idx], this.chipComebackTier[idx]);
    this.chipCursor[idx] = 0;
    this.audio.playCharSwitch();
    this.emitHud();
  }

  private computeComebackTier(idx: PlayerIndex): 0 | 1 | 2 {
    const oppIdx: PlayerIndex = idx === 0 ? 1 : 0;
    const deficit = this.players[oppIdx].score - this.players[idx].score;
    if (deficit >= 5) return 2;
    if (deficit >= 3) return 1;
    return 0;
  }

  private drawThreeChips(idx: PlayerIndex, excludeIds: ChipId[] = [], comebackTier: 0 | 1 | 2 = 0): ChipId[] {
    const owned = this.players[idx].chips;
    const allUnowned = CHIP_ORDER.filter((id) => !owned.includes(id));
    if (allUnowned.length === 0) return [];
    let pool = allUnowned.filter((id) => !excludeIds.includes(id));
    if (pool.length < 3) {
      pool = [...allUnowned];
    }
    const weights: Record<ChipRarity, number> =
      comebackTier === 2
        ? { silver: 0.02, gold: 0.43, prismatic: 0.55 }
        : comebackTier === 1
          ? { silver: 0.08, gold: 0.52, prismatic: 0.4 }
          : this.totalPointsScored <= 5
            ? { silver: 0.4, gold: 0.4, prismatic: 0.2 }
            : { silver: 0.2, gold: 0.45, prismatic: 0.35 };
    const picked: ChipId[] = [];
    const remain = [...pool];
    const targetCount = Math.min(3, allUnowned.length);

    const takeWeighted = (filterFn?: (id: ChipId) => boolean): boolean => {
      let candidates = remain.filter((id) => !picked.includes(id) && (!filterFn || filterFn(id)));
      if (candidates.length === 0) {
        candidates = allUnowned.filter((id) => !picked.includes(id) && (!filterFn || filterFn(id)));
      }
      if (candidates.length === 0) return false;
      let totalW = 0;
      for (const id of candidates) totalW += weights[CHIPS[id].rarity];
      let roll = Math.random() * totalW;
      let chosen = candidates[candidates.length - 1];
      for (const id of candidates) {
        roll -= weights[CHIPS[id].rarity];
        if (roll <= 0) {
          chosen = id;
          break;
        }
      }
      picked.push(chosen);
      const rIdx = remain.indexOf(chosen);
      if (rIdx >= 0) remain.splice(rIdx, 1);
      return true;
    };

    if (comebackTier === 2) {
      takeWeighted((id) => CHIPS[id].rarity === 'prismatic');
      takeWeighted((id) => CHIPS[id].rarity !== 'silver');
    } else if (comebackTier === 1) {
      takeWeighted((id) => CHIPS[id].rarity !== 'silver');
      takeWeighted((id) => CHIPS[id].rarity !== 'silver');
    }
    while (picked.length < targetCount) {
      if (!takeWeighted()) break;
    }
    for (let i = picked.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = picked[i];
      picked[i] = picked[j];
      picked[j] = tmp;
    }
    return picked;
  }

  public startMatch(): void {
    this.audio.unlock();
    this.clearUltCinematic();
    this.exitTutorialState();
    this.screen = 'playing';
    this.paused = false;
    this.pauseCursor = 0;
    this.winnerIndex = null;
    this.totalPointsScored = 0;
    this.lastChipPoint = 0;
    this.chipRerollsLeft = this.ruleset === 'endless' ? [4, 4] : this.targetScore >= 30 ? [5, 5] : [3, 3];
    this.chipComebackTier = [0, 0];
    this.courtEvent = 'none';
    this.courtWindDir = 0;
    this.matchPointEventDone = false;
    this.feverLevel = 0;
    this.feverBeatAccum = 0;
    this.scoreSlowmoTimer = 0;
    this.sceneMgr.clearConfetti();
    this.lastSpeedKmh = 0;
    this.lastSpeedHot = false;
    this.matchMaxRally = 0;
    this.matchMaxSpeedKmh = 0;
    this.matchParryCount = [0, 0];
    this.matchUltHits = [0, 0];
    this.matchSmashCount = [0, 0];
    this.matchStats = null;
    this.endlessLives = 3;
    this.endlessScore = 0;
    this.endlessRallies = 0;
    this.endlessWave = 1;
    this.endlessLastChipRally = 0;
    this.tripleBurst = null;
    this.pendingDelayedBalls = [];
    this.sceneMgr.setCourtEventVisual('none', 0);
    this.sceneMgr.setFeverLevel(0);
    this.serverIndex = 0;
    this.callout = null;
    this.ai.reset();
    for (const p of this.players) {
      p.score = 0;
      p.energy = 0;
      p.chips = [];
      p.aimX = 0;
      p.aimZ = p.idx === 0 ? -AIM_DEFAULT_Z : AIM_DEFAULT_Z;
      p.frozenTimer = 0;
      p.burnTimer = 0;
      p.burnSmokeAccum = 0;
      p.shockTimer = 0;
      p.slimeTimer = 0;
      p.slimeParticleAccum = 0;
      p.diveCooldown = 0;
      p.diveRecoverTimer = 0;
      p.diveFlightTimer = 0;
      p.diveTrailAccum = 0;
      p.hitWallTimer = 0;
      p.parryWhiffTimer = 0;
      p.parryWindowActive = false;
      p.parryProgress = 0;
      p.fovPunch = 0;
      p.camZoomCur = 0;
      p.rig.setFpvBodyHidden(false);
      p.rig.setRacketScale(1.0);
    }

    if (!this.hasShownFirstMatchTip) {
      this.hasShownFirstMatchTip = true;
      this.firstMatchTipActive = true;
      this.firstMatchTipTimer = 3.2;
      this.firstMatchTipFading = false;
      this.firstMatchTipOpacity = 1;
    } else {
      this.firstMatchTipActive = false;
      this.firstMatchTipOpacity = 0;
    }

    this.prepareNextPoint();
    this.showBanner(
      this.ruleset === 'endless' ? '无尽生存开始！3 条命挑战极限拍数' : '比赛开始！按扳机或 A 键发球',
      '#00d4ff',
      1.8,
    );
    this.sceneMgr.updateScoreboard(
      0,
      0,
      0,
      this.ruleset === 'classic' ? '经典竞技' : this.ruleset === 'endless' ? '无尽生存' : '超频乱斗',
    );
    this.emitHud();
  }

  private resetFighterVisuals(faceCameraForReady: boolean): void {
    for (const p of this.players) {
      p.x = 0;
      p.z = p.idx === 0 ? 7.8 : -7.8;
      p.vx = 0;
      p.vz = 0;
      p.aimX = 0;
      p.aimZ = p.idx === 0 ? -AIM_DEFAULT_Z : AIM_DEFAULT_Z;
      p.frozenTimer = 0;
      p.burnTimer = 0;
      p.burnSmokeAccum = 0;
      p.hitWallTimer = 0;
      p.shockTimer = 0;
      p.knockbackTimer = 0;
      p.parryWhiffTimer = 0;
      p.parryWindowActive = false;
      p.parryProgress = 0;
      p.motionSwingBuffer = null;
      p.ultArmedTimer = 0;
      p.blinkCooldown = 0;
      p.chronoUsedThisPoint = false;
      p.chronoTimer = 0;
      p.camZoomCur = 0;
      p.statusTag = '';
      p.rig.setFpvBodyHidden(false);
      p.rig.root.position.set(p.x, 0, p.z);
      if (faceCameraForReady) {
        p.rig.root.rotation.y = p.idx === 0 ? 0 : Math.PI;
      } else {
        p.rig.root.rotation.y = p.idx === 0 ? Math.PI : 0;
      }
      p.rig.setRacketScale(1.0);
      p.rig.setAimArrow(false);
    }
  }

  // 模型尺寸与球拍碰撞半径严格按 1 + 0.25 * 层数 线性同步累加
  private syncChipVisuals(): void {
    for (const p of this.players) {
      p.rig.setRacketScale(getRacketScaleMultiplier(p.chips));
    }
  }

  private prepareNextPoint(): void {
    this.clearBalls();
    this.sceneMgr.clearRoundDecals();
    this.rallyCount = 0;
    this.feverLevel = 0;
    this.feverBeatAccum = 0;
    this.sceneMgr.setFeverLevel(0);
    this.goldenZone = null;
    this.clearUltCinematic();
    this.alertDefenderIndex = null;
    this.parryAlertProgress = 0;
    this.roundEndTimer = 0;
    this.waitingForServe = true;
    this.serveBounceTime = 0;
    this.serveToss = null;

    // 乱斗模式随机超频事件：15 局第 7 分、30 局第 10/20 分、以及赛点自动触发黄金双倍球
    this.courtEvent = 'none';
    this.courtWindDir = 0;
    if (this.ruleset === 'chaos' && !this.tutorialActive) {
      const isMilestone =
        (this.targetScore === 15 && this.totalPointsScored === 7) ||
        (this.targetScore === 30 && (this.totalPointsScored === 10 || this.totalPointsScored === 20));
      const isMatchPoint =
        !this.matchPointEventDone &&
        (this.players[0].score === this.targetScore - 1 || this.players[1].score === this.targetScore - 1);
      if (isMatchPoint) {
        this.matchPointEventDone = true;
        this.courtEvent = 'double_point';
      } else if (isMilestone) {
        const pool: Array<Exclude<CourtEventType, 'none'>> = ['double_point', 'crosswind', 'low_gravity'];
        this.courtEvent = pool[Math.floor(Math.random() * pool.length)];
        if (this.courtEvent === 'crosswind') {
          this.courtWindDir = Math.random() < 0.5 ? -1 : 1;
        }
      }
      if (this.courtEvent !== 'none') {
        const evSpec = COURT_EVENTS[this.courtEvent];
        this.audio.playCourtEvent();
        this.showBanner(`⚡ 超频事件：【${evSpec.name}】${evSpec.desc}`, evSpec.color, 2.1);
      }
    }
    this.sceneMgr.setCourtEventVisual(this.courtEvent, this.courtWindDir);

    for (const p of this.players) {
      p.x = p.idx === this.serverIndex ? 0.8 : 0;
      p.z = p.idx === 0 ? 7.8 : -7.8;
      p.vx = 0;
      p.vz = 0;
      p.aimX = 0;
      p.aimZ = p.idx === 0 ? -AIM_DEFAULT_Z : AIM_DEFAULT_Z;
      p.frozenTimer = 0;
      p.frozenShakeAccum = 0;
      p.burnTimer = 0;
      p.burnSmokeAccum = 0;
      p.hitWallTimer = 0;
      p.shockTimer = 0;
      p.knockbackTimer = 0;
      p.parryWhiffTimer = 0;
      p.parryWindowActive = false;
      p.parryProgress = 0;
      p.motionSwingBuffer = null;
      p.ultArmedTimer = 0;
      p.blinkCooldown = 0;
      p.chronoUsedThisPoint = false;
      p.chronoTimer = 0;
      p.slimeTimer = 0;
      p.slimeParticleAccum = 0;
      p.diveRecoverTimer = 0;
      p.diveFlightTimer = 0;
      p.diveTrailAccum = 0;
      p.tripleBallUsedThisPoint = false;
      p.iceRumbleCooldown = 0;
      p.statusTag = '';
      p.rig.setFpvBodyHidden(false);
      p.rig.root.position.set(p.x, 0, p.z);
      p.rig.root.rotation.y = p.idx === 0 ? Math.PI : 0;
    }

    const ball = this.spawnBall();
    if (this.isMatchPointNow() && !this.tutorialActive) {
      this.audio.playMatchPoint();
      this.showBanner('决胜赛点', '#eab308', 1.6);
    }
    const server = this.players[this.serverIndex];
    ball.setIdlePosition(
      server.x + (server.idx === 0 ? 0.78 : -0.78),
      1.25,
      server.z + (server.idx === 0 ? -0.72 : 0.72),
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
    this.tripleBurst = null;
    this.pendingDelayedBalls = [];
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
    return BASE_SWEET_RADIUS * spec.sweetMultiplier * getSweetRadiusMultiplier(p.chips);
  }

  private isUltBall(b: TennisBall): boolean {
    return (
      b.special === 'ice_ult' ||
      b.special === 'meteor_ult' ||
      b.special === 'laser_ult' ||
      b.special === 'frog_ult' ||
      b.special === 'whale_ult'
    );
  }

  private isBallInSweetZone(p: FighterState): boolean {
    if (this.waitingForServe && this.serverIndex === p.idx) return true;
    const sr = this.getSweetRadius(p) * (p.controlMode === 'motion' ? 1.25 : 1.0);
    for (const b of this.balls) {
      if (!b.active || b.hitCooldown > 0) continue;
      if (p.idx === 0 && b.position.z < -0.5) continue;
      if (p.idx === 1 && b.position.z > 0.5) continue;
      if (b.lastHitter === p.idx && b.crossedNet === false) continue;
      const dist = Math.hypot(b.position.x - p.x, b.position.z - p.z);
      const effectiveR = this.isUltBall(b) ? Math.max(sr, PARRY_EARLY_LATE_RADIUS) : sr;
      if (dist <= effectiveR && b.position.y <= 3.8) return true;
    }
    return false;
  }

  private getRallyTier(): number {
    if (this.rallyCount >= 12) return 3;
    if (this.rallyCount >= 8) return 2;
    if (this.rallyCount >= 4) return 1;
    return 0;
  }

  // ===== 2D 地面落点光标更新（RS / IJKL 速度推进停驻不回弹；鼠标直接映射 2D 对方半场） =====
  private updateAimCursor2D(p: FighterState, inp: PlayerInputSnapshot, dt: number): void {
    const sideSign = p.idx === 0 ? 1 : -1;
    const oppSign = p.idx === 0 ? -1 : 1;
    const minZ = oppSign === -1 ? -AIM_MAX_Z : AIM_MIN_Z;
    const maxZ = oppSign === -1 ? -AIM_MIN_Z : AIM_MAX_Z;

    if (p.controlMode === 'stick') {
      if (inp.rsFromMouse && p.idx === 0) {
        // 鼠标归一化坐标直接映射到对方半场 2D 地面落点区
        const mx = Math.max(-1, Math.min(1, inp.rs.x));
        // 屏幕上半区 [-0.92, 0.28] -> 深球 (-AIM_MAX_Z) 到网前 (-AIM_MIN_Z)
        const nyNorm = Math.max(0, Math.min(1, (inp.rs.y + 0.92) / 1.2));
        p.aimX = Math.max(-AIM_MAX_X, Math.min(AIM_MAX_X, mx * AIM_MAX_X));
        p.aimZ = THREE.MathUtils.lerp(-AIM_MAX_Z, -AIM_MIN_Z, nyNorm);
      } else {
        if (Math.abs(inp.rs.x) > 0.01) {
          p.aimX += inp.rs.x * sideSign * AIM_CURSOR_SPEED_X * dt;
        }
        if (Math.abs(inp.rs.y) > 0.01) {
          p.aimZ += inp.rs.y * sideSign * AIM_CURSOR_SPEED_Z * dt;
        }
        p.aimX = Math.max(-AIM_MAX_X, Math.min(AIM_MAX_X, p.aimX));
        p.aimZ = Math.max(minZ, Math.min(maxZ, p.aimZ));
      }
    } else {
      // 体感模式智能打对手空档（免摇杆瞄准，推左摇杆时可微调方向）
      const opp = this.players[p.idx === 0 ? 1 : 0];
      let targetX: number;
      if (Math.abs(inp.ls.x) > 0.25) {
        targetX = inp.ls.x * sideSign * (AIM_MAX_X - 0.35);
      } else if (Math.abs(opp.x) > 0.85) {
        targetX = -Math.sign(opp.x) * Math.min(AIM_MAX_X - 0.45, 2.75 + Math.abs(opp.x) * 0.42);
      } else {
        const dir = p.x >= 0 ? -1 : 1;
        targetX = dir * 3.15;
      }
      const desiredAbsZ =
        inp.motionLastGesture === 'horiz'
          ? 7.8
          : inp.motionLastGesture === 'vert'
            ? 6.1
            : AIM_DEFAULT_Z;
      const targetZ = Math.max(minZ, Math.min(maxZ, oppSign * desiredAbsZ));
      const lerpAmt = Math.min(1, dt * 8.5);
      p.aimX = Math.max(-AIM_MAX_X, Math.min(AIM_MAX_X, THREE.MathUtils.lerp(p.aimX, targetX, lerpAmt)));
      p.aimZ = Math.max(minZ, Math.min(maxZ, THREE.MathUtils.lerp(p.aimZ, targetZ, lerpAmt)));
    }
  }

  // ===== 体感模式全自动 X+Z 跑位吸附（推左摇杆 ≥0.25 时让权微调） =====
  private computeMotionAutoMove(p: FighterState, inp: PlayerInputSnapshot): { moveX: number; moveZ: number } {
    const sideSign = p.idx === 0 ? 1 : -1;
    if (Math.hypot(inp.ls.x, inp.ls.y) >= 0.25) {
      return { moveX: inp.ls.x * sideSign, moveZ: inp.ls.y * sideSign };
    }

    let tx = 0;
    let tz = sideSign * 6.8;
    let urgent: TennisBall | null = null;
    let urgentEta = Infinity;

    if (this.waitingForServe) {
      tx = 0;
      tz = this.serverIndex === p.idx ? sideSign * 7.6 : sideSign * 6.8;
    } else {
      for (const b of this.balls) {
        if (!b.active || b.isDecoy || b.lastHitter === p.idx) continue;
        const eta = b.postBounce
          ? 0.05
          : b.linearMode
            ? Math.abs(p.z - b.position.z) / Math.max(1, Math.abs(b.linearVel.z))
            : Math.max(0.06, b.duration - b.flightTime);
        if (eta < urgentEta) {
          urgentEta = eta;
          urgent = b;
        }
      }

      if (this.goldenZone?.active && this.goldenZone.owner === p.idx && (!urgent || urgentEta > 0.35)) {
        tx = this.goldenZone.x;
        tz = this.goldenZone.z;
      } else if (urgent) {
        if (urgent.linearMode) {
          const vz = urgent.linearVel.z;
          const tCross = Math.abs(vz) > 0.1 ? Math.max(0, (p.z - urgent.position.z) / vz) : 0;
          let predX = urgent.position.x + urgent.linearVel.x * tCross;
          if (!urgent.laserBounced && Math.abs(predX) > WALL_HALF_W - 0.35) {
            const wallX = Math.sign(predX) * (WALL_HALF_W - 0.38);
            predX = wallX - (predX - wallX);
          }
          tx = Math.max(-(HALF_W + 0.45), Math.min(HALF_W + 0.45, predX));
          tz = sideSign * 6.8;
        } else if (urgent.postBounce) {
          tx = urgent.position.x + urgent.vel.x * 0.16;
          tz = urgent.position.z + urgent.vel.z * 0.16;
        } else {
          tx = urgent.targetPos.x;
          tz = urgent.targetPos.z + sideSign * (this.isUltBall(urgent) ? 0.52 : 0.68);
        }
      }
    }

    tx = Math.max(-(HALF_W + 0.55), Math.min(HALF_W + 0.55, tx));
    tz =
      p.idx === 0
        ? Math.max(1.55, Math.min(HALF_L + 0.55, tz))
        : Math.max(-(HALF_L + 0.55), Math.min(-1.55, tz));

    const dx = tx - p.x;
    const dz = tz - p.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= 0.15) return { moveX: 0, moveZ: 0 };
    const maxMag = urgent ? 1.14 : 0.74;
    const ratio = Math.min(maxMag, dist / (urgent ? 0.52 : 1.05));
    return { moveX: (dx / dist) * ratio, moveZ: (dz / dist) * ratio };
  }

  // ===== 主循环 =====
  private loop = (now: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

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
    const ultReady: [boolean, boolean] = [
      this.players[0].energy >= 100 && !this.ultCinematic?.active,
      this.players[1].energy >= 100 && !this.ultCinematic?.active,
    ];
    const inputs = this.inputMgr.poll(
      rawDt,
      [this.players[0].controlMode, this.players[1].controlMode],
      [this.players[0].motionSensitivity, this.players[1].motionSensitivity],
      inSweet,
      this.screen === 'ready',
      ultReady,
    );
    this.players[0].lastInput = inputs[0];
    this.players[1].lastInput = inputs[1];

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
      for (let i = this.energyPops.length - 1; i >= 0; i--) {
        this.energyPops[i].remaining -= rawDt;
        if (this.energyPops[i].remaining <= 0) {
          this.energyPops.splice(i, 1);
        }
      }
      if (this.firstMatchTipActive && this.screen === 'playing') {
        const movedStick =
          this.firstMatchTipTimer < 2.5 &&
          (Math.hypot(inputs[0].ls.x, inputs[0].ls.y) > 0.35 ||
            (inputs[0].source === 'gamepad' && Math.hypot(inputs[0].rs.x, inputs[0].rs.y) > 0.35) ||
            (this.playMode === '2p' &&
              (Math.hypot(inputs[1].ls.x, inputs[1].ls.y) > 0.35 ||
                (inputs[1].source === 'gamepad' && Math.hypot(inputs[1].rs.x, inputs[1].rs.y) > 0.35))));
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

    // 顿帧冻结 / 教学蒙版定格 / 第一视角必杀演出 / 得分微慢镜 / 子弹时间救命缩放
    let simDt = this.paused || this.tutorialMaskOpen ? 0 : rawDt;
    if (!this.paused && !this.tutorialMaskOpen) {
      this.players[0].chronoTimer = Math.max(0, this.players[0].chronoTimer - rawDt);
      this.players[1].chronoTimer = Math.max(0, this.players[1].chronoTimer - rawDt);
      if (this.scoreSlowmoTimer > 0) {
        this.scoreSlowmoTimer = Math.max(0, this.scoreSlowmoTimer - rawDt);
      }
      if (this.ultCinematic?.active) {
        this.updateUltCinematic(rawDt);
      }
      if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - rawDt);
        simDt = 0;
      } else if (this.ultCinematic?.active) {
        if (this.ultCinematic.phase === 'intro' || this.ultCinematic.phase === 'channel') {
          simDt = rawDt * 0.14;
        } else if (this.ultCinematic.phase === 'release') {
          simDt = rawDt * 0.45;
        } else {
          simDt = rawDt;
        }
      } else if (this.scoreSlowmoTimer > 0) {
        simDt = rawDt * 0.34;
      } else if (this.players[0].chronoTimer > 0 || this.players[1].chronoTimer > 0) {
        simDt = rawDt * 0.28;
      }
    }
    const bgmMode: 'lobby' | 'match' | 'paused' =
      this.paused ? 'paused' : this.screen === 'playing' ? 'match' : 'lobby';
    this.audio.updateBgm(rawDt, bgmMode, this.courtTheme, this.feverLevel);

    const prevScreen = this.screen;
    const wasPaused = this.paused;
    this.handleUiInput(inputs);

    if (this.posePreviewState?.active) {
      this.players[0].rig.root.visible = true;
      this.players[0].rig.root.position.set(0, 0, 2.2);
      // 角色永远保持面向 +Z（rotation.y=0），只绕角色移动相机以得到货真价实的正交 90° 侧视图
      this.players[0].rig.root.rotation.y = 0;
      this.players[0].rig.freezePoseForPreview(this.posePreviewState.clip, this.posePreviewState.t);
      this.players[0].rig.updateVisuals(rawDt, 0, null, 0, !!this.posePreviewState.ultReady, 0, false, false, false, false);
      this.players[1].rig.root.visible = false;
      this.sceneMgr.setAimMarker(0, false);
      this.sceneMgr.setAimMarker(1, false);
      this.sceneMgr.setParryWindowIndicator(false);
    } else if (this.screen === 'playing' && !this.paused) {
      if (prevScreen === 'playing' && !wasPaused) {
        if (this.tutorialActive && this.tutorialPhase !== 'free_practice') {
          this.updateTutorialGameplay(simDt, rawDt, inputs[0]);
        } else {
          this.updateGameplay(simDt, rawDt, inputs);
        }
      }
    } else if (this.screen === 'playing' && this.paused) {
      // 暂停时冻结逻辑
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
      this.sceneMgr.setParryWindowIndicator(false);
    } else {
      if (this.screen === 'home') {
        this.homeShowcaseTimer += rawDt;
        if (this.homeShowcaseTimer >= 6.8) {
          this.homeShowcaseTimer = 0;
          this.homeShowcaseIdx = (this.homeShowcaseIdx + 1) % this.lastHomeShowcasePairs.length;
          const [c0, c1] = this.lastHomeShowcasePairs[this.homeShowcaseIdx];
          this.players[0].rig.setCharacter(c0);
          this.modelRepo.applyIfLoaded(this.players[0].rig);
          this.players[1].rig.setCharacter(c1);
          this.modelRepo.applyIfLoaded(this.players[1].rig);
          this.players[0].rig.playAnim('Win', 0.9);
          this.applyHomeShowcasePose();
        }
      }
      for (const p of this.players) {
        if (this.screen === 'ready') {
          p.rig.root.rotation.y += rawDt * 0.55;
        }
        p.rig.setAimArrow(false);
        p.rig.updateVisuals(rawDt, 0, null, 0, false, 0, false, false, false, false);
      }
      this.sceneMgr.setBallTrackZ(null);
      this.sceneMgr.setAimMarker(0, false);
      this.sceneMgr.setAimMarker(1, false);
      this.sceneMgr.setParryWindowIndicator(false);
    }

    if (!this.paused) {
      this.sceneMgr.update(simDt > 0 ? simDt : rawDt * 0.15);
      this.updateCameras(rawDt);
    }

    const isSplit =
      this.playMode === '2p' &&
      (this.screen === 'ready' || this.screen === 'playing' || this.screen === 'chip_select' || this.screen === 'match_over');
    // 第三人称必杀特写全程保持双方完整 3D 角色可见
    this.players[0].rig.setFpvBodyHidden(false);
    this.players[1].rig.setFpvBodyHidden(false);
    this.sceneMgr.setJumbotronVisible(this.screen === 'playing' || this.screen === 'home' || this.screen === 'onboarding');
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

    // 全局 Back / Select 快捷键：实战教学跳过教学，其余页面快速静音切换
    if (p1.buttonBackPressed || p2.buttonBackPressed) {
      if (this.screen === 'playing' && this.tutorialActive && this.tutorialPhase !== 'free_practice') {
        this.skipTutorial(false);
        return;
      }
      this.audio.unlock();
      this.toggleMute();
      this.showBanner(this.audio.isMuted() ? '已静音' : '音效已开启', '#38bdf8', 0.9);
      return;
    }

    if (this.screen === 'onboarding') {
      if (p1.dpadLeft || p1.dpadRight || p1.dpadUp || p1.dpadDown || p2.dpadLeft || p2.dpadRight || p2.dpadUp || p2.dpadDown) {
        this.onboardingCursor = this.onboardingCursor === 0 ? 1 : 0;
        this.audio.unlock();
        this.audio.playUiSelect();
        this.emitHud();
      } else if (p1.buttonAPressed || p2.buttonAPressed) {
        if (this.onboardingCursor === 0) this.startTutorial();
        else this.skipTutorial(false);
      } else if (p1.buttonBPressed || p2.buttonBPressed) {
        this.skipTutorial(false);
      }
      return;
    }

    if (this.screen === 'home') {
      if (p1.dpadLeft || p1.dpadUp || p2.dpadLeft || p2.dpadUp) {
        this.homeCursor = ((this.homeCursor + 3) % 4) as 0 | 1 | 2 | 3;
        this.audio.unlock();
        this.audio.playUiSelect();
        this.emitHud();
      } else if (p1.dpadRight || p1.dpadDown || p2.dpadRight || p2.dpadDown) {
        this.homeCursor = ((this.homeCursor + 1) % 4) as 0 | 1 | 2 | 3;
        this.audio.unlock();
        this.audio.playUiSelect();
        this.emitHud();
      } else if (p1.buttonAPressed || p2.buttonAPressed) {
        if (this.homeCursor === 0) this.enterReady('1p');
        else if (this.homeCursor === 1) this.enterReady('2p');
        else if (this.homeCursor === 2) this.enterEndless();
        else this.startTutorial();
      }
      return;
    }

    if (this.screen === 'ready') {
      const cycleRuleset = (dir: number) => {
        const list: Ruleset[] = this.playMode === '1p' ? ['classic', 'chaos', 'endless'] : ['classic', 'chaos'];
        const cur = Math.max(0, list.indexOf(this.ruleset));
        this.setRuleset(list[(cur + dir + list.length) % list.length]);
      };
      const cycleTheme = (dir: number) => {
        const cur = Math.max(0, COURT_THEME_ORDER.indexOf(this.courtTheme));
        this.setCourtTheme(COURT_THEME_ORDER[(cur + dir + COURT_THEME_ORDER.length) % COURT_THEME_ORDER.length]);
      };
      const checkPlayer = (idx: PlayerIndex, inp: PlayerInputSnapshot) => {
        const p = this.players[idx];
        this.ensureValidReadyFocus(idx);
        const rows = this.getReadyRows(idx);
        const rowIdx = rows.indexOf(this.readyFocusRow[idx]);
        const curRow = rows[Math.max(0, rowIdx)];

        if (inp.dpadUp) {
          this.readyFocusRow[idx] = rows[(rowIdx - 1 + rows.length) % rows.length];
          this.audio.unlock();
          this.audio.playUiSelect();
          this.emitHud();
        } else if (inp.dpadDown) {
          this.readyFocusRow[idx] = rows[(rowIdx + 1) % rows.length];
          this.audio.unlock();
          this.audio.playUiSelect();
          this.emitHud();
        } else if (inp.dpadLeft || inp.dpadRight) {
          const dir = inp.dpadRight ? 1 : -1;
          if (curRow === 'ruleset' && idx === 0) {
            cycleRuleset(dir);
          } else if (curRow === 'score' && idx === 0) {
            const opts = this.ruleset === 'classic' ? [5, 7] : [15, 30];
            const ci = Math.max(0, opts.indexOf(this.targetScore));
            this.setTargetScore(opts[(ci + dir + opts.length) % opts.length]);
          } else if (curRow === 'ai' && idx === 0) {
            const ci = Math.max(0, AI_ORDER.indexOf(this.aiDifficulty));
            this.setAiDifficulty(AI_ORDER[(ci + dir + AI_ORDER.length) % AI_ORDER.length]);
          } else if (curRow === 'theme' && idx === 0) {
            cycleTheme(dir);
          } else if (curRow === 'char') {
            const cur = CHARACTER_ORDER.indexOf(p.charId);
            this.selectCharacter(idx, CHARACTER_ORDER[(cur + dir + CHARACTER_ORDER.length) % CHARACTER_ORDER.length]);
          } else if (curRow === 'control') {
            this.setControlMode(idx, p.controlMode === 'stick' ? 'motion' : 'stick');
          } else if (curRow === 'calib') {
            const nextSens = Math.round((p.motionSensitivity + dir * 0.1) * 10) / 10;
            this.setMotionSensitivity(idx, nextSens);
          }
        }

        // 任意焦点行均支持快捷切模式 / 换球场 / 切体感
        if (inp.buttonLBPressed || inp.buttonRBPressed) {
          this.setControlMode(idx, p.controlMode === 'stick' ? 'motion' : 'stick');
        }
        if (idx === 0 && inp.buttonXPressed) {
          cycleRuleset(1);
        }
        if (idx === 0 && inp.buttonYPressed) {
          cycleTheme(1);
        }

        if (inp.buttonStartPressed) {
          this.togglePlayerReady(idx);
        } else if (inp.buttonAPressed) {
          if (curRow === 'calib') {
            if (p.lastInput.nsGyro?.connected) {
              this.recalibrateNsGyro(idx);
              this.showBanner('NS 陀螺仪已归零', '#00d4ff', 1.0);
            } else {
              this.skipMotionCalibration(idx);
            }
          } else {
            this.togglePlayerReady(idx);
          }
        }
        if (inp.buttonBPressed) {
          if (p.ready) {
            this.togglePlayerReady(idx);
          } else if (idx === 0) {
            this.goHome();
          }
        }
      };
      checkPlayer(0, p1);
      if (this.playMode === '2p') checkPlayer(1, p2);
      return;
    }

    if (this.screen === 'playing') {
      if (this.tutorialActive && this.tutorialPhase === 'free_practice' && !this.paused) {
        if (p1.buttonLBPressed || p1.buttonRBPressed) {
          const curIdx = CHARACTER_ORDER.indexOf(this.players[0].charId);
          const dir = p1.buttonRBPressed ? 1 : -1;
          this.switchPracticeCharacter(CHARACTER_ORDER[(curIdx + dir + CHARACTER_ORDER.length) % CHARACTER_ORDER.length]);
        } else if (p1.buttonXPressed) {
          this.skipTutorial(true);
          return;
        } else if (p1.buttonYPressed) {
          this.startTutorial();
          return;
        }
      } else if (!this.tutorialActive && !this.paused) {
        // 体感模式下局内按 LB / RB 实时微调灵敏度
        const activeIdxs: PlayerIndex[] = this.playMode === '2p' ? [0, 1] : [0];
        for (const idx of activeIdxs) {
          const p = this.players[idx];
          const inp = inputs[idx];
          if (p.controlMode === 'motion' && (inp.buttonLBPressed || inp.buttonRBPressed)) {
            const dir = inp.buttonRBPressed ? 0.1 : -0.1;
            const next = Math.round(Math.max(0.5, Math.min(2.0, p.motionSensitivity + dir)) * 10) / 10;
            this.setMotionSensitivity(idx, next);
            this.showBanner(`P${idx + 1} 体感灵敏度 ${next.toFixed(1)}×`, '#38bdf8', 0.8);
          }
        }
      }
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
          this.pauseCursor = (this.pauseCursor + 5) % 6;
          this.audio.playUiSelect();
          this.emitHud();
        } else if (p1.dpadDown || p2.dpadDown) {
          this.pauseCursor = (this.pauseCursor + 1) % 6;
          this.audio.playUiSelect();
          this.emitHud();
        } else if (p1.buttonAPressed || p2.buttonAPressed) {
          if (this.pauseCursor === 0) this.resumeMatch();
          else if (this.pauseCursor === 1) {
            if (this.tutorialActive) this.startTutorial();
            else this.startMatch();
          } else if (this.pauseCursor === 2) {
            this.toggleMute();
          } else if (this.pauseCursor === 3) {
            this.startTutorial();
          } else if (this.pauseCursor === 4) {
            if (this.tutorialActive) this.skipTutorial(true);
            else this.enterReady(this.playMode);
          } else {
            if (this.tutorialActive) this.skipTutorial(false);
            else this.goHome();
          }
        }
      }
      return;
    }

    if (this.screen === 'match_over') {
      if (p1.dpadLeft || p1.dpadUp || p2.dpadLeft || p2.dpadUp) {
        this.matchOverCursor = ((this.matchOverCursor + 2) % 3) as 0 | 1 | 2;
        this.audio.playUiSelect();
        this.emitHud();
      } else if (p1.dpadRight || p1.dpadDown || p2.dpadRight || p2.dpadDown) {
        this.matchOverCursor = ((this.matchOverCursor + 1) % 3) as 0 | 1 | 2;
        this.audio.playUiSelect();
        this.emitHud();
      } else if (p1.buttonXPressed || p1.buttonYPressed || p2.buttonXPressed || p2.buttonYPressed) {
        this.audio.playCalibrateOk();
        this.triggerPosterExport();
      } else if (p1.buttonAPressed || p2.buttonAPressed) {
        if (this.matchOverCursor === 0) {
          this.audio.playCalibrateOk();
          this.triggerPosterExport();
        } else if (this.matchOverCursor === 1) {
          this.startMatch();
        } else {
          this.enterReady(this.playMode);
        }
      } else if (p1.buttonBPressed || p2.buttonBPressed) {
        this.enterReady(this.playMode);
      }
    }
  }

  // ===== 第一视角必杀技特写演出状态机 =====
  private startUltCinematic(ownerIdx: PlayerIndex, fromMotion: boolean): void {
    const owner = this.players[ownerIdx];
    const opp = this.players[ownerIdx === 0 ? 1 : 0];
    const cam = ownerIdx === 0 ? this.cam1 : this.cam2;
    owner.ultArmedTimer = 0;
    owner.motionSwingBuffer = null;

    const stdPos = new THREE.Vector3();
    const stdLook = new THREE.Vector3();
    this.computeStandardCamera(ownerIdx, stdPos, stdLook);

    this.ultCinematic = {
      active: true,
      owner: ownerIdx,
      phase: 'intro',
      timer: 0,
      fromMotion,
      fired: false,
      particleAccum: 0,
      startCamPos: cam.position.clone(),
      startCamLook: stdLook.clone(),
      startCamFov: cam.fov,
      fpvEndPos: stdPos.clone(),
      fpvEndLook: stdLook.clone(),
      fpvEndFov: 64,
    };

    owner.rig.playAnim('UltCharge', ULT_INTRO_S + (fromMotion ? ULT_CHANNEL_MOTION_S : ULT_CHANNEL_STICK_S) + 0.1);
    this.alertDefenderIndex = opp.idx;
    this.parryAlertProgress = 0.25;
    this.audio.playUltStart();
    this.audio.playFpvZoom();

    if (owner.charId === 'penguin') {
      this.rumble.trigger(owner.lastInput.gamepadIndex, 'iceCrackle', 0.9);
    } else if (owner.charId === 'lion') {
      this.rumble.trigger(owner.lastInput.gamepadIndex, 'engineRev', 0.95);
    } else if (owner.charId === 'frog') {
      this.rumble.trigger(owner.lastInput.gamepadIndex, 'engineRev', 0.85);
    } else if (owner.charId === 'whale') {
      this.rumble.trigger(owner.lastInput.gamepadIndex, 'laserPulse', 0.95);
    } else {
      this.rumble.trigger(owner.lastInput.gamepadIndex, 'laserPulse', 0.95);
    }

    this.showBanner(`⚡ ${CHARACTERS[owner.charId].ultName}！`, CHARACTERS[owner.charId].accentHex, 1.3);
    this.emitHud();
  }

  private updateUltCinematic(realDt: number): void {
    const cin = this.ultCinematic;
    if (!cin || !cin.active) return;

    const owner = this.players[cin.owner];
    const opp = this.players[cin.owner === 0 ? 1 : 0];
    cin.timer += realDt;

    // 蓄力阶段允许玩家继续用 RS 2D 地面落点光标精确微调必杀落点
    if ((cin.phase === 'intro' || cin.phase === 'channel') && !(this.playMode === '1p' && cin.owner === 1)) {
      this.updateAimCursor2D(owner, owner.lastInput, realDt);
      this.sceneMgr.setAimMarker(owner.idx, true, owner.aimX, owner.aimZ, owner.x, owner.z);
    }

    // 第一视角特写期间持续吸能爆发粒子
    if (cin.phase === 'intro' || cin.phase === 'channel') {
      cin.particleAccum += realDt;
      if (cin.particleAccum >= 0.055) {
        cin.particleAccum = 0;
        const accent = CHARACTERS[owner.charId].accentColor;
        const fwd = owner.idx === 0 ? -1 : 1;
        this.sceneMgr.spawnBurst(
          new THREE.Vector3(owner.x + (Math.random() - 0.5) * 0.9, 1.15 + Math.random() * 0.5, owner.z + fwd * 0.9),
          accent,
          3,
          3.4,
          0.9,
          0.5,
        );
      }
    }

    if (cin.phase === 'intro') {
      if (cin.timer >= ULT_INTRO_S) {
        cin.phase = 'channel';
        cin.timer = 0;
      }
    } else if (cin.phase === 'channel') {
      const channelDur = cin.fromMotion ? ULT_CHANNEL_MOTION_S : ULT_CHANNEL_STICK_S;
      const isHumanOwner = !(this.playMode === '1p' && cin.owner === 1);
      const earlyRelease = isHumanOwner && !owner.lastInput.dualHeld && cin.timer >= 0.24;
      if (cin.timer >= channelDur || earlyRelease) {
        cin.phase = 'release';
        cin.timer = 0;
        if (!cin.fired) {
          cin.fired = true;
          this.fireUltimateBall(owner, opp);
        }
      }
    } else if (cin.phase === 'release') {
      if (cin.timer >= ULT_RELEASE_S) {
        // 记住第一视角终点姿态，进入平滑切回标准对局视角阶段
        const cam = cin.owner === 0 ? this.cam1 : this.cam2;
        cin.fpvEndPos.copy(cam.position);
        this.computeFpvTarget(owner, 1, this.tmpCamPos, cin.fpvEndLook);
        cin.fpvEndFov = cam.fov;
        owner.rig.setFpvBodyHidden(false);
        cin.phase = 'recover';
        cin.timer = 0;
      }
    } else if (cin.phase === 'recover') {
      if (cin.timer >= ULT_RECOVER_S) {
        owner.rig.setFpvBodyHidden(false);
        this.ultCinematic = null;
      }
    }
  }

  private fireUltimateBall(hitter: FighterState, defender: FighterState): void {
    let ball = this.balls.find((b) => b.active && !b.isDecoy && b.hitCooldown <= 0 && (hitter.idx === 0 ? b.position.z > -1.0 : b.position.z < 1.0));
    if (!ball) ball = this.balls.find((b) => b.active && !b.isDecoy) ?? this.balls[0];
    if (!ball) return;

    const hasEcho = hasChip(hitter.chips, 'ult_echo');
    const hasInfUlt = getActiveSynergies(hitter.chips).includes('infinite_ult');
    hitter.energy = Math.min(100, (hasEcho ? 25 : 0) + (hasInfUlt ? 15 : 0));
    this.matchUltHits[hitter.idx]++;
    if (hasInfUlt) {
      this.triggerCallout('无限对波!', '大招释放返还额外能量 · 火力不停!', '#f9a8d4', 'rgba(157, 23, 77, 0.94)', 0.95);
    }
    const ultDurMul = hasEcho ? 0.82 : 1.0;
    this.recordShotSpeed(16.5, 0.72 * ultDurMul, 1.32);
    const targetX = Math.max(-AIM_MAX_X, Math.min(AIM_MAX_X, hitter.aimX));
    const oppSign = hitter.idx === 0 ? -1 : 1;
    const targetZ = Math.max(
      oppSign === -1 ? -AIM_MAX_Z : AIM_MIN_Z,
      Math.min(oppSign === -1 ? -AIM_MIN_Z : AIM_MAX_Z, hitter.aimZ),
    );
    const start = new THREE.Vector3(hitter.x, 1.35, hitter.z + (hitter.idx === 0 ? -1.15 : 1.15));
    const facingSign: 1 | -1 = hitter.idx === 0 ? 1 : -1;

    if (hitter.charId === 'penguin') {
      this.audio.playIceCast();
      this.rumble.trigger(hitter.lastInput.gamepadIndex, 'iceCrackle', 1.0);
      ball.launchArc({
        start,
        targetX,
        targetZ,
        duration: 0.78 * ultDurMul,
        arcHeight: 1.55,
        lastHitter: hitter.idx,
        special: 'ice_ult',
        tier: Math.max(1, this.getRallyTier()),
      });
      this.sceneMgr.spawnSwingSlash(start, facingSign, 'dual', 0x7dd3fc, 1.5);
      this.sceneMgr.spawnShockwave(start, 0x22d3ee, 3.2);
      this.sceneMgr.spawnBurst(start, 0x7dd3fc, 20, 6.5, 1.3, -4);
      this.showBanner('绝对零度·冰川爆裂！', '#22d3ee', 1.2);
    } else if (hitter.charId === 'lion') {
      this.audio.playMeteorLaunch();
      this.rumble.trigger(hitter.lastInput.gamepadIndex, 'engineRev', 1.0);
      ball.launchArc({
        start,
        targetX,
        targetZ,
        duration: 0.94 * ultDurMul,
        arcHeight: 7.0,
        lastHitter: hitter.idx,
        special: 'meteor_ult',
        tier: 3,
      });
      this.sceneMgr.spawnSwingSlash(start, facingSign, 'dual', 0xf55b00, 1.55);
      this.sceneMgr.spawnShockwave(start, 0xf55b00, 3.4);
      this.sceneMgr.spawnBurst(start, 0xf55b00, 24, 7.2, 1.4, -3);
      this.showBanner('陨石天降·破墙重炮！', '#f55b00', 1.2);
    } else if (hitter.charId === 'frog') {
      this.audio.playFrogUlt();
      this.rumble.trigger(hitter.lastInput.gamepadIndex, 'engineRev', 0.92);
      ball.launchArc({
        start,
        targetX,
        targetZ,
        duration: 0.92 * ultDurMul,
        arcHeight: 2.35,
        lastHitter: hitter.idx,
        special: 'frog_ult',
        tier: 2,
        frogUlt: true,
      });
      this.sceneMgr.spawnSwingSlash(start, facingSign, 'dual', 0x22c55e, 1.5);
      this.sceneMgr.spawnShockwave(start, 0x22c55e, 3.2);
      this.sceneMgr.spawnBurst(start, 0xa3e635, 22, 6.2, 1.35, -2);
      this.showBanner('鼓腮偷袭·变速舌弹！过网暴加速！', '#22c55e', 1.25);
    } else if (hitter.charId === 'whale') {
      this.audio.playWhaleUlt();
      this.rumble.trigger(hitter.lastInput.gamepadIndex, 'laserPulse', 0.95);
      ball.launchArc({
        start,
        targetX,
        targetZ,
        duration: 0.88 * ultDurMul,
        arcHeight: 3.1,
        lastHitter: hitter.idx,
        special: 'whale_ult',
        tier: 3,
        whaleUlt: true,
      });
      this.sceneMgr.spawnSwingSlash(start, facingSign, 'dual', 0x3b82f6, 1.55);
      this.sceneMgr.spawnShockwave(start, 0x3b82f6, 3.4);
      this.sceneMgr.spawnBurst(start, 0x93c5fd, 24, 7.0, 1.35, 0);
      this.showBanner('深海算力·悬停急坠！', '#3b82f6', 1.25);
    } else {
      this.audio.playLaserCast();
      this.rumble.trigger(hitter.lastInput.gamepadIndex, 'laserPulse', 1.0);
      ball.launchLaser(start, targetX, targetZ, hitter.idx);
      if (hasEcho) {
        ball.linearVel.multiplyScalar(1.2);
      }
      this.sceneMgr.spawnSwingSlash(start, facingSign, 'dual', 0x00d4ff, 1.5);
      this.sceneMgr.spawnShockwave(start, 0x00d4ff, 3.3);
      this.sceneMgr.spawnBurst(start, 0x00d4ff, 22, 8.2, 1.3, 0);
      this.showBanner('轨道激光·折线脉冲炮！', '#00d4ff', 1.2);
    }

    hitter.rig.playSwing('smash', this.handFor(hitter, targetX), true);
    defender.rig.playSplitStep();
    this.shakeAmp = Math.max(this.shakeAmp, 0.34);
    this.hitstopTimer = 0.055;
  }

  // ===== 极窄窗口精确时机回击反制必杀 & 未精确接中负面效果 =====
  private evaluateUltParryWindow(defender: FighterState, ball: TennisBall): {
    dist: number;
    eta: number;
    inPerfect: boolean;
    inEarlyLate: boolean;
    progress: number;
  } {
    const dist = Math.hypot(ball.position.x - defender.x, ball.position.z - defender.z);
    let eta = 1.0;
    if (ball.linearMode) {
      const speed = Math.max(1, ball.linearVel.length());
      eta = dist / speed;
    } else if (!ball.postBounce) {
      const remFlight = Math.max(0, ball.duration - ball.flightTime);
      const horizSpeed = Math.max(8, Math.hypot(ball.targetPos.x - ball.startPos.x, ball.targetPos.z - ball.startPos.z) / Math.max(0.2, ball.duration));
      eta = Math.min(remFlight + 0.1, dist / horizSpeed);
    } else {
      const speed = Math.max(6, Math.hypot(ball.vel.x, ball.vel.z));
      eta = dist / speed;
    }

    // 极窄精确反制窗口：携带「弹反大师」翻倍，凑齐「打铁之神」羁绊更宽
    const isParryMaster = hasChip(defender.chips, 'parry_master');
    const hasIronParry = getActiveSynergies(defender.chips).includes('iron_parry');
    const perfectWin = hasIronParry ? 0.38 : isParryMaster ? 0.32 : PARRY_PERFECT_WINDOW_S;
    const perfectR = hasIronParry ? 2.25 : isParryMaster ? 1.95 : PARRY_PERFECT_RADIUS;
    const inPerfect =
      dist <= perfectR ||
      (eta <= perfectWin && dist <= perfectR + 0.45 && ball.position.y <= 3.1);
    const inEarlyLate = dist <= PARRY_EARLY_LATE_RADIUS && ball.position.y <= 3.7;
    const progress = Math.max(0, Math.min(1, 1 - Math.min(0.65, eta) / 0.65));

    return { dist, eta, inPerfect, inEarlyLate, progress };
  }

  private handlePerfectParry(defender: FighterState, attacker: FighterState, ball: TennisBall, side: SwingSide): void {
    const impactPos = ball.position.clone();
    const facingSign: 1 | -1 = defender.idx === 0 ? 1 : -1;
    const accentHex =
      ball.special === 'ice_ult' ? 0x38bdf8 : ball.special === 'meteor_ult' ? 0xf55b00 : 0x00d4ff;

    defender.rig.playSwing('parry', this.handFor(defender, ball.position.x), true);
    attacker.rig.playSplitStep();
    defender.rig.triggerHitFlash(0xffffff, 0.08);
    defender.fovPunch = 1.0;
    defender.parryWhiffTimer = 0;

    const isParryMaster = hasChip(defender.chips, 'parry_master');
    const hasIronParry = getActiveSynergies(defender.chips).includes('iron_parry');
    this.matchParryCount[defender.idx]++;
    if (this.ruleset === 'endless' && defender.idx === 0) {
      this.endlessScore += 200;
    }
    if (hasIronParry) {
      defender.energy = 100;
      this.triggerCallout('打铁之神!', '极限弹反瞬间满能 · 超高速反杀!', '#fef08a', 'rgba(161, 98, 7, 0.96)', 1.2);
    } else {
      this.addEnergy(defender, isParryMaster ? 36 : 18, isParryMaster ? '弹反大师' : '极限反制');
    }
    if (hasChip(defender.chips, 'energy_siphon') && attacker.energy > 0) {
      const stolen = Math.min(10, Math.round(attacker.energy));
      attacker.energy = Math.max(0, attacker.energy - stolen);
      this.addEnergy(defender, stolen, '吸星大法');
      this.sceneMgr.spawnBurst(new THREE.Vector3(attacker.x, 1.1, attacker.z), 0xc026d3, 14, 5.5);
    }
    this.hitstopTimer = 0.14;
    this.shakeAmp = 0.46;
    this.audio.playParrySuccess();
    this.audio.playCrowdCheer(false);
    this.rumble.trigger(defender.lastInput.gamepadIndex, 'parryResonance', 1.0);
    this.rumble.trigger(attacker.lastInput.gamepadIndex, 'heavySmash', 0.85);
    this.sceneMgr.spawnParryFlash(impactPos, accentHex);
    this.sceneMgr.spawnSwingSlash(impactPos, facingSign, side, 0xfacc15, 1.55);
    this.sceneMgr.triggerCrowdCheer(1.6);
    this.sceneMgr.setMeteorWarning(false);
    this.sceneMgr.setParryWindowIndicator(false);
    this.alertDefenderIndex = null;
    this.parryAlertProgress = 0;

    if (!hasIronParry && ball.special === 'ice_ult') {
      this.audio.playIceShatter();
      this.triggerCallout('极限反制!', '精准击碎冰川必杀 · 反杀高速球 · +18 能量', '#fef08a', 'rgba(14, 116, 144, 0.94)', 1.15);
    } else if (!hasIronParry && ball.special === 'meteor_ult') {
      this.triggerCallout('极限反制!', '极窄窗口弹反陨石重炮 · 反杀绝杀球 · +18 能量', '#fef08a', 'rgba(194, 65, 12, 0.94)', 1.15);
    } else if (!hasIronParry && ball.special === 'frog_ult') {
      this.triggerCallout('极限反制!', '识破变速舌弹 · 反杀高速球 · +18 能量', '#fef08a', 'rgba(21, 128, 61, 0.94)', 1.15);
    } else if (!hasIronParry && ball.special === 'whale_ult') {
      this.triggerCallout('极限反制!', '破解深海算力 · 反杀高速球 · +18 能量', '#fef08a', 'rgba(29, 78, 216, 0.94)', 1.15);
    } else if (!hasIronParry) {
      this.audio.playLaserBounce();
      this.triggerCallout('极限反制!', '精确折射轨道激光 · 反杀光速球 · +18 能量', '#fef08a', 'rgba(3, 105, 161, 0.94)', 1.15);
    } else if (ball.special === 'ice_ult') {
      this.audio.playIceShatter();
    } else if (ball.special === 'laser_ult') {
      this.audio.playLaserBounce();
    }
    this.showBanner(`⚡ P${defender.idx + 1} 极限时机反制必杀！`, '#facc15', 1.3);

    // 按防守方 2D 落点光标猛轰一记高速金色反杀球
    const oppSign = defender.idx === 0 ? -1 : 1;
    const targetX = Math.max(-AIM_MAX_X, Math.min(AIM_MAX_X, defender.aimX));
    const targetZ = Math.max(
      oppSign === -1 ? -AIM_MAX_Z : AIM_MIN_Z,
      Math.min(oppSign === -1 ? -AIM_MIN_Z : AIM_MAX_Z, defender.aimZ),
    );
    const counterDur = hasIronParry ? 0.34 : isParryMaster ? 0.38 : 0.46;
    const cDist = Math.hypot(targetX - impactPos.x, targetZ - impactPos.z);
    this.recordShotSpeed(cDist, counterDur, 1.36);
    ball.launchArc({
      start: impactPos,
      targetX,
      targetZ,
      duration: counterDur,
      arcHeight: 1.15,
      lastHitter: defender.idx,
      special: 'golden_smash',
      tier: Math.max(2, this.getRallyTier()),
      fromOverload: true,
    });
    this.rallyCount++;
    this.syncFeverFromRally();
  }

  // 未精确接中必杀（偏早/偏晚接球或直吃必杀）：触发冰冻 / 灼烧 / 感电负面效果 + 震动与视觉反馈
  private applyUltDebuff(
    defender: FighterState,
    attacker: FighterState,
    ball: TennisBall,
    fromImperfectSwing: boolean,
  ): void {
    const pushSign = defender.idx === 0 ? 1 : -1;
    const impactPos = ball.position.clone();
    this.sceneMgr.setMeteorWarning(false);
    this.sceneMgr.setParryWindowIndicator(false);
    this.alertDefenderIndex = null;
    this.parryAlertProgress = 0;

    const ccMul = hasChip(attacker.chips, 'ult_echo') ? 1.4 : 1.0;

    if (ball.special === 'ice_ult') {
      defender.frozenTimer = (fromImperfectSwing ? 1.85 : 1.4) * ccMul;
      defender.frozenShakeAccum = 0;
      defender.statusTag = '已冻结';
      defender.rig.playAnim('Frozen', defender.frozenTimer);
      defender.rig.triggerHitFlash(0xbae6fd, 0.12);
      this.audio.playParryFail();
      this.audio.playIceShatter();
      this.rumble.trigger(defender.lastInput.gamepadIndex, 'iceCrackle', 1.0);
      this.sceneMgr.addIceZone(defender.x, defender.z, 2.1, attacker.idx, 4.5, false);
      this.sceneMgr.spawnShockwave(impactPos, 0x38bdf8, 3.5, true);
      this.sceneMgr.spawnBurst(new THREE.Vector3(defender.x, 1.0, defender.z), 0x7dd3fc, 26, 7.5);
      this.sceneMgr.spawnSmoke(new THREE.Vector3(defender.x, 0.9, defender.z), 6, 0xbae6fd, 1.5);
      this.shakeAmp = Math.max(this.shakeAmp, 0.35);
      this.hitstopTimer = 0.08;

      if (fromImperfectSwing) {
        this.triggerCallout('反制失误 · 遭到冰冻!', '未踩中极窄窗口 · 狂晃左摇杆可提前震碎脱困', '#e0f2fe', 'rgba(8, 145, 178, 0.94)', 1.25);
        this.showBanner(`❄ P${defender.idx + 1} 接球时机偏差，被冰封！`, '#38bdf8', 1.3);
        // 勉强弹出一记高慢弱球给对手收割，冰冻惩罚真实生效
        ball.launchArc({
          start: impactPos,
          targetX: (Math.random() - 0.5) * 3.8,
          targetZ: (attacker.idx === 0 ? 1 : -1) * 5.2,
          duration: 1.38,
          arcHeight: 4.2,
          lastHitter: defender.idx,
          special: 'normal',
          tier: 0,
        });
        this.goldenZone = { active: true, x: ball.targetPos.x, z: ball.targetPos.z, owner: attacker.idx };
        this.rallyCount++;
      } else {
        if (this.balls.filter((x) => x.active).length <= 1) {
          this.scorePoint(attacker.idx, '冰川冻结直击！', '#22d3ee');
        } else {
          ball.active = false;
        }
      }
      return;
    }

    if (ball.special === 'meteor_ult') {
      const startZ = defender.z;
      const pushedZ = Math.max(-(HALF_L + 0.8), Math.min(HALF_L + 0.8, defender.z + pushSign * 2.5));
      defender.z = pushedZ;
      defender.burnTimer = 2.8 * ccMul;
      defender.burnSmokeAccum = 0;
      defender.statusTag = '灼烧减速';
      this.sceneMgr.addSkidMarks(defender.x, startZ, pushedZ);
      this.sceneMgr.addCrater(impactPos.x, impactPos.z, 4.5);
      defender.rig.triggerHitFlash(0xf55b00, 0.14);
      this.audio.playParryFail();
      this.audio.playMeteorImpact();
      this.rumble.trigger(defender.lastInput.gamepadIndex, 'heavySmash', 1.0);
      this.sceneMgr.spawnShockwave(impactPos, 0xf55b00, 4.0, true);
      this.sceneMgr.spawnBurst(new THREE.Vector3(defender.x, 1.0, defender.z), 0xf97316, 28, 8.5);
      this.sceneMgr.spawnSmoke(new THREE.Vector3(defender.x, 0.9, defender.z), 8, 0x1c1917, 1.6);
      this.shakeAmp = Math.max(this.shakeAmp, 0.48);
      this.hitstopTimer = 0.1;

      if (fromImperfectSwing) {
        defender.rig.playAnim('Dive_MissHand', 0.45);
        this.triggerCallout('反制失误 · 烈焰灼烧!', '震退破防 + 2.8 秒灼烧减速', '#fed7aa', 'rgba(194, 65, 12, 0.94)', 1.25);
        this.showBanner(`🔥 P${defender.idx + 1} 未精确反制，陷入灼烧震退！`, '#f55b00', 1.3);
        ball.launchArc({
          start: impactPos,
          targetX: (Math.random() - 0.5) * 4.2,
          targetZ: (attacker.idx === 0 ? 1 : -1) * 5.0,
          duration: 1.32,
          arcHeight: 4.0,
          lastHitter: defender.idx,
          special: 'normal',
          tier: 1,
        });
        this.goldenZone = { active: true, x: ball.targetPos.x, z: ball.targetPos.z, owner: attacker.idx };
        this.rallyCount++;
      } else {
        defender.hitWallTimer = 0.95;
        defender.rig.playAnim('HitWall', 0.95);
        this.audio.playWallSlap();
        this.scorePoint(attacker.idx, '轰飞拍墙！', '#f55b00');
      }
      return;
    }

    // frog_ult（方案 B）：粘液糊脸大幅减速 2.5s
    if (ball.special === 'frog_ult') {
      defender.slimeTimer = 2.5 * ccMul;
      defender.slimeParticleAccum = 0;
      defender.statusTag = '粘液减速';
      defender.rig.triggerHitFlash(0x4ade80, 0.14);
      this.audio.playParryFail();
      this.audio.playFrogDive();
      this.rumble.trigger(defender.lastInput.gamepadIndex, 'iceCrackle', 0.85);
      this.sceneMgr.spawnShockwave(impactPos, 0x22c55e, 3.2, true);
      this.sceneMgr.spawnBurst(new THREE.Vector3(defender.x, 1.0, defender.z), 0xa3e635, 24, 6.5);
      this.shakeAmp = Math.max(this.shakeAmp, 0.3);
      this.hitstopTimer = 0.075;
      if (fromImperfectSwing) {
        this.triggerCallout('粘液糊脸!', '未识破变速舌弹 · 移速骤降 2.5 秒', '#dcfce7', 'rgba(21, 128, 61, 0.94)', 1.25);
        this.showBanner(`🐸 P${defender.idx + 1} 被奶蛙粘液减速！`, '#22c55e', 1.2);
        ball.launchArc({
          start: impactPos,
          targetX: (Math.random() - 0.5) * 3.8,
          targetZ: (attacker.idx === 0 ? 1 : -1) * 5.2,
          duration: 1.36,
          arcHeight: 4.1,
          lastHitter: defender.idx,
          special: 'normal',
          tier: 0,
        });
        this.goldenZone = { active: true, x: ball.targetPos.x, z: ball.targetPos.z, owner: attacker.idx };
        this.rallyCount++;
      } else if (this.balls.filter((x) => x.active).length <= 1) {
        this.scorePoint(attacker.idx, '变速舌弹直击！', '#22c55e');
      } else {
        ball.active = false;
      }
      return;
    }

    // laser_ult / whale_ult：高压感电麻痹
    const isWhaleUlt = ball.special === 'whale_ult';
    defender.shockTimer = (isWhaleUlt ? 1.65 : fromImperfectSwing ? 1.15 : 0.95) * ccMul;
    defender.statusTag = isWhaleUlt ? '算力麻痹' : '高压感电';
    defender.rig.playAnim('Shock', defender.shockTimer);
    defender.rig.triggerHitFlash(isWhaleUlt ? 0x60a5fa : 0x67e8f9, 0.12);
    this.audio.playParryFail();
    this.audio.playShock();
    this.rumble.trigger(defender.lastInput.gamepadIndex, 'laserPulse', 1.0);
    this.sceneMgr.spawnShockwave(impactPos, isWhaleUlt ? 0x3b82f6 : 0x00d4ff, 3.4);
    this.sceneMgr.spawnBurst(new THREE.Vector3(defender.x, 1.05, defender.z), isWhaleUlt ? 0x60a5fa : 0x00d4ff, 24, 8.0);
    if (!isWhaleUlt) {
      this.sceneMgr.addLaserTrail(ball.laserOrigin, impactPos, 1.0);
    }
    this.shakeAmp = Math.max(this.shakeAmp, 0.36);
    this.hitstopTimer = 0.08;

    if (fromImperfectSwing) {
      this.triggerCallout(
        isWhaleUlt ? '算力锁定 · 麻痹!' : '反制失误 · 高压感电!',
        isWhaleUlt ? '未破解悬停急坠 · 麻痹脱拍' : '未踩中极窄窗口 · 1.15 秒麻痹脱拍',
        isWhaleUlt ? '#dbeafe' : '#cffafe',
        isWhaleUlt ? 'rgba(29, 78, 216, 0.94)' : 'rgba(3, 105, 161, 0.94)',
        1.25,
      );
      this.showBanner(
        isWhaleUlt ? `🐋 P${defender.idx + 1} 被深海算力锁定麻痹！` : `⚡ P${defender.idx + 1} 反制偏差，触发高压感电！`,
        isWhaleUlt ? '#3b82f6' : '#00d4ff',
        1.3,
      );
      ball.launchArc({
        start: impactPos,
        targetX: (Math.random() - 0.5) * 4.0,
        targetZ: (attacker.idx === 0 ? 1 : -1) * 5.2,
        duration: 1.35,
        arcHeight: 4.1,
        lastHitter: defender.idx,
        special: 'normal',
        tier: 1,
      });
      this.goldenZone = { active: true, x: ball.targetPos.x, z: ball.targetPos.z, owner: attacker.idx };
      this.rallyCount++;
    } else {
      this.scorePoint(attacker.idx, '轨道激光触电直击！', '#00d4ff');
    }
  }

  private updateParryIndicators(): void {
    this.players[0].parryWindowActive = false;
    this.players[0].parryProgress = 0;
    this.players[1].parryWindowActive = false;
    this.players[1].parryProgress = 0;

    let activeBall: TennisBall | null = null;
    let activeDefender: FighterState | null = null;
    for (const b of this.balls) {
      if (!b.active || !this.isUltBall(b)) continue;
      const def = this.players[b.lastHitter === 0 ? 1 : 0];
      if (this.playMode === '1p' && def.idx === 1) continue; // 单人模式只给 P1 渲染地面反制环
      activeBall = b;
      activeDefender = def;
      break;
    }

    if (activeBall && activeDefender && !this.ultCinematic?.active) {
      const info = this.evaluateUltParryWindow(activeDefender, activeBall);
      activeDefender.parryWindowActive = info.inPerfect;
      activeDefender.parryProgress = info.progress;
      this.alertDefenderIndex = activeDefender.idx;
      this.parryAlertProgress = info.progress;
      this.sceneMgr.setParryWindowIndicator(
        true,
        activeDefender.x,
        activeDefender.z,
        info.progress,
        info.inPerfect && activeDefender.parryWhiffTimer <= 0,
      );
    } else if (!this.ultCinematic?.active) {
      this.alertDefenderIndex = null;
      this.parryAlertProgress = 0;
      this.sceneMgr.setParryWindowIndicator(false);
    }
  }

  private projectToStagePercent(worldPos: THREE.Vector3): { x: number; y: number } {
    this.cam1.updateMatrixWorld();
    this.tmpVec.copy(worldPos).project(this.cam1);
    const x = Math.max(12, Math.min(88, (this.tmpVec.x * 0.5 + 0.5) * 100));
    const y = Math.max(14, Math.min(86, (-this.tmpVec.y * 0.5 + 0.5) * 100));
    return { x, y };
  }

  private getTutorialHudState(): TutorialHUDState | null {
    if (!this.tutorialActive) return null;
    const p1 = this.players[0];
    const ball = this.balls[0];
    let step: TutorialStepId = 'move';
    let stepIndex = 1;
    let title = '';
    let padHint = '';
    let kbHint = '';
    let detail = '';
    let spotWorld = new THREE.Vector3(p1.x, 0.9, p1.z);
    let spotRadius = 115;
    let highlightHud = false;
    let showDepthMeter = false;
    let targetMinDepth = 0;
    let targetMaxDepth = 1;
    let cardAlign: 'left' | 'right' | 'center' = 'right';

    if (this.tutorialPhase === 'move') {
      step = 'move';
      stepIndex = 1;
      title = '第一步：移动接球走位';
      padHint = '轻推 LS 左摇杆';
      kbHint = '按 W / A / S / D';
      detail = '对手发球来了！推向亮圈落点迎球站位，踩上冰面时摩擦力降到 10% 会惯性打滑。';
      spotWorld.set(this.tutorialTargetPt.x, 0.4, this.tutorialTargetPt.z);
      spotRadius = 110;
      highlightHud = true;
      cardAlign = 'left';
    } else if (this.tutorialPhase === 'aim') {
      step = 'aim';
      stepIndex = 2;
      title = '第二步：RS 2D 地面落点光标';
      padHint = '向任意方向推动 RS 右摇杆';
      kbHint = '按 I / J / K / L 或移动鼠标';
      detail = '对面半场的 2D 光标就是出球落点（松手停留不弹回）！前后拉网前短球/底线深球，左右拉边角，移一下马上按光标落点打出去。';
      spotWorld.set(p1.aimX, 0.1, p1.aimZ);
      spotRadius = 165;
      highlightHud = true;
      cardAlign = 'right';
    } else if (this.tutorialPhase === 'slice_hit') {
      step = 'slice_hit';
      stepIndex = 3;
      title = '第三步：LT 左扳机 · 青蓝切削生冰';
      padHint = '按下 LT 左扳机';
      kbHint = '按 Q 键';
      detail = 'LT 专打青蓝高弧切削球，精准落向 2D 光标位置！极寒企鹅直接生成反光冰面，并立刻 +12 能量。';
      spotWorld.copy(ball ? ball.position : new THREE.Vector3(p1.x, 1.2, p1.z - 0.8));
      spotRadius = 96;
      highlightHud = true;
      cardAlign = 'right';
    } else if (this.tutorialPhase === 'power_smash') {
      step = 'power_smash';
      stepIndex = 4;
      title = '第四步：RT 右扳机 · 橙红暴扣';
      padHint = '踩底 RT 右扳机 ≥ 80%';
      kbHint = '按住 E 键约 0.28 秒';
      detail = 'RT 专打低平强攻球，踩过 80% 暴扣线按 2D 光标位置猛抽并 +14 能量（轻按 +8 能量）。';
      spotWorld.copy(ball ? ball.position : new THREE.Vector3(p1.x, 1.2, p1.z - 0.8));
      spotRadius = 96;
      highlightHud = true;
      showDepthMeter = true;
      targetMinDepth = 0.8;
      targetMaxDepth = 1.0;
      cardAlign = 'right';
    } else if (this.tutorialPhase === 'parry') {
      step = 'parry';
      stepIndex = 5;
      title = '第五步：极窄窗口 · 精确时机反制必杀';
      padHint = '金圈亮起瞬间单按 LT 或 RT';
      kbHint = '金圈亮起瞬间按 Q 或 E';
      detail = '双扳机格挡已取消！面对必杀来球，在脚下红圈收缩贴合金圈的极窄瞬间精准出拍，可轰出金色反杀球并 +18 能量；未精确接中将触发冰冻/灼烧/感电！';
      spotWorld.set(p1.x, 0.8, p1.z);
      spotRadius = 136;
      highlightHud = true;
      cardAlign = 'right';
    } else if (this.tutorialPhase === 'ultimate') {
      step = 'ultimate';
      stepIndex = 6;
      title = '第六步：满能 100% · 第一视角超频必杀';
      padHint = '同按 LT + RT 释放必杀';
      kbHint = '按 空格键（Space）';
      detail = '攒满 100% 能量后同按双扳机，切入第一视角特写演出并用 2D 光标锁定落点轰出冰川必杀，随后丝滑切回对局视角并进入自由练习场！';
      spotWorld.set(p1.x, 0.9, p1.z);
      spotRadius = 138;
      highlightHud = true;
      cardAlign = 'right';
    } else if (this.tutorialPhase === 'free_practice') {
      step = 'free_practice';
      stepIndex = 7;
      title = '自由练习场（不记分）';
      padHint = 'LB / RB 随时换角色';
      kbHint = 'RS/IJKL 2D落点 · Q=LT · E=RT · 空格=满能必杀';
      detail = '陪练无限喂球，随时练 2D 落点、精确反制与第一视角必杀！';
      cardAlign = 'center';
    }

    const pt = this.projectToStagePercent(spotWorld);
    return {
      active: true,
      freePractice: this.tutorialPhase === 'free_practice',
      maskOpen: this.tutorialMaskOpen,
      step,
      stepIndex,
      totalSteps: 6,
      title,
      padHint,
      kbHint,
      detail,
      spotX: pt.x,
      spotY: pt.y,
      spotRadius,
      highlightHud,
      showDepthMeter,
      targetMinDepth,
      targetMaxDepth,
      liveDepth: this.tutorialLiveDepth,
      cardAlign,
    };
  }

  private updateTutorialGameplay(dt: number, realDt: number, inp: PlayerInputSnapshot): void {
    const p1 = this.players[0];
    const p2 = this.players[1];
    let ball = this.balls[0];
    if (!ball) {
      ball = this.spawnBall();
    }

    this.tutorialUnlockCooldown = Math.max(0, this.tutorialUnlockCooldown - realDt);
    this.tutorialLiveDepth = Math.max(inp.lt, inp.rt);
    p1.fovPunch = Math.max(0, p1.fovPunch - realDt * 4.5);
    p2.fovPunch = Math.max(0, p2.fovPunch - realDt * 4.5);

    // 实时驱动 2D 地面落点光标（即使在蒙版定格的第 2 步也允许玩家拖动光标看效果）
    if (!this.tutorialMaskOpen || this.tutorialPhase === 'aim') {
      this.updateAimCursor2D(p1, inp, realDt);
    }
    const showAim = this.tutorialPhase === 'aim' || this.tutorialPhase === 'aim_watch' || !this.tutorialMaskOpen;
    this.sceneMgr.setAimMarker(0, showAim, p1.aimX, p1.aimZ, p1.x, p1.z);
    p1.rig.setAimArrow(showAim && !this.ultCinematic?.active, p1.aimX, p1.aimZ, p1.x, p1.z);

    if (this.tutorialPhase === 'move' || this.tutorialPhase === 'move_run') {
      this.sceneMgr.setGoldenSmashZone(true, this.tutorialTargetPt.x, this.tutorialTargetPt.z);
    } else {
      this.sceneMgr.setGoldenSmashZone(false);
    }

    if (this.tutorialPhase === 'parry') {
      this.sceneMgr.setParryWindowIndicator(true, p1.x, p1.z, 0.96, true);
    } else if (this.tutorialPhase !== 'parry_watch') {
      this.sceneMgr.setParryWindowIndicator(false);
    }

    const baseSpeed = CHARACTERS[p1.charId].moveSpeed;

    if (this.tutorialMaskOpen) {
      p1.rig.root.position.set(p1.x, 0, p1.z);
      p1.rig.root.rotation.y = Math.PI;
      p1.rig.updateVisuals(realDt, 0, inp.chargingSide, this.tutorialLiveDepth, p1.energy >= 100, 0, false, false, false, false, false);
      p2.rig.root.position.set(p2.x, 0, p2.z);
      p2.rig.root.rotation.y = 0;
      p2.rig.updateVisuals(realDt, 0, null, 0, false, 0, false, p2.frozenTimer > 0, false, false, false);

      if (this.tutorialUnlockCooldown > 0) return;

      if (this.tutorialPhase === 'move') {
        if (Math.hypot(inp.ls.x, inp.ls.y) > 0.35) {
          this.tutorialMaskOpen = false;
          this.tutorialPhase = 'move_run';
          this.tutorialPhaseTimer = 0;
          this.tutorialUnlockCooldown = 0.25;
          this.audio.playUiSelect();
          this.emitHud();
        }
      } else if (this.tutorialPhase === 'aim') {
        const moved2D = Math.hypot(p1.aimX - this.tutorialAimRef.x, p1.aimZ - this.tutorialAimRef.z);
        if (moved2D >= 1.15 || Math.hypot(inp.rs.x, inp.rs.y) >= 0.42) {
          this.tutorialMaskOpen = false;
          const targetX = Math.max(-AIM_MAX_X, Math.min(AIM_MAX_X, Math.abs(p1.aimX) > 0.4 ? p1.aimX : 3.6));
          const targetZ = Math.max(-AIM_MAX_Z, Math.min(-AIM_MIN_Z, p1.aimZ));
          p1.aimX = targetX;
          p1.aimZ = targetZ;
          ball.launchArc({
            start: new THREE.Vector3(p1.x, 1.35, p1.z - 0.5),
            targetX,
            targetZ,
            duration: 0.85,
            arcHeight: 1.9,
            lastHitter: 0,
            special: 'normal',
            tier: 0,
          });
          p1.rig.playSwing(this.kindFor('right', 0.55, ball), this.handFor(p1, ball.position.x), true);
          p2.rig.playSplitStep();
          this.sceneMgr.spawnSwingSlash(new THREE.Vector3(p1.x, 1.35, p1.z - 0.5), 1, 'right', 0x00d4ff, 1.0);
          this.audio.playHit(0.55, 0, false);
          this.addEnergy(p1, 8, '2D 瞄准回球');
          this.tutorialPhase = 'aim_watch';
          this.tutorialPhaseTimer = 0;
          this.tutorialHitDone = false;
          this.tutorialUnlockCooldown = 0.25;
          this.emitHud();
        }
      } else if (this.tutorialPhase === 'slice_hit') {
        if (inp.swingTrigger?.side === 'left' || inp.freshSwingEdge === 'left' || inp.lt >= 0.25) {
          this.tutorialMaskOpen = false;
          this.executeTutorialShot(ball, 'slice', Math.max(0.45, inp.lt));
          this.tutorialPhase = 'slice_watch';
          this.tutorialPhaseTimer = 0;
          this.tutorialHitDone = false;
          this.tutorialUnlockCooldown = 0.25;
          this.emitHud();
        }
      } else if (this.tutorialPhase === 'power_smash') {
        if (inp.rt >= 0.8) {
          this.tutorialMaskOpen = false;
          this.executeTutorialShot(ball, 'smash', Math.max(0.84, inp.rt));
          this.tutorialPhase = 'smash_watch';
          this.tutorialPhaseTimer = 0;
          this.tutorialHitDone = false;
          this.tutorialUnlockCooldown = 0.25;
          this.emitHud();
        }
      } else if (this.tutorialPhase === 'parry') {
        const pressedSingle = inp.freshSwingEdge || (inp.lt >= 0.22 && inp.rt < 0.2 ? 'left' : inp.rt >= 0.22 && inp.lt < 0.2 ? 'right' : null);
        if (pressedSingle) {
          this.tutorialMaskOpen = false;
          this.handlePerfectParry(p1, p2, ball, pressedSingle);
          this.tutorialPhase = 'parry_watch';
          this.tutorialPhaseTimer = 0;
          this.tutorialHitDone = false;
          this.tutorialUnlockCooldown = 0.25;
          this.emitHud();
        }
      } else if (this.tutorialPhase === 'ultimate') {
        if (inp.dualUltTriggered || inp.dualHeld || inp.cancelToDual || (inp.lt >= 0.3 && inp.rt >= 0.3)) {
          this.tutorialMaskOpen = false;
          this.startUltCinematic(0, false);
          this.tutorialPhase = 'ult_watch';
          this.tutorialPhaseTimer = 0;
          this.tutorialCrowdCheered = false;
          this.tutorialUnlockCooldown = 0.25;
          this.emitHud();
        }
      }
      return;
    }

    this.tutorialPhaseTimer += dt;
    const onIce = this.sceneMgr.isPointOnIce(p1.x, p1.z);
    const accel = onIce ? 1.8 : 16.0;
    p1.vx += (inp.ls.x * baseSpeed - p1.vx) * Math.min(1, dt * accel);
    p1.vz += (inp.ls.y * baseSpeed - p1.vz) * Math.min(1, dt * accel);
    p1.x = Math.max(-(HALF_W + 0.9), Math.min(HALF_W + 0.9, p1.x + p1.vx * dt));
    p1.z = Math.max(1.25, Math.min(HALF_L + 1.0, p1.z + p1.vz * dt));

    const targetP2X = ball.active ? Math.max(-HALF_W + 0.6, Math.min(HALF_W - 0.6, ball.position.x)) : 0;
    p2.x += (targetP2X - p2.x) * Math.min(1, dt * 4.5);

    const effDt = this.tutorialPhase === 'move_run' ? dt * 0.65 : dt;
    const ev = ball.step(effDt);

    if (ev.bounced) {
      this.audio.playBounce(ball.tier >= 2);
      if (ball.special === 'ice_slice') {
        this.sceneMgr.addIceZone(ball.position.x, ball.position.z, 2.35, 0, 4.8, false);
        this.sceneMgr.spawnBurst(ball.position, 0x7dd3fc, 16, 5);
      } else if (ball.special === 'ice_ult') {
        this.sceneMgr.addIceZone(ball.position.x, ball.position.z, 3.8, 0, 6.0, true);
        this.audio.playIceShatter();
        this.sceneMgr.spawnShockwave(ball.position, 0x38bdf8, 4.2, true);
        this.sceneMgr.spawnBurst(ball.position, 0x7dd3fc, 28, 8);
        if (!this.tutorialCrowdCheered) {
          this.tutorialCrowdCheered = true;
          this.sceneMgr.triggerCrowdCheer(2.5);
        }
      }
    }

    if (this.tutorialPhase === 'serve_in') {
      if (this.tutorialPhaseTimer >= 0.55 || ball.position.z >= -0.2) {
        this.tutorialMaskOpen = true;
        this.tutorialPhase = 'move';
        this.tutorialUnlockCooldown = 0.2;
        this.emitHud();
      }
    } else if (this.tutorialPhase === 'move_run') {
      const dist = Math.hypot(p1.x - this.tutorialTargetPt.x, p1.z - this.tutorialTargetPt.z);
      if (dist <= 1.9 || ball.position.z >= 4.8 || ball.bounceCount >= 1) {
        p1.x = this.tutorialTargetPt.x - 0.15;
        p1.z = 7.4;
        p1.vx = 0;
        p1.vz = 0;
        ball.setIdlePosition(p1.x + 0.18, 1.35, p1.z - 0.85);
        ball.lastHitter = 1;
        this.tutorialAimRef = { x: p1.aimX, z: p1.aimZ };
        this.tutorialMaskOpen = true;
        this.tutorialPhase = 'aim';
        this.tutorialUnlockCooldown = 0.25;
        this.emitHud();
      }
    } else if (this.tutorialPhase === 'aim_watch') {
      if (!this.tutorialHitDone && ball.lastHitter === 0 && (ball.bounceCount >= 1 || ball.position.z <= -AIM_MIN_Z - 1.5 && ball.getProgress() >= 0.95)) {
        this.tutorialHitDone = true;
        ball.launchArc({
          start: new THREE.Vector3(p2.x, 1.35, p2.z + 0.6),
          targetX: p1.x,
          targetZ: 7.2,
          duration: 1.15,
          arcHeight: 2.2,
          lastHitter: 1,
          special: 'normal',
          tier: 0,
        });
        p2.rig.playSwing('drive', this.handFor(p2, p2.x), true);
        p1.rig.playSplitStep();
        this.audio.playHit(0.45, 0, false);
      } else if (this.tutorialHitDone && ball.lastHitter === 1 && ball.position.z >= 5.2) {
        ball.setIdlePosition(p1.x + 0.18, 1.35, p1.z - 0.85);
        ball.lastHitter = 1;
        this.tutorialMaskOpen = true;
        this.tutorialPhase = 'slice_hit';
        this.tutorialUnlockCooldown = 0.25;
        this.emitHud();
      }
    } else if (this.tutorialPhase === 'slice_watch') {
      if (!this.tutorialHitDone && ball.lastHitter === 0 && (ball.bounceCount >= 1 || ball.getProgress() >= 0.96)) {
        this.tutorialHitDone = true;
        this.sceneMgr.addIceZone(ball.position.x, Math.min(-2.2, ball.position.z), 2.35, 0, 5.0, false);
        this.sceneMgr.triggerCrowdCheer(1.0);
        ball.launchArc({
          start: new THREE.Vector3(p2.x, 1.35, p2.z + 0.6),
          targetX: p1.x,
          targetZ: 7.2,
          duration: 1.25,
          arcHeight: 2.35,
          lastHitter: 1,
          special: 'normal',
          tier: 0,
        });
        p2.rig.playSwing('drive', this.handFor(p2, p2.x), true);
        p1.rig.playSplitStep();
        this.audio.playHit(0.45, 0, false);
      } else if (this.tutorialHitDone && ball.lastHitter === 1 && ball.position.z >= 5.2) {
        ball.setIdlePosition(p1.x + 0.18, 1.4, p1.z - 0.85);
        ball.lastHitter = 1;
        this.tutorialMaskOpen = true;
        this.tutorialPhase = 'power_smash';
        this.tutorialUnlockCooldown = 0.25;
        this.emitHud();
      }
    } else if (this.tutorialPhase === 'smash_watch') {
      if (!this.tutorialHitDone && ball.lastHitter === 0 && (ball.bounceCount >= 1 || ball.getProgress() >= 0.96)) {
        this.tutorialHitDone = true;
        this.sceneMgr.triggerCrowdCheer(1.0);
        // 陪练轰出一记必杀冰球，演示极窄窗口精确时机反制
        this.alertDefenderIndex = 0;
        this.parryAlertProgress = 0.3;
        ball.launchArc({
          start: new THREE.Vector3(p2.x, 1.35, p2.z + 0.6),
          targetX: p1.x,
          targetZ: p1.z - 0.3,
          duration: 1.1,
          arcHeight: 1.65,
          lastHitter: 1,
          special: 'ice_ult',
          tier: 2,
        });
        p2.rig.playSwing('smash', this.handFor(p2, p2.x), true);
        p1.rig.playSplitStep();
        this.audio.playIceCast();
      } else if (this.tutorialHitDone && ball.lastHitter === 1 && ball.position.z >= p1.z - 1.55) {
        ball.setIdlePosition(p1.x + 0.32, 1.18, p1.z - 0.88);
        ball.lastHitter = 1;
        ball.special = 'ice_ult';
        ball.syncAppearance();
        this.alertDefenderIndex = 0;
        this.parryAlertProgress = 0.96;
        this.tutorialMaskOpen = true;
        this.tutorialPhase = 'parry';
        this.tutorialUnlockCooldown = 0.25;
        this.emitHud();
      }
    } else if (this.tutorialPhase === 'parry_watch') {
      if (!this.tutorialHitDone && ball.lastHitter === 0 && (ball.bounceCount >= 1 || ball.getProgress() >= 0.96)) {
        this.tutorialHitDone = true;
        this.addEnergy(p1, Math.max(20, 100 - p1.energy), '教学满能');
        ball.launchArc({
          start: new THREE.Vector3(p2.x, 1.35, p2.z + 0.6),
          targetX: p1.x,
          targetZ: 7.25,
          duration: 1.2,
          arcHeight: 2.3,
          lastHitter: 1,
          special: 'normal',
          tier: 1,
        });
        p2.rig.playSwing('drive', this.handFor(p2, p2.x), true);
        p1.rig.playSplitStep();
        this.audio.playHit(0.55, 1, false);
      } else if (this.tutorialHitDone && ball.lastHitter === 1 && ball.position.z >= 5.0) {
        ball.setIdlePosition(p1.x + 0.1, 1.35, p1.z - 0.85);
        ball.lastHitter = 1;
        p1.energy = 100;
        this.tutorialMaskOpen = true;
        this.tutorialPhase = 'ultimate';
        this.tutorialUnlockCooldown = 0.25;
        this.emitHud();
      }
    } else if (this.tutorialPhase === 'ult_watch') {
      if (this.ultCinematic?.fired && ball.lastHitter === 0 && Math.hypot(ball.position.x - p2.x, ball.position.z - p2.z) < 1.55) {
        p2.frozenTimer = 1.6;
        p2.rig.playAnim('Frozen', 1.6);
        p2.rig.triggerHitFlash(0xffffff, 0.08);
        this.audio.playIceShatter();
        this.sceneMgr.spawnShockwave(ball.position, 0x38bdf8, 3.8, true);
        this.sceneMgr.spawnBurst(ball.position, 0x7dd3fc, 26, 7);
        if (!this.tutorialCrowdCheered) {
          this.tutorialCrowdCheered = true;
          this.sceneMgr.triggerCrowdCheer(2.5);
        }
      }
      if (this.tutorialPhaseTimer >= 1.5 && !this.ultCinematic?.active) {
        try {
          window.localStorage.setItem(TUTORIAL_DONE_KEY, '1');
        } catch {
          // ignore
        }
        this.sceneMgr.triggerCrowdCheer(1.8);
        this.audio.playMatchWin();
        p2.frozenTimer = 0;
        p1.score = 0;
        p2.score = 0;
        p1.energy = 60;
        this.tutorialMaskOpen = false;
        this.tutorialPhase = 'free_practice';
        this.clearBalls();
        const feedBall = this.spawnBall();
        feedBall.launchArc({
          start: new THREE.Vector3(p2.x, 1.35, p2.z + 0.6),
          targetX: p1.x,
          targetZ: 6.8,
          duration: 1.25,
          arcHeight: 2.2,
          lastHitter: 1,
          special: 'normal',
          tier: 0,
        });
        this.showBanner('🎉 教学完成！自由练习场已开启，LB/RB 随时换角色', '#facc15', 2.8);
        this.sceneMgr.updateScoreboard(0, 0, 0, '自由练习场');
        this.emitHud();
      }
    }

    if (
      ball.bounceCount >= 2 &&
      this.tutorialPhase !== 'ult_watch' &&
      this.tutorialPhase !== 'free_practice' &&
      !this.tutorialBallWaitRefire
    ) {
      this.tutorialBallWaitRefire = true;
      ball.launchArc({
        start: new THREE.Vector3(p2.x, 1.35, p2.z + 0.6),
        targetX: p1.x,
        targetZ: 7.2,
        duration: 1.25,
        arcHeight: 2.3,
        lastHitter: 1,
        special: 'normal',
        tier: 0,
      });
      this.tutorialBallWaitRefire = false;
    }

    const moveLen = Math.hypot(p1.vx, p1.vz) / baseSpeed;
    const isChannelingUlt =
      !!this.ultCinematic?.active &&
      this.ultCinematic.owner === 0 &&
      (this.ultCinematic.phase === 'intro' || this.ultCinematic.phase === 'channel');
    const isFpv = !!this.ultCinematic?.active && this.ultCinematic.owner === 0 && this.ultCinematic.phase !== 'recover';
    p1.rig.root.position.set(p1.x, 0, p1.z);
    p1.rig.root.rotation.y = Math.PI;
    p1.rig.setLocomotion(-(p1.vx / Math.max(0.1, baseSpeed)), -(p1.vz / Math.max(0.1, baseSpeed)));
    if (ball.active && ball.lastHitter === 1) {
      const distT = Math.hypot(ball.position.x - p1.x, ball.position.z - p1.z);
      const etaT = ball.postBounce ? 0.05 : Math.max(0.06, ball.duration - ball.flightTime);
      if (etaT < 0.55 && distT < this.getSweetRadius(p1) + 2.0) {
        p1.rig.setAnticipation(
          this.handFor(p1, ball.position.x),
          inp.chargingSide === 'left' ? 'slice' : inp.chargingSide === 'right' ? this.kindFor('right', this.tutorialLiveDepth, ball) : 'drive',
        );
      } else {
        p1.rig.setAnticipation(null, 'drive');
      }
    } else {
      p1.rig.setAnticipation(null, 'drive');
    }
    p1.rig.updateVisuals(
      dt,
      moveLen,
      inp.chargingSide,
      this.tutorialLiveDepth,
      p1.energy >= 100,
      0,
      false,
      false,
      false,
      false,
      isChannelingUlt,
      false,
      isFpv,
    );

    p2.rig.root.position.set(p2.x, 0, p2.z);
    p2.rig.root.rotation.y = 0;
    p2.rig.updateVisuals(dt, 0, null, 0, false, 0, false, p2.frozenTimer > 0, false, false, false);
  }

  private executeTutorialShot(ball: TennisBall, mode: 'slice' | 'smash', depth: number): void {
    const p1 = this.players[0];
    const pct = Math.round(depth * 100);
    const startPos = new THREE.Vector3(p1.x, 1.35, p1.z - 0.5);
    const targetX = Math.max(-AIM_MAX_X, Math.min(AIM_MAX_X, p1.aimX));
    const targetZ = Math.max(-AIM_MAX_Z, Math.min(-AIM_MIN_Z, p1.aimZ));
    this.addEnergy(p1, mode === 'slice' ? 12 : 14, mode === 'slice' ? 'LT 切削' : 'RT 暴扣');
    this.rallyCount++;
    p1.fovPunch = mode === 'smash' ? 1.0 : 0.4;

    ball.launchArc({
      start: startPos,
      targetX,
      targetZ,
      duration: mode === 'slice' ? 0.96 : 0.56,
      arcHeight: mode === 'slice' ? 2.55 : 1.18,
      curveX: mode === 'slice' ? (targetX >= 0 ? -1.4 : 1.4) : 0,
      lastHitter: 0,
      special: mode === 'slice' ? 'ice_slice' : 'flame_power',
      tier: mode === 'slice' ? 1 : 2,
    });
    p1.rig.playSwing(mode === 'slice' ? 'slice' : this.kindFor('right', depth, ball), this.handFor(p1, ball.position.x), true);
    this.players[1].rig.playSplitStep();

    if (mode === 'slice') {
      this.sceneMgr.spawnSwingSlash(startPos, 1, 'left', 0x22d3ee, 1.15);
      this.sceneMgr.spawnBurst(startPos, 0x38bdf8, 16, 5, 1.0);
      this.triggerCallout('LT 冰霜切削', '青蓝高弧按光标落点生冰 · +12 能量', '#e0f2fe', 'rgba(8, 145, 178, 0.92)', 1.05);
      this.audio.playHit(depth, 1, true);
      this.rumble.trigger(p1.lastInput.gamepadIndex, 'lightTap', 0.6);
    } else {
      this.sceneMgr.spawnSwingSlash(startPos, 1, 'right', 0xf55b00, 1.38);
      this.sceneMgr.spawnShockwave(startPos, 0xf55b00, 2.9);
      this.sceneMgr.spawnBurst(startPos, 0xf55b00, 22, 7, 1.15);
      this.shakeAmp = Math.max(this.shakeAmp, 0.25);
      this.triggerCallout(`${pct}% RT 暴扣`, '低平强攻按光标落点直轰 · +14 能量', '#fff7ed', 'rgba(234, 88, 12, 0.94)', 1.05);
      this.audio.playHit(depth, 2, false);
      this.rumble.trigger(p1.lastInput.gamepadIndex, 'heavySmash', 0.95);
    }
  }

  private updateGameplay(dt: number, realDt: number, inputs: [PlayerInputSnapshot, PlayerInputSnapshot]): void {
    if (this.roundEndTimer > 0) {
      this.roundEndTimer -= realDt;
      this.sceneMgr.setParryWindowIndicator(false);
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
          0,
          false,
          p.frozenTimer > 0,
          p.hitWallTimer > 0,
          p.shockTimer > 0,
          false,
          p.burnTimer > 0,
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
      p.parryWhiffTimer = Math.max(0, p.parryWhiffTimer - dt);

      // 灼烧负面效果持续计时与火焰黑烟粒子
      if (p.burnTimer > 0) {
        p.burnTimer = Math.max(0, p.burnTimer - dt);
        p.burnSmokeAccum += dt;
        if (p.burnSmokeAccum >= 0.085) {
          p.burnSmokeAccum = 0;
          this.sceneMgr.spawnSmoke(new THREE.Vector3(p.x, 0.95, p.z), 1, 0xf97316, 1.05);
          this.sceneMgr.spawnBurst(new THREE.Vector3(p.x, 0.9, p.z), 0xfacc15, 1, 2.2, 0.55, 1.5);
        }
      }

      if (p.frozenTimer > 0) {
        p.frozenTimer = Math.max(0, p.frozenTimer - dt);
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
        p.rig.updateVisuals(dt, 0, null, 0, p.energy >= 100, 0, false, true, false, false, false, false, false);
        continue;
      }

      if (p.shockTimer > 0 || p.hitWallTimer > 0) {
        p.shockTimer = Math.max(0, p.shockTimer - dt);
        p.hitWallTimer = Math.max(0, p.hitWallTimer - dt);
        p.rig.setAimArrow(false);
        p.rig.root.position.set(p.x, 0, p.z);
        p.rig.updateVisuals(
          dt,
          0,
          null,
          0,
          p.energy >= 100,
          0,
          false,
          false,
          p.hitWallTimer > 0,
          p.shockTimer > 0,
          false,
          p.burnTimer > 0,
          false,
        );
        continue;
      }

      p.diveCooldown = Math.max(0, p.diveCooldown - dt);
      p.diveRecoverTimer = Math.max(0, p.diveRecoverTimer - dt);
      if (p.diveFlightTimer > 0) {
        p.diveFlightTimer = Math.max(0, p.diveFlightTimer - dt);
        const u = 1 - p.diveFlightTimer / Math.max(0.01, p.diveFlightDur);
        const ease = 1 - (1 - u) * (1 - u);
        p.x = THREE.MathUtils.lerp(p.diveStartX, p.diveEndX, ease);
        p.z = THREE.MathUtils.lerp(p.diveStartZ, p.diveEndZ, ease);
        p.diveTrailAccum += dt;
        if (p.diveTrailAccum >= 0.032) {
          p.diveTrailAccum = 0;
          this.sceneMgr.spawnBurst(new THREE.Vector3(p.x, 0.72 + Math.sin(u * Math.PI) * 0.65, p.z), 0x4ade80, 2, 2.4, 0.78, -2.0);
        }
        if (p.diveFlightTimer <= 0) {
          this.sceneMgr.spawnShockwave(new THREE.Vector3(p.x, 0.16, p.z), 0x22c55e, 1.7);
        }
      }
      if (p.slimeTimer > 0) {
        p.slimeTimer = Math.max(0, p.slimeTimer - dt);
        p.slimeParticleAccum += dt;
        if (p.slimeParticleAccum >= 0.14) {
          p.slimeParticleAccum = 0;
          this.sceneMgr.spawnBurst(new THREE.Vector3(p.x, 0.65, p.z), 0xa3e635, 1, 2.0, 0.65, -2.5);
        }
      }
      p.rig.setFrogDiveReady(p.charId === 'frog' && p.diveCooldown <= 0);

      // 鲸鱼姬必杀锁定环 + 被动「深度预判」：提前显示蓝色精确落点预测圈（无视隐身和拐弯）
      const lockedWhaleUlt = !this.waitingForServe
        ? this.balls.find((b) => b.active && b.whaleUlt && (b.whaleHoverActive || b.whaleDiveActive) && !b.postBounce && b.lastHitter !== p.idx)
        : undefined;
      if (lockedWhaleUlt) {
        this.sceneMgr.setWhalePredictRing(p.idx, true, lockedWhaleUlt.targetPos.x, lockedWhaleUlt.targetPos.z);
      } else if (p.charId === 'whale' && !this.waitingForServe) {
        const predBall = this.balls.find((b) => b.active && !b.isDecoy && b.lastHitter !== p.idx && !b.postBounce && !b.linearMode && !this.isUltBall(b));
        if (predBall) {
          this.sceneMgr.setWhalePredictRing(p.idx, true, predBall.targetPos.x, predBall.targetPos.z);
        } else {
          this.sceneMgr.setWhalePredictRing(p.idx, false);
        }
      } else {
        this.sceneMgr.setWhalePredictRing(p.idx, false);
      }

      p.statusTag =
        p.burnTimer > 0 ? '灼烧减速' : p.slimeTimer > 0 ? '粘液减速' : p.parryWhiffTimer > 0 ? '挥空硬直' : '';
      p.fovPunch = Math.max(0, p.fovPunch - realDt * 4.5);
      p.ultArmedTimer = Math.max(0, p.ultArmedTimer - dt);
      p.blinkCooldown = Math.max(0, p.blinkCooldown - dt);

      // 熔岩地雷踩踏检测（凑齐「冰火碰碰车」羁绊：弹飞更狠并附加冰面打滑）
      const mineHit = this.sceneMgr.checkTriggerMagmaMine(p.x, p.z, p.idx);
      if (mineHit) {
        const ownerIdx: PlayerIndex = p.idx === 0 ? 1 : 0;
        const hasIceFire = getActiveSynergies(this.players[ownerIdx].chips).includes('ice_fire');
        const pushSign = p.idx === 0 ? 1 : -1;
        p.z = Math.max(-(HALF_L + 0.9), Math.min(HALF_L + 0.9, p.z + pushSign * (hasIceFire ? 2.45 : 1.4)));
        p.vx += (Math.random() < 0.5 ? -1 : 1) * (hasIceFire ? 7.5 : 0);
        p.burnTimer = Math.max(p.burnTimer, hasIceFire ? 2.1 : 1.5);
        p.rig.triggerHitFlash(hasIceFire ? 0x38bdf8 : 0xf97316, 0.14);
        this.audio.playMeteorImpact();
        this.rumble.trigger(p.lastInput.gamepadIndex, 'heavySmash', hasIceFire ? 1.0 : 0.9);
        this.sceneMgr.spawnShockwave(new THREE.Vector3(mineHit.x, 0.35, mineHit.z), 0xf97316, hasIceFire ? 3.4 : 2.8, true);
        if (hasIceFire) {
          this.sceneMgr.addIceZone(p.x, p.z, 2.5, ownerIdx, 4.5, false);
          this.sceneMgr.spawnShockwave(new THREE.Vector3(mineHit.x, 0.38, mineHit.z), 0x38bdf8, 2.6, false);
          this.sceneMgr.spawnBurst(new THREE.Vector3(mineHit.x, 0.5, mineHit.z), 0x7dd3fc, 16, 7.0);
          if (!(this.playMode === '1p' && p.idx === 1)) {
            this.triggerCallout('冰火碰碰车!', '地雷爆飞 + 冰面失衡打滑!', '#fed7aa', 'rgba(194, 65, 12, 0.95)', 1.1);
          }
        } else {
          this.sceneMgr.spawnBurst(new THREE.Vector3(mineHit.x, 0.5, mineHit.z), 0xf97316, 18, 6.5);
          if (!(this.playMode === '1p' && p.idx === 1)) {
            this.showBanner('💥 踩中熔岩地雷！炸退又减速', '#ea580c', 1.1);
          }
        }
      }

      // 子弹时间救命自动触发（每分 1 次：球快落地丢分前触发慢动作）
      if (
        hasChip(p.chips, 'chrono_save') &&
        !p.chronoUsedThisPoint &&
        p.chronoTimer <= 0 &&
        !this.waitingForServe &&
        !this.ultCinematic?.active
      ) {
        const dangerBall = this.balls.find((b) => {
          if (!b.active || b.isDecoy || this.isUltBall(b) || b.lastHitter === p.idx) return false;
          if (!b.postBounce || b.vel.y >= 0 || b.position.y > 0.78) return false;
          const onMyHalf = p.idx === 0 ? b.position.z > 0.4 : b.position.z < -0.4;
          if (!onMyHalf) return false;
          const d = Math.hypot(b.position.x - p.x, b.position.z - p.z);
          return d >= 1.2 && d <= 5.0;
        });
        if (dangerBall) {
          p.chronoUsedThisPoint = true;
          p.chronoTimer = 0.65;
          this.audio.playFpvZoom();
          this.showBanner('⏱ 子弹时间救命！快挥拍救球！', '#38bdf8', 0.95);
        }
      }

      const isAi = this.playMode === '1p' && p.idx === 1;
      const sideSign = p.idx === 0 ? 1 : -1;
      let moveX = 0;
      let moveZ = 0;
      let actionSwing: { side: SwingSide; depth: number; fromMotion: boolean; isFreshEdge: boolean; aiPreciseParry?: boolean } | null = null;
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
          p.energy >= 100 && !this.ultCinematic?.active,
          false,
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
          actionSwing = {
            side: aiCmd.swing.side,
            depth: aiCmd.swing.depth,
            fromMotion: false,
            isFreshEdge: true,
            aiPreciseParry: aiCmd.swing.preciseParry,
          };
        }
      } else {
        const inp = inputs[p.idx];
        moveX = inp.ls.x * sideSign;
        moveZ = inp.ls.y * sideSign;
        chargeSide = inp.chargingSide;
        chargeDepth = inp.chargeDepth;

        // 体感模式全自动 X+Z 跑位吸附（完全不需要摇杆找球，推左摇杆时可微调）
        if (p.controlMode === 'motion') {
          const autoMv = this.computeMotionAutoMove(p, inp);
          moveX = autoMv.moveX;
          moveZ = autoMv.moveZ;
        }

        // RS 2D 地面落点光标更新（对方半场前后左右自由移动，松手停留不弹回）
        this.updateAimCursor2D(p, inp, dt);

        const isOwnerFpv = !!this.ultCinematic?.active && this.ultCinematic.owner === p.idx && this.ultCinematic.phase !== 'recover';
        const showAim = p.controlMode === 'stick' && (!this.waitingForServe || this.serverIndex === p.idx);
        this.sceneMgr.setAimMarker(p.idx, showAim, p.aimX, p.aimZ, p.x, p.z);
        p.rig.setAimArrow(showAim && !isOwnerFpv, p.aimX, p.aimZ, p.x, p.z);

        // 检查是否有必杀球逼近：若有，使用 0ms freshSwingEdge 优先进入极窄窗口反制判定（不等待 RT 45ms 采样延迟）
        const incomingUlt = this.balls.find((b) => b.active && b.hitCooldown <= 0 && b.lastHitter !== p.idx && this.isUltBall(b));

        if (inp.dualUltTriggered && p.energy >= 100 && !this.ultCinematic?.active) {
          actionSwing = { side: 'dual', depth: Math.max(inp.lt, inp.rt), fromMotion: inp.swingTrigger?.fromMotion ?? false, isFreshEdge: true };
        } else if (incomingUlt && inp.freshSwingEdge) {
          actionSwing = {
            side: inp.freshSwingEdge,
            depth: inp.freshSwingEdge === 'left' ? Math.max(0.5, inp.lt) : Math.max(0.85, inp.rt),
            fromMotion: p.controlMode === 'motion',
            isFreshEdge: true,
          };
        } else if (inp.swingTrigger) {
          const peakDepth = inp.swingTrigger.fromPeakSample
            ? this.inputMgr.getPeakSampleDepth(p.idx, inp.swingTrigger.depth)
            : inp.swingTrigger.depth;
          actionSwing = {
            side: inp.swingTrigger.side,
            depth: peakDepth,
            fromMotion: inp.swingTrigger.fromMotion,
            isFreshEdge: true,
          };
        } else if (inp.releaseHit) {
          actionSwing = {
            side: inp.releaseHit.side,
            depth: inp.releaseHit.depth,
            fromMotion: false,
            isFreshEdge: false,
          };
        } else if (this.waitingForServe && this.serverIndex === p.idx && inp.buttonAPressed) {
          actionSwing = { side: 'right', depth: 0.62, fromMotion: false, isFreshEdge: true };
        } else if (!this.waitingForServe && p.charId === 'frog' && p.diveCooldown <= 0 && inp.buttonAPressed) {
          // 奶蛙一键主动飞扑（A 键 / Enter），摇杆与体感模式都可随时炫出腾空鱼跃扑救
          this.triggerFrogActiveDive(p);
        } else if (!this.waitingForServe && inp.chargingSide && inp.chargingSide !== 'dual' && p.controlMode === 'stick') {
          // 一直捏着不松，到达甜区中心时自动按当前实时深度击出（但不自动反制必杀，必杀必须手动精确按压）
          const autoBall = this.balls.find((b) => {
            if (!b.active || b.hitCooldown > 0 || b.lastHitter === p.idx || this.isUltBall(b)) return false;
            return Math.hypot(b.position.x - p.x, b.position.z - p.z) <= 1.1 && b.position.y < 2.2;
          });
          if (autoBall) {
            actionSwing = { side: inp.chargingSide, depth: inp.chargeDepth, fromMotion: false, isFreshEdge: false };
          }
        }
      }

      // 移动与冰面打滑 / 灼烧减速 / 重力泥潭减速 / 闪现救球加速
      const inSlowZone = this.sceneMgr.isPointInSlowZone(p.x, p.z, p.idx);
      const speedMul =
        (p.burnTimer > 0 ? 0.62 : 1.0) *
        (p.slimeTimer > 0 ? 0.55 : 1.0) *
        (p.diveRecoverTimer > 0 ? 0.48 : 1.0) *
        (inSlowZone ? 0.62 : 1.0) *
        (hasChip(p.chips, 'blink_dash') ? 1.22 : 1.0);
      const baseSpeed = CHARACTERS[p.charId].moveSpeed * speedMul;
      if (inSlowZone && Math.random() < 0.2) {
        this.sceneMgr.spawnBurst(new THREE.Vector3(p.x, 0.15, p.z), 0xc084fc, 1, 1.8, 0.55);
      }
      const onIce = this.sceneMgr.isPointOnIce(p.x, p.z);
      const targetVx = moveX * baseSpeed;
      const targetVz = moveZ * baseSpeed;
      const accel = onIce ? 2.4 : p.controlMode === 'motion' ? 22.0 : 16.0;
      p.vx += (targetVx - p.vx) * Math.min(1, dt * accel);
      p.vz += (targetVz - p.vz) * Math.min(1, dt * accel);

      p.iceRumbleCooldown = Math.max(0, p.iceRumbleCooldown - dt);
      if (onIce && Math.hypot(p.vx, p.vz) > 1.8) {
        if (Math.random() < 0.35) {
          this.sceneMgr.spawnBurst(new THREE.Vector3(p.x, 0.12, p.z), 0xbae6fd, 1, 2.2, 0.65);
        }
        if (p.iceRumbleCooldown <= 0 && !isAi) {
          p.iceRumbleCooldown = 0.24;
          this.rumble.trigger(p.lastInput.gamepadIndex, 'iceSlide', 0.85);
        }
      }

      if (p.diveFlightTimer <= 0) {
        p.x += p.vx * dt;
        p.z += p.vz * dt;
      }

      p.x = Math.max(-(HALF_W + 0.9), Math.min(HALF_W + 0.9, p.x));
      if (p.idx === 0) {
        p.z = Math.max(1.25, Math.min(HALF_L + 1.0, p.z));
      } else {
        p.z = Math.max(-(HALF_L + 1.0), Math.min(-1.25, p.z));
      }

      let actionFromBuffer = false;
      if (p.motionSwingBuffer) {
        p.motionSwingBuffer.remaining -= dt;
        if (p.motionSwingBuffer.remaining <= 0) {
          p.motionSwingBuffer = null;
        }
      }
      if (!actionSwing && p.motionSwingBuffer && p.controlMode === 'motion' && !this.waitingForServe) {
        const bufSr = this.getSweetRadius(p) * 1.25;
        const bufBall = this.balls.find((b) => {
          if (!b.active || b.hitCooldown > 0 || b.lastHitter === p.idx || this.isUltBall(b)) return false;
          return Math.hypot(b.position.x - p.x, b.position.z - p.z) <= bufSr && b.position.y <= 3.7;
        });
        if (bufBall) {
          const buf = p.motionSwingBuffer;
          p.motionSwingBuffer = null;
          actionSwing = {
            side: buf.side,
            depth: buf.depth,
            fromMotion: true,
            isFreshEdge: true,
          };
          actionFromBuffer = true;
        }
      }

      // 必杀预输入蓄势 / 摇杆长按 LT+RT：来球过网或进宽容范围瞬间自动爆发必杀
      if (
        !isAi &&
        !actionSwing &&
        p.energy >= 100 &&
        !this.ultCinematic?.active &&
        !this.waitingForServe &&
        (p.ultArmedTimer > 0 || (p.controlMode === 'stick' && inputs[p.idx].dualHeld))
      ) {
        const armedBall = this.balls.find((b) => {
          if (!b.active || b.hitCooldown > 0 || b.lastHitter === p.idx || this.isUltBall(b)) return false;
          const dist = Math.hypot(b.position.x - p.x, b.position.z - p.z);
          const onMyHalf = p.idx === 0 ? b.position.z >= -0.6 : b.position.z <= 0.6;
          return (dist <= this.getSweetRadius(p) + 2.4 || onMyHalf) && b.position.y <= 4.5;
        });
        if (armedBall) {
          p.ultArmedTimer = 0;
          actionSwing = { side: 'dual', depth: 1.0, fromMotion: p.controlMode === 'motion', isFreshEdge: true };
        }
      }

      if (actionSwing) {
        this.executeSwing(
          p,
          actionSwing.side,
          actionSwing.depth,
          actionSwing.fromMotion,
          actionSwing.isFreshEdge,
          actionSwing.aiPreciseParry,
          actionFromBuffer,
        );
      }

      const moveLen = Math.hypot(p.vx, p.vz) / Math.max(0.1, baseSpeed);
      const isChannelingUlt =
        !!this.ultCinematic?.active &&
        this.ultCinematic.owner === p.idx &&
        (this.ultCinematic.phase === 'intro' || this.ultCinematic.phase === 'channel');
      const isFpv =
        !!this.ultCinematic?.active &&
        this.ultCinematic.owner === p.idx &&
        this.ultCinematic.phase !== 'recover' &&
        !(this.playMode === '1p' && p.idx === 1);
      p.rig.root.position.set(p.x, 0, p.z);
      p.rig.root.rotation.y = p.idx === 0 ? Math.PI : 0;
      const locoSign = p.idx === 0 ? -1 : 1;
      const safeSpd = Math.max(0.1, baseSpeed);
      p.rig.setLocomotion((p.vx / safeSpd) * locoSign, (p.vz / safeSpd) * locoSign);
      this.updateAnticipationForPlayer(p, chargeSide, chargeDepth);
      p.rig.updateVisuals(
        dt,
        moveLen,
        chargeSide,
        chargeDepth,
        p.energy >= 100,
        0,
        false,
        false,
        false,
        false,
        isChannelingUlt,
        p.burnTimer > 0,
        isFpv,
      );
    }

    // 2. 待发球节奏轻弹 / 发球抛打动作 / 正常网球物理更新 + 连环三连发队列 + 狂热鼓点
    if (this.waitingForServe) {
      this.updateServeState(dt);
    } else {
      if (this.pendingDelayedBalls.length > 0 && !this.ultCinematic?.active) {
        for (let i = this.pendingDelayedBalls.length - 1; i >= 0; i--) {
          const item = this.pendingDelayedBalls[i];
          item.delay -= dt;
          if (item.delay <= 0) {
            this.pendingDelayedBalls.splice(i, 1);
            const owner = this.players[item.owner];
            const extra = this.spawnBall();
            const origin = new THREE.Vector3(owner.x, 1.35, owner.z + (owner.idx === 0 ? -0.6 : 0.6));
            extra.launchArc({
              start: origin,
              targetX: item.targetX,
              targetZ: item.targetZ,
              duration: item.duration,
              arcHeight: item.arcHeight,
              lastHitter: item.owner,
              special: item.special,
              tier: item.tier,
              isGhost: item.isGhost,
              gravityDrop: item.gravityDrop,
              isDecoy: item.isDecoy,
              lowGravity: item.lowGravity,
              windCurve: item.windCurve,
              burstRole: item.burstRole,
            });
            this.audio.playHit(0.82, item.tier, false);
            this.sceneMgr.spawnBurst(origin, item.isDecoy ? 0xd946ef : 0xc084fc, 10, 5.2, 0.9);
          }
        }
      }
      const lv = this.feverLevel;
      if (lv > 0 && !this.ultCinematic?.active) {
        this.feverBeatAccum += dt;
        const interval = lv >= 2 ? 0.3 : 0.42;
        if (this.feverBeatAccum >= interval) {
          this.feverBeatAccum -= interval;
          this.audio.playFeverBeat(lv >= 2 ? 2 : 1);
        }
      }
      this.updateBalls(dt);
    }

    // 3. 更新必杀技极窄窗口反制地面提示环与金色扣杀圈
    this.updateParryIndicators();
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

    const sideOff = server.idx === 0 ? 1.18 : -1.18;
    const fwdOff = server.idx === 0 ? -0.72 : 0.72;

    if (this.serveToss?.active) {
      this.serveToss.timer += dt;
      const prog = Math.min(1, this.serveToss.timer / this.serveToss.duration);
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
        server.rig.playSwing('serve', 'fore', true);
        this.players[server.idx === 0 ? 1 : 0].rig.playSplitStep();
        this.sceneMgr.spawnSwingSlash(
          start,
          facingSign,
          swingSide,
          toss.depth >= 0.85 ? 0xf55b00 : 0xe0f2fe,
          1.05 * getRacketScaleMultiplier(server.chips),
        );
        this.sceneMgr.spawnBurst(start, 0xfde047, 8, 4.5, 0.85);
        this.audio.playHit(toss.depth, 0, swingSide === 'left');
        this.rumble.trigger(server.lastInput.gamepadIndex, toss.depth >= 0.7 ? 'heavySmash' : 'lightTap', 0.65);
      }
      return;
    }

    this.serveBounceTime += dt;
    const bounceY = 0.24 + Math.abs(Math.sin(this.serveBounceTime * 4.4)) * 1.12;
    ball.setIdlePosition(server.x + sideOff, bounceY, server.z + fwdOff);
  }

  private handFor(p: FighterState, ballX: number): SwingHand {
    // idx0 旋转 π 后右手在 +X；idx1 朝向 0 右手在 -X
    return (ballX - p.x) * (p.idx === 0 ? 1 : -1) >= -0.15 ? 'fore' : 'back';
  }

  private kindFor(side: SwingSide, depth: number, ball: TennisBall | null): 'drive' | 'slice' | 'smash' {
    if (ball && (ball.position.y >= 1.9 || (side === 'right' && depth >= 0.8 && ball.position.y >= 1.3))) {
      return 'smash';
    }
    return side === 'left' ? 'slice' : 'drive';
  }

  private updateAnticipationForPlayer(
    p: FighterState,
    chargeSide: 'left' | 'right' | 'dual' | null,
    chargeDepth: number,
  ): void {
    if (this.waitingForServe) {
      p.rig.setAnticipation(null, 'drive');
      return;
    }
    let urgent: TennisBall | null = null;
    let urgentEta = Infinity;
    for (const b of this.balls) {
      if (!b.active || b.isDecoy || b.lastHitter === p.idx) continue;
      const eta = b.postBounce
        ? 0.05
        : b.linearMode
          ? Math.abs(p.z - b.position.z) / Math.max(1, Math.abs(b.linearVel.z))
          : Math.max(0.06, b.duration - b.flightTime);
      if (eta < urgentEta) {
        urgentEta = eta;
        urgent = b;
      }
    }
    if (urgent && urgentEta < 0.55) {
      const dist = Math.hypot(urgent.position.x - p.x, urgent.position.z - p.z);
      if (dist < this.getSweetRadius(p) + 2.0) {
        const antKind =
          chargeSide === 'left'
            ? 'slice'
            : chargeSide === 'right'
              ? this.kindFor('right', chargeDepth, urgent)
              : 'drive';
        p.rig.setAnticipation(this.handFor(p, urgent.position.x), antKind);
        return;
      }
    }
    p.rig.setAnticipation(null, 'drive');
  }

  private executeSwing(
    p: FighterState,
    side: SwingSide,
    depth: number,
    fromMotion: boolean,
    isFreshEdge = true,
    aiPreciseParry?: boolean,
    fromBuffer = false,
  ): void {
    const nowMs = performance.now();
    if (!fromBuffer && nowMs - p.lastSwingAtMs < 110 && side !== 'dual') return;
    p.lastSwingAtMs = nowMs;

    const opp = this.players[p.idx === 0 ? 1 : 0];
    this.inputMgr.recordHitSample(p.idx, side, depth);

    // 1. 双扳机（LT + RT）或按住 RT 甩拍：满能 100% 释放超频必杀技（优先级高于发球，支持预输入蓄势）
    if (side === 'dual') {
      if (p.energy >= 100 && !this.ultCinematic?.active) {
        if (this.waitingForServe && this.serverIndex === p.idx) {
          if (this.serveToss?.active) return;
          this.waitingForServe = false;
          this.serveToss = null;
          p.ultArmedTimer = 0;
          p.motionSwingBuffer = null;
          this.startUltCinematic(p.idx, fromMotion);
          return;
        }
        const ultCandidate = this.balls.find((b) => {
          if (!b.active || b.hitCooldown > 0 || b.lastHitter === p.idx || this.isUltBall(b)) return false;
          const dist = Math.hypot(b.position.x - p.x, b.position.z - p.z);
          const onMyHalf = p.idx === 0 ? b.position.z >= -0.8 : b.position.z <= 0.8;
          return (dist <= this.getSweetRadius(p) + 2.6 || onMyHalf) && b.position.y <= 4.5;
        });
        if (ultCandidate) {
          p.ultArmedTimer = 0;
          p.motionSwingBuffer = null;
          this.startUltCinematic(p.idx, fromMotion);
        } else {
          p.ultArmedTimer = 0.75;
          if (!(this.playMode === '1p' && p.idx === 1)) {
            this.showBanner('⚡ 必杀蓄势！球过网瞬间自动爆发', CHARACTERS[p.charId].accentHex, 0.75);
          }
        }
      }
      return;
    }

    // 2. 发球逻辑：严格按 2D 地面落点光标 (aimX, aimZ) 发球
    if (this.waitingForServe && this.serverIndex === p.idx) {
      if (this.serveToss?.active) return;
      const oppSign = p.idx === 0 ? -1 : 1;
      const targetX = Math.max(-AIM_MAX_X, Math.min(AIM_MAX_X, p.aimX));
      const targetZ = Math.max(
        oppSign === -1 ? -AIM_MAX_Z : AIM_MIN_Z,
        Math.min(oppSign === -1 ? -AIM_MIN_Z : AIM_MAX_Z, p.aimZ),
      );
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

    const facingSign: 1 | -1 = p.idx === 0 ? 1 : -1;
    const racketScale = getRacketScaleMultiplier(p.chips);

    // 3. 优先检查是否有对面必杀球飞来 → 进入极窄窗口精确时机反制结算
    const incomingUlt = this.balls.find((b) => b.active && b.hitCooldown <= 0 && b.lastHitter !== p.idx && this.isUltBall(b));
    if (incomingUlt) {
      const info = this.evaluateUltParryWindow(p, incomingUlt);
      if (info.inEarlyLate) {
        const canParry =
          aiPreciseParry !== undefined
            ? aiPreciseParry
            : isFreshEdge && info.inPerfect && p.parryWhiffTimer <= 0;
        if (canParry) {
          this.handlePerfectParry(p, opp, incomingUlt, side);
        } else {
          this.applyUltDebuff(p, opp, incomingUlt, true);
        }
        return;
      } else if (info.dist <= 6.8 && isFreshEdge) {
        // 过早乱按挥空 → 进入硬直冷却，防止连点糊弄极窄判定窗
        p.parryWhiffTimer = PARRY_WHIFF_COOLDOWN_S;
        p.rig.playSwing(side === 'left' ? 'slice' : 'drive', 'fore', false);
        p.rig.getRacketWorldPosition(this.tmpVec);
        this.sceneMgr.spawnSwingSlash(this.tmpVec, facingSign, side, 0x94a3b8, 0.8 * racketScale);
        if (!(this.playMode === '1p' && p.idx === 1)) {
          this.showBanner('出拍过早！等金圈贴合瞬间再按', '#f59e0b', 0.85);
        }
        return;
      }
    }

    // 4. 寻找甜区内可击打球（优先真球；子弹时间扩大救球范围；闪现救球可远距突进接球）
    const chronoBoost = p.chronoTimer > 0 ? 1.55 : 1.0;
    const sr = this.getSweetRadius(p) * (p.controlMode === 'motion' ? 1.25 : 1.0) * chronoBoost;
    let candidate = this.balls.find((b) => {
      if (!b.active || b.isDecoy || b.hitCooldown > 0) return false;
      if (b.lastHitter === p.idx) return false;
      const dist = Math.hypot(b.position.x - p.x, b.position.z - p.z);
      return dist <= sr && b.position.y <= 3.7;
    });

    // 若真球不在手边，但挥拍扫到了紫色假球 → 碎成紫雾提示上当
    if (!candidate) {
      const decoyHit = this.balls.find((b) => {
        if (!b.active || !b.isDecoy || b.hitCooldown > 0 || b.lastHitter === p.idx) return false;
        const dist = Math.hypot(b.position.x - p.x, b.position.z - p.z);
        return dist <= sr && b.position.y <= 3.7;
      });
      if (decoyHit) {
        decoyHit.active = false;
        decoyHit.mesh.visible = false;
        this.sceneMgr.spawnBurst(decoyHit.position, 0xd946ef, 18, 6.2, 1.1);
        this.audio.playIceShatter();
        if (!(this.playMode === '1p' && p.idx === 1)) {
          this.showBanner('👻 上当了！那是假球', '#d946ef', 1.0);
        }
        p.rig.playSwing(this.kindFor(side, depth, decoyHit), this.handFor(p, decoyHit.position.x), true);
        return;
      }
    }

    // 奶蛙被动「蛙跃飞扑」：1.35m~5.4m 远距或险球（已落地/低球）挥拍优先触发腾空鱼跃扑救（冷却 2.0s）
    let isFrogDive = false;
    if (p.charId === 'frog' && p.diveCooldown <= 0 && !this.waitingForServe) {
      const diveBall = this.balls.find((b) => {
        if (!b.active || b.isDecoy || this.isUltBall(b) || b.hitCooldown > 0 || b.lastHitter === p.idx) return false;
        const dist = Math.hypot(b.position.x - p.x, b.position.z - p.z);
        const isDanger = b.bounceCount >= 1 || b.position.y <= 0.85;
        return ((dist > 1.35 && dist <= 5.4) || (isDanger && dist <= 5.4)) && b.position.y <= 4.1;
      });
      if (diveBall) {
        this.launchFrogDive(p, diveBall);
        isFrogDive = true;
        candidate = diveBall;
      }
    }

    // 闪现救球：真球偏远时瞬间闪现过去把球捞回来
    if (!candidate && hasChip(p.chips, 'blink_dash') && p.blinkCooldown <= 0 && !this.waitingForServe) {
      const farBall = this.balls.find((b) => {
        if (!b.active || b.isDecoy || this.isUltBall(b) || b.hitCooldown > 0 || b.lastHitter === p.idx) return false;
        const dist = Math.hypot(b.position.x - p.x, b.position.z - p.z);
        return dist > sr && dist <= sr + 2.4 && b.position.y <= 3.7;
      });
      if (farBall) {
        this.sceneMgr.spawnShockwave(new THREE.Vector3(p.x, 0.35, p.z), 0x38bdf8, 1.9);
        this.sceneMgr.spawnBurst(new THREE.Vector3(p.x, 0.9, p.z), 0x38bdf8, 12, 4.5);
        p.x = THREE.MathUtils.clamp(p.x + (farBall.position.x - p.x) * 0.72, -(HALF_W + 0.8), HALF_W + 0.8);
        p.z =
          p.idx === 0
            ? THREE.MathUtils.clamp(p.z + (farBall.position.z - p.z) * 0.72, 1.25, HALF_L + 0.9)
            : THREE.MathUtils.clamp(p.z + (farBall.position.z - p.z) * 0.72, -(HALF_L + 0.9), -1.25);
        p.blinkCooldown = 1.8;
        this.audio.playCharSwitch();
        this.sceneMgr.spawnShockwave(new THREE.Vector3(p.x, 0.35, p.z), 0x00d4ff, 1.6);
        candidate = farBall;
      }
    }

    if (!candidate) {
      if (p.controlMode === 'motion' && !this.waitingForServe && !fromBuffer) {
        p.motionSwingBuffer = { side, depth, remaining: 0.14 };
      }
      p.rig.playSwing(side === 'left' ? 'slice' : 'drive', 'fore', false);
      p.rig.getRacketWorldPosition(this.tmpVec);
      this.sceneMgr.spawnSwingSlash(this.tmpVec, facingSign, side, 0xcbd5e1, 0.78 * racketScale);
      return;
    }

    p.motionSwingBuffer = null;
    if (p.chronoTimer > 0) {
      p.chronoTimer = 0;
    }

    // 规则 A：连环三连发前 2 颗（shatter）接中当场击碎回能，不让场上出现多球混战
    if (
      candidate.burstRole === 'shatter' &&
      this.tripleBurst &&
      p.idx === this.tripleBurst.defender
    ) {
      candidate.active = false;
      candidate.mesh.visible = false;
      this.tripleBurst.blocked++;
      this.tripleBurst.remaining--;
      this.rallyCount++;
      this.syncFeverFromRally();
      if (this.ruleset === 'endless' && p.idx === 0) {
        this.endlessRallies++;
        this.endlessWave = 1 + Math.floor(this.endlessRallies / 5);
        this.endlessScore += 30 + this.endlessWave * 10;
      }
      p.rig.playSwing(this.kindFor(side, depth, candidate), this.handFor(p, candidate.position.x), true);
      opp.rig.playSplitStep();
      this.sceneMgr.spawnSwingSlash(candidate.position, facingSign, side, 0xe879f9, 1.25 * racketScale);
      this.sceneMgr.spawnShockwave(candidate.position, 0xd946ef, 2.2);
      this.sceneMgr.spawnBurst(candidate.position, 0xf0abfc, 16, 6.2, 1.0);
      this.audio.playHit(0.78, 1, false);
      this.rumble.trigger(p.lastInput.gamepadIndex, 'lightTap', 0.85);
      this.addEnergy(p, 6, '击碎连发');
      if (!(this.playMode === '1p' && p.idx === 1)) {
        this.triggerCallout(
          `击碎连发 (${this.tripleBurst.blocked}/2)!`,
          '挡下 2 颗即可守住 · +6 能量',
          '#f5d0fe',
          'rgba(134, 25, 143, 0.92)',
          0.78,
        );
      }
      return;
    }
    if (
      candidate.burstRole === 'final' &&
      this.tripleBurst &&
      p.idx === this.tripleBurst.defender
    ) {
      candidate.burstRole = 'none';
      this.tripleBurst = null;
    }

    // 极限救球：低平二弹球或贴边捞球触发爆评
    const hitDistFromPlayer = Math.hypot(candidate.position.x - p.x, candidate.position.z - p.z);
    const isClutchSave = !this.waitingForServe && candidate.postBounce && (candidate.position.y < 0.88 || hitDistFromPlayer >= sr * 0.78);

    // 磁吸小步吸附贴近球（体感模式强磁吸 + X/Z 双轴贴球 + 脚下轻量踏步光环）
    if (p.controlMode === 'motion') {
      p.x += (candidate.position.x - p.x) * 0.52;
      p.z += (candidate.position.z - p.z) * 0.32;
      p.x = Math.max(-(HALF_W + 0.9), Math.min(HALF_W + 0.9, p.x));
      if (p.idx === 0) {
        p.z = Math.max(1.25, Math.min(HALF_L + 1.0, p.z));
      } else {
        p.z = Math.max(-(HALF_L + 1.0), Math.min(-1.25, p.z));
      }
      this.sceneMgr.spawnShockwave(
        new THREE.Vector3(p.x, 0.22, p.z),
        side === 'left' ? 0x22d3ee : 0xf55b00,
        1.35,
      );
    } else {
      p.x += (candidate.position.x - p.x) * 0.26;
    }

    // 5. 正常击球：LT 青蓝高弧切削 / RT 橙红低平暴扣，严格按 2D 光标落点出球
    this.rallyCount++;
    this.syncFeverFromRally();
    const isSlice = side === 'left';
    if (!isSlice && depth >= 0.8) {
      this.matchSmashCount[p.idx]++;
    }
    if (this.ruleset === 'endless' && p.idx === 0) {
      this.endlessRallies++;
      this.endlessWave = 1 + Math.floor(this.endlessRallies / 5);
      this.endlessScore += Math.round((25 + this.endlessWave * 10) * (depth >= 0.8 ? 1.4 : 1.0));
    }
    const tier = this.getRallyTier();
    const pct = Math.round(Math.max(0, Math.min(1, depth)) * 100);
    const oppSign = p.idx === 0 ? -1 : 1;

    const hasOverload = hasChip(p.chips, 'trigger_overload');
    let special: BallSpecialType = 'normal';
    let speedFactor = isSlice ? 0.94 + tier * 0.06 : 1.1 + tier * 0.08 + depth * 0.36;
    if (this.ruleset === 'endless' && p.idx === 1) {
      speedFactor *= 1 + Math.min(0.45, (this.endlessWave - 1) * 0.055);
    }
    let curveX = 0;
    let whalePredicted = false;
    if (p.charId === 'whale' && !isFrogDive && !candidate.postBounce && !candidate.linearMode) {
      const pd = Math.hypot(p.x - candidate.targetPos.x, p.z - candidate.targetPos.z);
      if (pd <= 1.65) {
        whalePredicted = true;
        speedFactor *= 1.12;
        this.addEnergy(p, 10, '深度预判');
        this.audio.playWhalePredict();
        this.sceneMgr.spawnShockwave(new THREE.Vector3(p.x, 0.25, p.z), 0x3b82f6, 2.2);
        this.triggerCallout('深度预判!', '蓝圈精准拦截 · 球速 +12% · 额外 +10 能量', '#dbeafe', 'rgba(29, 78, 216, 0.92)', 0.9);
      }
    }

    const hitGolden =
      !isSlice &&
      this.goldenZone?.active &&
      this.goldenZone.owner === p.idx &&
      depth >= 0.8 &&
      Math.hypot(p.x - this.goldenZone.x, p.z - this.goldenZone.z) <= 1.85;

    if (hitGolden) {
      special = 'golden_smash';
      speedFactor *= 1.3;
      this.goldenZone = null;
      this.audio.playGoldenSmash();
      this.hitstopTimer = 0.07;
      this.shakeAmp = Math.max(this.shakeAmp, 0.28);
      this.rumble.trigger(p.lastInput.gamepadIndex, 'heavySmash', 1.0);
      this.showBanner('金色绝杀扣球！', '#facc15', 1.0);
      this.triggerCallout(`${pct}% 绝杀扣球!`, '金色靶标 · 球速 +30% · +16 能量', '#fef08a', 'rgba(202, 138, 4, 0.92)', 0.95);
      this.addEnergy(p, 16, '绝杀扣球');
    } else if (isSlice) {
      curveX = (p.aimX >= 0 ? -1 : 1) * (1.25 + depth * 0.65);
      if (hasChip(p.chips, 'super_banana')) {
        curveX *= 2.35;
        this.sceneMgr.spawnBurst(candidate.position, 0x38bdf8, 8, 4.2);
      }
      if (p.charId === 'penguin' || hasChip(p.chips, 'all_frost')) {
        special = 'ice_slice';
        this.triggerCallout('LT 冰霜切削', '青蓝高弧 · 按落点生冰 · +12 能量', '#e0f2fe', 'rgba(8, 145, 178, 0.92)', 0.88);
      } else {
        this.triggerCallout('LT 香蕉切削', '青蓝高弧控场 · +12 能量', '#e0f2fe', 'rgba(2, 132, 199, 0.88)', 0.78);
      }
      this.addEnergy(p, 12, 'LT 切削');
    } else if (p.charId === 'lion' && depth >= 0.8) {
      special = 'flame_power';
      speedFactor *= 1.15;
      this.triggerCallout(`${pct}% 满程暴扣`, '烈焰重炮 · 球速 +15% · +14 能量', '#fff7ed', 'rgba(234, 88, 12, 0.92)', 0.88);
      this.addEnergy(p, 14, 'RT 暴扣');
    } else if (depth >= 0.8) {
      this.triggerCallout(`${pct}% 满程暴扣`, '低平重扣爆发 · +14 能量', '#fff7ed', 'rgba(245, 91, 0, 0.88)', 0.82);
      this.addEnergy(p, 14, 'RT 暴扣');
    } else {
      this.addEnergy(p, 8, 'RT 抽球');
    }
    if (isFrogDive && special !== 'golden_smash') {
      special = 'frog_bounce';
      this.addEnergy(p, 10, '蛙跃飞扑');
      this.triggerCallout('蛙跃飞扑!', '鱼跃捞球 · 高弹蛙跳 · 额外 +10 能量', '#dcfce7', 'rgba(21, 128, 61, 0.94)', 0.95);
    } else if (whalePredicted && special === 'normal') {
      this.sceneMgr.spawnBurst(candidate.position, 0x60a5fa, 12, 5.2);
    }

    // 吸星大法：重扣偷对手 10% 能量
    if (!isSlice && depth >= 0.8 && hasChip(p.chips, 'energy_siphon') && opp.energy > 0) {
      const stolen = Math.min(10, Math.round(opp.energy));
      opp.energy = Math.max(0, opp.energy - stolen);
      this.addEnergy(p, stolen, '吸星大法');
      this.sceneMgr.spawnBurst(new THREE.Vector3(opp.x, 1.1, opp.z), 0xc026d3, 12, 5.0);
    }

    if (candidate.special === 'flame_power' || candidate.fromOverload) {
      p.z += (p.idx === 0 ? 1 : -1) * 1.65;
      p.z = Math.max(-(HALF_L + 1.0), Math.min(HALF_L + 1.0, p.z));
      p.rig.triggerHitFlash(0xf55b00, 0.065);
      this.rumble.trigger(p.lastInput.gamepadIndex, 'heavySmash', 0.9);
      this.sceneMgr.spawnShockwave(new THREE.Vector3(p.x, 1.05, p.z), 0xf55b00, 2.3);
      this.sceneMgr.spawnBurst(new THREE.Vector3(p.x, 1.0, p.z), 0xf55b00, 10, 4);
    }

    // 重炮超载海克斯：暴扣球速 +25%、强震退与击飞
    const triggerOverload = !isSlice && hasOverload && depth >= 0.8;
    if (triggerOverload) {
      speedFactor *= 1 + CHIP_OVERLOAD_SPEED_STEP;
      this.hitstopTimer = 0.065;
      p.fovPunch = 1.1;
      this.shakeAmp = Math.max(this.shakeAmp, 0.26);
    }

    const startPos = candidate.position.clone();
    const targetX = Math.max(-AIM_MAX_X, Math.min(AIM_MAX_X, p.aimX));
    let targetZ = Math.max(
      oppSign === -1 ? -AIM_MAX_Z : AIM_MIN_Z,
      Math.min(oppSign === -1 ? -AIM_MIN_Z : AIM_MAX_Z, p.aimZ),
    );
    // 体感挥拍力度分档：轻抖手腕放网前短球 / 抡圆大甩轰底线重炮
    let motionDropShot = false;
    if (fromMotion && !isSlice) {
      if (depth < 0.62) {
        motionDropShot = true;
        targetZ = oppSign * 3.85;
        this.triggerCallout('体感轻吊网前!', '轻抖手腕 · 短球偷袭', '#bae6fd', 'rgba(14, 116, 144, 0.9)', 0.75);
      } else if (depth >= 0.8) {
        targetZ = oppSign * 8.6;
        if (this.playMode === '1p' && p.idx === 0) {
          this.triggerCallout('体感底线暴扣!', '全力猛挥 · 重炮轰底线', '#fff7ed', 'rgba(234, 88, 12, 0.92)', 0.82);
        }
      }
    }
    if (isClutchSave && !motionDropShot && !(this.playMode === '1p' && p.idx === 1)) {
      this.triggerCallout('极限救球!', '贴地捞回险球！', '#fef08a', 'rgba(21, 128, 61, 0.92)', 0.72);
    }

    // 根据光标实际飞行距离动态微调飞行时间与弧顶高度，让网前短球更灵巧、底线深球更舒展
    const shotDist = Math.hypot(targetX - startPos.x, targetZ - startPos.z);
    const distRatio = Math.max(0.68, Math.min(1.18, shotDist / 14.2));
    const isLowGravity = this.courtEvent === 'low_gravity';
    const windCurve = this.courtEvent === 'crosswind' ? this.courtWindDir * 1.9 : 0;
    const baseDuration = ((0.94 * distRatio) / speedFactor) * (motionDropShot ? 1.08 : 1.0) * (isLowGravity ? 1.24 : 1.0);
    const arcHeight = (motionDropShot ? 1.65 : isSlice ? 2.15 + distRatio * 0.45 : 1.02 + distRatio * 0.22) * (isLowGravity ? 1.65 : 1.0);

    // 规则 A 连环三连发：每分限 1 次，触发时先发出第 1 颗 shatter，再间隔 0.55s / 1.10s 连射第 2、3 颗
    const desiredBalls = getTripleBallCount(p.chips);
    const triggerTripleBurst =
      !isSlice &&
      desiredBalls > 1 &&
      depth >= 0.8 &&
      !p.tripleBallUsedThisPoint &&
      !this.tripleBurst;

    // 无尽生存模式：第 2 波起 AI 随机混入冰面、炸弹、地雷，每 8 拍放一次真实大招供玩家弹反刷分
    let endlessIceSlice = false;
    let endlessMine = false;
    let endlessBomb = false;
    if (this.ruleset === 'endless' && p.idx === 1) {
      if (this.endlessRallies > 0 && this.endlessRallies % 8 === 0 && !this.ultCinematic?.active) {
        const chars: CharacterId[] = CHARACTER_ORDER;
        p.charId = chars[Math.floor(Math.random() * chars.length)];
        this.fireUltimateBall(p, opp);
        this.showBanner('无尽挑战：大招来袭！卡准金圈弹反 +200 分', '#facc15', 1.4);
        return;
      }
      if (this.endlessWave >= 2) {
        const roll = Math.random();
        if (roll < 0.25) endlessIceSlice = true;
        else if (roll < 0.43) endlessMine = true;
        else if (roll < 0.61) endlessBomb = true;
      }
    }

    const finalSpecial: BallSpecialType = endlessIceSlice ? 'ice_slice' : special;
    const plantMine = (!isSlice && depth >= 0.8 && hasChip(p.chips, 'magma_mine')) || endlessMine;
    const launchDur = Math.max(0.32, baseDuration * (triggerTripleBurst ? 1.05 : 1.0));
    candidate.launchArc({
      start: startPos,
      targetX,
      targetZ,
      duration: launchDur,
      arcHeight,
      lastHitter: p.idx,
      special: finalSpecial,
      tier,
      curveX,
      fromOverload: triggerOverload,
      isGhost: hasChip(p.chips, 'ghost_ball'),
      ricochetWall: hasChip(p.chips, 'wall_ricochet'),
      gravityDrop: hasChip(p.chips, 'gravity_drop'),
      plantMine,
      lowGravity: isLowGravity,
      windCurve,
      burstRole: triggerTripleBurst ? 'shatter' : 'none',
    });
    candidate.frostBig = isSlice && p.charId === 'penguin' && hasChip(p.chips, 'all_frost');
    this.recordShotSpeed(shotDist, launchDur, triggerOverload ? 1.15 : 1.0);
    if (endlessBomb) {
      candidate.setBomb(true, 4.0);
      this.showBanner('无尽炸弹来袭！快顶回对面', '#ef4444', 1.0);
    }

    // 重力泥潭：连续打满 3 拍在对手脚下铺减速圈
    if (this.ruleset === 'chaos' && hasChip(p.chips, 'slow_zone') && this.rallyCount >= 3 && this.rallyCount % 3 === 0) {
      this.sceneMgr.addSlowZone(opp.x, opp.z, p.idx, 5.5);
    }

    // 定时炸弹：每满 3 拍变身 3.5 秒炸弹
    if (this.ruleset === 'chaos' && (hasChip(p.chips, 'mega_bomb') || hasChip(opp.chips, 'mega_bomb'))) {
      const interval = getMegaBombRallyInterval(p.chips);
      if (this.rallyCount > 0 && this.rallyCount % interval === 0) {
        const bombDur = getMegaBombDuration(p.chips);
        candidate.setBomb(true, bombDur);
        this.showBanner(`定时炸弹激活！${bombDur.toFixed(1)} 秒倒计时`, '#ef4444', 1.1);
      }
    }

    // 真假分身球：重扣额外丢 1 颗紫色假球飞向反侧死角骗走位
    if (!isSlice && depth >= 0.8 && hasChip(p.chips, 'holo_decoy')) {
      const decoy = this.spawnBall();
      const decoyX = -Math.sign(targetX || 1) * Math.min(AIM_MAX_X, Math.max(2.6, Math.abs(targetX)));
      decoy.launchArc({
        start: startPos.clone(),
        targetX: decoyX,
        targetZ,
        duration: Math.max(0.36, baseDuration * 1.02),
        arcHeight: arcHeight + 0.28,
        lastHitter: p.idx,
        special: 'normal',
        tier: 0,
        isDecoy: true,
        lowGravity: isLowGravity,
        windCurve,
      });
    }

    // 规则 A：触发连环三连发（每分限 1 次，前 2 颗击碎回能，第 3 颗正常对拉，允许漏 1 颗、漏满 2 颗丢分）
    if (triggerTripleBurst) {
      p.tripleBallUsedThisPoint = true;
      this.tripleBurst = { attacker: p.idx, defender: opp.idx, missed: 0, blocked: 0, remaining: 3 };
      const hasBulletHell = getActiveSynergies(p.chips).includes('bullet_hell');
      const dir = targetX >= 0 ? -1 : 1;
      const tx2 = Math.max(-AIM_MAX_X, Math.min(AIM_MAX_X, targetX + dir * 2.35));
      const tx3 = Math.max(-AIM_MAX_X, Math.min(AIM_MAX_X, targetX - dir * 1.95));
      const burstDur = Math.max(0.42, baseDuration * 1.05);
      this.pendingDelayedBalls.push(
        {
          delay: 0.55,
          owner: p.idx,
          targetX: tx2,
          targetZ,
          duration: burstDur,
          arcHeight: arcHeight + 0.22,
          special: finalSpecial,
          tier,
          isGhost: hasChip(p.chips, 'ghost_ball'),
          gravityDrop: hasChip(p.chips, 'gravity_drop'),
          isDecoy: false,
          lowGravity: isLowGravity,
          windCurve,
          burstRole: 'shatter',
        },
        {
          delay: 1.1,
          owner: p.idx,
          targetX: tx3,
          targetZ,
          duration: burstDur,
          arcHeight: arcHeight + 0.32,
          special: finalSpecial,
          tier,
          isGhost: hasChip(p.chips, 'ghost_ball') || hasBulletHell,
          gravityDrop: hasChip(p.chips, 'gravity_drop'),
          isDecoy: false,
          lowGravity: isLowGravity,
          windCurve,
          burstRole: 'final',
        },
      );
      if (hasBulletHell) {
        const decoyX = -Math.sign(tx2 || 1) * Math.min(AIM_MAX_X, Math.max(2.6, Math.abs(tx2)));
        this.pendingDelayedBalls.push({
          delay: 0.55,
          owner: p.idx,
          targetX: decoyX,
          targetZ,
          duration: burstDur * 1.02,
          arcHeight: arcHeight + 0.36,
          special: 'normal',
          tier: 0,
          isGhost: false,
          gravityDrop: false,
          isDecoy: true,
          lowGravity: isLowGravity,
          windCurve,
          burstRole: 'none',
        });
        this.triggerCallout('弹幕地狱!', '连环三连发 + 假分身 + 第 3 球隐身!', '#f0abfc', 'rgba(134, 25, 143, 0.94)', 1.05);
      } else {
        this.showBanner('连环三连发！（挡 2 颗即守住，漏 2 颗丢分）', '#c084fc', 1.1);
      }
    }

    if (!isFrogDive) {
      p.rig.playSwing(this.kindFor(side, depth, candidate), this.handFor(p, candidate.position.x), true);
    }
    opp.rig.playSplitStep();
    const slashColor =
      special === 'golden_smash'
        ? 0xfacc15
        : isSlice
          ? 0x22d3ee
          : special === 'flame_power' || depth >= 0.8
            ? 0xf55b00
            : tier >= 2
              ? 0x00d4ff
              : 0xfb923c;
    const slashScale = racketScale * (depth >= 0.8 ? 1.2 : 1.0);
    this.sceneMgr.spawnSwingSlash(startPos, facingSign, side, slashColor, slashScale);

    if (hitGolden || (!isSlice && depth >= 0.8) || triggerOverload) {
      this.sceneMgr.spawnShockwave(startPos, slashColor, hitGolden ? 3.2 : 2.4);
    }

    this.audio.playHit(depth, tier, isSlice);
    if (!isSlice && (motionDropShot ? false : depth >= 0.8)) {
      this.rumble.trigger(p.lastInput.gamepadIndex, 'heavySmash', 0.95);
    } else {
      this.rumble.trigger(p.lastInput.gamepadIndex, 'lightTap', motionDropShot ? 0.42 : isSlice ? 0.55 : 0.4 + depth * 0.45);
    }
    const burstColor = isSlice ? 0x38bdf8 : special === 'flame_power' ? 0xf55b00 : tier >= 2 ? 0x00d4ff : 0xfde047;
    this.sceneMgr.spawnBurst(startPos, burstColor, 10 + tier * 3, 5 + tier, 0.95);

    this.sceneMgr.updateScoreboard(
      this.players[0].score,
      this.players[1].score,
      this.rallyCount,
      tier >= 3 ? '太阳陨石球!' : tier === 2 ? '闪电升温!' : tier === 1 ? '火焰升温!' : '超频网球',
    );
  }

  private launchFrogDive(p: FighterState, diveBall: TennisBall): void {
    const dx = diveBall.position.x - p.x;
    const dz = diveBall.position.z - p.z;
    const endX = THREE.MathUtils.clamp(diveBall.position.x - Math.sign(dx || 1) * 0.28, -(HALF_W + 0.8), HALF_W + 0.8);
    const endZ =
      p.idx === 0
        ? THREE.MathUtils.clamp(diveBall.position.z, 1.25, HALF_L + 0.9)
        : THREE.MathUtils.clamp(diveBall.position.z, -(HALF_L + 0.9), -1.25);

    this.sceneMgr.spawnShockwave(new THREE.Vector3(p.x, 0.22, p.z), 0x22c55e, 2.1);
    this.sceneMgr.spawnBurst(new THREE.Vector3(p.x, 0.45, p.z), 0xa3e635, 16, 5.8);
    p.diveStartX = p.x;
    p.diveStartZ = p.z;
    p.diveEndX = endX;
    p.diveEndZ = endZ;
    p.diveFlightDur = 0.36;
    p.diveFlightTimer = 0.36;
    p.diveTrailAccum = 0;
    p.diveCooldown = 2.0;
    p.diveRecoverTimer = 0.16;
    p.rig.triggerDiveLunge(dx, dz);
    p.rig.playAnim('Dive_MissHand', 0.46);
    this.audio.playFrogDive();
    this.rumble.trigger(p.lastInput.gamepadIndex, 'lightTap', 0.9);
  }

  private triggerFrogActiveDive(p: FighterState): void {
    const diveBall = this.balls.find((b) => {
      if (!b.active || b.isDecoy || this.isUltBall(b) || b.hitCooldown > 0 || b.lastHitter === p.idx) return false;
      const dist = Math.hypot(b.position.x - p.x, b.position.z - p.z);
      const onMyHalf = p.idx === 0 ? b.position.z >= -0.2 : b.position.z <= 0.2;
      return (dist <= 6.2 || onMyHalf) && b.position.y <= 4.3;
    });
    if (diveBall) {
      this.executeSwing(p, p.x >= diveBall.position.x ? 'left' : 'right', 0.72, false, true);
      if (p.diveFlightTimer <= 0) {
        // 即使刚好在近距，按 A 主动飞扑也会做出完整飞扑与加能回球
        this.launchFrogDive(p, diveBall);
      }
      return;
    }
    // 无来球时也支持原地朝移动方向鱼跃小扑一下，给玩家即时动作反馈
    const aimDirX = Math.abs(p.vx) > 0.2 ? Math.sign(p.vx) : p.idx === 0 ? 1 : -1;
    p.diveStartX = p.x;
    p.diveStartZ = p.z;
    p.diveEndX = THREE.MathUtils.clamp(p.x + aimDirX * 1.65, -(HALF_W + 0.8), HALF_W + 0.8);
    p.diveEndZ = p.z;
    p.diveFlightDur = 0.34;
    p.diveFlightTimer = 0.34;
    p.diveTrailAccum = 0;
    p.diveCooldown = 2.0;
    p.rig.triggerDiveLunge(aimDirX, 0);
    p.rig.playAnim('Dive_MissHand', 0.46);
    this.audio.playFrogDive();
  }

  private updateBalls(dt: number): void {
    if (this.bannerTimer > 0 && !this.waitingForServe && this.bannerText.includes('发球')) {
      this.bannerTimer = 0;
      this.bannerText = '';
    }
    const leadBall = this.balls.find((b) => b.active && !b.isDecoy);
    this.sceneMgr.setBallTrackZ(leadBall ? leadBall.position.z : null);
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      if (!b.active) continue;

      const ev = b.step(dt);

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

      if (b.special === 'meteor_ult' && !b.postBounce) {
        this.sceneMgr.setMeteorWarning(true, b.targetPos.x, b.targetPos.z, b.getProgress());
      } else if (b.special === 'meteor_ult' && b.postBounce) {
        this.sceneMgr.setMeteorWarning(false);
      }

      if (ev.hitNetTop) {
        this.sceneMgr.triggerNetRipple(b.position.x);
        this.audio.playNetClip();
        if (!b.isDecoy && this.screen === 'playing') {
          this.triggerCallout('擦网幸运球!', '球擦过球网减缓落地！', '#fde047', 'rgba(15, 118, 110, 0.92)', 0.78);
        }
      }

      if (ev.frogAccelCrossed) {
        this.audio.playHit(1.0, 3, false);
        this.sceneMgr.spawnShockwave(b.position, 0x22c55e, 2.6);
        this.sceneMgr.spawnBurst(b.position, 0xa3e635, 18, 7.2, 1.15);
        this.showBanner('舌弹加速，准备贴身弹反', '#22c55e', 0.85);
      }

      if (ev.whaleHoverStart) {
        const oppRef = this.players[b.lastHitter === 0 ? 1 : 0];
        // 以防守方当前位置为基准，向更宽一侧温和偏移 1.65~2.05m，确保防守方距离新落点 <= 2.2m 可追可弹反
        const goRight = oppRef.x <= 0;
        const offset = 1.65 + Math.random() * 0.4;
        const lockX = oppRef.x + (goRight ? offset : -offset);
        b.targetPos.x = Math.max(-(AIM_MAX_X - 0.4), Math.min(AIM_MAX_X - 0.4, lockX));
        this.sceneMgr.setWhalePredictRing(oppRef.idx, true, b.targetPos.x, b.targetPos.z);
        this.audio.playWhalePredict();
        this.sceneMgr.spawnShockwave(b.position, 0x3b82f6, 2.6);
        this.sceneMgr.spawnBurst(b.position, 0x93c5fd, 16, 5.2, 1.05);
        this.showBanner('深海锁定落点，准备贴身弹反', '#3b82f6', 0.95);
      }

      if (ev.whaleDiveLaunch) {
        this.sceneMgr.spawnShockwave(b.position, 0x60a5fa, 3.0);
        this.sceneMgr.spawnBurst(b.position, 0xbfdbfe, 20, 7.2, 1.15);
        this.audio.playHit(0.95, 3, false);
      }

      if (ev.wallRicochet) {
        this.audio.playLaserBounce();
        this.sceneMgr.spawnShockwave(ev.wallRicochet, 0x06b6d4, 2.0);
        this.sceneMgr.spawnBurst(ev.wallRicochet, 0x22d3ee, 14, 6.2, 0.95);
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
        if (ev.bombTick === 'urgent') {
          this.rumble.trigger(this.players[0].lastInput.gamepadIndex, 'bombHeartbeat', 0.85);
          if (this.playMode === '2p') {
            this.rumble.trigger(this.players[1].lastInput.gamepadIndex, 'bombHeartbeat', 0.85);
          }
        }
      }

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
        this.rumble.trigger(this.players[loserIdx].lastInput.gamepadIndex, 'heavySmash', 1.0);
        this.scorePoint(loserIdx === 0 ? 1 : 0, '巨型炸弹引爆！', '#ef4444');
        return;
      }

      // 检测直接砸中对手本体（未精确反制；假球砸中只碎成紫雾不计分）
      const targetPlayer = this.players[b.lastHitter === 0 ? 1 : 0];
      const attackerPlayer = this.players[b.lastHitter];
      if (b.isDecoy && b.hitCooldown <= 0 && b.position.z * (targetPlayer.idx === 0 ? 1 : -1) > 0) {
        const dDist = Math.hypot(b.position.x - targetPlayer.x, b.position.z - targetPlayer.z);
        if (dDist <= 0.78 && b.position.y >= 0.35 && b.position.y <= 1.9) {
          b.active = false;
          b.mesh.visible = false;
          this.sceneMgr.spawnBurst(b.position, 0xd946ef, 14, 5.0);
          continue;
        }
      }
      if (!b.isDecoy && b.hitCooldown <= 0 && b.position.z * (targetPlayer.idx === 0 ? 1 : -1) > 0) {
        const hitDist = Math.hypot(b.position.x - targetPlayer.x, b.position.z - targetPlayer.z);
        const bodyHitRadius = b.special === 'laser_ult' ? 1.0 : 0.76;
        if (hitDist <= bodyHitRadius && b.position.y >= 0.35 && b.position.y <= 1.9) {
          const isStrongHit =
            this.isUltBall(b) || b.special === 'golden_smash' || b.fromOverload || b.isBomb;
          if (isStrongHit) {
            if (b.isBomb) {
              this.audio.playBombExplode();
              targetPlayer.rig.triggerHitFlash(0xf55b00, 0.075);
              this.rumble.trigger(targetPlayer.lastInput.gamepadIndex, 'heavySmash', 1.0);
              this.sceneMgr.spawnShockwave(b.position, 0xef4444, 3.5);
              this.sceneMgr.spawnBurst(b.position, 0xf97316, 28, 9, 1.35);
              this.scorePoint(b.lastHitter, '炸弹直击！', '#ef4444');
              return;
            }
            if (this.isUltBall(b)) {
              this.applyUltDebuff(targetPlayer, attackerPlayer, b, false);
              if (this.roundEndTimer > 0) return;
              continue;
            }
            targetPlayer.hitWallTimer = 0.85;
            targetPlayer.rig.playAnim('HitWall', 0.85);
            targetPlayer.rig.triggerHitFlash(0xffffff, 0.065);
            this.rumble.trigger(targetPlayer.lastInput.gamepadIndex, 'heavySmash', 0.95);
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
          if (
            !b.isDecoy &&
            b.burstRole === 'none' &&
            (Math.abs(b.position.x) >= HALF_W - 0.48 || Math.abs(b.position.z) >= HALF_L - 0.55) &&
            !b.special.includes('ult')
          ) {
            this.triggerCallout('压线绝杀!', '刁钻压线好球！', '#fef08a', 'rgba(180, 83, 9, 0.9)', 0.7);
          }
          if (b.plantMine) {
            this.sceneMgr.addMagmaMine(b.position.x, b.position.z, b.lastHitter, 7.0);
            b.plantMine = false;
          }
          if (b.special === 'ice_slice') {
            this.sceneMgr.addIceZone(
              b.position.x,
              b.position.z,
              b.frostBig ? 2.85 : 1.65,
              b.lastHitter,
              b.frostBig ? 6.5 : 4.0,
              false,
            );
          } else if (b.special === 'ice_ult') {
            this.sceneMgr.addIceZone(b.position.x, b.position.z, 3.8, b.lastHitter, 6.0, true);
            this.audio.playIceShatter();
            this.sceneMgr.spawnShockwave(b.position, 0x38bdf8, 4.0, true);
            this.sceneMgr.spawnBurst(b.position, 0x7dd3fc, 24, 7);
            // 冰川爆裂落地范围溅射冻结
            if (Math.hypot(targetPlayer.x - b.position.x, targetPlayer.z - b.position.z) <= 2.9) {
              targetPlayer.frozenTimer = Math.max(targetPlayer.frozenTimer, 1.4);
              targetPlayer.rig.playAnim('Frozen', 1.4);
              targetPlayer.rig.triggerHitFlash(0xbae6fd, 0.1);
              this.rumble.trigger(targetPlayer.lastInput.gamepadIndex, 'iceCrackle', 0.9);
            }
          } else if (b.special === 'meteor_ult') {
            this.sceneMgr.setMeteorWarning(false);
            this.sceneMgr.addCrater(b.position.x, b.position.z, 5.0);
            this.audio.playMeteorImpact();
            this.hitstopTimer = 0.1;
            this.shakeAmp = 0.48;
            this.sceneMgr.spawnShockwave(b.position, 0xf55b00, 4.2, true);
            this.sceneMgr.spawnBurst(b.position, 0xf55b00, 28, 9, 1.3);
            if (Math.hypot(targetPlayer.x - b.position.x, targetPlayer.z - b.position.z) <= 2.9) {
              targetPlayer.burnTimer = Math.max(targetPlayer.burnTimer, 2.2);
              targetPlayer.rig.triggerHitFlash(0xf55b00, 0.1);
              this.rumble.trigger(targetPlayer.lastInput.gamepadIndex, 'heavySmash', 0.95);
            }
          }
        } else if (b.bounceCount >= 2) {
          if (b.isDecoy) {
            b.active = false;
            b.mesh.visible = false;
            this.sceneMgr.spawnBurst(b.position, 0xd946ef, 10, 4.0);
            continue;
          }
          if (b.isBomb) {
            this.audio.playBombExplode();
            this.sceneMgr.spawnShockwave(b.position, 0xef4444, 3.6, true);
            this.sceneMgr.spawnBurst(b.position, 0xf97316, 28, 8);
          }
          if (this.handleTripleBurstMiss(b)) {
            if (this.roundEndTimer > 0) return;
            continue;
          }
          const loserIdx: PlayerIndex = b.position.z >= 0 ? 0 : 1;
          this.scorePoint(loserIdx === 0 ? 1 : 0, b.isBomb ? '炸弹落地爆炸！' : '得分！', loserIdx === 0 ? '#f55b00' : '#00d4ff');
          return;
        }
      }

      if (ev.outBackLine) {
        if (b.isDecoy) {
          b.active = false;
          b.mesh.visible = false;
          continue;
        }
        if (b.special === 'laser_ult') {
          this.sceneMgr.addLaserTrail(b.laserOrigin, b.position, 1.0);
          this.scorePoint(b.lastHitter, '激光贯穿得分！', '#00d4ff');
          return;
        }
        if (this.handleTripleBurstMiss(b)) {
          if (this.roundEndTimer > 0) return;
          continue;
        }
        const loserIdx: PlayerIndex = b.position.z >= 0 ? 0 : 1;
        this.scorePoint(loserIdx === 0 ? 1 : 0, '得分！', loserIdx === 0 ? '#f55b00' : '#00d4ff');
        return;
      }
    }
  }

  // 规则 A：连环三连发漏球结算（返回 true 表示已拦截处理）
  private handleTripleBurstMiss(b: TennisBall): boolean {
    if (b.burstRole === 'none' || !this.tripleBurst) return false;
    const tb = this.tripleBurst;
    b.active = false;
    b.mesh.visible = false;
    tb.missed++;
    tb.remaining--;
    const def = this.players[tb.defender];
    if (tb.missed >= 2) {
      const atkIdx = tb.attacker;
      this.tripleBurst = null;
      this.pendingDelayedBalls = [];
      this.scorePoint(atkIdx, '连环三连发击穿！', '#c084fc');
      return true;
    }
    def.energy = Math.max(0, def.energy - 15);
    this.audio.playParryFail();
    this.rumble.trigger(def.lastInput.gamepadIndex, 'lightTap', 0.85);
    if (tb.remaining > 0) {
      this.triggerCallout('漏接 1 颗!', '-15 能量 · 再漏 1 颗将丢分', '#fca5a5', 'rgba(153, 27, 27, 0.92)', 0.9);
      return true;
    }
    // 挡下 2/3 只漏最后 1 颗：惊险守住，续球继续对拉防死锁
    const defIdx = tb.defender;
    const atkIdx = tb.attacker;
    this.tripleBurst = null;
    this.showBanner('挡下 2/3 惊险守住！续球继续对拉', '#22c55e', 1.25);
    const lob = this.spawnBall();
    const oppSign = atkIdx === 0 ? 1 : -1;
    lob.launchArc({
      start: new THREE.Vector3(def.x, 1.35, def.z + (defIdx === 0 ? -0.6 : 0.6)),
      targetX: 0,
      targetZ: oppSign * AIM_DEFAULT_Z,
      duration: 1.15,
      arcHeight: 2.35,
      lastHitter: defIdx,
      special: 'normal',
      tier: this.getRallyTier(),
    });
    return true;
  }

  private scorePoint(winnerIdx: PlayerIndex, reason: string, color: string): void {
    if (this.tutorialActive && this.tutorialPhase === 'free_practice') {
      this.goldenZone = null;
      this.sceneMgr.setMeteorWarning(false);
      this.sceneMgr.setParryWindowIndicator(false);
      this.alertDefenderIndex = null;
      this.parryAlertProgress = 0;
      this.clearBalls();
      const p1 = this.players[0];
      const p2 = this.players[1];
      p2.frozenTimer = 0;
      p2.burnTimer = 0;
      p2.shockTimer = 0;
      p2.hitWallTimer = 0;
      const b = this.spawnBall();
      b.launchArc({
        start: new THREE.Vector3(p2.x, 1.35, p2.z + 0.6),
        targetX: p1.x * 0.5,
        targetZ: 6.8,
        duration: 1.25,
        arcHeight: 2.2,
        lastHitter: 1,
        special: 'normal',
        tier: 0,
      });
      p2.rig.playSwing('drive', this.handFor(p2, p2.x), true);
      p1.rig.playSplitStep();
      this.audio.playBounce(false);
      return;
    }

    if (this.ruleset === 'endless') {
      this.goldenZone = null;
      this.clearUltCinematic();
      this.sceneMgr.setMeteorWarning(false);
      this.sceneMgr.setParryWindowIndicator(false);
      this.alertDefenderIndex = null;
      this.parryAlertProgress = 0;
      if (winnerIdx === 0) {
        this.endlessScore += 150;
        this.serverIndex = 0;
        this.sceneMgr.triggerCrowdCheer(1.3);
        this.audio.playScore(true);
        this.showBanner('击穿陪练！+150 积分', '#4ade80', 1.2);
      } else {
        this.endlessLives = Math.max(0, this.endlessLives - 1);
        this.serverIndex = 1;
        this.audio.playParryFail();
        this.showBanner(`失误 · 剩余生命 ${this.endlessLives}`, '#ef4444', 1.25);
      }
      this.roundEndTimer = this.endlessLives <= 0 ? 0.95 : 1.0;
      this.emitHud();
      return;
    }

    const pts = this.courtEvent === 'double_point' ? 2 : 1;
    this.players[winnerIdx].score = Math.min(this.targetScore, this.players[winnerIdx].score + pts);
    this.totalPointsScored++;
    this.serverIndex = winnerIdx;
    this.players[winnerIdx].rig.playAnim('Win', 1.1);
    this.sceneMgr.triggerCrowdCheer(1.5);
    this.audio.playScore(winnerIdx === 0);
    this.audio.playCrowdCheer(false);
    this.scoreSlowmoTimer = 0.18;
    this.goldenZone = null;
    this.clearUltCinematic();
    this.sceneMgr.setMeteorWarning(false);
    this.sceneMgr.setParryWindowIndicator(false);
    this.alertDefenderIndex = null;
    this.parryAlertProgress = 0;
    this.showBanner(
      pts === 2 ? `P${winnerIdx + 1} 黄金双倍球 +2 分！` : `P${winnerIdx + 1} ${reason}`,
      pts === 2 ? '#facc15' : color,
      1.3,
    );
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
    if (this.ruleset === 'endless') {
      if (this.endlessLives <= 0) {
        this.finishMatch(1);
        return;
      }
      const hasUnownedEndless = CHIP_ORDER.some((id) => !this.players[0].chips.includes(id));
      if (hasUnownedEndless && this.endlessRallies - this.endlessLastChipRally >= 10) {
        this.endlessLastChipRally = this.endlessRallies;
        this.enterChipSelect();
        return;
      }
      this.prepareNextPoint();
      return;
    }

    if (this.players[0].score >= this.targetScore) {
      this.finishMatch(0);
      return;
    }
    if (this.players[1].score >= this.targetScore) {
      this.finishMatch(1);
      return;
    }

    const hasUnowned =
      CHIP_ORDER.some((id) => !this.players[0].chips.includes(id)) ||
      (this.playMode === '2p' && CHIP_ORDER.some((id) => !this.players[1].chips.includes(id)));
    if (this.ruleset === 'chaos' && hasUnowned && this.totalPointsScored - this.lastChipPoint >= 5) {
      this.lastChipPoint = this.totalPointsScored;
      this.enterChipSelect();
      return;
    }

    this.prepareNextPoint();
  }

  private finishMatch(winner: PlayerIndex): void {
    this.winnerIndex = winner;
    this.matchOverCursor = 1;
    this.screen = 'match_over';
    this.paused = false;
    this.clearUltCinematic();
    this.clearBalls();
    this.feverLevel = 0;
    this.sceneMgr.setFeverLevel(0);
    this.sceneMgr.setCourtEventVisual('none', 0);

    // 结算评级与本机最佳纪录持久化
    const prev = this.loadRecords();
    const isEndless = this.ruleset === 'endless';
    let isNewRecord = false;
    const nextRec: LocalRecords = { ...prev };
    if (this.matchMaxRally > nextRec.bestMaxRally) {
      nextRec.bestMaxRally = this.matchMaxRally;
      isNewRecord = true;
    }
    if (this.matchMaxSpeedKmh > nextRec.bestMaxSpeedKmh) {
      nextRec.bestMaxSpeedKmh = this.matchMaxSpeedKmh;
      isNewRecord = true;
    }
    if (isEndless && this.endlessScore > nextRec.bestEndlessScore) {
      nextRec.bestEndlessScore = this.endlessScore;
      isNewRecord = true;
    }
    this.saveRecords(nextRec);
    this.cachedRecords = nextRec;

    let gradeScore = 0;
    if (isEndless) {
      gradeScore = this.endlessScore / 35 + this.matchParryCount[0] * 18 + this.matchMaxSpeedKmh * 0.1;
    } else {
      gradeScore =
        (winner === 0 ? 45 : 15) +
        this.matchMaxRally * 3.5 +
        this.matchParryCount[0] * 16 +
        this.matchUltHits[0] * 10 +
        this.matchSmashCount[0] * 2 +
        Math.max(0, this.matchMaxSpeedKmh - 140) * 0.25;
    }
    const grade: 'S+' | 'S' | 'A' | 'B' =
      gradeScore >= 98 ? 'S+' : gradeScore >= 72 ? 'S' : gradeScore >= 46 ? 'A' : 'B';
    const gradeTitle =
      grade === 'S+'
        ? '超频球王'
        : grade === 'S'
          ? '火力压制'
          : grade === 'A'
            ? '节奏大师'
            : '潜力新星';

    this.matchStats = {
      maxRally: this.matchMaxRally,
      maxSpeedKmh: this.matchMaxSpeedKmh,
      parryCount: [this.matchParryCount[0], this.matchParryCount[1]],
      ultHits: [this.matchUltHits[0], this.matchUltHits[1]],
      smashCount: [this.matchSmashCount[0], this.matchSmashCount[1]],
      grade,
      gradeTitle,
      isNewRecord,
      bestMaxRally: nextRec.bestMaxRally,
      bestMaxSpeedKmh: nextRec.bestMaxSpeedKmh,
      bestEndlessScore: nextRec.bestEndlessScore,
      endlessScore: this.endlessScore,
      endlessRallies: this.endlessRallies,
      endlessWave: this.endlessWave,
      synergies: [getActiveSynergies(this.players[0].chips), getActiveSynergies(this.players[1].chips)],
    };

    this.players[winner].rig.playAnim('Win', 4.0);
    this.audio.playMatchWin();
    this.audio.playCrowdCheer(true);
    this.sceneMgr.triggerCrowdCheer(3.2);
    const champ = this.players[winner];
    this.sceneMgr.triggerConfetti(8.0, champ.x, champ.z);
    this.emitHud();
  }

  private enterChipSelect(): void {
    this.screen = 'chip_select';
    this.clearUltCinematic();
    this.clearBalls();
    this.chipSelectTimer = 10.0;
    this.chipPicked = [null, null];
    this.chipCursor = [0, 0];
    this.chipComebackTier = [this.computeComebackTier(0), this.computeComebackTier(1)];
    for (const idx of [0, 1] as PlayerIndex[]) {
      if ((idx === 0 || this.playMode === '2p') && this.chipComebackTier[idx] === 2 && this.players[idx].chips.length < CHIP_ORDER.length) {
        this.chipRerollsLeft[idx] += 1;
      }
    }

    this.chipChoices = [
      this.drawThreeChips(0, [], this.chipComebackTier[0]),
      this.drawThreeChips(1, [], this.chipComebackTier[1]),
    ];
    if (this.chipChoices[0].length === 0) this.chipPicked[0] = 'giant_racket';
    if (this.ruleset === 'endless') {
      this.chipPicked[1] = 'giant_racket';
    } else if (this.playMode === '1p') {
      const rank: Record<ChipRarity, number> = { prismatic: 3, gold: 2, silver: 1 };
      const aiChoices = this.chipChoices[1];
      if (aiChoices.length > 0) {
        const sorted = [...aiChoices].sort((a, b) => rank[CHIPS[b].rarity] - rank[CHIPS[a].rarity]);
        const aiPick = sorted[0];
        this.chipPicked[1] = aiPick;
        this.players[1].chips.push(aiPick);
        this.syncChipVisuals();
      } else {
        this.chipPicked[1] = 'giant_racket';
      }
    } else if (this.chipChoices[1].length === 0) {
      this.chipPicked[1] = 'giant_racket';
    }
    if (this.chipPicked[0] !== null && this.chipPicked[1] !== null) {
      this.screen = 'playing';
      this.prepareNextPoint();
      return;
    }
    const maxHumanTier = this.playMode === '2p' ? Math.max(this.chipComebackTier[0], this.chipComebackTier[1]) : this.chipComebackTier[0];
    if (maxHumanTier === 2) {
      this.showBanner('绝境翻盘加成触发！必出棱彩 + 送 1 次刷新！', '#ec4899', 1.8);
    } else if (maxHumanTier === 1) {
      this.showBanner('逆风翻盘加成触发！保底高稀有海克斯！', '#f59e0b', 1.6);
    } else {
      this.showBanner('超频海克斯三选一！（本局不重复）', '#c084fc', 1.4);
    }
    this.emitHud();
  }

  private updateChipSelect(dt: number, inputs: [PlayerInputSnapshot, PlayerInputSnapshot]): void {
    this.chipSelectTimer -= dt;
    const handle = (idx: PlayerIndex, inp: PlayerInputSnapshot) => {
      if (this.chipPicked[idx] !== null) return;
      const len = Math.max(1, this.chipChoices[idx].length);
      if (this.chipCursor[idx] >= len) this.chipCursor[idx] = 0;
      if (inp.dpadLeft) {
        this.chipCursor[idx] = (this.chipCursor[idx] + len - 1) % len;
        this.audio.playUiSelect();
        this.emitHud();
      } else if (inp.dpadRight) {
        this.chipCursor[idx] = (this.chipCursor[idx] + 1) % len;
        this.audio.playUiSelect();
        this.emitHud();
      } else if (inp.buttonYPressed || inp.buttonXPressed) {
        this.rerollChips(idx);
      } else if (inp.buttonAPressed) {
        const chosen = this.chipChoices[idx][this.chipCursor[idx]];
        if (chosen) this.pickChip(idx, chosen);
      }
    };
    handle(0, inputs[0]);
    if (this.playMode === '2p') handle(1, inputs[1]);

    if (this.chipSelectTimer <= 0) {
      for (const idx of [0, 1] as PlayerIndex[]) {
        if (this.chipPicked[idx] === null) {
          const fallback =
            this.chipChoices[idx][this.chipCursor[idx]] ??
            this.chipChoices[idx][0] ??
            CHIP_ORDER.find((id) => !this.players[idx].chips.includes(id));
          if (fallback) {
            this.pickChip(idx, fallback);
          } else {
            this.chipPicked[idx] = 'giant_racket';
            this.checkFinishChipSelect();
          }
        }
      }
    }
  }

  private checkFinishChipSelect(): void {
    if (this.chipPicked[0] !== null && this.chipPicked[1] !== null) {
      this.screen = 'playing';
      this.prepareNextPoint();
      this.showBanner('芯片已装备！继续对局', '#22c55e', 1.0);
    }
  }

  private computeStandardCamera(idx: PlayerIndex, outPos: THREE.Vector3, outLook: THREE.Vector3): void {
    const p = this.players[idx];
    if (idx === 0) {
      outPos.set(p.x * 0.42, 7.6, 16.4);
      outLook.set(p.x * 0.25, 0.7, -1.2);
    } else {
      outPos.set(p.x * 0.42, 7.6, -16.4);
      outLook.set(p.x * 0.25, 0.7, 1.2);
    }
  }

  // 第三人称电影级必杀特写镜头（后侧斜角拉近聚能 + 发射瞬间过肩动态推拉，完整展示 3D 角色动作）
  private computeFpvTarget(owner: FighterState, releasePush: number, outPos: THREE.Vector3, outLook: THREE.Vector3): void {
    const fwd = owner.idx === 0 ? -1 : 1;
    const sideSign = owner.x >= 0 ? -1 : 1;
    const sideOffset = sideSign * (2.25 - releasePush * 1.15);
    const backDist = 3.85 + releasePush * 1.15;
    const camY = 1.48 + releasePush * 0.62;
    outPos.set(owner.x + sideOffset, camY, owner.z - fwd * backDist);
    const lookX = THREE.MathUtils.lerp(owner.x, owner.aimX, 0.28 + releasePush * 0.16);
    const lookZ = THREE.MathUtils.lerp(owner.z + fwd * 1.8, owner.aimZ, 0.34 + releasePush * 0.22);
    outLook.set(lookX, 1.06, lookZ);
  }

  private updateCameras(dt: number): void {
    this.shakeAmp = Math.max(0, this.shakeAmp - dt * 1.4);
    const sx = (Math.random() - 0.5) * this.shakeAmp * 0.9;
    const sy = (Math.random() - 0.5) * this.shakeAmp * 0.6;

    if (this.posePreviewState?.active) {
      const dist = 3.25;
      if (this.posePreviewState.view === 'side') {
        // 角色面向 +Z，右手位于 -X；侧视相机停在 -X 正交 90° 清晰拍出持拍侧全身
        this.cam1.position.set(-dist, 1.08, 2.2);
      } else {
        this.cam1.position.set(0, 1.08, 2.2 + dist);
      }
      this.cam1.lookAt(0, 0.92, 2.2);
      this.cam1.fov = 39;
      return;
    }

    if (this.previewModelsMode) {
      this.cam1.position.set(0, 1.85, 8.5);
      this.cam1.lookAt(0, 0.85, 2.2);
      this.cam1.fov = 38;
      return;
    }

    if (this.screen === 'home' || this.screen === 'onboarding') {
      const t = performance.now() * 0.00028;
      this.cam1.position.set(-1.35 + Math.sin(t) * 0.65, 2.05 + Math.sin(t * 0.7) * 0.1, 10.6 + Math.cos(t) * 0.45);
      this.cam1.lookAt(0.45, 0.96, 2.4);
      this.cam1.fov = 39;
      return;
    }

    if (this.screen === 'match_over' && this.winnerIndex !== null) {
      const w = this.players[this.winnerIndex];
      const a = performance.now() * 0.00045;
      const dist = 4.6;
      const dir = this.winnerIndex === 0 ? 1 : -1;
      // 冠军位于画面左侧黄金展示位，右侧留给战报卡片，彩带清晰环绕
      this.cam1.position.set(w.x + Math.sin(a) * 1.45, 1.85, w.z + dir * dist);
      this.cam1.lookAt(w.x + 1.55, 0.92, w.z);
      this.cam1.fov = 42;
      this.cam2.position.copy(this.cam1.position);
      this.cam2.lookAt(w.x + 1.55, 0.92, w.z);
      this.cam2.fov = 42;
      return;
    }

    if (this.screen === 'ready') {
      const is2p = this.playMode === '2p';
      const dist = is2p ? 5.9 : 5.7;
      const camY = 1.62;
      const lookY = is2p ? 0.58 : 0.44;
      const fov = is2p ? 46 : 44;

      this.cam1.position.set(0, camY, 7.8 + dist);
      this.cam1.lookAt(0, lookY, 7.8);
      this.cam1.fov = fov;

      this.cam2.position.set(0, camY, -7.8 - dist);
      this.cam2.lookAt(0, lookY, -7.8);
      this.cam2.fov = fov;
      return;
    }

    const updateSingleCam = (idx: PlayerIndex, cam: THREE.PerspectiveCamera) => {
      const p = this.players[idx];
      const stdPos = new THREE.Vector3();
      const stdLook = new THREE.Vector3();
      this.computeStandardCamera(idx, stdPos, stdLook);

      const cin = this.ultCinematic;
      const useFpvForThisCam = !!cin?.active && cin.owner === idx && !(this.playMode === '1p' && idx === 1);

      if (useFpvForThisCam && cin) {
        if (cin.phase === 'intro') {
          const ease = smoothstep(cin.timer / ULT_INTRO_S);
          this.computeFpvTarget(p, 0, this.tmpCamPos, this.tmpCamLook);
          cam.position.lerpVectors(cin.startCamPos, this.tmpCamPos, ease);
          cam.position.x += sx * 0.35;
          cam.position.y += sy * 0.35;
          const look = this.tmpVec.lerpVectors(cin.startCamLook, this.tmpCamLook, ease);
          cam.lookAt(look);
          cam.fov = THREE.MathUtils.lerp(cin.startCamFov, 42, ease);
          return;
        }
        if (cin.phase === 'channel') {
          const channelDur = cin.fromMotion ? ULT_CHANNEL_MOTION_S : ULT_CHANNEL_STICK_S;
          const prog = Math.min(1, cin.timer / channelDur);
          this.computeFpvTarget(p, prog * 0.22, this.tmpCamPos, this.tmpCamLook);
          const jitter = 0.02 + prog * 0.025;
          cam.position.set(
            this.tmpCamPos.x + (Math.random() - 0.5) * jitter,
            this.tmpCamPos.y + (Math.random() - 0.5) * jitter,
            this.tmpCamPos.z,
          );
          cam.lookAt(this.tmpCamLook);
          cam.fov = THREE.MathUtils.lerp(42, 37, prog);
          return;
        }
        if (cin.phase === 'release') {
          const prog = Math.min(1, cin.timer / ULT_RELEASE_S);
          const punch = Math.sin(prog * Math.PI);
          this.computeFpvTarget(p, 0.35 + punch * 0.65, this.tmpCamPos, this.tmpCamLook);
          cam.position.set(this.tmpCamPos.x + sx * 0.45, this.tmpCamPos.y + sy * 0.45, this.tmpCamPos.z);
          cam.lookAt(this.tmpCamLook);
          cam.fov = 42 + punch * 13;
          return;
        }
        // recover：第一视角平滑退回标准对局俯视角
        const ease = smoothstep(cin.timer / ULT_RECOVER_S);
        cam.position.lerpVectors(cin.fpvEndPos, stdPos, ease);
        cam.position.x += sx;
        cam.position.y += sy;
        const look = this.tmpVec.lerpVectors(cin.fpvEndLook, stdLook, ease);
        cam.lookAt(look);
        cam.fov = THREE.MathUtils.lerp(cin.fpvEndFov, 48, ease) - p.fovPunch * 5.5;
        return;
      }

      cam.position.set(stdPos.x + sx, stdPos.y + sy, stdPos.z);
      cam.lookAt(stdLook);
      cam.fov = 48 - p.fovPunch * 5.5;
    };

    updateSingleCam(0, this.cam1);
    updateSingleCam(1, this.cam2);
  }

  private isMatchPointNow(): boolean {
    if (this.tutorialActive || this.ruleset === 'endless' || this.targetScore <= 1) return false;
    return this.players[0].score === this.targetScore - 1 || this.players[1].score === this.targetScore - 1;
  }

  private getUltCinematicHud(): UltCinematicHUD | null {
    const cin = this.ultCinematic;
    if (!cin || !cin.active) return null;
    const owner = this.players[cin.owner];
    let dur = ULT_INTRO_S;
    if (cin.phase === 'channel') dur = cin.fromMotion ? ULT_CHANNEL_MOTION_S : ULT_CHANNEL_STICK_S;
    else if (cin.phase === 'release') dur = ULT_RELEASE_S;
    else if (cin.phase === 'recover') dur = ULT_RECOVER_S;
    return {
      active: true,
      owner: cin.owner,
      charId: owner.charId,
      phase: cin.phase,
      progress: Math.min(1, cin.timer / Math.max(0.01, dur)),
    };
  }

  private emitHud(): void {
    const activeBomb = this.balls.find((b) => b.active && b.isBomb);
    const makePlayerHud = (idx: PlayerIndex) => {
      const p = this.players[idx];
      const chipStacks: Partial<Record<ChipId, number>> = {};
      for (const c of p.chips) {
        chipStacks[c] = (chipStacks[c] ?? 0) + 1;
      }
      let debuffType: DebuffType = 'none';
      let debuffTimer = 0;
      if (p.frozenTimer > 0) {
        debuffType = 'frozen';
        debuffTimer = p.frozenTimer;
      } else if (p.shockTimer > 0) {
        debuffType = 'shock';
        debuffTimer = p.shockTimer;
      } else if (p.burnTimer > 0) {
        debuffType = 'burn';
        debuffTimer = p.burnTimer;
      } else if (p.slimeTimer > 0) {
        debuffType = 'slime';
        debuffTimer = p.slimeTimer;
      }
      return {
        charId: p.charId,
        score: p.score,
        energy: p.energy,
        heat: 0,
        overheated: false,
        overheatTimer: 0,
        debuffType,
        debuffTimer,
        parryWindowActive: p.parryWindowActive,
        parryProgress: p.parryProgress,
        chips: p.chips.slice(),
        chipStacks,
        synergies: getActiveSynergies(p.chips),
        controlMode: p.controlMode,
        motionSensitivity: p.motionSensitivity,
        ready: p.ready,
        input: p.lastInput,
        ultReady: p.energy >= 100,
        frogDiveReady: p.charId === 'frog' && p.diveCooldown <= 0,
        statusTag: p.statusTag,
        isAi: this.playMode === '1p' && idx === 1,
      };
    };

    this.onHudUpdate({
      screen: this.screen,
      onboardingCursor: this.onboardingCursor,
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
      tutorial: this.getTutorialHudState(),
      energyPops: this.energyPops.map((e) => ({ ...e })),
      alertDefenderIndex: this.alertDefenderIndex,
      parryAlertProgress: this.parryAlertProgress,
      bulletTimeActive: !!this.ultCinematic?.active && (this.ultCinematic.phase === 'intro' || this.ultCinematic.phase === 'channel'),
      ultCinematic: this.getUltCinematicHud(),
      bombCountdown: activeBomb ? Math.max(0, activeBomb.bombTimer) : null,
      chipSelectTimer: Math.max(0, this.chipSelectTimer),
      chipChoices: [this.chipChoices[0].slice(), this.chipChoices[1].slice()],
      chipCursor: [this.chipCursor[0], this.chipCursor[1]],
      chipPicked: [this.chipPicked[0], this.chipPicked[1]],
      chipRerollsLeft: [this.chipRerollsLeft[0], this.chipRerollsLeft[1]],
      chipComebackTier: [this.chipComebackTier[0], this.chipComebackTier[1]],
      chronoActive: this.players[0].chronoTimer > 0 || this.players[1].chronoTimer > 0,
      courtTheme: this.courtTheme,
      courtEvent: this.courtEvent,
      courtWindDir: this.courtWindDir,
      lastSpeedKmh: this.lastSpeedKmh,
      lastSpeedHot: this.lastSpeedHot,
      lastSpeedSeq: this.lastSpeedSeq,
      feverLevel: this.feverLevel,
      endlessLives: this.endlessLives,
      endlessScore: this.endlessScore,
      endlessWave: this.endlessWave,
      endlessRallies: this.endlessRallies,
      matchStats: this.matchStats,
      readyFocusRow: [this.readyFocusRow[0], this.readyFocusRow[1]],
      matchOverCursor: this.matchOverCursor,
      isMatchPoint: this.isMatchPointNow(),
      localRecords: { ...this.cachedRecords },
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
        pauseCursor: this.pauseCursor,
        muted: this.audio.isMuted(),
        readyFocusRow: [this.readyFocusRow[0], this.readyFocusRow[1]],
        matchOverCursor: this.matchOverCursor,
        homeCursor: this.homeCursor,
        chipCursor: [this.chipCursor[0], this.chipCursor[1]],
        fps: this.fpsValue,
        rally: this.rallyCount,
        p1Score: this.players[0].score,
        p2Score: this.players[1].score,
        p1Pos: { x: this.players[0].x, z: this.players[0].z },
        p1Aim: { x: this.players[0].aimX, z: this.players[0].aimZ },
        p1RacketScale: this.players[0].rig.getRacketScale(),
        p1SweetRadius: this.getSweetRadius(this.players[0]),
        p1Chips: this.players[0].chips.slice(),
        chipComebackTier: [this.chipComebackTier[0], this.chipComebackTier[1]],
        chipRerollsLeft: [this.chipRerollsLeft[0], this.chipRerollsLeft[1]],
        chipChoices: [this.chipChoices[0].slice(), this.chipChoices[1].slice()],
        courtTheme: this.courtTheme,
        courtEvent: this.courtEvent,
        feverLevel: this.feverLevel,
        endlessLives: this.endlessLives,
        endlessScore: this.endlessScore,
        endlessWave: this.endlessWave,
        endlessRallies: this.endlessRallies,
        pendingDelayedCount: this.pendingDelayedBalls.length,
        tripleBurst: this.tripleBurst ? { ...this.tripleBurst } : null,
        matchStats: this.matchStats,
        ultCinematic: this.getUltCinematicHud(),
        tutorialActive: this.tutorialActive,
        tutorialStep: this.tutorialActive ? this.tutorialPhase : null,
        tutorialMaskOpen: this.tutorialMaskOpen,
        modelsLoaded: { ...this.modelRepo.loadedMap },
      }),
      enterReady: (mode: PlayMode) => this.enterReady(mode),
      startMatch: () => this.startMatch(),
      startTutorial: () => this.startTutorial(),
      skipTutorial: (goToReady?: boolean) => this.skipTutorial(goToReady),
      switchPracticeCharacter: (c: CharacterId) => this.switchPracticeCharacter(c),
      togglePause: () => this.togglePause(),
      setRuleset: (r: Ruleset) => this.setRuleset(r),
      setCharacter: (idx: PlayerIndex, c: CharacterId) => this.selectCharacter(idx, c),
      setControlMode: (idx: PlayerIndex, m: ControlMode) => this.setControlMode(idx, m),
      setEnergy: (idx: PlayerIndex, val: number) => {
        this.players[idx].energy = Math.max(0, Math.min(100, val));
        this.emitHud();
      },
      setScores: (s0: number, s1: number) => {
        this.players[0].score = Math.max(0, Math.floor(s0));
        this.players[1].score = Math.max(0, Math.floor(s1));
        this.totalPointsScored = this.players[0].score + this.players[1].score;
        this.sceneMgr.updateScoreboard(
          this.players[0].score,
          this.players[1].score,
          this.rallyCount,
          this.isMatchPointNow() ? '决胜赛点' : '超频网球',
        );
        this.emitHud();
      },
      openChipSelect: (mode?: PlayMode) => {
        if (mode) this.playMode = mode;
        this.ruleset = 'chaos';
        this.enterChipSelect();
      },
      setChipCursor: (idx: PlayerIndex, cursor: number) => this.setChipCursor(idx, cursor),
      rerollChips: (idx: PlayerIndex) => this.rerollChips(idx),
      grantChips: (idx: PlayerIndex, ids: ChipId[]) => {
        this.players[idx].chips = Array.from(new Set(ids));
        this.syncChipVisuals();
        this.emitHud();
      },
      setCourtTheme: (t: CourtThemeId) => this.setCourtTheme(t),
      setCourtEvent: (ev: CourtEventType, windDir: -1 | 0 | 1 = 1) => {
        this.courtEvent = ev;
        this.courtWindDir = ev === 'crosswind' ? windDir : 0;
        this.sceneMgr.setCourtEventVisual(this.courtEvent, this.courtWindDir);
        this.emitHud();
      },
      startEndless: () => {
        this.ruleset = 'endless';
        this.playMode = '1p';
        this.startMatch();
      },
      damageEndlessLife: () => this.scorePoint(1, '测试失误', '#ef4444'),
      forceMatchOver: (winner: PlayerIndex = 0) => {
        this.matchMaxRally = Math.max(this.matchMaxRally, 14);
        this.matchMaxSpeedKmh = Math.max(this.matchMaxSpeedKmh, 248);
        this.matchParryCount[0] = Math.max(this.matchParryCount[0], 3);
        this.matchUltHits[0] = Math.max(this.matchUltHits[0], 2);
        this.matchSmashCount[0] = Math.max(this.matchSmashCount[0], 9);
        this.finishMatch(winner);
      },
      getActiveSynergies: (idx: PlayerIndex) => getActiveSynergies(this.players[idx].chips),
      getPendingDelayedCount: () => this.pendingDelayedBalls.length,
      getTripleBurstState: () => (this.tripleBurst ? { ...this.tripleBurst } : null),
      triggerTripleBurstTest: () => {
        // 触发 P1 重扣测试连环三连发（规则 A）
        this.waitingForServe = false;
        this.clearBalls();
        this.players[0].tripleBallUsedThisPoint = false;
        const b = this.spawnBall();
        b.position.set(this.players[0].x, 1.35, this.players[0].z - 0.5);
        b.lastHitter = 1;
        b.hitCooldown = 0;
        this.executeSwing(this.players[0], 'right', 0.92, false, true);
        const firstRun = { pending: this.pendingDelayedBalls.length, tb: this.tripleBurst ? { ...this.tripleBurst } : null };
        // 同分再重扣一次应不再重复入队
        const b2 = this.spawnBall();
        b2.position.set(this.players[0].x, 1.35, this.players[0].z - 0.5);
        b2.lastHitter = 1;
        b2.hitCooldown = 0;
        this.executeSwing(this.players[0], 'right', 0.92, false, true);
        return { firstRun, secondPending: this.pendingDelayedBalls.length };
      },
      simulateBurstMiss: (times: number) => {
        for (let i = 0; i < times; i++) {
          if (!this.tripleBurst) break;
          const b = this.spawnBall();
          b.burstRole = i === 2 ? 'final' : 'shatter';
          this.handleTripleBurstMiss(b);
        }
        return {
          p1Score: this.players[0].score,
          p2Score: this.players[1].score,
          p2Energy: this.players[1].energy,
          roundEndTimer: this.roundEndTimer,
          tb: this.tripleBurst ? { ...this.tripleBurst } : null,
        };
      },
      scorePointForTest: (winner: PlayerIndex) => this.scorePoint(winner, '测试得分', '#facc15'),
      injectGamepadPress: (
        idx: PlayerIndex,
        btn: 'up' | 'down' | 'left' | 'right' | 'a' | 'b' | 'x' | 'y' | 'lb' | 'rb' | 'start' | 'back',
      ) => {
        const mk = (active: boolean): PlayerInputSnapshot => {
          const inp = emptyInput();
          if (!active) return inp;
          if (btn === 'up') inp.dpadUp = true;
          else if (btn === 'down') inp.dpadDown = true;
          else if (btn === 'left') inp.dpadLeft = true;
          else if (btn === 'right') inp.dpadRight = true;
          else if (btn === 'a') inp.buttonAPressed = true;
          else if (btn === 'b') inp.buttonBPressed = true;
          else if (btn === 'x') inp.buttonXPressed = true;
          else if (btn === 'y') inp.buttonYPressed = true;
          else if (btn === 'lb') inp.buttonLBPressed = true;
          else if (btn === 'rb') inp.buttonRBPressed = true;
          else if (btn === 'start') inp.buttonStartPressed = true;
          else if (btn === 'back') inp.buttonBackPressed = true;
          return inp;
        };
        const pair: [PlayerInputSnapshot, PlayerInputSnapshot] = [mk(idx === 0), mk(idx === 1)];
        if (this.screen === 'chip_select') {
          this.updateChipSelect(0.016, pair);
        } else {
          this.handleUiInput(pair);
        }
      },
      testFrogDive: () => {
        this.waitingForServe = false;
        this.bannerTimer = 0;
        this.bannerText = '';
        this.clearBalls();
        this.selectCharacter(0, 'frog');
        this.players[0].diveCooldown = 0;
        this.players[0].diveFlightTimer = 0;
        this.players[0].lastSwingAtMs = 0;
        this.players[0].energy = 0;
        this.players[0].x = -0.8;
        this.players[0].z = 7.4;
        const b = this.spawnBall();
        // 故意放在 1.8m（旧版甜区内根本无法触发的距离），验证新版必触发飞扑
        b.position.set(1.0, 1.2, 7.2);
        b.lastHitter = 1;
        b.hitCooldown = 0;
        b.special = 'normal';
        this.executeSwing(this.players[0], 'right', 0.7, false, true);
        return {
          p1X: this.players[0].x,
          diveEndX: this.players[0].diveEndX,
          diveFlightTimer: this.players[0].diveFlightTimer,
          p1Energy: this.players[0].energy,
          diveCd: this.players[0].diveCooldown,
          ballSpecial: b.special,
        };
      },
      testWhaleUltSmooth: () => {
        this.waitingForServe = false;
        this.clearBalls();
        this.selectCharacter(1, 'whale');
        this.players[0].x = 0.0;
        this.players[0].z = 7.4;
        const b = this.spawnBall();
        b.launchArc({
          start: new THREE.Vector3(0, 1.4, -7.2),
          targetX: 0.0,
          targetZ: 7.4,
          duration: 0.88,
          arcHeight: 3.1,
          lastHitter: 1,
          special: 'whale_ult',
          tier: 3,
          whaleUlt: true,
        });
        // 推进到过网悬停起点
        let hoverStarted = false;
        let maxStepJump = 0;
        for (let i = 0; i < 60 && !hoverStarted; i++) {
          const ev = b.step(0.016);
          if (ev.whaleHoverStart) {
            hoverStarted = true;
            const oppRef = this.players[0];
            const goRight = oppRef.x <= 0;
            const lockX = oppRef.x + (goRight ? 1.85 : -1.85);
            b.targetPos.x = Math.max(-(AIM_MAX_X - 0.4), Math.min(AIM_MAX_X - 0.4, lockX));
          }
        }
        const distFromDef = Math.abs(b.targetPos.x - this.players[0].x);
        let diveLaunched = false;
        for (let i = 0; i < 60; i++) {
          const prevX = b.position.x;
          const prevZ = b.position.z;
          const ev = b.step(0.016);
          const jump = Math.hypot(b.position.x - prevX, b.position.z - prevZ);
          if (jump > maxStepJump) maxStepJump = jump;
          if (ev.whaleDiveLaunch) diveLaunched = true;
          if (b.postBounce) break;
        }
        return { hoverStarted, diveLaunched, distFromDef, maxStepJump, targetX: b.targetPos.x };
      },
      testWhalePredict: () => {
        this.waitingForServe = false;
        this.clearBalls();
        this.selectCharacter(0, 'whale');
        this.players[0].energy = 0;
        this.players[0].x = 0.0;
        this.players[0].z = 7.2;
        const b = this.spawnBall();
        b.launchArc({
          start: new THREE.Vector3(0, 1.4, -6.5),
          targetX: 0.1,
          targetZ: 7.1,
          duration: 0.9,
          arcHeight: 2.2,
          lastHitter: 1,
          special: 'normal',
          tier: 0,
          isGhost: true,
        });
        b.position.set(0.1, 1.2, 7.1);
        b.hitCooldown = 0;
        this.executeSwing(this.players[0], 'right', 0.7, false, true);
        return { p1Energy: this.players[0].energy, ballDuration: b.duration };
      },
      testCharUlt: (charId: CharacterId) => {
        this.waitingForServe = false;
        this.clearBalls();
        this.selectCharacter(0, charId);
        const b = this.spawnBall();
        b.position.set(0, 1.35, 6.8);
        b.lastHitter = 1;
        b.hitCooldown = 0;
        this.fireUltimateBall(this.players[0], this.players[1]);
        return { special: b.special, frogUlt: b.frogUlt, whaleUlt: b.whaleUlt };
      },
      chipMeta: CHIPS,
      posePreview: (
        charId: CharacterId,
        clip: string | null,
        t = 0,
        view: 'front' | 'side' = 'front',
        ultReady = false,
      ) => {
        if (clip === null) {
          if (this.posePreviewState) {
            const st = this.posePreviewState;
            this.posePreviewState = null;
            this.screen = st.savedScreen;
            this.players[0].charId = st.savedP1Char;
            this.players[0].rig.setCharacter(st.savedP1Char);
            this.modelRepo.applyIfLoaded(this.players[0].rig);
            this.players[0].rig.freezePoseForPreview(null);
            this.players[1].charId = st.savedP2Char;
            this.players[1].rig.setCharacter(st.savedP2Char);
            this.modelRepo.applyIfLoaded(this.players[1].rig);
            this.players[1].rig.root.visible = st.savedP2Visible;
            const uiLayer = document.getElementById('ui-root');
            if (uiLayer) uiLayer.style.visibility = '';
            this.emitHud();
          }
          return { active: false };
        }
        if (!this.posePreviewState) {
          this.posePreviewState = {
            active: true,
            charId,
            clip,
            t,
            view,
            ultReady,
            savedScreen: this.screen,
            savedP1Char: this.players[0].charId,
            savedP2Char: this.players[1].charId,
            savedP2Visible: this.players[1].rig.root.visible,
          };
          const uiLayer = document.getElementById('ui-root');
          if (uiLayer) uiLayer.style.visibility = 'hidden';
        }
        const st = this.posePreviewState;
        st.charId = charId;
        st.clip = clip;
        st.t = t;
        st.view = view;
        st.ultReady = ultReady;
        if (this.players[0].charId !== charId) {
          this.players[0].charId = charId;
          this.players[0].rig.setCharacter(charId);
          this.modelRepo.applyIfLoaded(this.players[0].rig);
        }
        this.players[0].rig.root.visible = true;
        this.players[0].rig.root.position.set(0, 0, 2.2);
        this.players[0].rig.root.rotation.y = 0;
        this.players[0].rig.freezePoseForPreview(clip, t);
        this.players[1].rig.root.visible = false;
        this.bannerTimer = 0;
        this.bannerText = '';
        this.callout = null;
        this.sceneMgr.setJumbotronVisible(false);
        this.sceneMgr.clearRoundDecals();
        this.clearBalls();
        this.cam1.position.set(view === 'side' ? -3.25 : 0, 1.08, view === 'side' ? 2.2 : 5.45);
        this.cam1.lookAt(0, 0.92, 2.2);
        this.cam1.fov = 39;
        this.cam1.updateProjectionMatrix();
        return { active: true, charId, clip, t, view };
      },
      auditClipPenetration: (charId?: CharacterId) => {
        const list = charId ? [charId] : CHARACTER_ORDER;
        const savedChar = this.players[0].charId;
        const out: Record<string, ClipPenetrationEntry[]> = {};
        for (const c of list) {
          this.players[0].charId = c;
          this.players[0].rig.setCharacter(c);
          this.modelRepo.applyIfLoaded(this.players[0].rig);
          out[c] = this.players[0].rig.auditClipsPenetration();
        }
        this.players[0].charId = savedChar;
        this.players[0].rig.setCharacter(savedChar);
        this.modelRepo.applyIfLoaded(this.players[0].rig);
        return out;
      },
      refreshRecords: () => {
        this.cachedRecords = this.loadRecords();
        this.emitHud();
      },
      renderPosterDataUrl: () => renderMatchPosterDataUrl(this.buildLastHudStateForPoster()),
    };
  }

  private buildLastHudStateForPoster(): GameHUDState {
    return {
      screen: this.screen,
      onboardingCursor: this.onboardingCursor,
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
      tutorial: this.getTutorialHudState(),
      energyPops: [],
      alertDefenderIndex: this.alertDefenderIndex,
      parryAlertProgress: this.parryAlertProgress,
      bulletTimeActive: false,
      ultCinematic: null,
      bombCountdown: null,
      chipSelectTimer: 0,
      chipChoices: [[], []],
      chipCursor: [0, 0],
      chipPicked: [null, null],
      courtTheme: this.courtTheme,
      matchStats: this.matchStats,
      players: [
        {
          charId: this.players[0].charId,
          score: this.players[0].score,
          energy: this.players[0].energy,
          heat: 0,
          overheated: false,
          overheatTimer: 0,
          debuffType: 'none',
          debuffTimer: 0,
          parryWindowActive: false,
          parryProgress: 0,
          chips: this.players[0].chips.slice(),
          synergies: getActiveSynergies(this.players[0].chips),
          controlMode: this.players[0].controlMode,
          motionSensitivity: this.players[0].motionSensitivity,
          ready: true,
          input: this.players[0].lastInput,
          ultReady: false,
          statusTag: '',
          isAi: false,
        },
        {
          charId: this.players[1].charId,
          score: this.players[1].score,
          energy: this.players[1].energy,
          heat: 0,
          overheated: false,
          overheatTimer: 0,
          debuffType: 'none',
          debuffTimer: 0,
          parryWindowActive: false,
          parryProgress: 0,
          chips: this.players[1].chips.slice(),
          synergies: getActiveSynergies(this.players[1].chips),
          controlMode: this.players[1].controlMode,
          motionSensitivity: this.players[1].motionSensitivity,
          ready: true,
          input: this.players[1].lastInput,
          ultReady: false,
          statusTag: '',
          isAi: this.playMode === '1p',
        },
      ],
      connectedGamepads: this.inputMgr.getConnectedGamepadCount(),
      modelsLoaded: { ...this.modelRepo.loadedMap },
    };
  }
}
