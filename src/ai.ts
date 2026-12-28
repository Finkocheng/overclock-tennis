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

  public reset(): void {
    this.reactionTimer = 0;
    this.cachedTargetX = 0;
    this.cachedTargetZ = -6.8;
    this.mistakeBiasX = 0;
    this.lastRallySeen = -1;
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
    overheated: boolean,
    sweetRadius: number,
    isAiServing: boolean,
    goldenZone: { active: boolean; x: number; z: number } | null,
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
        this.cachedTargetZ = goldenZone?.active && goldenZone.z < 0 ? goldenZone.z : tz;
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
      const isUlt =
        targetBall.special === 'ice_ult' ||
        targetBall.special === 'meteor_ult' ||
        targetBall.special === 'laser_ult';

      if (bd <= sweetRadius + (isUlt ? 0.35 : 0.1) && targetBall.position.y < 3.4) {
        if (isUlt && !overheated && Math.random() < cfg.blockUltChance) {
          swing = { side: 'dual', depth: 1.0 };
        } else if (ultReady && difficulty !== 'novice' && Math.random() < (difficulty === 'overclock' ? 0.55 : 0.25)) {
          swing = { side: 'dual', depth: 1.0 };
        } else {
          const side: SwingSide = targetBall.position.x < aiX ? 'left' : 'right';
          const depth =
            difficulty === 'novice'
              ? 0.38 + Math.random() * 0.28
              : difficulty === 'pro'
                ? 0.52 + Math.random() * 0.42
                : 0.72 + Math.random() * 0.28;
          swing = { side, depth };
        }
      }
    }

    const aimX = cfg.aimAggressive
      ? (Math.random() > 0.5 ? 1 : -1) * (2.6 + Math.random() * 2.2)
      : (Math.random() - 0.5) * (HALF_W * 1.4 - SAFE_MARGIN);
    const aimZ = 5.4 + Math.random() * 3.1;

    return { moveX, moveZ, aimX, aimZ, swing };
  }
}
