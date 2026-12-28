export type ScreenMode = 'onboarding' | 'home' | 'ready' | 'playing' | 'chip_select' | 'match_over';

export type TutorialStepId =
  | 'move'
  | 'aim'
  | 'slice_hit'
  | 'power_smash'
  | 'parry'
  | 'ultimate'
  | 'free_practice';

export interface TutorialHUDState {
  active: boolean;
  freePractice: boolean;
  maskOpen: boolean;
  step: TutorialStepId;
  stepIndex: number; // 1 ~ 7
  totalSteps: number; // 6 (spotlight steps) + free_practice
  title: string;
  padHint: string;
  kbHint: string;
  detail: string;
  spotX: number; // 0 ~ 100 (%)
  spotY: number; // 0 ~ 100 (%)
  spotRadius: number; // px
  highlightHud: boolean;
  showDepthMeter: boolean;
  targetMinDepth: number; // 0 ~ 1
  targetMaxDepth: number; // 0 ~ 1
  liveDepth: number; // 0 ~ 1
  cardAlign: 'left' | 'right' | 'center';
}

export interface EnergyPopItem {
  id: number;
  playerIdx: PlayerIndex;
  amount: number;
  label: string;
  xPct: number;
  yPct: number;
  remaining: number;
  duration: number;
  color: string;
}

export interface UltCutInState {
  playerIdx: PlayerIndex;
  charId: CharacterId;
  ultName: string;
  accentHex: string;
  phase: 'closeup' | 'fpv';
  progress: number; // 0 ~ 1
}

export type PlayMode = '1p' | '2p';
export type Ruleset = 'classic' | 'chaos';
export type ControlMode = 'stick' | 'motion';
export type CharacterId = 'penguin' | 'lion' | 'mecha';
export type AiDifficulty = 'novice' | 'pro' | 'overclock';
export type ChipId = 'giant_racket' | 'triple_ball' | 'trigger_overload' | 'mega_bomb';
export type SwingSide = 'left' | 'right' | 'dual';
export type PlayerIndex = 0 | 1;

export type AnimStateKey =
  | 'Idle'
  | 'Run'
  | 'ServeToss'
  | 'Charge_L'
  | 'Charge_R'
  | 'Swing_L'
  | 'Swing_R'
  | 'Block'
  | 'Dive_MissHand'
  | 'Frozen'
  | 'HitWall'
  | 'Shock'
  | 'Win';

// 球场核心尺寸常数（单位：米，Y 轴朝上，球网位于 z = 0）
export const COURT_W = 11.0; // 单侧有效宽度 [-5.5, 5.5]
export const HALF_W = COURT_W / 2;
export const COURT_L = 20.0; // 总长度 [-10.0, 10.0]
export const HALF_L = COURT_L / 2;
export const NET_H = 1.05;
export const SAFE_MARGIN = 0.3; // 普通球目标落点安全边距，避免新手误抽界外
export const WALL_HALF_W = 7.4; // 侧墙/折射墙位置
export const BACK_WALL_Z = 13.8; // 后墙位置（烈焰墨墨姬大招拍墙落点）
export const PLAYER_RADIUS = 0.55;
export const BASE_SWEET_RADIUS = 2.05; // 高容错磁吸甜区基础半径

// 角色配置表（LT 切削 / RT 踩底暴扣 / 满能 LT+RT 第一视角必杀）
export interface CharacterSpec {
  id: CharacterId;
  name: string;
  roleTag: string;
  primaryColor: number;
  secondaryColor: number;
  accentColor: number;
  accentHex: string;
  passiveName: string;
  passiveShort: string;
  ultName: string;
  ultShort: string;
  sweetMultiplier: number;
  passiveDepthRange: [number, number] | null;
  moveSpeed: number;
}

export const CHARACTERS: Record<CharacterId, CharacterSpec> = {
  penguin: {
    id: 'penguin',
    name: '极寒企鹅',
    roleTag: '控场打滑 · LT 切削',
    primaryColor: 0x1d4e89,
    secondaryColor: 0xf4f9ff,
    accentColor: 0x22d3ee,
    accentHex: '#22d3ee',
    passiveName: '冰霜切削',
    passiveShort: '按 LT 左扳机打出青蓝高弧切削球，落点生成反光冰面让对手惯性打滑',
    ultName: '绝对零度·冰川爆裂',
    ultShort: '巨型冰棱球：落地冻半场 6s / 未精确接中直接冻进大冰块定身',
    sweetMultiplier: 1.0,
    passiveDepthRange: null,
    moveSpeed: 7.4,
  },
  lion: {
    id: 'lion',
    name: '烈焰墨墨姬',
    roleTag: '暴力击飞 · RT 踩底',
    primaryColor: 0xd97706,
    secondaryColor: 0xfef3c7,
    accentColor: 0xf55b00,
    accentHex: '#f55b00',
    passiveName: '炽热爆抽',
    passiveShort: '按 RT 右扳机踩底（≥80%）打出低平重炮，球速 +15% 并震退对手',
    ultName: '陨石天降·破墙重炮',
    ultShort: '0.6s 红色预警砸地：炸出焦黑陨石坑 / 未精确接中轰飞拍上后墙',
    sweetMultiplier: 1.0,
    passiveDepthRange: [0.8, 1.0],
    moveSpeed: 7.2,
  },
  mecha: {
    id: 'mecha',
    name: '超频机甲',
    roleTag: '磁吸折线 · 体感之友',
    primaryColor: 0xeef2f7,
    secondaryColor: 0x475569,
    accentColor: 0x00d4ff,
    accentHex: '#00d4ff',
    passiveName: '磁力引力场',
    passiveShort: '常驻被动：磁吸接球判定半径扩大 30%，LT 切削与 RT 暴扣均更稳',
    ultName: '轨道激光·折线脉冲炮',
    ultShort: '3 倍球宽激光穿透、撞侧墙折射 1 次 / 未精确接中触发高压触电',
    sweetMultiplier: 1.3,
    passiveDepthRange: null,
    moveSpeed: 7.3,
  },
};

export const CHARACTER_ORDER: CharacterId[] = ['penguin', 'lion', 'mecha'];

// 4 款超频芯片（支持重复选取持续叠加）
export interface ChipSpec {
  id: ChipId;
  name: string;
  tag: string;
  desc: string;
  color: string;
}

export const CHIPS: Record<ChipId, ChipSpec> = {
  giant_racket: {
    id: 'giant_racket',
    name: '巨无霸拍',
    tag: '可叠加 · +25%范围',
    desc: '球拍与接球甜区大幅放大（首层 +40%，重复选取每层再 +25% 持续叠加）',
    color: '#22c55e',
  },
  triple_ball: {
    id: 'triple_ball',
    name: '三球齐发',
    tag: '可叠加 · 多球压迫',
    desc: 'RT≥80% 分裂为 3 球（叠层增至 4/5 球），漏掉任意 1 颗即判丢分清场',
    color: '#38bdf8',
  },
  trigger_overload: {
    id: 'trigger_overload',
    name: '扳机超载',
    tag: '可叠加 · 重击顿帧',
    desc: 'RT≥80% 触发顿帧 + 镜头回弹 + 必带击飞，叠层追加 +10% 球速与 +5 能量',
    color: '#f55b00',
  },
  mega_bomb: {
    id: 'mega_bomb',
    name: '巨型炸弹',
    tag: '可叠加 · 倒计时爆破',
    desc: '每满 3 拍变身 4s 引信炸弹，叠层缩短至每 2 拍触发且引信更短',
    color: '#ef4444',
  },
};

export const CHIP_ORDER: ChipId[] = ['giant_racket', 'triple_ball', 'trigger_overload', 'mega_bomb'];

// 3 档单人 AI 配置
export interface AiConfig {
  id: AiDifficulty;
  name: string;
  speedRatio: number;
  reactionDelayMs: number;
  parryUltChance: number;
  mistakeAfterRally: number;
  aimAggressive: boolean;
}

export const AI_CONFIGS: Record<AiDifficulty, AiConfig> = {
  novice: {
    id: 'novice',
    name: '新手',
    speedRatio: 0.72,
    reactionDelayMs: 260,
    parryUltChance: 0.0,
    mistakeAfterRally: 5,
    aimAggressive: false,
  },
  pro: {
    id: 'pro',
    name: '进阶',
    speedRatio: 0.88,
    reactionDelayMs: 150,
    parryUltChance: 0.35,
    mistakeAfterRally: 14,
    aimAggressive: false,
  },
  overclock: {
    id: 'overclock',
    name: '超频',
    speedRatio: 1.0,
    reactionDelayMs: 80,
    parryUltChance: 0.68,
    mistakeAfterRally: 99,
    aimAggressive: true,
  },
};

export const AI_ORDER: AiDifficulty[] = ['novice', 'pro', 'overclock'];

// 玩家硬件输入快照（用于游戏逻辑与硬件测试 HUD）
export interface Vec2 {
  x: number;
  y: number;
}

export interface PlayerInputSnapshot {
  source: 'gamepad' | 'keyboard' | 'none';
  gamepadIndex: number;
  gamepadName: string;
  rumbleSupported: boolean;
  ls: Vec2;
  rs: Vec2;
  lsTrail: Vec2[];
  rsTrail: Vec2[];
  lt: number;
  rt: number;
  flickSpeed: number; // 体感横向甩动速度（归一化）
  motionCalibrated: boolean;
  motionHintVisible: boolean;
  lastSampleLabel: string; // 如 "RT 96%"
  lastSampleAt: number; // performance.now()
  buttonAPressed: boolean;
  buttonBPressed: boolean;
  buttonLBPressed: boolean;
  buttonRBPressed: boolean;
  buttonStartPressed: boolean;
  dpadLeft: boolean;
  dpadRight: boolean;
  dpadUp: boolean;
  dpadDown: boolean;
  // 双轨扳机输出
  chargingSide: 'left' | 'right' | 'dual' | null;
  chargeDepth: number;
  dualHeld: boolean;
  motionCooldownLeft: number;
  // 瞬时动作事件（由 GameController 消费）
  swingTrigger: {
    side: SwingSide;
    depth: number;
    fromMotion: boolean;
    fromPeakSample: boolean;
    atMs: number;
  } | null;
  cancelToDual: boolean;
  releaseHit: {
    side: 'left' | 'right';
    depth: number;
  } | null;
}

export interface PlayerMatchConfig {
  charId: CharacterId;
  controlMode: ControlMode;
  motionSensitivity: number; // 0.5 ~ 2.0
  ready: boolean;
}

export interface PlayerRuntimeHUD {
  charId: CharacterId;
  score: number;
  energy: number; // 0 ~ 100
  chips: ChipId[];
  controlMode: ControlMode;
  motionSensitivity: number;
  ready: boolean;
  input: PlayerInputSnapshot;
  ultReady: boolean;
  statusTag: string;
  isAi: boolean;
}

export interface CalloutState {
  id: number;
  text: string;
  subText: string;
  color: string;
  accentBg: string;
  remaining: number;
  duration: number;
}

export interface GameHUDState {
  screen: ScreenMode;
  onboardingCursor: 0 | 1;
  homeCursor: 0 | 1 | 2;
  playMode: PlayMode;
  ruleset: Ruleset;
  targetScore: number;
  aiDifficulty: AiDifficulty;
  rallyCount: number;
  ballTier: number; // 0 普通 1 火焰 2 闪电 3 太阳陨石
  serverIndex: PlayerIndex;
  winnerIndex: PlayerIndex | null;
  paused: boolean;
  pauseCursor: number;
  muted: boolean;
  fps: number;
  bannerText: string;
  bannerColor: string;
  callout: CalloutState | null;
  showFirstMatchTip: boolean;
  firstMatchTipOpacity: number;
  tutorial: TutorialHUDState | null;
  energyPops: EnergyPopItem[];
  ultCutIn: UltCutInState | null;
  alertDefenderIndex: PlayerIndex | null;
  alertParryWindow: boolean;
  bulletTimeActive: boolean;
  bombCountdown: number | null;
  chipSelectTimer: number;
  chipChoices: [ChipId[], ChipId[]];
  chipCursor: [number, number];
  chipPicked: [ChipId | null, ChipId | null];
  players: [PlayerRuntimeHUD, PlayerRuntimeHUD];
  connectedGamepads: number;
  modelsLoaded: Record<CharacterId, boolean>;
}
