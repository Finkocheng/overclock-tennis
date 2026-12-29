import * as THREE from 'three';
import { HALF_L, HALF_W, NET_H, PlayerIndex, SAFE_MARGIN, WALL_HALF_W } from './types';

export type BallSpecialType =
  | 'normal'
  | 'ice_slice'
  | 'flame_power'
  | 'ice_ult'
  | 'meteor_ult'
  | 'laser_ult'
  | 'golden_smash'
  | 'frog_bounce'
  | 'frog_ult'
  | 'whale_ult';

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
  isGhost?: boolean;
  ricochetWall?: boolean;
  gravityDrop?: boolean;
  isDecoy?: boolean;
  plantMine?: boolean;
  lowGravity?: boolean;
  windCurve?: number;
  burstRole?: 'none' | 'shatter' | 'final';
  frogUlt?: boolean;
  whaleUlt?: boolean;
}

interface TrailStyle {
  headColor: number;
  tailColor: number;
  width: number;
  opacity: number;
  zigzag: number;
}

const TRAIL_POINTS = 22;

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

  // 连贯 3D 丝带拖尾（水平 + 垂直双正交丝带，全视角清晰）
  private trailMesh: THREE.Mesh;
  private trailGeo: THREE.BufferGeometry;
  private trailMat: THREE.MeshBasicMaterial;
  private trailPositions: Float32Array;
  private trailColors: Float32Array;
  private trailHistory: THREE.Vector3[] = [];
  private trailPhase = 0;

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
  public isGhost = false;
  public ricochetWall = false;
  public ricochetDone = false;
  public gravityDrop = false;
  public isDecoy = false;
  public plantMine = false;
  public frostBig = false;
  public lowGravity = false;
  public burstRole: 'none' | 'shatter' | 'final' = 'none';
  public frogUlt = false;
  public frogAccelDone = false;
  public whaleUlt = false;
  public whaleHoverActive = false;
  public whaleHoverDone = false;
  public whaleHoverTimer = 0;
  public whaleDiveActive = false;
  public whaleDiveStartPos = new THREE.Vector3();
  public whaleDiveTime = 0;
  public whaleDiveDuration = 0.48;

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
  private trailHeadCol = new THREE.Color();
  private trailTailCol = new THREE.Color();
  private trailTmpCol = new THREE.Color();
  private trailDir = new THREE.Vector3();
  private trailSide = new THREE.Vector3();
  private readonly trailUp = new THREE.Vector3(0, 1, 0);
  private trailOrtho = new THREE.Vector3();
  private trailPt = new THREE.Vector3();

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
        transparent: true,
        opacity: 1.0,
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

    // 动态地面投影圆影（随球高度缩放和变淡，贴地变实）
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

    // 连续 3D 丝带拖尾（两条正交带：水平带 + 竖直带）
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

  public dispose(scene: THREE.Scene): void {
    scene.remove(this.mesh, this.shadowMesh, this.trailMesh);
    this.shadowMesh.geometry.dispose();
    this.shadowMat.dispose();
    this.trailGeo.dispose();
    this.trailMat.dispose();
  }

  public clearTrail(): void {
    this.trailHistory.length = 0;
    this.trailMesh.visible = false;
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
      : this.special === 'meteor_ult' || this.special === 'ice_ult' || this.special === 'laser_ult'
        ? 1.58
        : this.special === 'golden_smash'
          ? 1.24
          : 1.0;
    // 贴地瞬间最扎实且与球体同宽，高空逐渐缩小变淡，方便 3D 俯视角精准判落点
    const scale = sizeFactor * Math.max(0.36, 1.08 - h * 0.095);
    const opacity = Math.max(0.24, 0.88 * Math.exp(-h * 0.22));
    this.shadowMesh.position.set(this.position.x, 0.028, this.position.z);
    this.shadowMesh.scale.set(scale, scale, 1);
    this.shadowMat.opacity = opacity;
  }

  private getTrailStyle(): TrailStyle {
    if (this.isDecoy) {
      return { headColor: 0xf5d0fe, tailColor: 0xc026d3, width: 0.16, opacity: 0.62, zigzag: 0 };
    }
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
    if (this.special === 'frog_ult') {
      return { headColor: 0xd9f99d, tailColor: 0x22c55e, width: 0.32, opacity: 0.9, zigzag: 0.06 };
    }
    if (this.special === 'frog_bounce') {
      return { headColor: 0xfef08a, tailColor: 0x4ade80, width: 0.22, opacity: 0.84, zigzag: 0 };
    }
    if (this.special === 'whale_ult') {
      return { headColor: 0xe0f2fe, tailColor: 0x2563eb, width: 0.34, opacity: 0.92, zigzag: 0.14 };
    }
    if (this.special === 'golden_smash') {
      return { headColor: 0xffffff, tailColor: 0xfacc15, width: 0.26, opacity: 0.88, zigzag: 0 };
    }
    if (this.special === 'flame_power') {
      return { headColor: 0xfef08a, tailColor: 0xf55b00, width: 0.22, opacity: 0.82, zigzag: 0 };
    }
    if (this.gravityDrop) {
      return { headColor: 0xddd6fe, tailColor: 0x7c3aed, width: 0.2, opacity: 0.82, zigzag: 0 };
    }
    if (this.isGhost) {
      return { headColor: 0xf3e8ff, tailColor: 0xa855f7, width: 0.15, opacity: 0.52, zigzag: 0 };
    }
    if (this.tier >= 3) {
      // 太阳陨石：赤金宽带
      return { headColor: 0xfef08a, tailColor: 0xef4444, width: 0.28, opacity: 0.88, zigzag: 0 };
    }
    if (this.tier === 2) {
      // 闪电：青色折线丝带
      return { headColor: 0xe0f2fe, tailColor: 0x00d4ff, width: 0.18, opacity: 0.86, zigzag: 0.22 };
    }
    if (this.tier === 1) {
      // 火焰：橙红丝带
      return { headColor: 0xfde68a, tailColor: 0xf55b00, width: 0.2, opacity: 0.8, zigzag: 0 };
    }
    // 普通球：干净淡白丝带
    return { headColor: 0xf8fafc, tailColor: 0x94a3b8, width: 0.12, opacity: 0.48, zigzag: 0 };
  }

  private updateTrail(dt: number): void {
    if (!this.active) {
      this.trailMesh.visible = false;
      return;
    }
    this.trailPhase += dt * 36;

    // 仅在球实际移动时推进轨迹点
    const lastPt = this.trailHistory[0];
    if (!lastPt || lastPt.distanceToSquared(this.position) > 0.0025) {
      this.trailHistory.unshift(this.position.clone());
      if (this.trailHistory.length > TRAIL_POINTS) {
        this.trailHistory.length = TRAIL_POINTS;
      }
    }

    const count = this.trailHistory.length;
    if (count < 2) {
      this.trailMesh.visible = false;
      return;
    }

    this.trailMesh.visible = true;
    const style = this.getTrailStyle();
    this.trailMat.opacity = style.opacity;

    const headCol = this.trailHeadCol.setHex(style.headColor);
    const tailCol = this.trailTailCol.setHex(style.tailColor);
    const tmpCol = this.trailTmpCol;
    const dir = this.trailDir;
    const side = this.trailSide;
    const up = this.trailUp;
    const ortho = this.trailOrtho;
    const pt = this.trailPt;

    const vertsPerRibbon = TRAIL_POINTS * 2;

    for (let i = 0; i < TRAIL_POINTS; i++) {
      const srcIdx = Math.min(i, count - 1);
      pt.copy(this.trailHistory[srcIdx]);

      const nextIdx = Math.min(srcIdx + 1, count - 1);
      const prevIdx = Math.max(srcIdx - 1, 0);
      dir.subVectors(this.trailHistory[prevIdx], this.trailHistory[nextIdx]);
      if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
      dir.normalize();

      side.crossVectors(dir, up);
      if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
      side.normalize();
      ortho.crossVectors(side, dir).normalize();

      const t = i / (TRAIL_POINTS - 1); // 0=球头, 1=尾端
      const fade = Math.max(0, 1 - t);
      const halfW = style.width * (0.15 + fade * 0.85) * (srcIdx === count - 1 && count < TRAIL_POINTS ? 0 : 1);

      // 闪电档位叠加锐利折线偏移
      if (style.zigzag > 0 && i > 0 && i < count - 1) {
        const zigSign = ((i + Math.floor(this.trailPhase)) % 2 === 0 ? 1 : -1) * fade;
        pt.addScaledVector(side, zigSign * style.zigzag);
        pt.addScaledVector(ortho, ((i % 3) - 1) * style.zigzag * 0.45 * fade);
      }

      tmpCol.copy(headCol).lerp(tailCol, t).multiplyScalar(fade);

      // 丝带 0：水平展宽（俯视角最清晰）
      const v0 = i * 2;
      const v1 = v0 + 1;
      this.trailPositions[v0 * 3] = pt.x + side.x * halfW;
      this.trailPositions[v0 * 3 + 1] = pt.y + side.y * halfW;
      this.trailPositions[v0 * 3 + 2] = pt.z + side.z * halfW;

      this.trailPositions[v1 * 3] = pt.x - side.x * halfW;
      this.trailPositions[v1 * 3 + 1] = pt.y - side.y * halfW;
      this.trailPositions[v1 * 3 + 2] = pt.z - side.z * halfW;

      // 丝带 1：竖直正交展宽（平视与抛物线顶弧更饱满）
      const v2 = vertsPerRibbon + i * 2;
      const v3 = v2 + 1;
      const halfH = halfW * 0.82;
      this.trailPositions[v2 * 3] = pt.x + ortho.x * halfH;
      this.trailPositions[v2 * 3 + 1] = pt.y + ortho.y * halfH;
      this.trailPositions[v2 * 3 + 2] = pt.z + ortho.z * halfH;

      this.trailPositions[v3 * 3] = pt.x - ortho.x * halfH;
      this.trailPositions[v3 * 3 + 1] = pt.y - ortho.y * halfH;
      this.trailPositions[v3 * 3 + 2] = pt.z - ortho.z * halfH;

      for (const vi of [v0, v1, v2, v3]) {
        this.trailColors[vi * 3] = tmpCol.r;
        this.trailColors[vi * 3 + 1] = tmpCol.g;
        this.trailColors[vi * 3 + 2] = tmpCol.b;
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
    this.trailHistory.push(params.start.clone());

    // 普通球落点钳位在界内；携带「碰墙反弹」且瞄准偏边时允许推至边墙外触发镜面折返
    let clampedX = Math.max(-(HALF_W - SAFE_MARGIN), Math.min(HALF_W - SAFE_MARGIN, params.targetX));
    if (params.ricochetWall && !params.isDecoy && Math.abs(params.targetX) >= 1.5) {
      clampedX = Math.sign(params.targetX) * (HALF_W + 2.2);
    }
    const clampedZ = Math.max(-(HALF_L - SAFE_MARGIN), Math.min(HALF_L - SAFE_MARGIN, params.targetZ));
    this.targetPos.set(clampedX, 0.24, clampedZ);

    this.duration = Math.max(0.32, params.duration);
    this.arcHeight = params.arcHeight;
    this.curveX = (params.curveX ?? 0) + (params.windCurve ?? 0);
    this.flightTime = 0;
    this.lastHitter = params.lastHitter;
    this.special = params.special;
    this.tier = params.tier;
    this.fromBlock = !!params.fromBlock;
    this.fromOverload = !!params.fromOverload;
    this.fromServe = !!params.fromServe;
    this.isGhost = !!params.isGhost && !params.isDecoy;
    this.ricochetWall = !!params.ricochetWall && !params.isDecoy;
    this.ricochetDone = false;
    this.gravityDrop = !!params.gravityDrop && !params.isDecoy;
    this.isDecoy = !!params.isDecoy;
    this.plantMine = !!params.plantMine && !params.isDecoy;
    this.lowGravity = !!params.lowGravity;
    this.burstRole = params.burstRole ?? 'none';
    this.frogUlt = !!params.frogUlt || params.special === 'frog_ult';
    this.frogAccelDone = false;
    this.whaleUlt = !!params.whaleUlt || params.special === 'whale_ult';
    this.whaleHoverActive = false;
    this.whaleHoverDone = false;
    this.whaleHoverTimer = 0;
    this.whaleDiveActive = false;
    this.whaleDiveTime = 0;
    this.whaleDiveDuration = 0.48;
    this.frostBig = false;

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
    this.isGhost = false;
    this.ricochetWall = false;
    this.ricochetDone = false;
    this.gravityDrop = false;
    this.isDecoy = false;
    this.plantMine = false;
    this.frostBig = false;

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
    this.trailHistory.push(this.position.clone());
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
    coreMat.opacity = 1.0;

    if (this.isDecoy) {
      this.mesh.scale.setScalar(1.06);
      coreMat.color.setHex(0xe9d5ff);
      coreMat.emissive.setHex(0xc084fc);
      coreMat.emissiveIntensity = 1.35;
      coreMat.opacity = 0.78;
      glowMat.color.setHex(0xc084fc);
      glowMat.opacity = 0.36;
    } else if (this.burstRole === 'shatter') {
      this.mesh.scale.setScalar(1.16);
      coreMat.color.setHex(0xf5d0fe);
      coreMat.emissive.setHex(0xd946ef);
      coreMat.emissiveIntensity = 1.9;
      glowMat.color.setHex(0xf0abfc);
      glowMat.opacity = 0.45;
    } else if (this.special === 'laser_ult') {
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
    } else if (this.special === 'frog_ult') {
      this.mesh.scale.setScalar(1.75);
      coreMat.color.setHex(0xbef264);
      coreMat.emissive.setHex(0x22c55e);
      coreMat.emissiveIntensity = 2.1;
      glowMat.color.setHex(0x4ade80);
      glowMat.opacity = 0.52;
    } else if (this.special === 'frog_bounce') {
      this.mesh.scale.setScalar(1.16);
      coreMat.color.setHex(0xfef08a);
      coreMat.emissive.setHex(0x22c55e);
      coreMat.emissiveIntensity = 1.45;
      glowMat.color.setHex(0x4ade80);
      glowMat.opacity = 0.36;
    } else if (this.special === 'whale_ult') {
      this.mesh.scale.setScalar(1.85);
      coreMat.color.setHex(0x93c5fd);
      coreMat.emissive.setHex(0x2563eb);
      coreMat.emissiveIntensity = 2.5;
      glowMat.color.setHex(0x3b82f6);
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
      if (this.gravityDrop && this.tier === 0) {
        glowMat.color.setHex(0x8b5cf6);
        glowMat.opacity = 0.32;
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
    wallRicochet: THREE.Vector3 | null;
    outBackLine: boolean;
    bombTick: 'normal' | 'urgent' | null;
    bombExploded: boolean;
    frogAccelCrossed: boolean;
    whaleLockTrigger: boolean;
    whaleHoverStart: boolean;
    whaleDiveLaunch: boolean;
  } {
    const events = {
      bounced: false,
      crossedNet: false,
      hitNetTop: false,
      laserWallBounce: null as THREE.Vector3 | null,
      wallRicochet: null as THREE.Vector3 | null,
      outBackLine: false,
      bombTick: null as 'normal' | 'urgent' | null,
      bombExploded: false,
      frogAccelCrossed: false,
      whaleLockTrigger: false,
      whaleHoverStart: false,
      whaleDiveLaunch: false,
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
      let stepDt = dt;
      let handledWhalePhase = false;
      if (this.frogUlt) {
        const preT = this.flightTime / this.duration;
        if (preT < 0.48) {
          stepDt = dt * 0.44;
        } else {
          if (!this.frogAccelDone) {
            this.frogAccelDone = true;
            events.frogAccelCrossed = true;
          }
          // 保留明显变速反差，同时确保人类玩家可反应弹反
          stepDt = dt * 1.52;
        }
      } else if (this.whaleUlt) {
        const preT = this.flightTime / this.duration;
        if (this.whaleDiveActive) {
          handledWhalePhase = true;
          this.whaleDiveTime += dt;
          const u = Math.min(1, this.whaleDiveTime / this.whaleDiveDuration);
          const ease = u * (0.72 + 0.28 * u);
          const wx = THREE.MathUtils.lerp(this.whaleDiveStartPos.x, this.targetPos.x, ease);
          const wz = THREE.MathUtils.lerp(this.whaleDiveStartPos.z, this.targetPos.z, ease);
          const wy =
            THREE.MathUtils.lerp(this.whaleDiveStartPos.y, 0.24, ease) + Math.sin(u * Math.PI) * 0.32;
          this.position.set(wx, Math.max(0.24, wy), wz);
          this.flightTime = this.duration * (0.5 + u * 0.5);
          if (!this.crossedNet && Math.sign(this.prevPos.z) !== Math.sign(this.position.z) && this.prevPos.z !== 0) {
            this.crossedNet = true;
            events.crossedNet = true;
          }
          if (u >= 1) {
            this.whaleDiveActive = false;
            this.postBounce = true;
            this.bounceCount = 1;
            this.hasLandedFirst = true;
            events.bounced = true;
            const dirZ = Math.sign(this.targetPos.z - this.whaleDiveStartPos.z) || 1;
            const dx = (this.targetPos.x - this.whaleDiveStartPos.x) / this.whaleDiveDuration;
            this.vel.set(dx * 0.45, 3.8, dirZ * 6.2);
          }
        } else if (preT >= 0.5 && !this.whaleHoverDone) {
          handledWhalePhase = true;
          if (!this.whaleHoverActive) {
            this.whaleHoverActive = true;
            this.whaleHoverTimer = 0;
            this.whaleDiveStartPos.copy(this.position);
            events.whaleHoverStart = true;
            events.whaleLockTrigger = true;
          } else {
            this.whaleHoverTimer += dt;
            // 悬停期间保持原位轻微脉冲上下浮，绝不瞬移改坐标
            this.position.x = this.whaleDiveStartPos.x;
            this.position.z = this.whaleDiveStartPos.z;
            this.position.y = this.whaleDiveStartPos.y + Math.sin(this.whaleHoverTimer * 18) * 0.08;
            if (this.whaleHoverTimer >= 0.52) {
              this.whaleHoverActive = false;
              this.whaleHoverDone = true;
              this.whaleDiveActive = true;
              this.whaleDiveTime = 0;
              this.whaleDiveStartPos.copy(this.position);
              events.whaleDiveLaunch = true;
            }
          }
        }
      }
      if (!handledWhalePhase) {
        this.flightTime += stepDt;
        const t = Math.min(1, this.flightTime / this.duration);
        const x = THREE.MathUtils.lerp(this.startPos.x, this.targetPos.x, t) + Math.sin(t * Math.PI) * this.curveX;
        const z = THREE.MathUtils.lerp(this.startPos.z, this.targetPos.z, t);
        const baseH = THREE.MathUtils.lerp(this.startPos.y, this.targetPos.y, t);
        let y = baseH + 4 * this.arcHeight * t * (1 - t);
        if (this.gravityDrop && t > 0.48) {
          const u = (t - 0.48) / 0.52;
          const dropH = Math.max(0, 1 - u * u * 1.55);
          y = baseH + this.arcHeight * dropH;
        }
        this.position.set(x, Math.max(0.24, y), z);

        // 普通球碰墙反弹海克斯：飞到左右边墙时镜面折返回场内
        if (this.ricochetWall && !this.ricochetDone && Math.abs(x) >= HALF_W - 0.14) {
          this.ricochetDone = true;
          const wallSign = Math.sign(x);
          events.wallRicochet = this.position.clone();
          this.startPos.copy(this.position);
          const inwardOffset = Math.min(4.2, Math.max(1.8, Math.abs(this.targetPos.x - x) * 1.1));
          this.targetPos.x = wallSign * (HALF_W - 0.55 - inwardOffset);
          this.duration = Math.max(0.24, this.duration - this.flightTime);
          this.flightTime = 0;
          this.arcHeight = Math.max(0.35, this.arcHeight * 0.48);
          this.curveX = 0;
        } else {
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
            const bounceVy =
              this.gravityDrop
                ? 2.05
                : this.special === 'frog_bounce'
                  ? 6.45
                  : this.lowGravity
                    ? 6.2
                    : this.special === 'meteor_ult'
                      ? 4.4
                      : this.fromBlock
                        ? 4.8
                        : 4.2;
            const forwardScale = this.gravityDrop ? 0.65 : this.lowGravity ? 0.86 : 1.0;
            this.vel.set(
              dx * 0.65,
              bounceVy,
              dirZ * Math.max(this.gravityDrop ? 4.0 : 6.2, Math.abs((this.targetPos.z - this.startPos.z) / this.duration) * speedMul * forwardScale),
            );
          }
        }
      }
    } else {
      // 第一次落地后的自然弹跳（二次落地判丢分）
      this.vel.y -= (this.lowGravity ? 6.8 : 14.5) * dt;
      this.position.addScaledVector(this.vel, dt);
      if (this.position.y <= 0.24 && this.vel.y < 0) {
        this.position.y = 0.24;
        this.vel.y = Math.abs(this.vel.y) * (this.lowGravity ? 0.68 : 0.52);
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

    // 幽灵隐身球：过网后隐身只留地面黑影，飞到落点前 3.0m 逐渐现形
    if (this.isGhost && !this.isBomb && !this.linearMode) {
      const coreMat = this.coreMesh.material as THREE.MeshStandardMaterial;
      const glowMat = this.glowMesh.material as THREE.MeshBasicMaterial;
      let alpha = 1.0;
      if (this.crossedNet && !this.postBounce) {
        const dRem = Math.hypot(this.targetPos.x - this.position.x, this.targetPos.z - this.position.z);
        alpha = dRem >= 3.0 ? 0.08 : 0.08 + (1 - dRem / 3.0) * 0.92;
      }
      coreMat.opacity = alpha;
      glowMat.opacity = Math.min(glowMat.opacity, alpha * 0.5);
      this.trailMat.opacity *= alpha;
    }

    return events;
  }
}
