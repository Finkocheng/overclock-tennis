import { AI_CONFIGS, AiDifficulty, HALF_L, HALF_W, SAFE_MARGIN, SwingSide } from './types';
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
  private lastUltBallId = -1;
  private willParryCurrentUlt = false;

  public reset(): void {
    this.reactionTimer = 0;
    this.cachedTargetX = 0;
    this.cachedTargetZ = -6.8;
    this.mistakeBiasX = 0;
    this.lastRallySeen = -1;
    this.lastUltBallId = -1;
    this.willParryCurrentUlt = false;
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
        swing: { side: 'right', depth: difficulty === 'novice' ? 0.52 : 0.78 },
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
      const ratio = Math.min(1, maxStepSpeed / aiSpeed);
      moveX = (dx / dist) * ratio;
      moveZ = (dz / dist) * ratio;
    }

    let swing: AiCommand['swing'] = null;
    if (targetBall && targetBall.hitCooldown <= 0 && targetBall.position.z < 0.25) {
      const bd = Math.hypot(targetBall.position.x - aiX, targetBall.position.z - aiZ);
      const isUlt = targetBall.isUltimate();

      if (isUlt) {
        // 每颗必杀球仅判定一次是否成功精准弹反，失败则真实吃到冰冻/拍墙/触电
        if (targetBall.id !== this.lastUltBallId) {
          this.lastUltBallId = targetBall.id;
          this.willParryCurrentUlt = Math.random() < cfg.parryUltChance;
        }
        if (this.willParryCurrentUlt && targetBall.position.z < -2.2) {
          const speed = targetBall.getApproachSpeed();
          const tta = bd / Math.max(8, speed);
          if (tta <= 0.19 && bd <= Math.max(2.3, speed * 0.21)) {
            swing = { side: 'right', depth: 0.92 };
          }
        }
      } else if (bd <= sweetRadius + 0.1 && targetBall.position.y < 3.4) {
        if (ultReady && difficulty !== 'novice' && Math.random() < (difficulty === 'overclock' ? 0.55 : 0.28)) {
          swing = { side: 'dual', depth: 1.0 };
        } else {
          const useSlice = Math.random() < 0.35;
          const side: SwingSide = useSlice ? 'left' : 'right';
          const depth =
            difficulty === 'novice'
              ? 0.38 + Math.random() * 0.28
              : difficulty === 'pro'
                ? 0.52 + Math.random() * 0.42
                : 0.76 + Math.random() * 0.24;
          swing = { side, depth };
        }
      }
    }

    const aimX = cfg.aimAggressive
      ? (Math.random() > 0.5 ? 1 : -1) * (2.6 + Math.random() * 2.2)
      : (Math.random() - 0.5) * (HALF_W * 1.4 - SAFE_MARGIN);
    const aimZ = 2.8 + Math.random() * 6.0;

    return { moveX, moveZ, aimX, aimZ, swing };
  }
}
