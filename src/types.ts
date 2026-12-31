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
export type ReadyFocusRow = 'ruleset' | 'score' | 'ai' | 'theme' | 'char' | 'control' | 'calib' | 'ready';
export type Ruleset = 'classic' | 'chaos' | 'endless';
export type CourtThemeId = 'neon' | 'ice' | 'volcano';
export const COURT_THEME_META: Record<CourtThemeId, { name: string; shortName: string; accent: string }> = {
  neon: { name: '霓虹超频馆', shortName: '霓虹馆', accent: '#00d4ff' },
  ice: { name: '极寒冰馆', shortName: '极寒馆', accent: '#38bdf8' },
  volcano: { name: '烈焰火山', shortName: '火山馆', accent: '#f97316' },
};
export const COURT_THEME_ORDER: CourtThemeId[] = ['neon', 'ice', 'volcano'];

export type CourtEventType = 'none' | 'double_point' | 'crosswind' | 'low_gravity';
export interface CourtEventSpec {
  id: Exclude<CourtEventType, 'none'>;
  name: string;
  desc: string;
  color: string;
}
export const COURT_EVENTS: Record<Exclude<CourtEventType, 'none'>, CourtEventSpec> = {
  double_point: { id: 'double_point', name: '黄金双倍球', desc: '本球胜者直接 +2 分！', color: '#facc15' },
  crosswind: { id: 'crosswind', name: '横风乱流', desc: '强横风把所有球吹出大拐弯！', color: '#38bdf8' },
  low_gravity: { id: 'low_gravity', name: '低重力月球场', desc: '球飞得更慢、弹得超高，空战乱斗！', color: '#c084fc' },
};

export type SynergyId = 'ice_fire' | 'bullet_hell' | 'infinite_ult' | 'iron_parry';
export interface SynergySpec {
  id: SynergyId;
  name: string;
  desc: string;
  color: string;
  requiredGroups: ChipId[][];
}
export const SYNERGIES: Record<SynergyId, SynergySpec> = {
  ice_fire: {
    id: 'ice_fire',
    name: '冰火碰碰车',
    desc: '熔岩地雷炸中目标弹飞更狠，还会附加冰面打滑失衡！',
    color: '#f97316',
    requiredGroups: [['all_frost'], ['magma_mine']],
  },
  bullet_hell: {
    id: 'bullet_hell',
    name: '弹幕地狱',
    desc: '连环三连发额外带 1 颗假分身球，第 3 球自动隐身突袭！',
    color: '#c084fc',
    requiredGroups: [['triple_ball'], ['ghost_ball', 'holo_decoy']],
  },
  infinite_ult: {
    id: 'infinite_ult',
    name: '无限对波',
    desc: '放完大招多返 15% 能量，全场所有击球攒能再提速 15%！',
    color: '#ec4899',
    requiredGroups: [['turbo_charge'], ['ult_echo', 'energy_siphon']],
  },
  iron_parry: {
    id: 'iron_parry',
    name: '打铁之神',
    desc: '弹反判定更宽，弹反成功直接满能，反杀球速再飙升！',
    color: '#eab308',
    requiredGroups: [['parry_master'], ['giant_racket', 'chrono_save']],
  },
};
export const SYNERGY_ORDER: SynergyId[] = ['ice_fire', 'bullet_hell', 'infinite_ult', 'iron_parry'];

export function getActiveSynergies(chips: readonly ChipId[]): SynergyId[] {
  const out: SynergyId[] = [];
  for (const sid of SYNERGY_ORDER) {
    const spec = SYNERGIES[sid];
    const ok = spec.requiredGroups.every((grp) => grp.some((cid) => chips.includes(cid)));
    if (ok) out.push(sid);
  }
  return out;
}

export function getCardSynergyHint(
  owned: readonly ChipId[],
  candidate: ChipId,
): { id: SynergyId; name: string; completes: boolean; color: string } | null {
  const before = getActiveSynergies(owned);
  const after = getActiveSynergies([...owned, candidate]);
  for (const sid of after) {
    if (!before.includes(sid)) {
      const spec = SYNERGIES[sid];
      return { id: sid, name: spec.name, completes: true, color: spec.color };
    }
  }
  for (const sid of SYNERGY_ORDER) {
    if (before.includes(sid)) continue;
    const spec = SYNERGIES[sid];
    if (spec.requiredGroups.some((grp) => grp.includes(candidate))) {
      return { id: sid, name: spec.name, completes: false, color: spec.color };
    }
  }
  return null;
}
export type ControlMode = 'stick' | 'motion';
export type CharacterId = 'penguin' | 'lion' | 'mecha' | 'frog' | 'whale';
export type AiDifficulty = 'novice' | 'pro' | 'overclock';
export type ChipRarity = 'silver' | 'gold' | 'prismatic';
export type ChipId =
  | 'giant_racket'
  | 'triple_ball'
  | 'trigger_overload'
  | 'mega_bomb'
  | 'ghost_ball'
  | 'wall_ricochet'
  | 'super_banana'
  | 'gravity_drop'
  | 'magma_mine'
  | 'holo_decoy'
  | 'slow_zone'
  | 'all_frost'
  | 'turbo_charge'
  | 'parry_master'
  | 'ult_echo'
  | 'energy_siphon'
  | 'chrono_save'
  | 'blink_dash';
export type SwingSide = 'left' | 'right' | 'dual';
export type PlayerIndex = 0 | 1;
export type DebuffType = 'none' | 'frozen' | 'burn' | 'shock' | 'slime';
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

// 超频乱斗海克斯（18 张不可重复，单选即质变，含白银/黄金/棱彩三档稀有度）
export const CHIP_RACKET_SCALE_STEP = 0.4;
export const CHIP_OVERLOAD_SPEED_STEP = 0.25;

export const CHIP_RARITY_META: Record<ChipRarity, { label: string; color: string; bg: string }> = {
  silver: { label: '白银', color: '#64748b', bg: '#f1f5f9' },
  gold: { label: '黄金', color: '#d97706', bg: '#fffbeb' },
  prismatic: { label: '✦ 棱彩', color: '#a855f7', bg: '#faf5ff' },
};

export function hasChip(chips: readonly ChipId[], id: ChipId): boolean {
  return chips.includes(id);
}

export function countChipStacks(chips: readonly ChipId[], id: ChipId): number {
  return chips.includes(id) ? 1 : 0;
}

export function getRacketScaleMultiplier(chips: readonly ChipId[]): number {
  return hasChip(chips, 'giant_racket') ? 1.4 : 1.0;
}

export function getSweetRadiusMultiplier(chips: readonly ChipId[]): number {
  return hasChip(chips, 'giant_racket') ? 1.4 : 1.0;
}

export function getTripleBallCount(chips: readonly ChipId[]): number {
  return hasChip(chips, 'triple_ball') ? 3 : 1;
}

export function getMegaBombRallyInterval(_chips: readonly ChipId[]): number {
  return 3;
}

export function getMegaBombDuration(_chips: readonly ChipId[]): number {
  return 3.5;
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
  frog: {
    id: 'frog',
    name: '奶蛙',
    roleTag: '全图飞扑 · 变速偷袭',
    primaryColor: 0xeab308,
    secondaryColor: 0xfef9c3,
    accentColor: 0x22c55e,
    accentHex: '#22c55e',
    passiveName: '蛙跃飞扑',
    passiveShort: '按 A 键随时飞扑，或远距/险球挥拍自动腾空鱼跃扑救（冷却 2.0s），高弹变轨并额外 +10 能量',
    ultName: '鼓腮偷袭·变速舌弹',
    ultShort: '过网前慢飘诱骗提前挥空，过网后骤然加速轰杀；未精确反制将被粘液减速 2.5s',
    sweetMultiplier: 1.0,
    passiveDepthRange: null,
    moveSpeed: 7.45,
  },
  whale: {
    id: 'whale',
    name: '鲸鱼姬',
    roleTag: '深度预判 · 悬停急坠',
    primaryColor: 0x2563eb,
    secondaryColor: 0xdbeafe,
    accentColor: 0x3b82f6,
    accentHex: '#3b82f6',
    passiveName: '深度预判',
    passiveShort: '对手出手瞬间在我方地面亮出蓝色精确落点圈（无视隐身拐弯），圈内回击额外 +10 能量且球速 +12%',
    ultName: '深海算力·悬停急坠',
    ultShort: '过网半空悬停 0.5s 显形锁定新落点后平滑急坠；未精确反制触发感电麻痹',
    sweetMultiplier: 1.05,
    passiveDepthRange: null,
    moveSpeed: 7.25,
  },
};

export const CHARACTER_ORDER: CharacterId[] = ['penguin', 'lion', 'mecha', 'frog', 'whale'];

// 18 张海克斯强化卡（白银 3 / 黄金 9 / 棱彩 6，本局不重复）
export interface ChipSpec {
  id: ChipId;
  name: string;
  rarity: ChipRarity;
  desc: string;
  color: string;
}

export const CHIPS: Record<ChipId, ChipSpec> = {
  giant_racket: {
    id: 'giant_racket',
    name: '巨无霸拍',
    rarity: 'gold',
    desc: '球拍直接变大一圈，接球范围大涨 40%，怎么挥都容易打中。',
    color: '#f59e0b',
  },
  triple_ball: {
    id: 'triple_ball',
    name: '连环三连发',
    rarity: 'prismatic',
    desc: '每分限 1 次：重扣每隔半秒连射 3 颗球，前 2 颗接中即击碎回能，对手漏满 2 颗直接得分。',
    color: '#c084fc',
  },
  trigger_overload: {
    id: 'trigger_overload',
    name: '重炮超载',
    rarity: 'gold',
    desc: '重扣球速飙升 25%，打中直接把对手震退一大步。',
    color: '#f97316',
  },
  mega_bomb: {
    id: 'mega_bomb',
    name: '定时炸弹',
    rarity: 'gold',
    desc: '每来回打满 3 拍，球变成 3.5 秒炸弹，炸在谁那边谁丢分。',
    color: '#ef4444',
  },
  ghost_ball: {
    id: 'ghost_ball',
    name: '幽灵隐身球',
    rarity: 'prismatic',
    desc: '球过网就隐身，只留地上黑影，飞到对手脸前才会现形。',
    color: '#a855f7',
  },
  wall_ricochet: {
    id: 'wall_ricochet',
    name: '碰墙反弹',
    rarity: 'gold',
    desc: '普通球打到左右边墙会弹回来继续飞，专门偷袭大死角。',
    color: '#06b6d4',
  },
  super_banana: {
    id: 'super_banana',
    name: '超级香蕉球',
    rarity: 'gold',
    desc: '切削和左右甩拍拐弯更狠，先往场外飘，再猛拐回死角。',
    color: '#0ea5e9',
  },
  gravity_drop: {
    id: 'gravity_drop',
    name: '急坠下旋球',
    rarity: 'prismatic',
    desc: '球飞过网后突然往下猛栽，落地弹不起来，专坑不爱跑网前的。',
    color: '#8b5cf6',
  },
  magma_mine: {
    id: 'magma_mine',
    name: '熔岩地雷',
    rarity: 'gold',
    desc: '重扣落地会埋一颗地雷（最多 3 颗），对手踩到会炸飞还减速。',
    color: '#ea580c',
  },
  holo_decoy: {
    id: 'holo_decoy',
    name: '真假分身球',
    rarity: 'prismatic',
    desc: '重扣时顺手丢一颗紫色假球飞向另一边骗走位，假球漏了不扣分。',
    color: '#d946ef',
  },
  slow_zone: {
    id: 'slow_zone',
    name: '重力泥潭',
    rarity: 'silver',
    desc: '连续打满 3 拍，会在对手脚下铺一片减速圈，踩进去跑得像乌龟。',
    color: '#94a3b8',
  },
  all_frost: {
    id: 'all_frost',
    name: '全场结冰',
    rarity: 'gold',
    desc: '不管选哪个角色，切削和左右甩拍都会结冰；企鹅拿了冰面大一倍。',
    color: '#38bdf8',
  },
  turbo_charge: {
    id: 'turbo_charge',
    name: '极速攒大',
    rarity: 'silver',
    desc: '每次打球涨的能量多 35%，攒大节奏明显快一截。',
    color: '#64748b',
  },
  parry_master: {
    id: 'parry_master',
    name: '弹反大师',
    rarity: 'gold',
    desc: '接对手大招的时机宽了一倍，弹反成功直接回 36 能量并强力反杀。',
    color: '#eab308',
  },
  ult_echo: {
    id: 'ult_echo',
    name: '大招回响',
    rarity: 'prismatic',
    desc: '放完大招立刻返还 25% 能量，而且大招飞得更快、控人更久。',
    color: '#ec4899',
  },
  energy_siphon: {
    id: 'energy_siphon',
    name: '吸星大法',
    rarity: 'gold',
    desc: '每次重扣或弹反成功，直接从对手能量条偷 10% 能量过来自己用。',
    color: '#a21caf',
  },
  chrono_save: {
    id: 'chrono_save',
    name: '子弹时间救命',
    rarity: 'prismatic',
    desc: '每分保命一次：球快落地前自动变慢动作，还把救球范围拉大帮你极限救回。',
    color: '#3b82f6',
  },
  blink_dash: {
    id: 'blink_dash',
    name: '闪现救球',
    rarity: 'silver',
    desc: '跑得快 22%；球离得有点远时挥拍，人物会瞬间闪现过去把球救回来。',
    color: '#64748b',
  },
};

export const CHIP_ORDER: ChipId[] = [
  'giant_racket',
  'triple_ball',
  'trigger_overload',
  'mega_bomb',
  'ghost_ball',
  'wall_ricochet',
  'super_banana',
  'gravity_drop',
  'magma_mine',
  'holo_decoy',
  'slow_zone',
  'all_frost',
  'turbo_charge',
  'parry_master',
  'ult_echo',
  'energy_siphon',
  'chrono_save',
  'blink_dash',
];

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
  buttonXPressed?: boolean;
  buttonYPressed?: boolean;
  buttonBackPressed?: boolean;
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
  synergies?: SynergyId[];
  controlMode: ControlMode;
  motionSensitivity: number;
  ready: boolean;
  input: PlayerInputSnapshot;
  ultReady: boolean;
  frogDiveReady?: boolean;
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

export interface MatchStatsSummary {
  maxRally: number;
  maxSpeedKmh: number;
  parryCount: [number, number];
  ultHits: [number, number];
  smashCount: [number, number];
  grade: 'S+' | 'S' | 'A' | 'B';
  gradeTitle: string;
  isNewRecord: boolean;
  bestMaxRally: number;
  bestMaxSpeedKmh: number;
  bestEndlessScore: number;
  endlessScore: number;
  endlessRallies: number;
  endlessWave: number;
  synergies: [SynergyId[], SynergyId[]];
}

export interface GameHUDState {
  screen: ScreenMode;
  onboardingCursor: 0 | 1;
  homeCursor: 0 | 1 | 2 | 3;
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
  chipRerollsLeft?: [number, number];
  chipComebackTier?: [0 | 1 | 2, 0 | 1 | 2];
  chronoActive?: boolean;
  courtTheme?: CourtThemeId;
  courtEvent?: CourtEventType;
  courtWindDir?: -1 | 0 | 1;
  lastSpeedKmh?: number;
  lastSpeedHot?: boolean;
  lastSpeedSeq?: number;
  feverLevel?: 0 | 1 | 2;
  endlessLives?: number;
  endlessScore?: number;
  endlessWave?: number;
  endlessRallies?: number;
  matchStats?: MatchStatsSummary | null;
  readyFocusRow?: [ReadyFocusRow, ReadyFocusRow];
  matchOverCursor?: 0 | 1 | 2;
  isMatchPoint?: boolean;
  localRecords?: { bestMaxRally: number; bestMaxSpeedKmh: number; bestEndlessScore: number };
  players: [PlayerRuntimeHUD, PlayerRuntimeHUD];
  connectedGamepads: number;
  modelsLoaded: Record<CharacterId, boolean>;
}
