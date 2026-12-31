import * as THREE from 'three';

export type TennisBoneName =
  | 'pelvis'
  | 'spine_01'
  | 'spine_02'
  | 'spine_03'
  | 'neck_01'
  | 'head'
  | 'clavicle_l'
  | 'upperarm_l'
  | 'lowerarm_l'
  | 'hand_l'
  | 'clavicle_r'
  | 'upperarm_r'
  | 'lowerarm_r'
  | 'hand_r'
  | 'Racket_Swing_Pivot'
  | 'thigh_l'
  | 'calf_l'
  | 'foot_l'
  | 'thigh_r'
  | 'calf_r'
  | 'foot_r';

export type SwingClipName =
  | 'ForeDrive'
  | 'BackDrive'
  | 'ForeSlice'
  | 'BackSlice'
  | 'Smash'
  | 'Serve';

export type LocoClipName = 'Ready' | 'Run' | 'ShuffleL' | 'ShuffleR' | 'SplitStep';

export type TennisClipName =
  | LocoClipName
  | SwingClipName
  | 'UltCharge'
  | 'Win'
  | 'Dive'
  | 'HitReact';

export interface SwingClipMeta {
  windupPeak: number;
  contact: number;
  end: number;
}

export const SWING_CLIP_META: Record<SwingClipName, SwingClipMeta> = {
  ForeDrive: { windupPeak: 0.16, contact: 0.22, end: 0.62 },
  BackDrive: { windupPeak: 0.16, contact: 0.22, end: 0.62 },
  ForeSlice: { windupPeak: 0.16, contact: 0.22, end: 0.60 },
  BackSlice: { windupPeak: 0.16, contact: 0.22, end: 0.60 },
  Smash: { windupPeak: 0.18, contact: 0.24, end: 0.66 },
  Serve: { windupPeak: 0.18, contact: 0.26, end: 0.68 },
};

export const LOOP_CLIPS: ReadonlySet<string> = new Set([
  'Ready',
  'Ready_Lower',
  'Run',
  'Run_Lower',
  'ShuffleL',
  'ShuffleL_Lower',
  'ShuffleR',
  'ShuffleR_Lower',
  'UltCharge',
  'Win',
]);

export const UPPER_BONES: ReadonlySet<TennisBoneName> = new Set([
  'spine_01',
  'spine_02',
  'spine_03',
  'neck_01',
  'head',
  'clavicle_l',
  'upperarm_l',
  'lowerarm_l',
  'hand_l',
  'clavicle_r',
  'upperarm_r',
  'lowerarm_r',
  'hand_r',
  'Racket_Swing_Pivot',
]);

export const LOWER_BONES: ReadonlySet<TennisBoneName> = new Set([
  'pelvis',
  'thigh_l',
  'calf_l',
  'foot_l',
  'thigh_r',
  'calf_r',
  'foot_r',
]);

const ARM_DAMP_BONES: ReadonlySet<TennisBoneName> = new Set([
  'clavicle_l',
  'upperarm_l',
  'lowerarm_l',
  'hand_l',
  'clavicle_r',
  'upperarm_r',
  'lowerarm_r',
  'hand_r',
]);

const ALL_BONES: TennisBoneName[] = [
  'pelvis',
  'spine_01',
  'spine_02',
  'spine_03',
  'neck_01',
  'head',
  'clavicle_l',
  'upperarm_l',
  'lowerarm_l',
  'hand_l',
  'clavicle_r',
  'upperarm_r',
  'lowerarm_r',
  'hand_r',
  'Racket_Swing_Pivot',
  'thigh_l',
  'calf_l',
  'foot_l',
  'thigh_r',
  'calf_r',
  'foot_r',
];

type EaseKind = 'linear' | 'in' | 'out' | 'inOut' | 'back';

interface PoseDef {
  bones?: Partial<Record<TennisBoneName, [number, number, number]>>;
  /** 骨盆在世界空间的垂直位移（米，负数下蹲、正数高高腾空） */
  pelvisLiftMeters?: number;
  /** 骨盆在世界空间的 XZ 重心微移（米） */
  pelvisShiftMeters?: [number, number];
}

interface KeyframeDef {
  t: number;
  pose: PoseDef;
  ease?: EaseKind;
}

interface ClipDef {
  name: TennisClipName;
  duration: number;
  keys: KeyframeDef[];
  splitUpper?: boolean;
  splitLower?: boolean;
}

export interface RigCalibration {
  pelvisRestPos: THREE.Vector3;
  modelScale: number;
  armDamp: number;
  isHorizontalArm: boolean;
  isSideWing: boolean;
}

const DEG = Math.PI / 180;
const IDENTITY_Q = new THREE.Quaternion();

function boneWorldPos(root: THREE.Object3D, name: string): THREE.Vector3 {
  const obj = root.getObjectByName(name);
  if (!obj) return new THREE.Vector3();
  const pos = new THREE.Vector3();
  let cur: THREE.Object3D | null = obj;
  while (cur && cur !== root) {
    pos.add(cur.position);
    cur = cur.parent;
  }
  return pos;
}

/**
 * 温和增量校准：5 个 GLB 的所有骨骼 bind rotation 均是单位四元数，直接保持自然 A-pose
 * 作为基准，不再暴力掰平到 T-pose。对下垂角度大的 A-pose 模型施加 armDamp=0.58，彻底杜绝蒙皮拉丝。
 */
export function calibrateRigFromGlb(root: THREE.Object3D, modelScale: number): RigCalibration {
  const pelvisObj = root.getObjectByName('pelvis');
  const pelvisRestPos = pelvisObj ? pelvisObj.position.clone() : new THREE.Vector3(0, 0.25, 0);
  const pUR = boneWorldPos(root, 'upperarm_r');
  const pLR = boneWorldPos(root, 'lowerarm_r');
  const armDir = pLR.clone().sub(pUR);
  if (armDir.lengthSq() > 1e-8) armDir.normalize();
  const armDamp = armDir.y < -0.45 ? 0.58 : 0.78;
  const isHorizontalArm = armDir.y > -0.25;
  // 纯水平短翼（penguin）：armDir.z 远小于前伸臂（lion）
  const isSideWing = isHorizontalArm && armDir.z < 0.4;
  return {
    pelvisRestPos,
    modelScale: Math.max(0.05, modelScale),
    armDamp,
    isHorizontalArm,
    isSideWing,
  };
}

function applyEase(u: number, kind: EaseKind): number {
  const t = Math.max(0, Math.min(1, u));
  switch (kind) {
    case 'in':
      return t * t * t;
    case 'out': {
      const inv = 1 - t;
      return 1 - inv * inv * inv;
    }
    case 'inOut':
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    case 'back': {
      const c1 = 1.65;
      const c3 = c1 + 1;
      const tm = t - 1;
      return 1 + c3 * tm * tm * tm + c1 * tm * tm;
    }
    default:
      return t;
  }
}

function poseToLocalQuat(
  bone: TennisBoneName,
  eulerDeg: [number, number, number] | undefined,
  calib: RigCalibration,
  out: THREE.Quaternion,
): THREE.Quaternion {
  if (!eulerDeg) return out.copy(IDENTITY_Q);
  const k = ARM_DAMP_BONES.has(bone) ? calib.armDamp : 1.0;
  return out.setFromEuler(
    new THREE.Euler(eulerDeg[0] * k * DEG, eulerDeg[1] * k * DEG, eulerDeg[2] * k * DEG, 'XYZ'),
  );
}

function poseToPelvisPos(pose: PoseDef, calib: RigCalibration, out: THREE.Vector3): THREE.Vector3 {
  const inv = 1 / calib.modelScale;
  const sx = (pose.pelvisShiftMeters?.[0] ?? 0) * inv;
  const sy = (pose.pelvisLiftMeters ?? 0) * inv;
  const sz = (pose.pelvisShiftMeters?.[1] ?? 0) * inv;
  return out.set(calib.pelvisRestPos.x + sx, calib.pelvisRestPos.y + sy, calib.pelvisRestPos.z + sz);
}

// ===== 增量欧拉角姿势表（基于自然静止姿势，Racket_Swing_Pivot 为刚体拍面独立驱动，零拉丝！）=====
// 模型朝 +Z，右手在 -X，+Y 向上；Racket_Swing_Pivot 初始拍头指 +Y、拍面法线指 +Z：
//   - Racket_Swing_Pivot.y: +42° 让正面镜头清晰看见椭圆拍框与网线（告别黑棍）；0~12° 触球正对球网！
//   - Racket_Swing_Pivot.z: 正值向 -X（头外侧）撇出避开大头与长发！
//   - Racket_Swing_Pivot.x: 正值拍头向前（+Z）压低/扣腕下劈，负值拍头向后（-Z）仰起！

const READY_POSE: PoseDef = {
  pelvisLiftMeters: -0.05,
  bones: {
    pelvis: [3, -4, 0],
    spine_01: [3, 2, 0],
    spine_02: [3, 2, 0],
    spine_03: [2, 0, 0],
    neck_01: [-4, 0, 0],
    head: [-4, 0, 0],
    clavicle_r: [0, 4, 2],
    upperarm_r: [0, 18, 12],
    lowerarm_r: [0, 22, -8],
    hand_r: [0, 4, -4],
    Racket_Swing_Pivot: [12, 42, 26],
    clavicle_l: [0, -4, -2],
    upperarm_l: [0, -18, -14],
    lowerarm_l: [0, -24, 6],
    thigh_r: [-18, 0, 5],
    calf_r: [34, 0, 0],
    foot_r: [-16, 0, -4],
    thigh_l: [-18, 0, -5],
    calf_l: [34, 0, 0],
    foot_l: [-16, 0, 4],
  },
};

const READY_BOB_POSE: PoseDef = {
  pelvisLiftMeters: -0.09,
  bones: {
    ...READY_POSE.bones,
    spine_01: [4, 2, 0],
    spine_02: [4, 2, 0],
    Racket_Swing_Pivot: [16, 44, 28],
    thigh_r: [-22, 0, 6],
    calf_r: [42, 0, 0],
    foot_r: [-20, 0, -4],
    thigh_l: [-22, 0, -6],
    calf_l: [42, 0, 0],
    foot_l: [-20, 0, 4],
  },
};

const READY_CLIP: ClipDef = {
  name: 'Ready',
  duration: 1.2,
  splitLower: true,
  keys: [
    { t: 0.0, pose: READY_POSE },
    { t: 0.3, pose: READY_BOB_POSE, ease: 'inOut' },
    { t: 0.6, pose: READY_POSE, ease: 'inOut' },
    { t: 0.9, pose: READY_BOB_POSE, ease: 'inOut' },
    { t: 1.2, pose: READY_POSE, ease: 'inOut' },
  ],
};

const RUN_CLIP: ClipDef = {
  name: 'Run',
  duration: 0.52,
  splitLower: true,
  keys: [
    {
      t: 0.0,
      pose: {
        pelvisLiftMeters: -0.03,
        bones: {
          pelvis: [6, 8, 0],
          spine_01: [5, -5, 0],
          spine_02: [4, -4, 0],
          neck_01: [-5, 2, 0],
          head: [-4, 2, 0],
          upperarm_r: [0, 8, 12],
          lowerarm_r: [0, 20, -6],
          Racket_Swing_Pivot: [18, 38, 28],
          upperarm_l: [0, 18, -14],
          lowerarm_l: [0, -24, 6],
          thigh_r: [-28, 0, 4],
          calf_r: [38, 0, 0],
          foot_r: [-10, 0, 0],
          thigh_l: [24, 0, -4],
          calf_l: [46, 0, 0],
          foot_l: [12, 0, 0],
        },
      },
    },
    {
      t: 0.13,
      ease: 'out',
      pose: {
        pelvisLiftMeters: 0.05,
        bones: {
          pelvis: [7, 0, 0],
          spine_01: [5, 0, 0],
          spine_02: [5, 0, 0],
          neck_01: [-6, 0, 0],
          head: [-4, 0, 0],
          upperarm_r: [0, 16, 10],
          lowerarm_r: [0, 20, -6],
          Racket_Swing_Pivot: [14, 42, 26],
          upperarm_l: [0, -10, -14],
          lowerarm_l: [0, -22, 6],
          thigh_r: [-8, 0, 4],
          calf_r: [24, 0, 0],
          foot_r: [-12, 0, 0],
          thigh_l: [-6, 0, -4],
          calf_l: [28, 0, 0],
          foot_l: [-10, 0, 0],
        },
      },
    },
    {
      t: 0.26,
      ease: 'in',
      pose: {
        pelvisLiftMeters: -0.03,
        bones: {
          pelvis: [6, -8, 0],
          spine_01: [5, 5, 0],
          spine_02: [4, 4, 0],
          neck_01: [-5, -2, 0],
          head: [-4, -2, 0],
          upperarm_r: [0, 22, 10],
          lowerarm_r: [0, 22, -8],
          Racket_Swing_Pivot: [14, 44, 24],
          upperarm_l: [0, -26, -14],
          lowerarm_l: [0, -24, 6],
          thigh_r: [24, 0, 4],
          calf_r: [46, 0, 0],
          foot_r: [12, 0, 0],
          thigh_l: [-28, 0, -4],
          calf_l: [38, 0, 0],
          foot_l: [-10, 0, 0],
        },
      },
    },
    {
      t: 0.39,
      ease: 'out',
      pose: {
        pelvisLiftMeters: 0.05,
        bones: {
          pelvis: [7, 0, 0],
          spine_01: [5, 0, 0],
          spine_02: [5, 0, 0],
          neck_01: [-6, 0, 0],
          head: [-4, 0, 0],
          upperarm_r: [0, 14, 10],
          lowerarm_r: [0, 20, -6],
          Racket_Swing_Pivot: [14, 42, 26],
          upperarm_l: [0, -8, -14],
          lowerarm_l: [0, -22, 6],
          thigh_r: [-6, 0, 4],
          calf_r: [28, 0, 0],
          foot_r: [-10, 0, 0],
          thigh_l: [-8, 0, -4],
          calf_l: [24, 0, 0],
          foot_l: [-12, 0, 0],
        },
      },
    },
    {
      t: 0.52,
      ease: 'in',
      pose: {
        pelvisLiftMeters: -0.03,
        bones: {
          pelvis: [6, 8, 0],
          spine_01: [5, -5, 0],
          spine_02: [4, -4, 0],
          neck_01: [-5, 2, 0],
          head: [-4, 2, 0],
          upperarm_r: [0, 8, 12],
          lowerarm_r: [0, 20, -6],
          Racket_Swing_Pivot: [18, 38, 28],
          upperarm_l: [0, 18, -14],
          lowerarm_l: [0, -24, 6],
          thigh_r: [-28, 0, 4],
          calf_r: [38, 0, 0],
          foot_r: [-10, 0, 0],
          thigh_l: [24, 0, -4],
          calf_l: [46, 0, 0],
          foot_l: [12, 0, 0],
        },
      },
    },
  ],
};

function makeShuffleClip(name: 'ShuffleL' | 'ShuffleR', sign: 1 | -1): ClipDef {
  return {
    name,
    duration: 0.44,
    splitLower: true,
    keys: [
      {
        t: 0.0,
        pose: {
          pelvisLiftMeters: -0.08,
          bones: {
            pelvis: [5, 0, sign * -5],
            spine_01: [4, 0, sign * 3],
            spine_02: [4, 0, sign * 2],
            neck_01: [-5, 0, 0],
            head: [-4, 0, 0],
            upperarm_r: [0, 16, 12],
            lowerarm_r: [0, 22, -8],
            Racket_Swing_Pivot: [12, 42, 26],
            upperarm_l: [0, -18, -14],
            lowerarm_l: [0, -24, 6],
            thigh_r: [-20, 0, 16],
            calf_r: [38, 0, 0],
            foot_r: [-18, 0, -12],
            thigh_l: [-20, 0, -16],
            calf_l: [38, 0, 0],
            foot_l: [-18, 0, 12],
          },
        },
      },
      {
        t: 0.14,
        ease: 'out',
        pose: {
          pelvisLiftMeters: 0.02,
          bones: {
            pelvis: [4, 0, sign * -6],
            spine_01: [3, 0, sign * 4],
            spine_02: [3, 0, sign * 2],
            neck_01: [-4, 0, 0],
            head: [-3, 0, 0],
            upperarm_r: [0, 16, 10],
            lowerarm_r: [0, 20, -6],
            Racket_Swing_Pivot: [12, 42, 24],
            upperarm_l: [0, -16, -12],
            lowerarm_l: [0, -20, 6],
            thigh_r: [-12, 0, 5],
            calf_r: [24, 0, 0],
            foot_r: [-12, 0, -4],
            thigh_l: [-12, 0, -5],
            calf_l: [24, 0, 0],
            foot_l: [-12, 0, 4],
          },
        },
      },
      {
        t: 0.28,
        ease: 'in',
        pose: {
          pelvisLiftMeters: -0.10,
          bones: {
            pelvis: [6, 0, sign * -4],
            spine_01: [5, 0, sign * 3],
            spine_02: [4, 0, sign * 2],
            neck_01: [-5, 0, 0],
            head: [-4, 0, 0],
            upperarm_r: [0, 18, 12],
            lowerarm_r: [0, 22, -8],
            Racket_Swing_Pivot: [14, 42, 28],
            upperarm_l: [0, -20, -14],
            lowerarm_l: [0, -24, 6],
            thigh_r: [-24, 0, 18],
            calf_r: [46, 0, 0],
            foot_r: [-22, 0, -14],
            thigh_l: [-24, 0, -18],
            calf_l: [46, 0, 0],
            foot_l: [-22, 0, 14],
          },
        },
      },
      {
        t: 0.44,
        ease: 'inOut',
        pose: {
          pelvisLiftMeters: -0.08,
          bones: {
            pelvis: [5, 0, sign * -5],
            spine_01: [4, 0, sign * 3],
            spine_02: [4, 0, sign * 2],
            neck_01: [-5, 0, 0],
            head: [-4, 0, 0],
            upperarm_r: [0, 16, 12],
            lowerarm_r: [0, 22, -8],
            Racket_Swing_Pivot: [12, 42, 26],
            upperarm_l: [0, -18, -14],
            lowerarm_l: [0, -24, 6],
            thigh_r: [-20, 0, 16],
            calf_r: [38, 0, 0],
            foot_r: [-18, 0, -12],
            thigh_l: [-20, 0, -16],
            calf_l: [38, 0, 0],
            foot_l: [-18, 0, 12],
          },
        },
      },
    ],
  };
}

const SPLIT_STEP_CLIP: ClipDef = {
  name: 'SplitStep',
  duration: 0.25,
  splitLower: true,
  keys: [
    { t: 0.0, pose: READY_POSE },
    {
      t: 0.08,
      ease: 'out',
      pose: {
        pelvisLiftMeters: 0.14,
        bones: {
          ...READY_POSE.bones,
          Racket_Swing_Pivot: [8, 42, 24],
          thigh_r: [-10, 0, 10],
          calf_r: [24, 0, 0],
          foot_r: [14, 0, -6],
          thigh_l: [-10, 0, -10],
          calf_l: [24, 0, 0],
          foot_l: [14, 0, 6],
        },
      },
    },
    {
      t: 0.17,
      ease: 'in',
      pose: {
        pelvisLiftMeters: -0.14,
        bones: {
          ...READY_POSE.bones,
          spine_01: [6, 0, 0],
          spine_02: [5, 0, 0],
          Racket_Swing_Pivot: [18, 44, 28],
          thigh_r: [-28, 0, 18],
          calf_r: [54, 0, 0],
          foot_r: [-26, 0, -12],
          thigh_l: [-28, 0, -18],
          calf_l: [54, 0, 0],
          foot_l: [-26, 0, 12],
        },
      },
    },
    { t: 0.25, ease: 'out', pose: READY_POSE },
  ],
};

// ===== 6 套夸张卡通网球挥拍（温和手臂 + 刚体 Racket_Swing_Pivot 驱动 = 零拉丝 + 超清晰剪影）=====
const FORE_DRIVE_CLIP: ClipDef = {
  name: 'ForeDrive',
  duration: 0.62,
  splitUpper: true,
  keys: [
    { t: 0.0, pose: READY_POSE },
    {
      // 引拍顶点：总右转 -48° 绝不藏背，球拍在右后外侧清晰展示
      t: 0.16,
      ease: 'inOut',
      pose: {
        pelvisLiftMeters: -0.10,
        pelvisShiftMeters: [-0.05, -0.03],
        bones: {
          pelvis: [4, -24, 0],
          spine_01: [3, -8, 0],
          spine_02: [3, -8, 0],
          spine_03: [2, -8, 0],
          neck_01: [-3, 20, 0],
          head: [-3, 22, 0],
          clavicle_r: [0, -8, 2],
          upperarm_r: [0, -28, 12],
          lowerarm_r: [0, 18, -6],
          hand_r: [0, -6, -4],
          Racket_Swing_Pivot: [10, -25, 36],
          upperarm_l: [0, -28, -10],
          lowerarm_l: [0, -16, 4],
          thigh_r: [-24, -6, 10],
          calf_r: [46, 0, 0],
          foot_r: [-22, 0, -6],
          thigh_l: [-18, 6, -10],
          calf_l: [34, 0, 0],
          foot_l: [-16, 0, 6],
        },
      },
    },
    {
      // 击球瞬间：爆发甩腰，拍面法线正对 +Z 球网（彻底消灭 90° 立刃）
      t: 0.22,
      ease: 'in',
      pose: {
        pelvisLiftMeters: -0.03,
        pelvisShiftMeters: [0.03, 0.06],
        bones: {
          pelvis: [6, 12, 0],
          spine_01: [5, 4, 0],
          spine_02: [5, 4, 0],
          spine_03: [3, 4, 0],
          neck_01: [-4, -10, 0],
          head: [-4, -12, 0],
          clavicle_r: [0, 10, 0],
          upperarm_r: [0, 38, 8],
          lowerarm_r: [0, 22, -6],
          hand_r: [0, 6, -4],
          Racket_Swing_Pivot: [12, -56, 14],
          upperarm_l: [0, 8, -16],
          lowerarm_l: [0, -22, 6],
          thigh_r: [-16, 4, 6],
          calf_r: [28, 0, 0],
          foot_r: [-12, 0, -4],
          thigh_l: [-24, -4, -8],
          calf_l: [42, 0, 0],
          foot_l: [-18, 0, 6],
        },
      },
    },
    {
      // 随挥过冲：收拍在身体前上方外侧，距大头与左脸充分留白
      t: 0.36,
      ease: 'back',
      pose: {
        pelvisLiftMeters: -0.06,
        pelvisShiftMeters: [0.05, 0.08],
        bones: {
          pelvis: [5, 36, 0],
          spine_01: [4, 10, -2],
          spine_02: [4, 10, -2],
          spine_03: [3, 6, 0],
          neck_01: [-4, -26, 0],
          head: [-4, -28, 0],
          clavicle_r: [0, 12, -2],
          upperarm_r: [10, 48, 14],
          lowerarm_r: [0, 22, -6],
          hand_r: [0, 8, -6],
          Racket_Swing_Pivot: [22, -24, 24],
          upperarm_l: [0, 20, -18],
          lowerarm_l: [0, -18, 6],
          thigh_r: [-14, 8, 8],
          calf_r: [26, 0, 0],
          foot_r: [-10, 0, -6],
          thigh_l: [-26, -4, -8],
          calf_l: [48, 0, 0],
          foot_l: [-22, 0, 6],
        },
      },
    },
    { t: 0.62, ease: 'out', pose: READY_POSE },
  ],
};

const BACK_DRIVE_CLIP: ClipDef = {
  name: 'BackDrive',
  duration: 0.62,
  splitUpper: true,
  keys: [
    { t: 0.0, pose: READY_POSE },
    {
      // 单手反手引拍：向左转体 +50°，右臂跨前远离胸口，左手搭势
      t: 0.16,
      ease: 'inOut',
      pose: {
        pelvisLiftMeters: -0.10,
        pelvisShiftMeters: [0.05, -0.03],
        bones: {
          pelvis: [4, 26, 0],
          spine_01: [3, 8, 0],
          spine_02: [3, 8, 0],
          spine_03: [2, 8, 0],
          neck_01: [-4, -22, 0],
          head: [-4, -22, 0],
          clavicle_r: [0, 10, 2],
          upperarm_r: [0, 44, 14],
          lowerarm_r: [0, 22, -6],
          hand_r: [0, 6, -4],
          Racket_Swing_Pivot: [16, 65, 22],
          upperarm_l: [0, -20, -14],
          lowerarm_l: [0, -20, 6],
          thigh_r: [-22, -6, 10],
          calf_r: [42, 0, 0],
          foot_r: [-20, 0, -6],
          thigh_l: [-18, 6, -10],
          calf_l: [36, 0, 0],
          foot_l: [-18, 0, 6],
        },
      },
    },
    {
      // 体前反手触球：稳稳在身体正前方横扫，拍面正对球网，绝不飞出画面外
      t: 0.22,
      ease: 'in',
      pose: {
        pelvisLiftMeters: -0.03,
        pelvisShiftMeters: [-0.02, 0.06],
        bones: {
          pelvis: [5, 8, 0],
          spine_01: [4, 2, 0],
          spine_02: [4, 2, 0],
          spine_03: [2, 2, 0],
          neck_01: [-4, -6, 0],
          head: [-4, -6, 0],
          clavicle_r: [0, 6, 0],
          upperarm_r: [0, 52, 6],
          lowerarm_r: [0, 16, -6],
          hand_r: [0, 4, -4],
          Racket_Swing_Pivot: [12, -46, 12],
          upperarm_l: [0, 24, -18],
          lowerarm_l: [0, -14, 4],
          thigh_r: [-22, 4, 8],
          calf_r: [38, 0, 0],
          foot_r: [-16, 0, -6],
          thigh_l: [-16, -4, -8],
          calf_l: [30, 0, 0],
          foot_l: [-14, 0, 6],
        },
      },
    },
    {
      // 反手舒展随挥：向身体右前上方张开，绝不折进后背/后脑勺
      t: 0.36,
      ease: 'back',
      pose: {
        pelvisLiftMeters: -0.06,
        pelvisShiftMeters: [-0.04, 0.06],
        bones: {
          pelvis: [4, -18, 0],
          spine_01: [3, -6, 2],
          spine_02: [2, -4, 2],
          spine_03: [2, -4, 0],
          neck_01: [-3, 16, 0],
          head: [-3, 18, 0],
          clavicle_r: [0, -6, -2],
          upperarm_r: [0, 12, -16],
          lowerarm_r: [0, 12, -8],
          hand_r: [0, -4, -4],
          Racket_Swing_Pivot: [-12, 32, 34],
          upperarm_l: [0, 32, -16],
          lowerarm_l: [0, -12, 6],
          thigh_r: [-24, -4, 10],
          calf_r: [44, 0, 0],
          foot_r: [-20, 0, -6],
          thigh_l: [-12, 6, -10],
          calf_l: [24, 0, 0],
          foot_l: [-12, 0, 6],
        },
      },
    },
    { t: 0.62, ease: 'out', pose: READY_POSE },
  ],
};

const FORE_SLICE_CLIP: ClipDef = {
  name: 'ForeSlice',
  duration: 0.60,
  splitUpper: true,
  keys: [
    { t: 0.0, pose: READY_POSE },
    {
      t: 0.16,
      ease: 'inOut',
      pose: {
        pelvisLiftMeters: -0.08,
        bones: {
          pelvis: [4, -20, 0],
          spine_01: [2, -8, 0],
          spine_02: [2, -8, 0],
          spine_03: [2, -6, 0],
          neck_01: [-3, 18, 0],
          head: [-3, 18, 0],
          upperarm_r: [0, -24, -12],
          lowerarm_r: [0, 18, -8],
          Racket_Swing_Pivot: [-18, -10, 36],
          upperarm_l: [0, -22, -14],
          thigh_r: [-22, -4, 10],
          calf_r: [42, 0, 0],
          foot_r: [-20, 0, -6],
          thigh_l: [-18, 4, -8],
          calf_l: [34, 0, 0],
          foot_l: [-16, 0, 6],
        },
      },
    },
    {
      t: 0.22,
      ease: 'in',
      pose: {
        pelvisLiftMeters: -0.10,
        bones: {
          pelvis: [6, 8, 0],
          spine_01: [6, 4, 0],
          spine_02: [5, 4, 0],
          neck_01: [-5, -8, 0],
          head: [-5, -8, 0],
          upperarm_r: [0, 32, 12],
          lowerarm_r: [0, 20, 6],
          Racket_Swing_Pivot: [34, -48, 18],
          upperarm_l: [0, 12, -16],
          thigh_r: [-20, 4, 8],
          calf_r: [38, 0, 0],
          foot_r: [-18, 0, -4],
          thigh_l: [-26, -4, -8],
          calf_l: [48, 0, 0],
          foot_l: [-22, 0, 6],
        },
      },
    },
    {
      t: 0.36,
      ease: 'back',
      pose: {
        pelvisLiftMeters: -0.12,
        bones: {
          pelvis: [8, 18, 0],
          spine_01: [6, 6, 0],
          spine_02: [5, 6, 0],
          neck_01: [-6, -12, 0],
          head: [-6, -14, 0],
          upperarm_r: [0, 46, 22],
          lowerarm_r: [0, 18, 8],
          Racket_Swing_Pivot: [42, 26, 16],
          upperarm_l: [0, 22, -16],
          thigh_r: [-18, 6, 8],
          calf_r: [34, 0, 0],
          foot_r: [-16, 0, -4],
          thigh_l: [-28, -4, -8],
          calf_l: [52, 0, 0],
          foot_l: [-24, 0, 6],
        },
      },
    },
    { t: 0.60, ease: 'out', pose: READY_POSE },
  ],
};

const BACK_SLICE_CLIP: ClipDef = {
  name: 'BackSlice',
  duration: 0.60,
  splitUpper: true,
  keys: [
    { t: 0.0, pose: READY_POSE },
    {
      t: 0.16,
      ease: 'inOut',
      pose: {
        pelvisLiftMeters: -0.08,
        bones: {
          pelvis: [4, 22, 0],
          spine_01: [3, 8, 0],
          spine_02: [3, 8, 0],
          neck_01: [-3, -18, 0],
          head: [-3, -18, 0],
          upperarm_r: [0, 38, -8],
          lowerarm_r: [0, 20, -8],
          Racket_Swing_Pivot: [-14, 58, 28],
          upperarm_l: [0, -18, -14],
          thigh_r: [-22, -4, 10],
          calf_r: [42, 0, 0],
          foot_r: [-20, 0, -6],
          thigh_l: [-18, 4, -8],
          calf_l: [34, 0, 0],
          foot_l: [-16, 0, 6],
        },
      },
    },
    {
      t: 0.22,
      ease: 'in',
      pose: {
        pelvisLiftMeters: -0.10,
        bones: {
          pelvis: [6, 6, 0],
          spine_01: [5, 2, 0],
          spine_02: [4, 2, 0],
          neck_01: [-4, -6, 0],
          head: [-4, -6, 0],
          upperarm_r: [0, 44, 14],
          lowerarm_r: [0, 14, 6],
          Racket_Swing_Pivot: [34, -42, 16],
          upperarm_l: [0, 22, -16],
          thigh_r: [-24, 4, 8],
          calf_r: [44, 0, 0],
          foot_r: [-20, 0, -6],
          thigh_l: [-18, -4, -8],
          calf_l: [34, 0, 0],
          foot_l: [-16, 0, 6],
        },
      },
    },
    {
      t: 0.36,
      ease: 'back',
      pose: {
        pelvisLiftMeters: -0.12,
        bones: {
          pelvis: [6, -16, 0],
          spine_01: [4, -6, 2],
          spine_02: [4, -4, 2],
          neck_01: [-4, 12, 0],
          head: [-4, 14, 0],
          upperarm_r: [0, 10, 16],
          lowerarm_r: [0, 10, 6],
          Racket_Swing_Pivot: [38, 22, 34],
          upperarm_l: [0, 30, -16],
          thigh_r: [-26, -4, 10],
          calf_r: [48, 0, 0],
          foot_r: [-22, 0, -6],
          thigh_l: [-16, 6, -10],
          calf_l: [30, 0, 0],
          foot_l: [-14, 0, 6],
        },
      },
    },
    { t: 0.60, ease: 'out', pose: READY_POSE },
  ],
};

const SMASH_CLIP: ClipDef = {
  name: 'Smash',
  duration: 0.66,
  splitUpper: true,
  keys: [
    { t: 0.0, pose: READY_POSE },
    {
      // 奖杯蓄力架势：下蹲蓄力 + 后仰弓腰 + 温和抬臂 + 拍头在右外上方高举绝不插头拉丝
      t: 0.18,
      ease: 'inOut',
      pose: {
        pelvisLiftMeters: -0.10,
        pelvisShiftMeters: [-0.04, -0.04],
        bones: {
          pelvis: [-6, -16, 0],
          spine_01: [-5, -8, 0],
          spine_02: [-5, -8, 0],
          spine_03: [-4, -6, 0],
          neck_01: [6, 14, 0],
          head: [4, 16, 0],
          clavicle_r: [0, -6, -6],
          upperarm_r: [-6, -12, -52],
          lowerarm_r: [0, 14, -14],
          Racket_Swing_Pivot: [10, 24, 10],
          clavicle_l: [0, -4, 8],
          upperarm_l: [0, -18, 36],
          lowerarm_l: [0, -10, 4],
          thigh_r: [-24, 0, 10],
          calf_r: [46, 0, 0],
          foot_r: [-22, 0, -6],
          thigh_l: [-24, 0, -10],
          calf_l: [46, 0, 0],
          foot_l: [-22, 0, 6],
        },
      },
    },
    {
      // 最高点跃起暴扣：真实世界高度腾空 +0.42m + 后勾双腿 + 扣腕下压拍面
      t: 0.24,
      ease: 'in',
      pose: {
        pelvisLiftMeters: 0.42,
        pelvisShiftMeters: [0.02, 0.08],
        bones: {
          pelvis: [10, 10, 0],
          spine_01: [6, 3, 0],
          spine_02: [5, 3, 0],
          spine_03: [3, 2, 0],
          neck_01: [-6, -8, 0],
          head: [-6, -8, 0],
          clavicle_r: [0, 8, -4],
          upperarm_r: [10, 24, -34],
          lowerarm_r: [0, 12, -8],
          Racket_Swing_Pivot: [38, 12, 24],
          upperarm_l: [0, -6, -24],
          lowerarm_l: [0, -24, 8],
          thigh_r: [18, 0, 8],
          calf_r: [62, 0, 0],
          foot_r: [24, 0, -4],
          thigh_l: [12, 0, -8],
          calf_l: [58, 0, 0],
          foot_l: [22, 0, 4],
        },
      },
    },
    {
      // 随挥落地缓冲深蹲
      t: 0.40,
      ease: 'back',
      pose: {
        pelvisLiftMeters: -0.14,
        pelvisShiftMeters: [0.04, 0.10],
        bones: {
          pelvis: [12, 20, 0],
          spine_01: [8, 10, -2],
          spine_02: [6, 8, -2],
          spine_03: [6, 6, 0],
          neck_01: [-8, -16, 0],
          head: [-8, -16, 0],
          clavicle_r: [0, 10, 4],
          upperarm_r: [8, 42, 22],
          lowerarm_r: [0, 20, -6],
          Racket_Swing_Pivot: [48, 30, 14],
          upperarm_l: [0, 22, -22],
          lowerarm_l: [0, -18, 6],
          thigh_r: [-30, 4, 12],
          calf_r: [56, 0, 0],
          foot_r: [-26, 0, -8],
          thigh_l: [-24, -4, -12],
          calf_l: [46, 0, 0],
          foot_l: [-22, 0, 8],
        },
      },
    },
    { t: 0.66, ease: 'out', pose: READY_POSE },
  ],
};

const SERVE_CLIP: ClipDef = {
  name: 'Serve',
  duration: 0.68,
  splitUpper: true,
  keys: [
    {
      t: 0.0,
      pose: {
        pelvisLiftMeters: -0.05,
        bones: {
          ...READY_POSE.bones,
          pelvis: [4, -10, 0],
          upperarm_l: [0, -26, -10],
          Racket_Swing_Pivot: [12, 34, 28],
        },
      },
    },
    {
      // 0~0.18s 左手高举抛球 + 奖杯蓄势
      t: 0.18,
      ease: 'inOut',
      pose: {
        pelvisLiftMeters: -0.10,
        pelvisShiftMeters: [-0.04, -0.03],
        bones: {
          pelvis: [-6, -18, 0],
          spine_01: [-5, -8, 0],
          spine_02: [-5, -8, 0],
          spine_03: [-4, -6, 0],
          neck_01: [6, 14, 0],
          head: [4, 16, 0],
          upperarm_r: [-6, -12, -52],
          lowerarm_r: [0, 14, -14],
          Racket_Swing_Pivot: [10, 24, 10],
          upperarm_l: [0, -18, 42],
          lowerarm_l: [0, -8, 4],
          thigh_r: [-24, 0, 10],
          calf_r: [46, 0, 0],
          foot_r: [-22, 0, -6],
          thigh_l: [-22, 0, -10],
          calf_l: [42, 0, 0],
          foot_l: [-20, 0, 6],
        },
      },
    },
    {
      // 0.26s 跃起 +0.38m 高点击球
      t: 0.26,
      ease: 'in',
      pose: {
        pelvisLiftMeters: 0.38,
        pelvisShiftMeters: [0.02, 0.08],
        bones: {
          pelvis: [10, 10, 0],
          spine_01: [6, 4, 0],
          spine_02: [5, 3, 0],
          neck_01: [-6, -8, 0],
          head: [-6, -8, 0],
          upperarm_r: [10, 22, -32],
          lowerarm_r: [0, 12, -8],
          Racket_Swing_Pivot: [36, 12, 24],
          upperarm_l: [0, -8, -22],
          thigh_r: [16, 0, 8],
          calf_r: [56, 0, 0],
          foot_r: [22, 0, -4],
          thigh_l: [10, 0, -8],
          calf_l: [52, 0, 0],
          foot_l: [20, 0, 4],
        },
      },
    },
    {
      t: 0.44,
      ease: 'back',
      pose: {
        pelvisLiftMeters: -0.12,
        pelvisShiftMeters: [0.04, 0.10],
        bones: {
          pelvis: [12, 20, 0],
          spine_01: [8, 8, -2],
          spine_02: [6, 8, -2],
          neck_01: [-8, -14, 0],
          head: [-8, -14, 0],
          upperarm_r: [8, 42, 22],
          lowerarm_r: [0, 20, -6],
          Racket_Swing_Pivot: [46, 28, 16],
          upperarm_l: [0, 20, -22],
          thigh_r: [-28, 4, 10],
          calf_r: [52, 0, 0],
          foot_r: [-24, 0, -6],
          thigh_l: [-22, -4, -10],
          calf_l: [42, 0, 0],
          foot_l: [-20, 0, 6],
        },
      },
    },
    { t: 0.68, ease: 'out', pose: READY_POSE },
  ],
};

// ===== 辅助状态片段 =====
const DIVE_CLIP: ClipDef = {
  name: 'Dive',
  duration: 0.48,
  keys: [
    { t: 0.0, pose: READY_POSE },
    {
      t: 0.14,
      ease: 'out',
      pose: {
        pelvisLiftMeters: 0.12,
        bones: {
          pelvis: [16, -10, 0],
          spine_01: [8, -4, 0],
          spine_02: [6, -4, 0],
          neck_01: [-14, 0, 0],
          head: [-12, 0, 0],
          upperarm_r: [0, -18, -72],
          lowerarm_r: [0, 4, -8],
          Racket_Swing_Pivot: [8, 22, 68],
          upperarm_l: [0, 16, -18],
          lowerarm_l: [0, -14, 6],
          thigh_r: [22, 0, 8],
          calf_r: [26, 0, 0],
          foot_r: [24, 0, 0],
          thigh_l: [28, 0, -8],
          calf_l: [20, 0, 0],
          foot_l: [24, 0, 0],
        },
      },
    },
    {
      t: 0.34,
      ease: 'inOut',
      pose: {
        pelvisLiftMeters: 0.05,
        bones: {
          pelvis: [12, -6, 0],
          spine_01: [6, -2, 0],
          spine_02: [4, 0, 0],
          neck_01: [-12, 0, 0],
          head: [-10, 0, 0],
          upperarm_r: [0, 28, -8],
          lowerarm_r: [0, 14, -4],
          Racket_Swing_Pivot: [20, 32, 32],
          upperarm_l: [0, 12, -18],
          thigh_r: [12, 0, 8],
          calf_r: [32, 0, 0],
          foot_r: [18, 0, 0],
          thigh_l: [16, 0, -8],
          calf_l: [26, 0, 0],
          foot_l: [18, 0, 0],
        },
      },
    },
    { t: 0.48, ease: 'out', pose: READY_POSE },
  ],
};

const HIT_REACT_CLIP: ClipDef = {
  name: 'HitReact',
  duration: 0.50,
  keys: [
    { t: 0.0, pose: READY_POSE },
    {
      t: 0.10,
      ease: 'out',
      pose: {
        pelvisLiftMeters: -0.10,
        bones: {
          pelvis: [-12, -4, 0],
          spine_01: [-8, -2, 3],
          spine_02: [-8, -2, 3],
          neck_01: [-6, 0, 0],
          head: [-8, 0, 0],
          upperarm_r: [0, -18, 12],
          lowerarm_r: [0, 14, -8],
          Racket_Swing_Pivot: [-24, 24, 34],
          upperarm_l: [0, 14, 10],
          lowerarm_l: [0, -16, 6],
          thigh_r: [-26, 0, 12],
          calf_r: [48, 0, 0],
          foot_r: [-20, 0, -6],
          thigh_l: [-22, 0, -12],
          calf_l: [42, 0, 0],
          foot_l: [-18, 0, 6],
        },
      },
    },
    {
      t: 0.28,
      ease: 'inOut',
      pose: {
        pelvisLiftMeters: -0.07,
        bones: {
          pelvis: [-6, 4, 0],
          spine_01: [-4, 2, -2],
          spine_02: [-4, 2, -2],
          neck_01: [-3, 0, 0],
          head: [-3, 0, 0],
          upperarm_r: [0, -10, 14],
          lowerarm_r: [0, 20, -8],
          Racket_Swing_Pivot: [-10, 32, 28],
          upperarm_l: [0, 8, -10],
          thigh_r: [-22, 0, 8],
          calf_r: [42, 0, 0],
          foot_r: [-18, 0, -4],
          thigh_l: [-22, 0, -8],
          calf_l: [42, 0, 0],
          foot_l: [-18, 0, 4],
        },
      },
    },
    { t: 0.50, ease: 'out', pose: READY_POSE },
  ],
};

const ULT_CHARGE_CLIP: ClipDef = {
  name: 'UltCharge',
  duration: 0.80,
  keys: [
    {
      t: 0.0,
      pose: {
        pelvisLiftMeters: -0.14,
        bones: {
          pelvis: [6, -8, 0],
          spine_01: [-5, -4, 0],
          spine_02: [-5, -4, 0],
          neck_01: [4, 4, 0],
          head: [4, 6, 0],
          upperarm_r: [-8, -10, -28],
          lowerarm_r: [0, 14, -12],
          Racket_Swing_Pivot: [-22, 32, 38],
          upperarm_l: [0, -22, -10],
          lowerarm_l: [0, -28, 8],
          thigh_r: [-30, 0, 16],
          calf_r: [56, 0, 0],
          foot_r: [-26, 0, -12],
          thigh_l: [-30, 0, -16],
          calf_l: [56, 0, 0],
          foot_l: [-26, 0, 12],
        },
      },
    },
    {
      t: 0.4,
      ease: 'inOut',
      pose: {
        pelvisLiftMeters: -0.08,
        bones: {
          pelvis: [4, -8, 0],
          spine_01: [-7, -4, 0],
          spine_02: [-7, -4, 0],
          neck_01: [5, 4, 0],
          head: [5, 6, 0],
          upperarm_r: [-10, -12, -32],
          lowerarm_r: [0, 16, -14],
          Racket_Swing_Pivot: [-28, 36, 42],
          upperarm_l: [0, -26, -8],
          lowerarm_l: [0, -32, 10],
          thigh_r: [-24, 0, 14],
          calf_r: [46, 0, 0],
          foot_r: [-22, 0, -10],
          thigh_l: [-24, 0, -14],
          calf_l: [46, 0, 0],
          foot_l: [-22, 0, 10],
        },
      },
    },
    {
      t: 0.80,
      ease: 'inOut',
      pose: {
        pelvisLiftMeters: -0.14,
        bones: {
          pelvis: [6, -8, 0],
          spine_01: [-5, -4, 0],
          spine_02: [-5, -4, 0],
          neck_01: [4, 4, 0],
          head: [4, 6, 0],
          upperarm_r: [-8, -10, -28],
          lowerarm_r: [0, 14, -12],
          Racket_Swing_Pivot: [-22, 32, 38],
          upperarm_l: [0, -22, -10],
          lowerarm_l: [0, -28, 8],
          thigh_r: [-30, 0, 16],
          calf_r: [56, 0, 0],
          foot_r: [-26, 0, -12],
          thigh_l: [-30, 0, -16],
          calf_l: [56, 0, 0],
          foot_l: [-26, 0, 12],
        },
      },
    },
  ],
};

const WIN_CLIP: ClipDef = {
  name: 'Win',
  duration: 1.2,
  keys: [
    {
      t: 0.0,
      pose: {
        pelvisLiftMeters: -0.06,
        bones: {
          pelvis: [3, -4, 0],
          spine_01: [-2, -3, 0],
          spine_02: [-2, -3, 0],
          neck_01: [2, 3, 0],
          head: [0, 3, 0],
          upperarm_r: [0, -4, -12],
          lowerarm_r: [0, 10, -6],
          Racket_Swing_Pivot: [-10, 36, 36],
          upperarm_l: [0, -8, 16],
          lowerarm_l: [0, -12, 6],
          thigh_r: [-20, 0, 8],
          calf_r: [38, 0, 0],
          foot_r: [-18, 0, -4],
          thigh_l: [-20, 0, -8],
          calf_l: [38, 0, 0],
          foot_l: [-18, 0, 4],
        },
      },
    },
    {
      t: 0.3,
      ease: 'out',
      pose: {
        pelvisLiftMeters: 0.28,
        bones: {
          pelvis: [-4, 6, 3],
          spine_01: [-5, 4, -3],
          spine_02: [-5, 4, -3],
          neck_01: [5, -4, 0],
          head: [4, -6, 0],
          upperarm_r: [0, -6, -24],
          lowerarm_r: [0, 8, -6],
          Racket_Swing_Pivot: [-12, 38, 42],
          upperarm_l: [0, 4, 24],
          lowerarm_l: [0, -10, 6],
          thigh_r: [12, 0, 8],
          calf_r: [44, 0, 0],
          foot_r: [16, 0, -4],
          thigh_l: [12, 0, -8],
          calf_l: [44, 0, 0],
          foot_l: [16, 0, 4],
        },
      },
    },
    {
      t: 0.6,
      ease: 'in',
      pose: {
        pelvisLiftMeters: -0.06,
        bones: {
          pelvis: [3, 4, 0],
          spine_01: [-2, 3, 0],
          spine_02: [-2, 3, 0],
          neck_01: [2, -3, 0],
          head: [0, -3, 0],
          upperarm_r: [0, -4, -10],
          lowerarm_r: [0, 10, -6],
          Racket_Swing_Pivot: [-8, 36, 34],
          upperarm_l: [0, -6, 18],
          lowerarm_l: [0, -12, 6],
          thigh_r: [-20, 0, 8],
          calf_r: [38, 0, 0],
          foot_r: [-18, 0, -4],
          thigh_l: [-20, 0, -8],
          calf_l: [38, 0, 0],
          foot_l: [-18, 0, 4],
        },
      },
    },
    {
      t: 0.9,
      ease: 'out',
      pose: {
        pelvisLiftMeters: 0.26,
        bones: {
          pelvis: [-4, -6, -3],
          spine_01: [-5, -4, 3],
          spine_02: [-5, -4, 3],
          neck_01: [5, 4, 0],
          head: [4, 6, 0],
          upperarm_r: [0, -6, -22],
          lowerarm_r: [0, 8, -6],
          Racket_Swing_Pivot: [-10, 38, 40],
          upperarm_l: [0, 4, 22],
          lowerarm_l: [0, -10, 6],
          thigh_r: [10, 0, 10],
          calf_r: [40, 0, 0],
          foot_r: [14, 0, -4],
          thigh_l: [10, 0, -10],
          calf_l: [40, 0, 0],
          foot_l: [14, 0, 4],
        },
      },
    },
    {
      t: 1.2,
      ease: 'in',
      pose: {
        pelvisLiftMeters: -0.06,
        bones: {
          pelvis: [3, -4, 0],
          spine_01: [-2, -3, 0],
          spine_02: [-2, -3, 0],
          neck_01: [2, 3, 0],
          head: [0, 3, 0],
          upperarm_r: [0, -4, -12],
          lowerarm_r: [0, 10, -6],
          Racket_Swing_Pivot: [-10, 36, 36],
          upperarm_l: [0, -8, 16],
          lowerarm_l: [0, -12, 6],
          thigh_r: [-20, 0, 8],
          calf_r: [38, 0, 0],
          foot_r: [-18, 0, -4],
          thigh_l: [-20, 0, -8],
          calf_l: [38, 0, 0],
          foot_l: [-18, 0, 4],
        },
      },
    },
  ],
};

const ALL_CLIP_DEFS: ClipDef[] = [
  READY_CLIP,
  RUN_CLIP,
  makeShuffleClip('ShuffleL', 1),
  makeShuffleClip('ShuffleR', -1),
  SPLIT_STEP_CLIP,
  FORE_DRIVE_CLIP,
  BACK_DRIVE_CLIP,
  FORE_SLICE_CLIP,
  BACK_SLICE_CLIP,
  SMASH_CLIP,
  SERVE_CLIP,
  DIVE_CLIP,
  HIT_REACT_CLIP,
  ULT_CHARGE_CLIP,
  WIN_CLIP,
];

function sampleClipDef(
  def: ClipDef,
  calib: RigCalibration,
  boneFilter: ReadonlySet<TennisBoneName> | null,
  clipName: string,
  includePelvisPos: boolean,
): THREE.AnimationClip {
  const fps = 30;
  const frameCount = Math.max(2, Math.round(def.duration * fps) + 1);
  const times: number[] = [];
  for (let i = 0; i < frameCount; i++) {
    times.push((i / (frameCount - 1)) * def.duration);
  }

  const keys = def.keys;
  const bonesToBake = boneFilter ? ALL_BONES.filter((b) => boneFilter.has(b)) : ALL_BONES;
  const quatBuffers: Record<string, number[]> = {};
  for (const b of bonesToBake) quatBuffers[b] = [];
  const pelvisPosBuffer: number[] = [];

  const qA = new THREE.Quaternion();
  const qB = new THREE.Quaternion();
  const qOut = new THREE.Quaternion();
  const pA = new THREE.Vector3();
  const pB = new THREE.Vector3();
  const pOut = new THREE.Vector3();

  for (let f = 0; f < frameCount; f++) {
    const t = times[f];
    let k0 = keys[0];
    let k1 = keys[keys.length - 1];
    for (let i = 0; i < keys.length - 1; i++) {
      if (t >= keys[i].t && t <= keys[i + 1].t) {
        k0 = keys[i];
        k1 = keys[i + 1];
        break;
      }
    }
    const span = Math.max(1e-5, k1.t - k0.t);
    const rawU = Math.max(0, Math.min(1, (t - k0.t) / span));
    const u = applyEase(rawU, k1.ease ?? 'inOut');

    for (const b of bonesToBake) {
      let e0 = k0.pose.bones?.[b];
      let e1 = k1.pose.bones?.[b];
      // 针对水平短翼（penguin）避免 Smash/Serve 引拍把拍头抬插进大头套；
      // 针对高 armDamp（lion/penguin）补偿 BackDrive 触球帧拍面朝向，确保正面宽拍面对球网。
      if (def.name === 'Smash' || def.name === 'Serve') {
        if (calib.isSideWing) {
          if (Math.abs(k0.t - 0.18) < 1e-3 && b === 'upperarm_r') e0 = [-4, -14, -10];
          if (Math.abs(k1.t - 0.18) < 1e-3 && b === 'upperarm_r') e1 = [-4, -14, -10];
          if (Math.abs(k0.t - 0.18) < 1e-3 && b === 'Racket_Swing_Pivot') e0 = [8, 22, 42];
          if (Math.abs(k1.t - 0.18) < 1e-3 && b === 'Racket_Swing_Pivot') e1 = [8, 22, 42];
        }
      } else if (def.name === 'BackDrive' && calib.armDamp > 0.65 && b === 'Racket_Swing_Pivot') {
        if (Math.abs(k0.t - 0.22) < 1e-3) e0 = [12, -74, 12];
        if (Math.abs(k1.t - 0.22) < 1e-3) e1 = [12, -74, 12];
      }
      poseToLocalQuat(b, e0, calib, qA);
      poseToLocalQuat(b, e1, calib, qB);
      qOut.slerpQuaternions(qA, qB, u);
      quatBuffers[b].push(qOut.x, qOut.y, qOut.z, qOut.w);
    }

    if (includePelvisPos) {
      poseToPelvisPos(k0.pose, calib, pA);
      poseToPelvisPos(k1.pose, calib, pB);
      pOut.lerpVectors(pA, pB, u);
      pelvisPosBuffer.push(pOut.x, pOut.y, pOut.z);
    }
  }

  const tracks: THREE.KeyframeTrack[] = [];
  for (const b of bonesToBake) {
    tracks.push(new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, quatBuffers[b]));
  }
  if (includePelvisPos) {
    tracks.push(new THREE.VectorKeyframeTrack('pelvis.position', times, pelvisPosBuffer));
  }
  return new THREE.AnimationClip(clipName, def.duration, tracks);
}

/**
 * 为指定角色构建零拉丝 30fps Q 版网球动作库（含上下半身拆分与世界米数腾空）。
 */
export function buildTennisClips(calib: RigCalibration): Map<string, THREE.AnimationClip> {
  const clips = new Map<string, THREE.AnimationClip>();
  for (const def of ALL_CLIP_DEFS) {
    clips.set(def.name, sampleClipDef(def, calib, null, def.name, true));
    if (def.splitUpper) {
      clips.set(`${def.name}_Upper`, sampleClipDef(def, calib, UPPER_BONES, `${def.name}_Upper`, false));
    }
    if (def.splitLower) {
      clips.set(`${def.name}_Lower`, sampleClipDef(def, calib, LOWER_BONES, `${def.name}_Lower`, true));
    }
  }
  return clips;
}
