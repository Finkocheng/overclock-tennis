import * as THREE from 'three';
import { HALF_L, HALF_W, NET_H, PlayerIndex, SAFE_MARGIN, WALL_HALF_W } from './types';

export type BallSpecialType =
  | 'normal'
  | 'ice_slice'
  | 'flame_power'
  | 'ice_ult'
  | 'meteor_ult'
  | 'laser_ult'
  | 'golden_smash';

export interface BallShotParams {
  start: THREE.Vector3;
  targetX: number;
  targetZ: number;
  duration: number;
  arcHeight: number;
  lastHitter: PlayerIndex;
  special: BallSpecialType;
  tier: number;
  curveX?: number;
  fromBlock?: boolean;
  fromOverload?: boolean;
  fromServe?: boolean;
}

export class TennisBall {
  public readonly id: number;
  public readonly mesh: THREE.Group;
  private coreMesh: THREE.Mesh;
  private glowMesh: THREE.Mesh;
  private bombMesh: THREE.Mesh;
  private fuseMesh: THREE.Mesh;

  public active = true;
  public position = new THREE.Vector3(0, 1.4, 8);
  public startPos = new THREE.Vector3();
  public targetPos = new THREE.Vector3();
  public prevPos = new THREE.Vector3();

  public lastHitter: PlayerIndex = 0;
  public special: BallSpecialType = 'normal';
  public tier = 0;
  public flightTime = 0;
  public duration = 0.8;
  public arcHeight = 2.6;
  public curveX = 0;
  public fromBlock = false;
  public fromOverload = false;
  public fromServe = false;

  public bounceCount = 0;
  public crossedNet = false;
  public hasLandedFirst = false;

  // 直线飞行 / 激光折射模式
  public linearMode = false;
  public linearVel = new THREE.Vector3();
  public laserBounced = false;
  public laserOrigin = new THREE.Vector3();

  // 巨型炸弹模式
  public isBomb = false;
  public bombTimer = 0;
  public bombTickAccum = 0;

  // 二段弹跳物理参数（确定性落地后弹起）
  public postBounce = false;
  public vel = new THREE.Vector3();

  public hitCooldown = 0;

  constructor(id: number, scene: THREE.Scene) {
    this.id = id;
    this.mesh = new THREE.Group();

    this.coreMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 18, 16),
      new THREE.MeshStandardMaterial({
        color: 0xd9f99d,
        emissive: 0x84cc16,
        emissiveIntensity: 0.35,
        roughness: 0.32,
      }),
    );
    this.coreMesh.castShadow = true;
    this.mesh.add(this.coreMesh);

    this.glowMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.36, 16, 14),
      new THREE.MeshBasicMaterial({
        color: 0xf55b00,
        transparent: true,
        opacity: 0.0,
      }),
    );
    this.mesh.add(this.glowMesh);

    // 巨型炸弹外壳
    this.bombMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 18, 16),
      new THREE.MeshStandardMaterial({
        color: 0x111827,
        emissive: 0xef4444,
        emissiveIntensity: 0.4,
        roughness: 0.35,
        metalness: 0.65,
      }),
    );
    this.bombMesh.visible = false;
    this.mesh.add(this.bombMesh);

    this.fuseMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, 0.28, 8),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 }),
    );
    this.fuseMesh.position.set(0.14, 0.44, 0);
    this.fuseMesh.rotation.z = -0.35;
    this.fuseMesh.visible = false;
    this.mesh.add(this.fuseMesh);

    scene.add(this.mesh);
  }

  public dispose(scene: THREE.Scene): void {
    scene.remove(this.mesh);
  }

  public launchArc(params: BallShotParams): void {
    this.active = true;
    this.linearMode = false;
    this.postBounce = false;
    this.bounceCount = 0;
    this.crossedNet = false;
    this.hasLandedFirst = false;
    this.hitCooldown = 0.14;

    this.startPos.copy(params.start);
    this.position.copy(params.start);
    this.prevPos.copy(params.start);

    // 普通球落点钳位在界内（留 0.3m 安全边距），避免新手误抽界外
    const clampedX = Math.max(-(HALF_W - SAFE_MARGIN), Math.min(HALF_W - SAFE_MARGIN, params.targetX));
    const clampedZ = Math.max(-(HALF_L - SAFE_MARGIN), Math.min(HALF_L - SAFE_MARGIN, params.targetZ));
    this.targetPos.set(clampedX, 0.24, clampedZ);

    this.duration = Math.max(0.32, params.duration);
    this.arcHeight = params.arcHeight;
    this.curveX = params.curveX ?? 0;
    this.flightTime = 0;
    this.lastHitter = params.lastHitter;
    this.special = params.special;
    this.tier = params.tier;
    this.fromBlock = !!params.fromBlock;
    this.fromOverload = !!params.fromOverload;
    this.fromServe = !!params.fromServe;

    this.syncAppearance();
  }

  public launchLaser(start: THREE.Vector3, targetX: number, targetZ: number, lastHitter: PlayerIndex): void {
    this.active = true;
    this.linearMode = true;
    this.postBounce = false;
    this.bounceCount = 0;
    this.crossedNet = false;
    this.hasLandedFirst = false;
    this.laserBounced = false;
    this.hitCooldown = 0.16;

    this.startPos.copy(start);
    this.position.copy(start);
    this.prevPos.copy(start);
    this.laserOrigin.copy(start);
    this.lastHitter = lastHitter;
    this.special = 'laser_ult';

    const dir = new THREE.Vector3(targetX - start.x, 0, targetZ - start.z);
    if (dir.lengthSq() < 0.01) dir.set(0, 0, lastHitter === 0 ? -1 : 1);
    dir.normalize();
    this.linearVel.copy(dir).multiplyScalar(25.5);
    this.position.y = 1.12;
    this.syncAppearance();
  }

  public setBomb(active: boolean, duration = 4.0): void {
    this.isBomb = active;
    if (active) {
      this.bombTimer = duration;
      this.bombTickAccum = 0;
    }
    this.syncAppearance();
  }

  public syncAppearance(): void {
    const coreMat = this.coreMesh.material as THREE.MeshStandardMaterial;
    const glowMat = this.glowMesh.material as THREE.MeshBasicMaterial;
    this.bombMesh.visible = this.isBomb;
    this.fuseMesh.visible = this.isBomb;
    this.coreMesh.visible = !this.isBomb;

    if (this.special === 'laser_ult') {
      this.mesh.scale.setScalar(1.9);
      coreMat.color.setHex(0x67e8f9);
      coreMat.emissive.setHex(0x00d4ff);
      coreMat.emissiveIntensity = 2.6;
      glowMat.color.setHex(0x00d4ff);
      glowMat.opacity = 0.55;
    } else if (this.special === 'ice_ult') {
      this.mesh.scale.setScalar(1.75);
      coreMat.color.setHex(0xbae6fd);
      coreMat.emissive.setHex(0x38bdf8);
      coreMat.emissiveIntensity = 1.8;
      glowMat.color.setHex(0x7dd3fc);
      glowMat.opacity = 0.45;
    } else if (this.special === 'meteor_ult') {
      this.mesh.scale.setScalar(1.85);
      coreMat.color.setHex(0xfde047);
      coreMat.emissive.setHex(0xf55b00);
      coreMat.emissiveIntensity = 2.6;
      glowMat.color.setHex(0xef4444);
      glowMat.opacity = 0.55;
    } else if (this.special === 'ice_slice') {
      this.mesh.scale.setScalar(1.12);
      coreMat.color.setHex(0xe0f2fe);
      coreMat.emissive.setHex(0x22d3ee);
      coreMat.emissiveIntensity = 1.1;
      glowMat.color.setHex(0x38bdf8);
      glowMat.opacity = 0.28;
    } else if (this.special === 'flame_power' || this.special === 'golden_smash') {
      this.mesh.scale.setScalar(this.special === 'golden_smash' ? 1.32 : 1.18);
      const isGold = this.special === 'golden_smash';
      coreMat.color.setHex(isGold ? 0xfef08a : 0xfed7aa);
      coreMat.emissive.setHex(isGold ? 0xfacc15 : 0xf55b00);
      coreMat.emissiveIntensity = 1.8;
      glowMat.color.setHex(isGold ? 0xfacc15 : 0xf97316);
      glowMat.opacity = 0.42;
    } else {
      // 连击升温 4 档：0 普通 / 1 火焰 / 2 闪电 / 3 太阳陨石
      this.mesh.scale.setScalar(1 + this.tier * 0.14);
      if (this.tier === 0) {
        coreMat.color.setHex(0xd9f99d);
        coreMat.emissive.setHex(0x84cc16);
        coreMat.emissiveIntensity = 0.42;
        glowMat.opacity = 0.0;
      } else if (this.tier === 1) {
        coreMat.color.setHex(0xfdba74);
        coreMat.emissive.setHex(0xf55b00);
        coreMat.emissiveIntensity = 1.5;
        glowMat.color.setHex(0xf97316);
        glowMat.opacity = 0.32;
      } else if (this.tier === 2) {
        coreMat.color.setHex(0xa5f3fc);
        coreMat.emissive.setHex(0x00d4ff);
        coreMat.emissiveIntensity = 1.9;
        glowMat.color.setHex(0x38bdf8);
        glowMat.opacity = 0.4;
      } else {
        coreMat.color.setHex(0xfef08a);
        coreMat.emissive.setHex(0xef4444);
        coreMat.emissiveIntensity = 2.4;
        glowMat.color.setHex(0xfacc15);
        glowMat.opacity = 0.52;
      }
    }
  }

  public getProgress(): number {
    if (this.linearMode) return 0;
    return Math.min(1, this.flightTime / this.duration);
  }

  public step(dt: number): {
    bounced: boolean;
    crossedNet: boolean;
    hitNetTop: boolean;
    laserWallBounce: THREE.Vector3 | null;
    outBackLine: boolean;
    bombTick: 'normal' | 'urgent' | null;
    bombExploded: boolean;
  } {
    const events = {
      bounced: false,
      crossedNet: false,
      hitNetTop: false,
      laserWallBounce: null as THREE.Vector3 | null,
      outBackLine: false,
      bombTick: null as 'normal' | 'urgent' | null,
      bombExploded: false,
    };

    if (!this.active) return events;
    this.hitCooldown = Math.max(0, this.hitCooldown - dt);
    this.prevPos.copy(this.position);

    if (this.isBomb) {
      this.bombTimer -= dt;
      const interval = this.bombTimer < 1.5 ? 0.22 : 0.55;
      this.bombTickAccum += dt;
      if (this.bombTickAccum >= interval && this.bombTimer > 0) {
        this.bombTickAccum = 0;
        events.bombTick = this.bombTimer < 1.5 ? 'urgent' : 'normal';
        const bmat = this.bombMesh.material as THREE.MeshStandardMaterial;
        bmat.emissiveIntensity = bmat.emissiveIntensity > 1 ? 0.4 : 2.1;
      }
      if (this.bombTimer <= 0) {
        events.bombExploded = true;
      }
    }

    if (this.linearMode) {
      this.position.addScaledVector(this.linearVel, dt);
      this.position.y = 1.12;
      // 撞击左右侧墙：不判出界，触发 1 次镜面折射
      if (!this.laserBounced && Math.abs(this.position.x) >= WALL_HALF_W - 0.35) {
        this.laserBounced = true;
        this.position.x = Math.sign(this.position.x) * (WALL_HALF_W - 0.38);
        this.linearVel.x *= -1;
        events.laserWallBounce = this.position.clone();
      }
      if (Math.abs(this.position.z) >= HALF_L + 1.4) {
        events.outBackLine = true;
      }
    } else if (!this.postBounce) {
      this.flightTime += dt;
      const t = Math.min(1, this.flightTime / this.duration);
      const x = THREE.MathUtils.lerp(this.startPos.x, this.targetPos.x, t) + Math.sin(t * Math.PI) * this.curveX;
      const z = THREE.MathUtils.lerp(this.startPos.z, this.targetPos.z, t);
      const baseH = THREE.MathUtils.lerp(this.startPos.y, this.targetPos.y, t);
      const y = baseH + 4 * this.arcHeight * t * (1 - t);
      this.position.set(x, Math.max(0.24, y), z);

      // 检测是否过网
      if (!this.crossedNet && Math.sign(this.prevPos.z) !== Math.sign(this.position.z) && this.prevPos.z !== 0) {
        this.crossedNet = true;
        events.crossedNet = true;
        if (this.position.y < NET_H + 0.14) {
          this.position.y = NET_H + 0.2;
          this.duration *= 1.14; // 擦网减速过网，不判死球
          events.hitNetTop = true;
        }
      }

      if (t >= 1) {
        this.postBounce = true;
        this.bounceCount = 1;
        this.hasLandedFirst = true;
        events.bounced = true;

        const dirZ = Math.sign(this.targetPos.z - this.startPos.z) || 1;
        const dx = (this.targetPos.x - this.startPos.x) / this.duration;
        const speedMul = this.special === 'meteor_ult' ? 1.35 : this.special === 'ice_ult' ? 1.25 : 0.72;
        this.vel.set(
          dx * 0.65,
          this.special === 'meteor_ult' ? 4.4 : this.fromBlock ? 4.8 : 4.2,
          dirZ * Math.max(6.2, Math.abs((this.targetPos.z - this.startPos.z) / this.duration) * speedMul),
        );
      }
    } else {
      // 第一次落地后的自然弹跳（二次落地判丢分）
      this.vel.y -= 14.5 * dt;
      this.position.addScaledVector(this.vel, dt);
      if (this.position.y <= 0.24 && this.vel.y < 0) {
        this.position.y = 0.24;
        this.vel.y = Math.abs(this.vel.y) * 0.52;
        this.bounceCount++;
        events.bounced = true;
      }
      if (Math.abs(this.position.z) >= HALF_L + 1.6) {
        events.outBackLine = true;
      }
    }

    this.mesh.position.copy(this.position);
    this.mesh.rotation.x += dt * 9;
    this.mesh.rotation.y += dt * 6;
    return events;
  }
}
