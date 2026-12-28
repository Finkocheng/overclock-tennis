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
  totalSteps: number; // 6 + free_practice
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

export type PlayMode = '1p' | '2p';
export type Ruleset = 'classic' | 'chaos';
export type ControlMode = 'stick' | 'motion';
export type CharacterId = 'penguin' | 'lion' | 'mecha';
export type AiDifficulty = 'novice' | 'pro' | 'overclock';
export type ChipId = 'giant_racket' | 'triple_ball' | 'trigger_overload' | 'mega_bomb';
export type SwingSide = 'left' | 'right' | 'dual';
export type PlayerIndex = 0 | 1;
export type DebuffKind = 'none' | 'frozen' | 'burn_slow' | 'emp_slow';

export type AnimStateKey =
  | 'Idle'
  | 'Run'
  | 'ServeToss'
  | 'Charge_L'
  | 'Charge_R'
  | 'Swing_L'
  | 'Swing_R'
  | 'Counter'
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
export const SAFE_MARGIN = 0.35; // 普通球目标落点安全边距，避免新手误抽界外
export const AIM_MIN_Z = 2.0; // 2D 落点光标距球网最近距离（网前短球）
export const AIM_MAX_Z = HALF_L - SAFE_MARGIN; // 2D 落点光标最深底线距离
export const WALL_HALF_W = 7.4; // 侧墙/折射墙位置
export const BACK_WALL_Z = 13.8; // 后墙位置（烈焰大招拍墙落点）
export const PLAYER_RADIUS = 0.55;
export const BASE_SWEET_RADIUS = 2.05; // 高容错磁吸甜区基础半径

// 角色配置表（LT 切削 / RT 踩底暴扣 / 满能 LT+RT 第一视角超频必杀）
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
  passiveDepthRange: [number, number] | null; // null 表示非区间触发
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
    ultShort: '第一视角发射巨型冰棱球：未极限回击则冰冻定身 2.0s + 冻半场 6s',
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
    ultShort: '第一视角轰出预警陨石：未极限回击则轰飞拍墙 + 灼烧减速 3.5s 并炸坑',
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
    ultShort: '第一视角瞄准折线激光：未极限回击则电磁麻痹 + 减速 3.2s；被反制返能 20%',
    sweetMultiplier: 1.3,
    passiveDepthRange: null,
    moveSpeed: 7.3,
  },
};

export const CHARACTER_ORDER: CharacterId[] = ['penguin', 'lion', 'mecha'];

// 4 款超频芯片（全部支持重复抽取线性叠加）
export interface ChipSpec {
  id: ChipId;
  name: string;
  tag: string;
  desc: string;
  stackFormulaText: string;
  color: string;
}

export const CHIPS: Record<ChipId, ChipSpec> = {
  giant_racket: {
    id: 'giant_racket',
    name: '巨无霸拍',
    tag: '+25% 球拍/判定',
    desc: '球拍 3D 模型与接球判定半径同步 +25%（线性叠加：2 层 = +50%，3 层 = +75%）',
    stackFormulaText: '1 + 25% × 层数',
    color: '#22c55e',
  },
  triple_ball: {
    id: 'triple_ball',
    name: '多球分裂',
    tag: '+2 分裂球',
    desc: 'RT 踩底暴扣额外分裂 2 颗实体球（线性叠加：1 层 = 3 球，2 层 = 5 球，上限 7 球）',
    stackFormulaText: '1 + 2 × 层数（上限 7 球）',
    color: '#38bdf8',
  },
  trigger_overload: {
    id: 'trigger_overload',
    name: '扳机超载',
    tag: '+15% 暴扣球速',
    desc: 'RT 暴扣球速 +15%、额外 +5 能量并触发短顿帧击飞（线性叠加：2 层 = +30% 球速）',
    stackFormulaText: '球速 +15% × 层数，能量 +5 × 层数',
    color: '#f55b00',
  },
  mega_bomb: {
    id: 'mega_bomb',
    name: '巨型炸弹',
    tag: '炸弹加速叠加',
    desc: '每满 3 拍变身定时炸弹；叠加每层缩短引信 0.5s（最低 2.0s）且炸弹球速 +10%',
    stackFormulaText: '引信 4.0s - 0.5s×(层数-1)，球速 +10%×(层数-1)',
    color: '#ef4444',
  },
};

export const CHIP_ORDER: ChipId[] = ['giant_racket', 'triple_ball', 'trigger_overload', 'mega_bomb'];

export function getChipCount(chips: ChipId[], chipId: ChipId): number {
  let count = 0;
  for (let i = 0; i < chips.length; i++) {
    if (chips[i] === chipId) count++;
  }
  return count;
}

// 3 档单人 AI 配置
export interface AiConfig {
  id: AiDifficulty;
  name: string;
  speedRatio: number;
  reactionDelayMs: number;
  counterUltChance: number; // 面对必杀时的极限时机回击成功率
  mistakeAfterRally: number;
  aimAggressive: boolean;
}

export const AI_CONFIGS: Record<AiDifficulty, AiConfig> = {
  novice: {
    id: 'novice',
    name: '新手',
    speedRatio: 0.72,
    reactionDelayMs: 260,
    counterUltChance: 0.0,
    mistakeAfterRally: 5,
    aimAggressive: false,
  },
  pro: {
    id: 'pro',
    name: '进阶',
    speedRatio: 0.88,
    reactionDelayMs: 150,
    counterUltChance: 0.38,
    mistakeAfterRally: 14,
    aimAggressive: false,
  },
  overclock: {
    id: 'overclock',
    name: '超频',
    speedRatio: 1.0,
    reactionDelayMs: 80,
    counterUltChance: 0.72,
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
  debuffKind: DebuffKind;
  debuffLabel: string;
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
  alertDefenderIndex: PlayerIndex | null;
  parryInWindow: boolean;
  ultFpvOwner: PlayerIndex | null;
  ultFpvCharId: CharacterId | null;
  ultFpvActive: boolean;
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
