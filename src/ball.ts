import * as THREE from 'three';
import { HALF_L, HALF_W, NET_H, PlayerIndex, SAFE_MARGIN, WALL_HALF_W } from './types';

export type BallSpecialType =
  | 'normal'
  | 'ice_slice'
  | 'flame_power'
  | 'ice_ult'
  | 'meteor_ult'
  | 'laser_ult'
  | 'parry_counter';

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
  fromOverload?: boolean;
  fromServe?: boolean;
}

interface TrailStyle {
  headColor: number;
  tailColor: number;
  width: number;
  opacity: number;
  zigzag: number;
}

const TRAIL_POINTS = 22;
const UP_AXIS = new THREE.Vector3(0, 1, 0);

let cachedShadowTex: THREE.CanvasTexture | null = null;

function getBallShadowTexture(): THREE.CanvasTexture {
  if (cachedShadowTex) return cachedShadowTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  g.addColorStop(0, 'rgba(3, 8, 18, 0.92)');
  g.addColorStop(0.45, 'rgba(3, 8, 18, 0.56)');
  g.addColorStop(0.78, 'rgba(3, 8, 18, 0.16)');
  g.addColorStop(1, 'rgba(3, 8, 18, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  cachedShadowTex = new THREE.CanvasTexture(c);
  cachedShadowTex.colorSpace = THREE.SRGBColorSpace;
  return cachedShadowTex;
}

export class TennisBall {
  public readonly id: number;
  public readonly mesh: THREE.Group;
  private coreMesh: THREE.Mesh;
  private glowMesh: THREE.Mesh;
  private bombMesh: THREE.Mesh;
  private fuseMesh: THREE.Mesh;

  // 球体正下方动态地面投影圆影
  private shadowMesh: THREE.Mesh;
  private shadowMat: THREE.MeshBasicMaterial;

  // 连贯 3D 丝带拖尾（水平 + 垂直双正交丝带 + 类级复用零 GC）
  private trailMesh: THREE.Mesh;
  private trailGeo: THREE.BufferGeometry;
  private trailMat: THREE.MeshBasicMaterial;
  private trailPositions: Float32Array;
  private trailColors: Float32Array;
  private trailRing: THREE.Vector3[];
  private trailCount = 0;
  private trailPhase = 0;

  // 零 GC 复用临时向量与颜色
  private readonly _headCol = new THREE.Color();
  private readonly _tailCol = new THREE.Color();
  private readonly _tmpCol = new THREE.Color();
  private readonly _dir = new THREE.Vector3();
  private readonly _side = new THREE.Vector3();
  private readonly _ortho = new THREE.Vector3();
  private readonly _pt = new THREE.Vector3();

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

    this.shadowMat = new THREE.MeshBasicMaterial({
      map: getBallShadowTexture(),
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.shadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 1.18), this.shadowMat);
    this.shadowMesh.rotation.x = -Math.PI / 2;
    this.shadowMesh.position.set(0, 0.028, 8);
    this.shadowMesh.renderOrder = 3;

    // 预分配固定长度轨迹点池（零 GC）
    this.trailRing = Array.from({ length: TRAIL_POINTS }, () => new THREE.Vector3());

    const vertsPerRibbon = TRAIL_POINTS * 2;
    const totalVerts = vertsPerRibbon * 2;
    this.trailPositions = new Float32Array(totalVerts * 3);
    this.trailColors = new Float32Array(totalVerts * 3);
    const indices: number[] = [];
    for (let r = 0; r < 2; r++) {
      const base = r * vertsPerRibbon;
      for (let i = 0; i < TRAIL_POINTS - 1; i++) {
        const a = base + i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
    }
    this.trailGeo = new THREE.BufferGeometry();
    this.trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPositions, 3));
    this.trailGeo.setAttribute('color', new THREE.BufferAttribute(this.trailColors, 3));
    this.trailGeo.setIndex(indices);

    this.trailMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.trailMesh = new THREE.Mesh(this.trailGeo, this.trailMat);
    this.trailMesh.frustumCulled = false;
    this.trailMesh.visible = false;
    this.trailMesh.renderOrder = 2;

    scene.add(this.mesh, this.shadowMesh, this.trailMesh);
  }

  public isUltimate(): boolean {
    return this.special === 'ice_ult' || this.special === 'meteor_ult' || this.special === 'laser_ult';
  }

  public getApproachSpeed(): number {
    if (this.linearMode) {
      return Math.max(10, this.linearVel.length());
    }
    if (this.postBounce) {
      return Math.max(8, Math.hypot(this.vel.x, this.vel.z));
    }
    const horizDist = Math.hypot(this.targetPos.x - this.startPos.x, this.targetPos.z - this.startPos.z);
    return Math.max(10, horizDist / Math.max(0.25, this.duration));
  }

  public dispose(scene: THREE.Scene): void {
    scene.remove(this.mesh, this.shadowMesh, this.trailMesh);
    this.shadowMesh.geometry.dispose();
    this.shadowMat.dispose();
    this.trailGeo.dispose();
    this.trailMat.dispose();
  }

  public clearTrail(): void {
    this.trailCount = 0;
    this.trailMesh.visible = false;
  }

  private pushTrailPoint(src: THREE.Vector3): void {
    const cap = Math.min(this.trailCount, TRAIL_POINTS - 1);
    for (let i = cap; i > 0; i--) {
      this.trailRing[i].copy(this.trailRing[i - 1]);
    }
    this.trailRing[0].copy(src);
    if (this.trailCount < TRAIL_POINTS) {
      this.trailCount++;
    }
  }

  public setIdlePosition(x: number, y: number, z: number): void {
    this.position.set(x, y, z);
    this.prevPos.copy(this.position);
    this.mesh.position.copy(this.position);
    this.clearTrail();
    this.syncShadow();
  }

  public syncShadow(): void {
    if (!this.active) {
      this.shadowMesh.visible = false;
      return;
    }
    this.shadowMesh.visible = true;
    const h = Math.max(0, this.position.y - 0.24);
    const sizeFactor = this.isBomb
      ? 1.48
      : this.isUltimate()
        ? 1.58
        : this.special === 'parry_counter'
          ? 1.28
          : 1.0;
    const scale = sizeFactor * Math.max(0.36, 1.08 - h * 0.095);
    const opacity = Math.max(0.24, 0.88 * Math.exp(-h * 0.22));
    this.shadowMesh.position.set(this.position.x, 0.028, this.position.z);
    this.shadowMesh.scale.set(scale, scale, 1);
    this.shadowMat.opacity = opacity;
  }

  private getTrailStyle(): TrailStyle {
    if (this.isBomb) {
      return { headColor: 0xfef08a, tailColor: 0xef4444, width: 0.25, opacity: 0.85, zigzag: 0 };
    }
    if (this.special === 'laser_ult') {
      return { headColor: 0xffffff, tailColor: 0x00d4ff, width: 0.34, opacity: 0.92, zigzag: 0 };
    }
    if (this.special === 'ice_ult') {
      return { headColor: 0xf0f9ff, tailColor: 0x38bdf8, width: 0.3, opacity: 0.84, zigzag: 0 };
    }
    if (this.special === 'ice_slice') {
      return { headColor: 0xe0f2fe, tailColor: 0x22d3ee, width: 0.19, opacity: 0.76, zigzag: 0 };
    }
    if (this.special === 'meteor_ult') {
      return { headColor: 0xfef08a, tailColor: 0xea580c, width: 0.34, opacity: 0.9, zigzag: 0 };
    }
    if (this.special === 'parry_counter') {
      return { headColor: 0xffffff, tailColor: 0xfacc15, width: 0.28, opacity: 0.9, zigzag: 0 };
    }
    if (this.special === 'flame_power') {
      return { headColor: 0xfef08a, tailColor: 0xf55b00, width: 0.22, opacity: 0.82, zigzag: 0 };
    }
    if (this.tier >= 3) {
      return { headColor: 0xfef08a, tailColor: 0xef4444, width: 0.28, opacity: 0.88, zigzag: 0 };
    }
    if (this.tier === 2) {
      return { headColor: 0xe0f2fe, tailColor: 0x00d4ff, width: 0.18, opacity: 0.86, zigzag: 0.22 };
    }
    if (this.tier === 1) {
      return { headColor: 0xfde68a, tailColor: 0xf55b00, width: 0.2, opacity: 0.8, zigzag: 0 };
    }
    return { headColor: 0xf8fafc, tailColor: 0x94a3b8, width: 0.12, opacity: 0.48, zigzag: 0 };
  }

  private updateTrail(dt: number): void {
    if (!this.active) {
      this.trailMesh.visible = false;
      return;
    }
    this.trailPhase += dt * 36;

    if (this.trailCount === 0 || this.trailRing[0].distanceToSquared(this.position) > 0.0025) {
      this.pushTrailPoint(this.position);
    }

    const count = this.trailCount;
    if (count < 2) {
      this.trailMesh.visible = false;
      return;
    }

    this.trailMesh.visible = true;
    const style = this.getTrailStyle();
    this.trailMat.opacity = style.opacity;

    this._headCol.setHex(style.headColor);
    this._tailCol.setHex(style.tailColor);
    const vertsPerRibbon = TRAIL_POINTS * 2;

    for (let i = 0; i < TRAIL_POINTS; i++) {
      const srcIdx = Math.min(i, count - 1);
      this._pt.copy(this.trailRing[srcIdx]);

      const nextIdx = Math.min(srcIdx + 1, count - 1);
      const prevIdx = Math.max(srcIdx - 1, 0);
      this._dir.subVectors(this.trailRing[prevIdx], this.trailRing[nextIdx]);
      if (this._dir.lengthSq() < 1e-6) this._dir.set(0, 0, 1);
      this._dir.normalize();

      this._side.crossVectors(this._dir, UP_AXIS);
      if (this._side.lengthSq() < 1e-4) this._side.set(1, 0, 0);
      this._side.normalize();
      this._ortho.crossVectors(this._side, this._dir).normalize();

      const t = i / (TRAIL_POINTS - 1);
      const fade = Math.max(0, 1 - t);
      const halfW = style.width * (0.15 + fade * 0.85) * (srcIdx === count - 1 && count < TRAIL_POINTS ? 0 : 1);

      if (style.zigzag > 0 && i > 0 && i < count - 1) {
        const zigSign = ((i + Math.floor(this.trailPhase)) % 2 === 0 ? 1 : -1) * fade;
        this._pt.addScaledVector(this._side, zigSign * style.zigzag);
        this._pt.addScaledVector(this._ortho, ((i % 3) - 1) * style.zigzag * 0.45 * fade);
      }

      this._tmpCol.copy(this._headCol).lerp(this._tailCol, t).multiplyScalar(fade);

      const v0 = i * 2;
      const v1 = v0 + 1;
      this.trailPositions[v0 * 3] = this._pt.x + this._side.x * halfW;
      this.trailPositions[v0 * 3 + 1] = this._pt.y + this._side.y * halfW;
      this.trailPositions[v0 * 3 + 2] = this._pt.z + this._side.z * halfW;

      this.trailPositions[v1 * 3] = this._pt.x - this._side.x * halfW;
      this.trailPositions[v1 * 3 + 1] = this._pt.y - this._side.y * halfW;
      this.trailPositions[v1 * 3 + 2] = this._pt.z - this._side.z * halfW;

      const v2 = vertsPerRibbon + i * 2;
      const v3 = v2 + 1;
      const halfH = halfW * 0.82;
      this.trailPositions[v2 * 3] = this._pt.x + this._ortho.x * halfH;
      this.trailPositions[v2 * 3 + 1] = this._pt.y + this._ortho.y * halfH;
      this.trailPositions[v2 * 3 + 2] = this._pt.z + this._ortho.z * halfH;

      this.trailPositions[v3 * 3] = this._pt.x - this._ortho.x * halfH;
      this.trailPositions[v3 * 3 + 1] = this._pt.y - this._ortho.y * halfH;
      this.trailPositions[v3 * 3 + 2] = this._pt.z - this._ortho.z * halfH;

      for (const vi of [v0, v1, v2, v3]) {
        this.trailColors[vi * 3] = this._tmpCol.r;
        this.trailColors[vi * 3 + 1] = this._tmpCol.g;
        this.trailColors[vi * 3 + 2] = this._tmpCol.b;
      }
    }

    (this.trailGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.trailGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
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
    this.clearTrail();
    this.pushTrailPoint(params.start);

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
    this.fromOverload = !!params.fromOverload;
    this.fromServe = !!params.fromServe;

    this.mesh.position.copy(this.position);
    this.syncAppearance();
    this.syncShadow();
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
    this.clearTrail();

    const dir = new THREE.Vector3(targetX - start.x, 0, targetZ - start.z);
    if (dir.lengthSq() < 0.01) dir.set(0, 0, lastHitter === 0 ? -1 : 1);
    dir.normalize();
    this.linearVel.copy(dir).multiplyScalar(25.5);
    this.position.y = 1.12;
    this.pushTrailPoint(this.position);
    this.mesh.position.copy(this.position);
    this.syncAppearance();
    this.syncShadow();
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
    } else if (this.special === 'flame_power' || this.special === 'parry_counter') {
      this.mesh.scale.setScalar(this.special === 'parry_counter' ? 1.32 : 1.18);
      const isGold = this.special === 'parry_counter';
      coreMat.color.setHex(isGold ? 0xfef08a : 0xfed7aa);
      coreMat.emissive.setHex(isGold ? 0xfacc15 : 0xf55b00);
      coreMat.emissiveIntensity = 1.95;
      glowMat.color.setHex(isGold ? 0xfacc15 : 0xf97316);
      glowMat.opacity = 0.46;
    } else {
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

    if (!this.active) {
      this.shadowMesh.visible = false;
      this.trailMesh.visible = false;
      return events;
    }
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

      if (!this.crossedNet && Math.sign(this.prevPos.z) !== Math.sign(this.position.z) && this.prevPos.z !== 0) {
        this.crossedNet = true;
        events.crossedNet = true;
        if (this.position.y < NET_H + 0.14) {
          this.position.y = NET_H + 0.2;
          this.duration *= 1.14;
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
          this.special === 'meteor_ult' ? 4.4 : 4.2,
          dirZ * Math.max(6.2, Math.abs((this.targetPos.z - this.startPos.z) / this.duration) * speedMul),
        );
      }
    } else {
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
    this.syncShadow();
    this.updateTrail(dt);
    return events;
  }
}
