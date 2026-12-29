export type ScreenMode = 'onboarding' | 'home' | 'ready' | 'playing' | 'chip_select' | 'match_over';

export type TutorialStepId =
  | 'move'
  | 'aim'
  | 'slice_hit'
  | 'power_smash'
  | 'block'
  | 'parry'
  | 'ultimate'
  | 'free_practice';

export interface TutorialHUDState {
  active: boolean;
  freePractice: boolean;
  maskOpen: boolean;
  step: TutorialStepId;
  stepIndex: number; // 1 ~ 7
  totalSteps: number; // 6 (montage) + free_practice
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
export type DebuffType = 'none' | 'frozen' | 'burn' | 'shock';
export type UltCinematicPhase = 'none' | 'intro' | 'channel' | 'release' | 'recover';

export interface UltCinematicHUD {
  active: boolean;
  owner: PlayerIndex;
  charId: CharacterId;
  phase: Exclude<UltCinematicPhase, 'none'>;
  progress: number; // 0 ~ 1
}

export type AnimStateKey =
  | 'Idle'
  | 'Run'
  | 'ServeToss'
  | 'Charge_L'
  | 'Charge_R'
  | 'Swing_L'
  | 'Swing_R'
  | 'Block'
  | 'PerfectParry'
  | 'UltCharge'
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

// RS 2D 地面落点光标瞄准范围与移速常数（对方半场有效区域）
export const AIM_MAX_X = HALF_W - SAFE_MARGIN; // ±5.2m
export const AIM_MIN_Z = 1.6; // 网前短球最近落点深度
export const AIM_MAX_Z = HALF_L - SAFE_MARGIN; // 底线深球最远落点深度 (9.7m)
export const AIM_DEFAULT_Z = 6.2; // 默认落点深度
export const AIM_CURSOR_SPEED_X = 13.5; // 光标横向移动速度 (m/s)
export const AIM_CURSOR_SPEED_Z = 11.5; // 光标纵向移动速度 (m/s)

// 必杀技极窄窗口精确时机回击反制常数
export const PARRY_PERFECT_WINDOW_S = 0.18; // 180ms 极窄完美反制时间窗
export const PARRY_PERFECT_RADIUS = 1.35; // 精确回击距离甜心半径
export const PARRY_EARLY_LATE_RADIUS = 2.45; // 偏早/偏晚勉强接球触发负面效果半径
export const PARRY_WHIFF_COOLDOWN_S = 0.34; // 挥空硬直冷却，防连点糊弄极窄判定窗

// 超频乱斗同类卡牌线性叠加常数与工具函数
export const CHIP_RACKET_SCALE_STEP = 0.25; // 每张球拍增大卡模型与碰撞体积同步 +25%
export const CHIP_OVERLOAD_SPEED_STEP = 0.10; // 每张扳机超载卡暴扣球速 +10%

export function countChipStacks(chips: readonly ChipId[], id: ChipId): number {
  let count = 0;
  for (let i = 0; i < chips.length; i++) {
    if (chips[i] === id) count++;
  }
  return count;
}

export function getRacketScaleMultiplier(chips: readonly ChipId[]): number {
  return 1 + countChipStacks(chips, 'giant_racket') * CHIP_RACKET_SCALE_STEP;
}

export function getSweetRadiusMultiplier(chips: readonly ChipId[]): number {
  return 1 + countChipStacks(chips, 'giant_racket') * CHIP_RACKET_SCALE_STEP;
}

export function getTripleBallCount(chips: readonly ChipId[]): number {
  const stacks = countChipStacks(chips, 'triple_ball');
  return stacks > 0 ? Math.min(6, 2 + stacks) : 1;
}

export function getMegaBombRallyInterval(chips: readonly ChipId[]): number {
  const stacks = countChipStacks(chips, 'mega_bomb');
  return Math.max(1, 4 - stacks);
}

export function getMegaBombDuration(chips: readonly ChipId[]): number {
  const stacks = countChipStacks(chips, 'mega_bomb');
  return Math.max(2.0, 4.5 - stacks * 0.5);
}

// 角色配置表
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
  passiveDepthRange: [number, number] | null; // null 表示常驻被动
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
    ultShort: '巨型冰棱球：未精确时机回击将触发冰冻并结出冰面；极窄窗口精确回击可粉碎反制',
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
    ultShort: '0.6s 红色爆炸预警砸地：未精确回击触发灼烧震退/拍墙；精确时机回击可极限反打',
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
    ultShort: '3 倍球宽激光折射穿透：未精确回击触发感电麻痹；精确时机回击可折射反制',
    sweetMultiplier: 1.3,
    passiveDepthRange: null,
    moveSpeed: 7.3,
  },
};

export const CHARACTER_ORDER: CharacterId[] = ['penguin', 'lion', 'mecha'];

// 4 款超频芯片（支持同类卡牌多次选取线性叠加）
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
    tag: '可叠加 +25%',
    desc: '球拍 3D 模型与接球判定范围同步放大 25%，重复选取线性累加',
    color: '#22c55e',
  },
  triple_ball: {
    id: 'triple_ball',
    name: '多球齐发',
    tag: '可叠加分裂',
    desc: '满力击球分裂为 3 颗实体球（每叠加 1 层再 +1 球），漏掉任意 1 颗判丢分清场',
    color: '#38bdf8',
  },
  trigger_overload: {
    id: 'trigger_overload',
    name: '扳机超载',
    tag: '可叠加 +10% 球速',
    desc: '踩底击球触发短顿帧、镜头回弹与必带击飞；每层额外 +10% 暴扣球速与冲击力',
    color: '#f55b00',
  },
  mega_bomb: {
    id: 'mega_bomb',
    name: '巨型炸弹',
    tag: '可叠加加速爆破',
    desc: '每满 3 拍变身 4s 引信炸弹；每叠加 1 层触发更频繁且引信缩短 0.5s',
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
  blockUltChance: number;
  mistakeAfterRally: number;
  aimAggressive: boolean;
}

export const AI_CONFIGS: Record<AiDifficulty, AiConfig> = {
  novice: {
    id: 'novice',
    name: '新手',
    speedRatio: 0.72,
    reactionDelayMs: 260,
    blockUltChance: 0.0,
    mistakeAfterRally: 5,
    aimAggressive: false,
  },
  pro: {
    id: 'pro',
    name: '进阶',
    speedRatio: 0.88,
    reactionDelayMs: 150,
    blockUltChance: 0.4,
    mistakeAfterRally: 14,
    aimAggressive: false,
  },
  overclock: {
    id: 'overclock',
    name: '超频',
    speedRatio: 1.0,
    reactionDelayMs: 80,
    blockUltChance: 0.75,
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

export interface NsGyroSnapshot {
  supported: boolean;
  connected: boolean;
  deviceName: string;
  lastReportId: number;
  packetRateHz: number;
  calibrating: boolean;
  calibrated: boolean;
  horizDps: number; // 左右甩角速度 (deg/s)
  vertDps: number; // 上下甩角速度 (deg/s)
  totalDps: number;
  instHorizDps?: number; // 瞬时左右角速度（24ms 快速回落，用于极速复位触发判定）
  instVertDps?: number; // 瞬时上下角速度（24ms 快速回落，用于极速复位触发判定）
  pitchDps?: number; // 原始俯仰 Y（抬起/下砸）
  yawDps?: number; // 原始偏航 Z（左右横扫）
  rollDps?: number; // 原始滚转 X（侧倾翻腕）
  vertAccelG?: number; // 动态垂直加速度 (G)
  zlHeld: boolean;
  zrHeld: boolean;
  lastUpdateMs: number;
}

export interface PlayerInputSnapshot {
  source: 'gamepad' | 'keyboard' | 'none';
  gamepadIndex: number;
  gamepadName: string;
  rumbleSupported: boolean;
  ls: Vec2;
  rs: Vec2;
  rsActive?: boolean; // RS / IJKL / 鼠标是否处于主动瞄准输入
  rsFromMouse?: boolean; // 是否由鼠标直接驱动 2D 落点光标
  lsTrail: Vec2[];
  rsTrail: Vec2[];
  lt: number;
  rt: number;
  flickSpeed: number; // 体感横向甩动速度（归一化）
  motionHorizNorm?: number; // 左右甩响应（高弧切削）
  motionVertNorm?: number; // 上下甩响应（低平扣杀）
  motionLastGesture?: 'horiz' | 'vert' | 'ult' | null;
  nsGyro?: NsGyroSnapshot;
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
  dualUltTriggered?: boolean; // 仅满能时按 LT+RT 释放必杀技触发
  motionCooldownLeft: number;
  // 0ms 精确按压边沿（用于极窄窗口精确时机回击反制必杀与防连点挥空判定）
  freshSwingEdge?: 'left' | 'right' | null;
  freshSwingAtMs?: number;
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
  heat: number; // 保留字段兼容（双扳机格挡已移除，固定为 0）
  overheated: boolean;
  overheatTimer: number;
  debuffType?: DebuffType;
  debuffTimer?: number;
  parryWindowActive?: boolean;
  parryProgress?: number; // 0 ~ 1
  chips: ChipId[];
  chipStacks?: Partial<Record<ChipId, number>>;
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
  alertDefenderIndex: PlayerIndex | null;
  parryAlertProgress?: number; // 0 ~ 1 必杀技精确回击提示进度
  bulletTimeActive: boolean;
  ultCinematic?: UltCinematicHUD | null;
  bombCountdown: number | null;
  chipSelectTimer: number;
  chipChoices: [ChipId[], ChipId[]];
  chipCursor: [number, number];
  chipPicked: [ChipId | null, ChipId | null];
  players: [PlayerRuntimeHUD, PlayerRuntimeHUD];
  connectedGamepads: number;
  modelsLoaded: Record<CharacterId, boolean>;
}
