import { AI_CONFIGS, AIM_MAX_Z, AIM_MIN_Z, AiDifficulty, HALF_L, HALF_W, SAFE_MARGIN, SwingSide } from './types';
import { TennisBall } from './ball';

export interface AiCommand {
  moveX: number;
  moveZ: number;
  aimX: number;
  aimZ: number;
  swing: {
    side: SwingSide;
    depth: number;
  } | null;
}

export class AiController {
  private reactionTimer = 0;
  private cachedTargetX = 0;
  private cachedTargetZ = -6.8;
  private mistakeBiasX = 0;
  private lastRallySeen = -1;
  // 每记必杀球只判定一次 AI 是否卡准极限时机窗，避免每帧重骰变成 100% 反制
  private lastUltKey = '';
  private willCounterUlt = false;

  public reset(): void {
    this.reactionTimer = 0;
    this.cachedTargetX = 0;
    this.cachedTargetZ = -6.8;
    this.mistakeBiasX = 0;
    this.lastRallySeen = -1;
    this.lastUltKey = '';
    this.willCounterUlt = false;
  }

  public update(
    dt: number,
    difficulty: AiDifficulty,
    aiX: number,
    aiZ: number,
    aiSpeed: number,
    balls: TennisBall[],
    rallyCount: number,
    ultReady: boolean,
    sweetRadius: number,
    isAiServing: boolean,
  ): AiCommand {
    const cfg = AI_CONFIGS[difficulty];
    const maxStepSpeed = aiSpeed * cfg.speedRatio;

    if (isAiServing) {
      return {
        moveX: 0,
        moveZ: 0,
        aimX: (Math.random() - 0.5) * 4.5,
        aimZ: 6.2,
        swing: { side: 'right', depth: difficulty === 'novice' ? 0.52 : 0.82 },
      };
    }

    // 寻找最威胁的朝 AI 半场（z < 0）飞来的球
    const incoming = balls
      .filter((b) => b.active && b.lastHitter === 0)
      .sort((a, b) => a.position.z - b.position.z);
    const targetBall = incoming[0] ?? null;

    this.reactionTimer -= dt * 1000;
    if (this.reactionTimer <= 0) {
      this.reactionTimer = cfg.reactionDelayMs;
      if (targetBall) {
        if (rallyCount !== this.lastRallySeen) {
          this.lastRallySeen = rallyCount;
          if (rallyCount >= cfg.mistakeAfterRally) {
            const extra = Math.min(2.6, (rallyCount - cfg.mistakeAfterRally + 1) * 0.48);
            this.mistakeBiasX = (Math.random() > 0.5 ? 1 : -1) * extra;
          } else {
            this.mistakeBiasX = (Math.random() - 0.5) * (difficulty === 'novice' ? 0.85 : 0.18);
          }
        }
        const tx = targetBall.linearMode ? targetBall.position.x : targetBall.targetPos.x;
        const tz = targetBall.linearMode ? -7.2 : Math.min(-2.1, Math.max(-(HALF_L - 0.8), targetBall.targetPos.z));
        this.cachedTargetX = Math.max(-(HALF_W - 0.4), Math.min(HALF_W - 0.4, tx + this.mistakeBiasX));
        this.cachedTargetZ = tz;
      } else {
        this.cachedTargetX = 0;
        this.cachedTargetZ = -6.8;
      }
    }

    const dx = this.cachedTargetX - aiX;
    const dz = this.cachedTargetZ - aiZ;
    const dist = Math.hypot(dx, dz);
    let moveX = 0;
    let moveZ = 0;
    if (dist > 0.18) {
      const ratio = Math.min(1, maxStepSpeed / Math.max(0.1, aiSpeed));
      moveX = (dx / dist) * ratio;
      moveZ = (dz / dist) * ratio;
    }

    let swing: AiCommand['swing'] = null;
    if (targetBall && targetBall.hitCooldown <= 0 && targetBall.position.z < 0.25) {
      const bd = Math.hypot(targetBall.position.x - aiX, targetBall.position.z - aiZ);
      const isUlt = targetBall.isUltimate();

      if (isUlt) {
        const ultKey = `${targetBall.id}:${targetBall.special}:${rallyCount}`;
        if (ultKey !== this.lastUltKey) {
          this.lastUltKey = ultKey;
          this.willCounterUlt = Math.random() < cfg.counterUltChance;
        }
        // 成功率通过时卡在极限内圈精确回击；未通过则提前乱挥或漏接，吃负面状态
        const parryDist = targetBall.linearMode ? 2.15 : 1.38;
        if (this.willCounterUlt && bd <= parryDist && targetBall.position.y < 3.4) {
          swing = { side: 'right', depth: 0.9 };
        } else if (!this.willCounterUlt && bd <= sweetRadius && bd > parryDist + 0.35 && difficulty !== 'novice') {
          // 进阶/超频失手时提前挥拍被必杀击穿
          swing = { side: 'right', depth: 0.7 };
        }
      } else if (bd <= sweetRadius + 0.1 && targetBall.position.y < 3.4) {
        if (ultReady && difficulty !== 'novice' && Math.random() < (difficulty === 'overclock' ? 0.55 : 0.25)) {
          // 满能双扳机仅用于释放必杀技
          swing = { side: 'dual', depth: 1.0 };
        } else {
          const useSlice = Math.random() < 0.34;
          const side: SwingSide = useSlice ? 'left' : 'right';
          const depth =
            difficulty === 'novice'
              ? 0.38 + Math.random() * 0.28
              : difficulty === 'pro'
                ? 0.55 + Math.random() * 0.42
                : 0.78 + Math.random() * 0.22;
          swing = { side, depth };
        }
      }
    }

    const aimX = cfg.aimAggressive
      ? (Math.random() > 0.5 ? 1 : -1) * (2.6 + Math.random() * 2.2)
      : (Math.random() - 0.5) * (HALF_W * 1.4 - SAFE_MARGIN);
    const aimZ = AIM_MIN_Z + 1.8 + Math.random() * (AIM_MAX_Z - AIM_MIN_Z - 2.4);

    return { moveX, moveZ, aimX, aimZ, swing };
  }
}
