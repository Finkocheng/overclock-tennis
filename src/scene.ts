import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  AIM_MAX_X,
  AIM_MAX_Z,
  AIM_MIN_Z,
  BACK_WALL_Z,
  COURT_L,
  COURT_W,
  CourtEventType,
  CourtThemeId,
  HALF_L,
  HALF_W,
  NET_H,
  WALL_HALF_W,
} from './types';

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  scale0: number;
  expand: boolean;
  baseOpacity: number;
  active: boolean;
}

export interface IceZone {
  id: number;
  x: number;
  z: number;
  radius: number;
  ownerIndex: 0 | 1;
  ttl: number;
  maxTtl: number;
  isGiant: boolean;
  mesh: THREE.Mesh;
}

interface CraterDecal {
  mesh: THREE.Mesh;
  x: number;
  z: number;
  ttl: number;
  maxTtl: number;
  emberAccum: number;
}

interface SkidDecal {
  mesh: THREE.Mesh;
  ttl: number;
}

interface LaserTrail {
  mesh: THREE.Mesh;
  ttl: number;
  maxTtl: number;
}

interface SlashVfx {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  spinDir: number;
  baseOpacity: number;
}

interface ShockwaveVfx {
  outer: THREE.Mesh;
  inner: THREE.Mesh;
  life: number;
  maxLife: number;
  maxScale: number;
}

interface AimZone2D {
  group: THREE.Group;
  hLine: THREE.Mesh;
  vLine: THREE.Mesh;
  oppSign: -1 | 1;
}

interface MagmaMine {
  group: THREE.Group;
  outerMat: THREE.MeshBasicMaterial;
  x: number;
  z: number;
  ownerIndex: 0 | 1;
  ttl: number;
  phase: number;
}

interface SlowZone {
  group: THREE.Group;
  inner: THREE.Mesh;
  discMat: THREE.MeshBasicMaterial;
  x: number;
  z: number;
  radius: number;
  ownerIndex: 0 | 1;
  ttl: number;
}

export class SceneManager {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private useComposer = true;
  private width = 1280;
  private height = 720;

  private netMesh!: THREE.Mesh;
  private netBasePositions!: Float32Array;
  private netRippleAmp = 0;
  private netRippleX = 0;
  private netRippleTime = 0;

  private ledCanvas!: HTMLCanvasElement;
  private ledCtx!: CanvasRenderingContext2D;
  private ledTexture!: THREE.CanvasTexture;
  private ledGroup = new THREE.Group();
  private neonStrips: THREE.MeshStandardMaterial[] = [];
  private neonBaseColors: [number, number] = [0x00d4ff, 0xf55b00];
  private courtTheme: CourtThemeId = 'neon';
  private courtTextures: Partial<Record<CourtThemeId, THREE.CanvasTexture>> = {};
  private skyTextures: Partial<Record<CourtThemeId, THREE.CanvasTexture>> = {};
  private skyMesh!: THREE.Mesh;
  private skyMat!: THREE.MeshBasicMaterial;
  private courtRoughTex!: THREE.CanvasTexture;
  private themePropGroups!: Record<CourtThemeId, THREE.Group>;
  private ambientMotes!: THREE.InstancedMesh;
  private ambientMotePos: THREE.Vector3[] = [];
  private ambientMoteVel: THREE.Vector3[] = [];
  private ambientMoteCount = 48;
  private confettiMesh!: THREE.InstancedMesh;
  private confettiCount = 96;
  private confettiPos: THREE.Vector3[] = [];
  private confettiVel: THREE.Vector3[] = [];
  private confettiRot: THREE.Vector3[] = [];
  private confettiTimer = 0;
  private floorMat!: THREE.MeshStandardMaterial;
  private outerFloorMat!: THREE.MeshStandardMaterial;
  private wallMat!: THREE.MeshStandardMaterial;
  private coneMats: THREE.MeshBasicMaterial[] = [];
  private hemiLight!: THREE.HemisphereLight;
  private keyLight!: THREE.DirectionalLight;
  private rimLightL!: THREE.DirectionalLight;
  private rimLightR!: THREE.DirectionalLight;
  private feverLevel: 0 | 1 | 2 = 0;
  private activeEvent: CourtEventType = 'none';
  private activeWindDir: -1 | 0 | 1 = 0;
  private windParticleAccum = 0;

  // 108 名 11 部件拟人化 Q 版坐姿观众 + 弧形折椅 + 实时盯球与波浪人浪
  private crowdLegsMesh!: THREE.InstancedMesh;
  private crowdTorsoMesh!: THREE.InstancedMesh;
  private crowdCollarMesh!: THREE.InstancedMesh;
  private crowdHeadMesh!: THREE.InstancedMesh;
  private crowdHairMesh!: THREE.InstancedMesh;
  private crowdAccessoryMesh!: THREE.InstancedMesh;
  private crowdEyeMesh!: THREE.InstancedMesh;
  private crowdCheekMesh!: THREE.InstancedMesh;
  private crowdArmLMesh!: THREE.InstancedMesh;
  private crowdArmRMesh!: THREE.InstancedMesh;
  private crowdHandLMesh!: THREE.InstancedMesh;
  private crowdHandRMesh!: THREE.InstancedMesh;
  private crowdStickMesh!: THREE.InstancedMesh;
  private crowdStickGripMesh!: THREE.InstancedMesh;
  private crowdCount = 108;
  private crowdBasePos: THREE.Vector3[] = [];
  private crowdPhases: number[] = [];
  private crowdScales: number[] = [];
  private crowdBaseYaw: number[] = [];
  private crowdHeadStyle: number[] = []; // 0=短发 1=双丸子 2=鸭舌帽 3=电竞耳机
  private crowdHasStick: boolean[] = [];
  private crowdCheerTimer = 0;
  private crowdCheerOriginZ = 0;
  private crowdBallTrackZ: number | null = null;
  private crowdLookZ = 0;
  private _cBaseMat = new THREE.Matrix4();
  private _cHeadMat = new THREE.Matrix4();
  private _cPartMat = new THREE.Matrix4();
  private _cFinalMat = new THREE.Matrix4();
  private _cPos = new THREE.Vector3();
  private _cQuat = new THREE.Quaternion();
  private _cScale = new THREE.Vector3();
  private _cEuler = new THREE.Euler();

  // 粒子对象池
  private particlePool: Particle[] = [];
  private particleGeo = new THREE.SphereGeometry(0.08, 6, 6);

  // 程序化贴花缓存纹理（初始化生成一次）
  private iceDecalTex!: THREE.CanvasTexture;
  private craterDecalTex!: THREE.CanvasTexture;

  // 地面持久贴花与瞬时打击特效
  public iceZones: IceZone[] = [];
  private iceIdSeq = 1;
  private craters: CraterDecal[] = [];
  private skids: SkidDecal[] = [];
  private laserTrails: LaserTrail[] = [];
  private slashEffects: SlashVfx[] = [];
  private shockwaves: ShockwaveVfx[] = [];
  private mines: MagmaMine[] = [];
  private slowZones: SlowZone[] = [];

  // 2D 地面落点光标系统（对方半场有效边界框 + 动态十字投影线 + 发光落点靶标 + 脚下引导线）
  private aimMarkers: [THREE.Group, THREE.Group];
  private aimZones: [AimZone2D, AimZone2D];
  private aimBeams: [THREE.Mesh, THREE.Mesh];

  // 必杀技预警与极窄窗口精确回击时序环
  private meteorWarnMesh!: THREE.Mesh;
  private meteorWarnRing!: THREE.Mesh;
  private goldenSmashMesh!: THREE.Mesh;
  private parryGroup!: THREE.Group;
  private parryOuterRing!: THREE.Mesh;
  private parrySweetRing!: THREE.Mesh;
  private parryCoreDisc!: THREE.Mesh;
  private whalePredictRings: [THREE.Group, THREE.Group];

  private elapsed = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false; // 单帧仅更新 1 次，双相机共享阴影

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b1526);
    this.scene.fog = new THREE.FogExp2(0x0b1526, 0.0072);

    // 柔和竞技场 PBR 环境光（RoomEnvironment IBL）
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.iceDecalTex = this.createIceDecalTexture();
    this.craterDecalTex = this.createCraterDecalTexture();
    this.courtRoughTex = this.createCourtRoughnessMap();

    this.buildSkyDome();
    this.setupLights();
    this.buildArena();
    this.buildThemeProps();
    this.buildCrowd();
    this.buildConfetti();
    this.initParticlePool(240);

    this.aimMarkers = [this.createAimMarker(0x00d4ff), this.createAimMarker(0xf55b00)];
    this.aimZones = [this.createAimZone2D(0x00d4ff, -1), this.createAimZone2D(0xf55b00, 1)];
    this.aimBeams = [this.createAimBeam(0x00d4ff), this.createAimBeam(0xf55b00)];
    this.whalePredictRings = [this.createWhalePredictRing(), this.createWhalePredictRing()];
    this.scene.add(
      this.aimMarkers[0],
      this.aimMarkers[1],
      this.aimZones[0].group,
      this.aimZones[1].group,
      this.aimBeams[0],
      this.aimBeams[1],
      this.whalePredictRings[0],
      this.whalePredictRings[1],
    );

    this.buildIndicators();
    this.initPostProcessing();
    this.resize(window.innerWidth, window.innerHeight);
  }

  private setupLights(): void {
    const hemi = new THREE.HemisphereLight(0xcbe0fa, 0x0b1220, 0.48);
    this.hemiLight = hemi;
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff5eb, 1.15);
    keyLight.position.set(11, 22, 14);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 60;
    keyLight.shadow.camera.left = -18;
    keyLight.shadow.camera.right = 18;
    keyLight.shadow.camera.top = 20;
    keyLight.shadow.camera.bottom = -20;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.02;
    this.keyLight = keyLight;
    this.scene.add(keyLight);

    const rimCyan = new THREE.DirectionalLight(0x38bdf8, 0.40);
    rimCyan.position.set(-14, 11, -14);
    this.rimLightL = rimCyan;
    this.scene.add(rimCyan);

    const rimOrange = new THREE.DirectionalLight(0xfb923c, 0.34);
    rimOrange.position.set(14, 10, -12);
    this.rimLightR = rimOrange;
    this.scene.add(rimOrange);
  }

  private createSkyTexture(theme: CourtThemeId): THREE.CanvasTexture {
    const w = 1024;
    const h = 512;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    if (theme === 'ice') {
      grad.addColorStop(0.0, '#040d1a');
      grad.addColorStop(0.32, '#08203a');
      grad.addColorStop(0.62, '#0c3a5d');
      grad.addColorStop(0.84, '#155e75');
      grad.addColorStop(1.0, '#071726');
    } else if (theme === 'volcano') {
      grad.addColorStop(0.0, '#0e0508');
      grad.addColorStop(0.36, '#1f0b10');
      grad.addColorStop(0.66, '#451518');
      grad.addColorStop(0.86, '#7c2412');
      grad.addColorStop(1.0, '#18090b');
    } else {
      grad.addColorStop(0.0, '#050a16');
      grad.addColorStop(0.34, '#0b162c');
      grad.addColorStop(0.64, '#112545');
      grad.addColorStop(0.84, '#1b3556');
      grad.addColorStop(1.0, '#08111f');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // 地平线柔和赛事场馆溢光
    if (theme === 'ice') {
      for (let i = 0; i < 4; i++) {
        const yBase = h * (0.24 + i * 0.08);
        const aurora = ctx.createLinearGradient(0, yBase - 42, 0, yBase + 42);
        aurora.addColorStop(0, 'rgba(56,189,248,0)');
        aurora.addColorStop(0.5, i % 2 === 0 ? 'rgba(52,211,153,0.18)' : 'rgba(56,189,248,0.2)');
        aurora.addColorStop(1, 'rgba(56,189,248,0)');
        ctx.fillStyle = aurora;
        ctx.beginPath();
        ctx.moveTo(0, yBase);
        for (let x = 0; x <= w; x += 48) {
          ctx.lineTo(x, yBase + Math.sin(x * 0.012 + i * 1.4) * 26);
        }
        ctx.lineTo(w, yBase + 70);
        ctx.lineTo(0, yBase + 70);
        ctx.closePath();
        ctx.fill();
      }
    } else if (theme === 'volcano') {
      const glow = ctx.createRadialGradient(w * 0.5, h * 0.85, 20, w * 0.5, h * 0.85, w * 0.42);
      glow.addColorStop(0, 'rgba(249,115,22,0.34)');
      glow.addColorStop(0.5, 'rgba(220,38,38,0.12)');
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
    } else {
      const gL = ctx.createRadialGradient(w * 0.24, h * 0.82, 10, w * 0.24, h * 0.82, 260);
      gL.addColorStop(0, 'rgba(14,165,233,0.22)');
      gL.addColorStop(1, 'rgba(14,165,233,0)');
      ctx.fillStyle = gL;
      ctx.fillRect(0, 0, w, h);

      const gR = ctx.createRadialGradient(w * 0.78, h * 0.82, 10, w * 0.78, h * 0.82, 260);
      gR.addColorStop(0, 'rgba(245,91,0,0.20)');
      gR.addColorStop(1, 'rgba(245,91,0,0)');
      ctx.fillStyle = gR;
      ctx.fillRect(0, 0, w, h);
    }

    // 细腻高空微星点
    const starAlpha = theme === 'volcano' ? 0.22 : 0.45;
    for (let i = 0; i < 160; i++) {
      const sx = ((i * 733) % w);
      const sy = ((i * 389) % Math.floor(h * 0.55));
      const r = (i % 5 === 0 ? 1.5 : 0.9);
      ctx.fillStyle = `rgba(226,232,240,${(starAlpha * (0.35 + ((i * 19) % 65) / 100)).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildSkyDome(): void {
    const tex = this.createSkyTexture('neon');
    this.skyTextures.neon = tex;
    this.skyMat = new THREE.MeshBasicMaterial({
      map: tex,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(74, 32, 20), this.skyMat);
    this.skyMesh.position.y = -4;
    this.scene.add(this.skyMesh);
  }

  private createCourtRoughnessMap(): THREE.CanvasTexture {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#c4c4c4';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 4200; i++) {
      const x = (i * 97 + (i % 17) * 13) % size;
      const y = (i * 53 + (i % 13) * 29) % size;
      const v = 165 + (i % 60);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, y, 2, 2);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(6, 10);
    return tex;
  }

  private createIceDecalTexture(): THREE.CanvasTexture {
    const size = 512;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const cx = size * 0.5;
    const cy = size * 0.5;
    const maxR = size * 0.46;

    ctx.clearRect(0, 0, size, size);

    ctx.save();
    ctx.beginPath();
    const lobes = 22;
    for (let i = 0; i <= lobes; i++) {
      const a = (i / lobes) * Math.PI * 2;
      const jitter = 0.88 + Math.sin(a * 5 + 0.6) * 0.06 + Math.cos(a * 3) * 0.05;
      const r = maxR * jitter;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();

    const grad = ctx.createRadialGradient(cx - 28, cy - 32, 18, cx, cy, maxR);
    grad.addColorStop(0, 'rgba(240, 249, 255, 0.94)');
    grad.addColorStop(0.38, 'rgba(125, 211, 252, 0.84)');
    grad.addColorStop(0.76, 'rgba(34, 211, 238, 0.72)');
    grad.addColorStop(0.92, 'rgba(224, 242, 254, 0.88)');
    grad.addColorStop(1, 'rgba(186, 230, 253, 0)');
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.strokeStyle = 'rgba(240, 249, 255, 0.95)';
    ctx.lineWidth = 7;
    ctx.stroke();

    ctx.clip();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.86)';
    ctx.lineCap = 'round';
    for (let i = 0; i < 11; i++) {
      const baseAngle = (i / 11) * Math.PI * 2 + 0.25;
      ctx.lineWidth = 3.2 - (i % 3) * 0.7;
      ctx.beginPath();
      let rx = cx;
      let ry = cy;
      ctx.moveTo(rx, ry);
      let angle = baseAngle;
      for (let seg = 1; seg <= 4; seg++) {
        angle += (i % 2 === 0 ? 1 : -1) * 0.14 * (seg % 2 === 0 ? -1 : 1);
        const len = maxR * (0.2 + (seg === 4 ? 0.24 : 0.2));
        rx += Math.cos(angle) * len;
        ry += Math.sin(angle) * len;
        ctx.lineTo(rx, ry);

        if (seg === 2) {
          const bAngle = angle + (i % 2 === 0 ? 0.55 : -0.55);
          ctx.moveTo(rx, ry);
          ctx.lineTo(rx + Math.cos(bAngle) * maxR * 0.26, ry + Math.sin(bAngle) * maxR * 0.26);
          ctx.moveTo(rx, ry);
        }
      }
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.beginPath();
    ctx.ellipse(cx - 56, cy - 58, 72, 26, -0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createCraterDecalTexture(): THREE.CanvasTexture {
    const size = 512;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const cx = size * 0.5;
    const cy = size * 0.5;
    const maxR = size * 0.47;

    ctx.clearRect(0, 0, size, size);

    const soot = ctx.createRadialGradient(cx, cy, 24, cx, cy, maxR);
    soot.addColorStop(0, 'rgba(15, 10, 8, 0.98)');
    soot.addColorStop(0.42, 'rgba(28, 22, 20, 0.94)');
    soot.addColorStop(0.75, 'rgba(41, 31, 26, 0.72)');
    soot.addColorStop(1, 'rgba(28, 25, 23, 0)');
    ctx.fillStyle = soot;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
    ctx.fill();

    const core = ctx.createRadialGradient(cx, cy, 4, cx, cy, maxR * 0.56);
    core.addColorStop(0, 'rgba(251, 146, 60, 0.92)');
    core.addColorStop(0.35, 'rgba(234, 88, 12, 0.55)');
    core.addColorStop(0.78, 'rgba(124, 45, 18, 0.22)');
    core.addColorStop(1, 'rgba(124, 45, 18, 0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * 0.56, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 14; i++) {
      const baseA = (i / 14) * Math.PI * 2 + 0.15;
      const pts: Array<[number, number]> = [[cx, cy]];
      let px = cx;
      let py = cy;
      let a = baseA;
      for (let s = 1; s <= 4; s++) {
        a += ((i + s) % 2 === 0 ? 1 : -1) * 0.19;
        const stepLen = maxR * (0.18 + (s === 4 ? 0.16 : 0.18));
        px += Math.cos(a) * stepLen;
        py += Math.sin(a) * stepLen;
        pts.push([px, py]);
      }

      ctx.strokeStyle = 'rgba(10, 8, 7, 0.95)';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
      ctx.stroke();

      ctx.strokeStyle = i % 2 === 0 ? 'rgba(249, 115, 22, 0.85)' : 'rgba(250, 204, 21, 0.72)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length - 1; k++) ctx.lineTo(pts[k][0], pts[k][1]);
      ctx.stroke();
    }

    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2 + (i % 5) * 0.21;
      const d = maxR * (0.16 + ((i * 37) % 68) / 100);
      ctx.fillStyle = i % 3 === 0 ? 'rgba(254, 240, 138, 0.92)' : 'rgba(245, 91, 0, 0.85)';
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 2.2 + (i % 3) * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createCourtTexture(theme: CourtThemeId = 'neon'): THREE.CanvasTexture {
    const palette =
      theme === 'ice'
        ? { outer: '#0b2236', outer2: '#0f2d47', c0: '#134e75', c1: '#1d6fa3', border: 'rgba(103,232,249,0.75)', line: '#e0f2fe', mid: 'rgba(186,230,253,0.08)', stripe: 'rgba(103,232,249,0.12)' }
        : theme === 'volcano'
          ? { outer: '#1a0e11', outer2: '#271316', c0: '#3f1918', c1: '#642513', border: 'rgba(251,146,60,0.72)', line: '#fef3c7', mid: 'rgba(254,215,170,0.07)', stripe: 'rgba(249,115,22,0.12)' }
          : { outer: '#0f1f33', outer2: '#142942', c0: '#154b76', c1: '#1c6398', border: 'rgba(245,91,0,0.62)', line: '#e8eef5', mid: 'rgba(255,255,255,0.045)', stripe: 'rgba(245,91,0,0.10)' };

    const cw = 1024;
    const ch = 1536;
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d')!;

    // 外跑道双层哑光涂装
    const outerGrad = ctx.createRadialGradient(cw * 0.5, ch * 0.5, 160, cw * 0.5, ch * 0.5, ch * 0.6);
    outerGrad.addColorStop(0, palette.outer2);
    outerGrad.addColorStop(1, palette.outer);
    ctx.fillStyle = outerGrad;
    ctx.fillRect(0, 0, cw, ch);

    // 细腻丙烯酸颗粒质感
    for (let i = 0; i < 9500; i++) {
      const px = (i * 193 + (i % 31) * 17) % cw;
      const py = (i * 127 + (i % 23) * 43) % ch;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.022)' : 'rgba(0,0,0,0.032)';
      ctx.fillRect(px, py, 2, 2);
    }

    const padX = (1 - COURT_W / 18.0) * cw * 0.5;
    const padY = (1 - COURT_L / 30.0) * ch * 0.5;
    const innerW = cw - padX * 2;
    const innerH = ch - padY * 2;

    // 四角工业斜纹标识
    ctx.save();
    ctx.strokeStyle = palette.stripe;
    ctx.lineWidth = 8;
    for (const [ox, oy, dx, dy] of [
      [padX - 96, padY - 110, 1, 1],
      [padX + innerW + 26, padY - 110, -1, 1],
      [padX - 96, padY + innerH + 26, 1, -1],
      [padX + innerW + 26, padY + innerH + 26, -1, -1],
    ]) {
      for (let k = 0; k < 4; k++) {
        ctx.beginPath();
        ctx.moveTo(ox + k * 18, oy);
        ctx.lineTo(ox + k * 18 + dx * 36, oy + dy * 36);
        ctx.stroke();
      }
    }
    ctx.restore();

    // 大满贯双色内场硬地
    const grad = ctx.createLinearGradient(0, padY, 0, padY + innerH);
    grad.addColorStop(0, palette.c0);
    grad.addColorStop(0.5, palette.c1);
    grad.addColorStop(1, palette.c0);
    ctx.fillStyle = grad;
    ctx.fillRect(padX, padY, innerW, innerH);

    // 发球区略微浅色层次，增强球路纵深感
    ctx.fillStyle = palette.mid;
    ctx.fillRect(padX, padY + innerH * 0.24, innerW, innerH * 0.52);

    // 边线外侧细腻竞技双道框线
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 6;
    ctx.strokeRect(padX - 24, padY - 24, innerW + 48, innerH + 48);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 2;
    ctx.strokeRect(padX - 10, padY - 10, innerW + 20, innerH + 20);

    // 标准场地白线
    ctx.strokeStyle = palette.line;
    ctx.lineWidth = 9;
    ctx.strokeRect(padX, padY, innerW, innerH);

    const singlesInset = innerW * 0.1;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(padX + singlesInset, padY);
    ctx.lineTo(padX + singlesInset, padY + innerH);
    ctx.moveTo(padX + innerW - singlesInset, padY);
    ctx.lineTo(padX + innerW - singlesInset, padY + innerH);
    ctx.moveTo(padX + singlesInset, padY + innerH * 0.24);
    ctx.lineTo(padX + innerW - singlesInset, padY + innerH * 0.24);
    ctx.moveTo(padX + singlesInset, padY + innerH * 0.76);
    ctx.lineTo(padX + innerW - singlesInset, padY + innerH * 0.76);
    ctx.moveTo(cw * 0.5, padY + innerH * 0.24);
    ctx.lineTo(cw * 0.5, padY + innerH * 0.76);
    ctx.moveTo(padX, padY + innerH * 0.5);
    ctx.lineTo(padX + innerW, padY + innerH * 0.5);
    // 底线中央短标
    ctx.moveTo(cw * 0.5, padY);
    ctx.lineTo(cw * 0.5, padY + 24);
    ctx.moveTo(cw * 0.5, padY + innerH);
    ctx.lineTo(cw * 0.5, padY + innerH - 24);
    ctx.stroke();

    // 底线外克制赛事印字
    for (const [ty, rot] of [
      [padY - 58, Math.PI],
      [padY + innerH + 78, 0],
    ]) {
      ctx.save();
      ctx.translate(cw * 0.5, ty);
      ctx.rotate(rot);
      ctx.fillStyle = 'rgba(241,245,249,0.22)';
      ctx.font = '600 30px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('MOJHON  ·  OVERCLOCK', 0, 0);
      ctx.restore();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  private createNetTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.strokeStyle = 'rgba(226,232,240,0.9)';
    ctx.lineWidth = 2;
    const step = 12;
    for (let x = 0; x <= c.width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, c.height);
      ctx.stroke();
    }
    for (let y = 0; y <= c.height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(c.width, y);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createAdTexture(text: string, sub: string, bg: string, accent: string): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, c.width, c.height);

    // 工业斜切装饰条
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(34, 0);
    ctx.lineTo(14, c.height);
    ctx.lineTo(0, c.height);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(c.width, 0);
    ctx.lineTo(c.width - 34, 0);
    ctx.lineTo(c.width - 14, c.height);
    ctx.lineTo(c.width, c.height);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 3;
    ctx.strokeRect(48, 12, c.width - 96, c.height - 24);

    ctx.fillStyle = '#f1f5f9';
    ctx.font = '700 44px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, c.width * 0.5, c.height * 0.44);

    ctx.fillStyle = accent;
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillText(sub, c.width * 0.5, c.height * 0.78);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  private buildUmpireChair(): void {
    const g = new THREE.Group();
    const metal = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.36, metalness: 0.72 });
    const trim = new THREE.MeshStandardMaterial({ color: 0xf55b00, roughness: 0.38, metalness: 0.35 });
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.52, metalness: 0.25 });

    // 四根微倾立柱与踏板
    for (const sx of [-0.36, 0.36]) {
      for (const sz of [-0.36, 0.36]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.05, 0.06), metal);
        leg.position.set(sx, 1.02, sz);
        leg.castShadow = true;
        g.add(leg);
      }
    }
    for (let i = 0; i < 4; i++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.05, 0.22), metal);
      step.position.set(-0.34, 0.34 + i * 0.36, 0);
      g.add(step);
    }
    // 座椅、靠背、扶手小桌板
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.1, 0.68), seatMat);
    seat.position.set(0, 2.08, 0);
    g.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.56, 0.66), seatMat);
    back.position.set(-0.31, 2.38, 0);
    g.add(back);
    const desk = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.05, 0.56), trim);
    desk.position.set(0.32, 2.36, 0);
    g.add(desk);
    // 遮阳弧棚支撑与顶盖
    for (const sz of [-0.34, 0.34]) {
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.92, 0.045), metal);
      pole.position.set(-0.3, 2.52, sz);
      g.add(pole);
    }
    const canopy = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.55, 0.92, 12, 1, true, -Math.PI * 0.35, Math.PI * 0.7),
      new THREE.MeshStandardMaterial({ color: 0x16243a, roughness: 0.48, side: THREE.DoubleSide }),
    );
    canopy.rotation.x = Math.PI / 2;
    canopy.position.set(0.05, 2.74, 0);
    g.add(canopy);
    const canopyBand = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.045, 0.96), trim);
    canopyBand.position.set(0.02, 2.98, 0);
    g.add(canopyBand);

    // 放在左侧墙(7.95)与看台玻璃护栏(10.1)之间的独立平地通道，绝不穿模
    g.position.set(-8.95, 0, 0);
    this.scene.add(g);
  }

  private buildPlayerBench(zPos: number): void {
    const g = new THREE.Group();
    const frame = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.38, metalness: 0.7 });
    const plank = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.62, metalness: 0.12 });
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.08, 2.2), plank);
    seat.position.set(0, 0.46, 0);
    seat.castShadow = true;
    g.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.42, 2.2), plank);
    back.position.set(-0.24, 0.78, 0);
    g.add(back);
    for (const sz of [-0.9, 0, 0.9]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.44, 0.07), frame);
      leg.position.set(0, 0.22, sz);
      g.add(leg);
    }
    // 饮料瓶与毛巾小摆件
    const bottle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.26, 8),
      new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.25 }),
    );
    bottle.position.set(0.08, 0.63, 0.62);
    g.add(bottle);
    const towel = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.06, 0.46),
      new THREE.MeshStandardMaterial({ color: 0xf55b00, roughness: 0.85 }),
    );
    towel.position.set(0.02, 0.53, -0.52);
    g.add(towel);

    g.position.set(-8.85, 0, zPos);
    this.scene.add(g);
  }

  private buildArena(): void {
    const courtTex = this.createCourtTexture('neon');
    this.courtTextures.neon = courtTex;
    const floorGeo = new THREE.PlaneGeometry(18, 30);
    const floorMat = new THREE.MeshStandardMaterial({
      map: courtTex,
      roughnessMap: this.courtRoughTex,
      roughness: 0.72,
      metalness: 0.04,
      envMapIntensity: 0.22,
    });
    this.floorMat = floorMat;
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const outerFloorMat = new THREE.MeshStandardMaterial({ color: 0x0b1526, roughness: 0.82, metalness: 0.12 });
    this.outerFloorMat = outerFloorMat;
    const outerFloor = new THREE.Mesh(new THREE.PlaneGeometry(90, 96), outerFloorMat);
    outerFloor.rotation.x = -Math.PI / 2;
    outerFloor.position.y = -0.025;
    outerFloor.receiveShadow = true;
    this.scene.add(outerFloor);

    // 精工球网（加粗帆布上包边 + 中央张紧带 + 地面锚座 + 金属法兰网柱与绞盘）
    const netGeo = new THREE.PlaneGeometry(COURT_W + 1.0, NET_H, 24, 6);
    this.netBasePositions = new Float32Array(netGeo.attributes.position.array);
    const netMat = new THREE.MeshStandardMaterial({
      map: this.createNetTexture(),
      transparent: true,
      alphaTest: 0.15,
      side: THREE.DoubleSide,
      roughness: 0.72,
    });
    this.netMesh = new THREE.Mesh(netGeo, netMat);
    this.netMesh.position.set(0, NET_H * 0.5 + 0.04, 0);
    this.netMesh.castShadow = true;
    this.scene.add(this.netMesh);

    const topBand = new THREE.Mesh(
      new THREE.BoxGeometry(COURT_W + 1.08, 0.105, 0.085),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.55 }),
    );
    topBand.position.set(0, NET_H + 0.06, 0);
    this.scene.add(topBand);

    const centerStrap = new THREE.Mesh(
      new THREE.BoxGeometry(0.085, NET_H + 0.09, 0.095),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.6 }),
    );
    centerStrap.position.set(0, (NET_H + 0.09) * 0.5, 0);
    this.scene.add(centerStrap);
    const anchorPlate = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.13, 0.04, 12),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.75 }),
    );
    anchorPlate.position.set(0, 0.02, 0);
    this.scene.add(anchorPlate);

    const postGeo = new THREE.CylinderGeometry(0.1, 0.125, NET_H + 0.36, 16);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.3, metalness: 0.78 });
    const postRingMat = new THREE.MeshStandardMaterial({ color: 0xf55b00, emissive: 0xf55b00, emissiveIntensity: 0.9 });
    for (const side of [-1, 1]) {
      const px = side * (HALF_W + 0.56);
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(px, (NET_H + 0.36) * 0.5, 0);
      post.castShadow = true;
      this.scene.add(post);

      const baseFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.08, 16), postMat);
      baseFlange.position.set(px, 0.04, 0);
      this.scene.add(baseFlange);

      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.024, 10, 20), postRingMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(px, NET_H + 0.2, 0);
      this.scene.add(ring);

      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), postMat);
      cap.position.set(px, NET_H + 0.38, 0);
      this.scene.add(cap);

      const winch = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.16), postMat);
      winch.position.set(px + side * 0.11, 0.85, 0);
      this.scene.add(winch);
    }

    // 围墙挡板（克制细光条 + 高锐度转播广告）
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x16263d, roughness: 0.58, metalness: 0.28 });
    this.wallMat = wallMat;
    const cyanStrip = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.25,
    });
    const orangeStrip = new THREE.MeshStandardMaterial({
      color: 0xf55b00,
      emissive: 0xf55b00,
      emissiveIntensity: 1.25,
    });
    this.neonStrips.push(cyanStrip, orangeStrip);

    const adSideTex = this.createAdTexture('MOJHON · 墨将', 'OVERCLOCK TENNIS ARENA', '#0d192b', '#f55b00');
    const adSideMat = new THREE.MeshStandardMaterial({ map: adSideTex, roughness: 0.48 });
    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.32, BACK_WALL_Z * 2), wallMat);
      wall.position.set(side * (WALL_HALF_W + 0.25), 0.66, 0);
      wall.receiveShadow = true;
      this.scene.add(wall);

      for (const zp of [-6.8, 6.8]) {
        const adPanel = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 1.02), adSideMat);
        adPanel.position.set(side * (WALL_HALF_W - 0.015), 0.68, zp);
        adPanel.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
        this.scene.add(adPanel);
      }

      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, BACK_WALL_Z * 2), side === -1 ? cyanStrip : orangeStrip);
      strip.position.set(side * (WALL_HALF_W + 0.01), 1.35, 0);
      this.scene.add(strip);
    }

    const adBackTex = this.createAdTexture('OVERCLOCK TENNIS', 'PRO GAMEPAD CHAMPIONSHIP', '#0d1d33', '#0ea5e9');
    const adBackMat = new THREE.MeshStandardMaterial({ map: adBackTex, roughness: 0.48 });
    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(WALL_HALF_W * 2 + 1.0, 2.35, 0.6), wallMat);
      wall.position.set(0, 1.175, side * (BACK_WALL_Z + 0.3));
      wall.receiveShadow = true;
      this.scene.add(wall);

      const adPanel = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 1.48), adBackMat);
      adPanel.position.set(0, 1.18, side * (BACK_WALL_Z - 0.02));
      adPanel.rotation.y = side === -1 ? 0 : Math.PI;
      this.scene.add(adPanel);

      const strip = new THREE.Mesh(new THREE.BoxGeometry(WALL_HALF_W * 2 + 1.0, 0.075, 0.1), side === -1 ? orangeStrip : cyanStrip);
      strip.position.set(0, 2.39, side * (BACK_WALL_Z + 0.01));
      this.scene.add(strip);
    }

    // 裁判高椅与球员休息长椅
    this.buildUmpireChair();
    this.buildPlayerBench(-4.6);
    this.buildPlayerBench(4.6);

    // 4 道横跨看台的巨型拱形钢构穹顶桁架（高悬 y=13~17.5m，绝不遮挡相机）
    const trussMat = new THREE.MeshStandardMaterial({ color: 0x1c2c42, roughness: 0.45, metalness: 0.72 });
    for (const tz of [-11.5, -3.8, 3.8, 11.5]) {
      const arch = new THREE.Mesh(
        new THREE.TorusGeometry(15.2, 0.24, 8, 28, Math.PI),
        trussMat,
      );
      arch.position.set(0, 2.6, tz);
      this.scene.add(arch);

      const archInner = new THREE.Mesh(
        new THREE.TorusGeometry(14.3, 0.13, 6, 28, Math.PI),
        trussMat,
      );
      archInner.position.set(0, 2.6, tz);
      this.scene.add(archInner);
    }
    for (const sx of [-10.8, 10.8]) {
      const ridgeBeam = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 26), trussMat);
      ridgeBeam.position.set(sx, 12.6, 0);
      this.scene.add(ridgeBeam);
    }

    // 4 座斜拉式灯塔 + 顶部矩阵灯箱 + 超柔和径向羽化光晕（零硬直切边）
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.7 });
    const lampMat = new THREE.MeshStandardMaterial({ color: 0xe0f2fe, emissive: 0xcbe8ff, emissiveIntensity: 1.55 });
    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = 256;
    glowCanvas.height = 256;
    const gctx = glowCanvas.getContext('2d')!;
    const rg = gctx.createRadialGradient(128, 128, 4, 128, 128, 124);
    rg.addColorStop(0.0, 'rgba(255,255,255,0.85)');
    rg.addColorStop(0.32, 'rgba(255,255,255,0.28)');
    rg.addColorStop(0.68, 'rgba(255,255,255,0.06)');
    rg.addColorStop(1.0, 'rgba(255,255,255,0.0)');
    gctx.fillStyle = rg;
    gctx.fillRect(0, 0, 256, 256);
    const softGlowTex = new THREE.CanvasTexture(glowCanvas);
    const poolGeo = new THREE.PlaneGeometry(14, 14);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 13.0, 12), pillarMat);
        pillar.position.set(sx * 15.2, 6.5, sz * 15.2);
        this.scene.add(pillar);

        const arm = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.22, 0.26), pillarMat);
        arm.position.set(sx * 13.8, 12.6, sz * 14.2);
        arm.rotation.y = sx * sz * -0.42;
        this.scene.add(arm);

        const lampBox = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.56, 0.48), pillarMat);
        lampBox.position.set(sx * 12.4, 12.3, sz * 13.4);
        lampBox.lookAt(0, 0, 0);
        this.scene.add(lampBox);

        const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.34, 0.12), lampMat);
        lamp.position.set(sx * 12.2, 12.18, sz * 13.2);
        lamp.lookAt(0, 0, 0);
        this.scene.add(lamp);

        // 柔和地面溢光光斑，完全替代生硬三角形光锥贴片
        const coneMat = new THREE.MeshBasicMaterial({
          map: softGlowTex,
          color: sx === -1 ? 0x38bdf8 : 0xfb923c,
          transparent: true,
          opacity: 0.11,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        this.coneMats.push(coneMat);
        const pool = new THREE.Mesh(poolGeo, coneMat);
        pool.rotation.x = -Math.PI / 2;
        pool.position.set(sx * 3.8, 0.03, sz * 4.8);
        this.scene.add(pool);
      }
    }

    // 端墙上方紧凑型 LED 记分巨幕（落位 y=4.05, z=-14.25，完全位于顶部 2D 转播栏下方，零重影打架）
    this.ledCanvas = document.createElement('canvas');
    this.ledCanvas.width = 512;
    this.ledCanvas.height = 160;
    this.ledCtx = this.ledCanvas.getContext('2d')!;
    this.ledTexture = new THREE.CanvasTexture(this.ledCanvas);
    this.ledTexture.colorSpace = THREE.SRGBColorSpace;
    this.updateScoreboard(0, 0, 0, '超频网球');

    const ledMatFrame = new THREE.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.36, metalness: 0.78 });
    const ledBox = new THREE.Mesh(new THREE.BoxGeometry(5.8, 1.82, 0.42), ledMatFrame);
    ledBox.position.set(0, 4.05, -14.25);
    this.ledGroup.add(ledBox);

    const ledScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(5.42, 1.52),
      new THREE.MeshBasicMaterial({ map: this.ledTexture }),
    );
    ledScreen.position.set(0, 4.05, -14.02);
    this.ledGroup.add(ledScreen);

    for (const sx of [-1.8, 1.8]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 2.2, 8), ledMatFrame);
      post.position.set(sx, 2.5, -14.25);
      this.ledGroup.add(post);
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.48, 0.28), sx < 0 ? cyanStrip : orangeStrip);
      wing.position.set(sx < 0 ? -2.98 : 2.98, 4.05, -14.18);
      this.ledGroup.add(wing);
    }
    this.scene.add(this.ledGroup);
  }

  private buildThemeProps(): void {
    const neonG = new THREE.Group();
    const iceG = new THREE.Group();
    const volcanoG = new THREE.Group();

    // 霓虹主馆：远景城际剪影天际线 + 顶部科技装饰环
    const bldgMat = new THREE.MeshStandardMaterial({ color: 0x0f1b2f, roughness: 0.78, metalness: 0.35 });
    for (let i = 0; i < 20; i++) {
      const angle = (i / 20) * Math.PI * 2;
      const rad = 36 + (i % 3) * 5;
      const bh = 9 + ((i * 7) % 13);
      const bw = 3.2 + (i % 4) * 1.1;
      const b = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bw * 0.8), bldgMat);
      b.position.set(Math.cos(angle) * rad, bh * 0.5 - 0.5, Math.sin(angle) * rad);
      b.lookAt(0, bh * 0.5, 0);
      neonG.add(b);
    }
    for (const sx of [-1, 1]) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.45, 0.075, 8, 28),
        new THREE.MeshBasicMaterial({ color: sx === -1 ? 0x0ea5e9 : 0xf55b00, transparent: true, opacity: 0.52 }),
      );
      ring.position.set(sx * 11.5, 5.2, -19.5);
      neonG.add(ring);
    }

    // 极地冰川馆：多面体切面冰晶簇（flatShading 强化折射棱角，大小错落）
    const iceMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0369a1,
      emissiveIntensity: 0.42,
      roughness: 0.16,
      metalness: 0.25,
      flatShading: true,
      transparent: true,
      opacity: 0.88,
    });
    const iceMatLight = new THREE.MeshStandardMaterial({
      color: 0xbae6fd,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.25,
      roughness: 0.12,
      metalness: 0.22,
      flatShading: true,
      transparent: true,
      opacity: 0.82,
    });
    const iceCoords: Array<[number, number, number, number]> = [
      [-18.5, -10, 4.8, 1.2], [-20.0, -3, 6.4, 1.5], [-18.8, 6, 4.2, 1.1],
      [18.5, -10, 5.2, 1.3], [20.2, -2, 6.8, 1.6], [18.8, 7, 4.5, 1.1],
      [-10.5, -20.5, 6.2, 1.4], [-4.8, -21.5, 4.8, 1.15], [0, -23.0, 7.6, 1.8],
      [5.2, -21.5, 5.1, 1.2], [11.0, -20.5, 6.0, 1.4],
    ];
    for (let i = 0; i < iceCoords.length; i++) {
      const [x, z, h, r] = iceCoords[i];
      const cluster = new THREE.Group();
      const main = new THREE.Mesh(new THREE.ConeGeometry(r, h, 5), i % 2 === 0 ? iceMat : iceMatLight);
      main.position.y = h * 0.45;
      main.rotation.z = (x > 0 ? -1 : 1) * 0.14;
      main.rotation.y = i * 0.7;
      cluster.add(main);
      const sub = new THREE.Mesh(new THREE.OctahedronGeometry(r * 0.65, 0), iceMatLight);
      sub.scale.set(0.75, h * 0.28, 0.75);
      sub.position.set(r * 0.65, h * 0.22, 0.35);
      sub.rotation.z = -0.35;
      cluster.add(sub);
      cluster.position.set(x, 0, z);
      iceG.add(cluster);
    }
    iceG.visible = false;

    // 熔岩火山馆：硬朗深暖火山岩六棱柱 + 双道灼亮熔岩裂隙环与暖红背光，杜绝死黑轮廓
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x3b2422,
      emissive: 0x260c06,
      emissiveIntensity: 0.45,
      roughness: 0.62,
      metalness: 0.25,
      flatShading: true,
    });
    const lavaMat = new THREE.MeshStandardMaterial({
      color: 0xfb923c,
      emissive: 0xff5500,
      emissiveIntensity: 1.85,
      roughness: 0.28,
    });
    const rockCoords: Array<[number, number, number, number]> = [
      [-18, -11, 5.2, 1.35], [-19.8, -2, 6.8, 1.65], [-18.2, 6, 4.6, 1.3],
      [18, -11, 5.6, 1.4], [19.8, -2, 7.2, 1.7], [18.2, 6, 4.8, 1.3],
      [-10.2, -20.5, 6.8, 1.7], [-5.2, -21.2, 4.8, 1.25], [0, -23.2, 8.2, 2.05],
      [5.4, -21.2, 5.2, 1.3], [10.6, -20.5, 6.6, 1.65],
    ];
    for (const [x, z, h, r] of rockCoords) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.72, r, h, 6), rockMat);
      col.position.set(x, h * 0.46, z);
      volcanoG.add(col);
      const seam = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.91, r * 0.96, 0.26, 6), lavaMat);
      seam.position.set(x, h * 0.28, z);
      volcanoG.add(seam);
      const seamTop = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.79, r * 0.84, 0.2, 6), lavaMat);
      seamTop.position.set(x, h * 0.68, z);
      volcanoG.add(seamTop);
      const lavaRing = new THREE.Mesh(new THREE.RingGeometry(r * 0.96, r * 1.48, 6), lavaMat);
      lavaRing.rotation.x = -Math.PI / 2;
      lavaRing.position.set(x, 0.08, z);
      volcanoG.add(lavaRing);
    }
    const volcanoGlow = new THREE.PointLight(0xff5b1c, 3.2, 34, 1.4);
    volcanoGlow.position.set(0, 6.5, -19.5);
    volcanoG.add(volcanoGlow);
    volcanoG.visible = false;

    this.themePropGroups = { neon: neonG, ice: iceG, volcano: volcanoG };
    this.scene.add(neonG, iceG, volcanoG);

    // 轻量主题环境微粒（雪粒 / 火山余烬 / 霓虹浮尘）
    const moteMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.42 });
    this.ambientMotes = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.065, 0), moteMat, this.ambientMoteCount);
    for (let i = 0; i < this.ambientMoteCount; i++) {
      this.ambientMotePos.push(
        new THREE.Vector3((Math.random() - 0.5) * 32, 0.8 + Math.random() * 11, (Math.random() - 0.5) * 32),
      );
      this.ambientMoteVel.push(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.25 + Math.random() * 0.45, (Math.random() - 0.5) * 0.4));
    }
    this.scene.add(this.ambientMotes);
  }

  private buildCrowd(): void {
    // 精工双色阶梯看台 + 前排磨砂玻璃护栏 + 后背挡风墙 + 顶棚悬挑檐 + 独立体育馆折椅
    const standMatA = new THREE.MeshStandardMaterial({ color: 0x142238, roughness: 0.82 });
    const standMatB = new THREE.MeshStandardMaterial({ color: 0x1c2e48, roughness: 0.78 });
    const railMetal = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.32, metalness: 0.78 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      roughness: 0.16,
      metalness: 0.1,
      transparent: true,
      opacity: 0.22,
    });
    const chairMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.56, metalness: 0.18 });
    const bannerTex = this.createAdTexture('MOJHON OPEN', 'PLAY WITH PRECISION', '#0b1628', '#f55b00');
    const bannerMat = new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.52 });

    const seatCoords: Array<{ x: number; y: number; z: number; side: number }> = [];
    for (const side of [-1, 1]) {
      for (let tier = 0; tier < 3; tier++) {
        const tx = side * (10.8 + tier * 1.4);
        const th = 0.88;
        const step = new THREE.Mesh(new THREE.BoxGeometry(1.4, th, 26), tier % 2 === 0 ? standMatA : standMatB);
        step.position.set(tx, th * 0.5 + tier * th, 0);
        step.receiveShadow = true;
        this.scene.add(step);

        // 踏步防滑金属前缘
        const edge = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 26), railMetal);
        edge.position.set(tx - side * 0.68, (tier + 1) * th + 0.01, 0);
        this.scene.add(edge);
      }

      // 前排磨砂玻璃护栏与不锈钢立柱（留足 2.15m 场边独立通道给裁判高椅与长椅）
      const railX = side * 10.12;
      const glass = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.65, 25.8), glassMat);
      glass.position.set(railX, 1.24, 0);
      this.scene.add(glass);
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.07, 26), railMetal);
      topRail.position.set(railX, 1.58, 0);
      this.scene.add(topRail);
      for (let z = -12; z <= 12; z += 4) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.72, 0.08), railMetal);
        post.position.set(railX, 1.22, z);
        this.scene.add(post);
      }

      // 后背挡风墙与悬挑顶棚
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(0.4, 3.8, 26.4), standMatA);
      backWall.position.set(side * 14.65, 3.6, 0);
      this.scene.add(backWall);

      const banner = new THREE.Mesh(new THREE.PlaneGeometry(14, 1.15), bannerMat);
      banner.position.set(side * 14.42, 4.35, 0);
      banner.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
      this.scene.add(banner);

      const overhang = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.18, 26.6), standMatB);
      overhang.position.set(side * 13.35, 5.55, 0);
      overhang.rotation.z = side * 0.12;
      this.scene.add(overhang);

      // 计算 54 个席位/侧（跳过中央走道，自然分布）
      for (let tier = 0; tier < 3; tier++) {
        const yBase = (tier + 1) * 0.88;
        const xBase = side * (10.8 + tier * 1.4);
        for (let r = 0; r < 18; r++) {
          const z = -11.4 + r * 1.28 + (r >= 9 ? 1.1 : 0);
          seatCoords.push({ x: xBase, y: yBase, z, side });
        }
      }
    }

    // 独立体育馆折椅（座垫 + 弧形靠背）
    const seatBaseMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.46, 0.12, 0.5), chairMat, seatCoords.length);
    const seatBackMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.09, 0.42, 0.48), chairMat, seatCoords.length);
    for (let i = 0; i < seatCoords.length; i++) {
      const s = seatCoords[i];
      this._cPos.set(s.x, s.y + 0.18, s.z);
      this._cEuler.set(0, 0, 0);
      this._cQuat.setFromEuler(this._cEuler);
      this._cScale.set(1, 1, 1);
      this._cFinalMat.compose(this._cPos, this._cQuat, this._cScale);
      seatBaseMesh.setMatrixAt(i, this._cFinalMat);

      this._cPos.set(s.x + s.side * 0.24, s.y + 0.42, s.z);
      this._cFinalMat.compose(this._cPos, this._cQuat, this._cScale);
      seatBackMesh.setMatrixAt(i, this._cFinalMat);
    }
    this.scene.add(seatBaseMesh, seatBackMesh);

    const jerseyPalette = [0xf55b00, 0x0ea5e9, 0x38bdf8, 0xeab308, 0x10b981, 0xec4899, 0xe2e8f0, 0x334155, 0x6366f1];
    const pantsPalette = [0x0f172a, 0x1e293b, 0x334155, 0x1e3a5f];
    const skinPalette = [0xfadcc2, 0xf2c6a0, 0xe3b18a];
    const hairPalette = [0x1e293b, 0x3b1f0e, 0x0f172a, 0xc2410c, 0x0369a1, 0x94a3b8];
    const stickPalette = [0x38bdf8, 0xf97316];

    const bodyMat = new THREE.MeshStandardMaterial({ roughness: 0.64, metalness: 0.04, envMapIntensity: 0.22 });
    const collarMat = new THREE.MeshStandardMaterial({ roughness: 0.56, metalness: 0.06, envMapIntensity: 0.22 });
    const skinMat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.0, envMapIntensity: 0.18 });
    const hairMat = new THREE.MeshStandardMaterial({ roughness: 0.58, metalness: 0.08, envMapIntensity: 0.22 });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
    const cheekMat = new THREE.MeshBasicMaterial({ color: 0xf472b6, transparent: true, opacity: 0.52 });
    const stickMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const gripMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 });

    // 手臂原点平移到肩关节顶端，挥臂旋转时绝不脱节飘在胸前
    const armGeo = new THREE.CapsuleGeometry(0.056, 0.22, 5, 8);
    armGeo.translate(0, -0.14, 0);

    this.crowdLegsMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.32, 0.22, 0.34), bodyMat, this.crowdCount);
    this.crowdTorsoMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.20, 0.38, 10), bodyMat, this.crowdCount);
    this.crowdCollarMesh = new THREE.InstancedMesh(new THREE.TorusGeometry(0.14, 0.032, 6, 12), collarMat, this.crowdCount);
    this.crowdHeadMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.21, 14, 12), skinMat, this.crowdCount);
    this.crowdHairMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.228, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.58),
      hairMat,
      this.crowdCount,
    );
    // 每人最多 2 个头饰件（双侧丸子球 / 耳机左右耳罩 / 鸭舌帽檐）
    this.crowdAccessoryMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.085, 8, 8), hairMat, this.crowdCount * 2);
    this.crowdEyeMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.036, 6, 6), eyeMat, this.crowdCount * 2);
    this.crowdCheekMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.032, 6, 6), cheekMat, this.crowdCount * 2);
    this.crowdArmLMesh = new THREE.InstancedMesh(armGeo, bodyMat, this.crowdCount);
    this.crowdArmRMesh = new THREE.InstancedMesh(armGeo, bodyMat, this.crowdCount);
    this.crowdHandLMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.056, 8, 8), skinMat, this.crowdCount);
    this.crowdHandRMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.056, 8, 8), skinMat, this.crowdCount);
    this.crowdStickMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.03, 0.03, 0.42, 6), stickMat, this.crowdCount);
    this.crowdStickGripMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.036, 0.036, 0.12, 6), gripMat, this.crowdCount);

    const col = new THREE.Color();
    for (let i = 0; i < this.crowdCount; i++) {
      const sc = seatCoords[i % seatCoords.length];
      const jitterX = (((i * 37) % 100) / 100 - 0.5) * 0.14;
      const jitterZ = (((i * 53) % 100) / 100 - 0.5) * 0.16;
      this.crowdBasePos.push(new THREE.Vector3(sc.x + jitterX, sc.y + 0.12, sc.z + jitterZ));
      this.crowdPhases.push(((i * 19) % 628) / 100);
      this.crowdScales.push(0.90 + ((i * 29) % 18) / 100);
      this.crowdBaseYaw.push(sc.side < 0 ? Math.PI / 2 : -Math.PI / 2);
      this.crowdHeadStyle.push(i % 4);
      this.crowdHasStick.push((i * 5 + sc.side) % 2 === 0);

      col.setHex(pantsPalette[i % pantsPalette.length]);
      this.crowdLegsMesh.setColorAt(i, col);

      const jHex = jerseyPalette[(i * 3 + Math.floor(i / 18)) % jerseyPalette.length];
      col.setHex(jHex);
      this.crowdTorsoMesh.setColorAt(i, col);
      this.crowdArmLMesh.setColorAt(i, col);
      this.crowdArmRMesh.setColorAt(i, col);

      col.setHex(i % 2 === 0 ? 0xf1f5f9 : 0x0ea5e9);
      this.crowdCollarMesh.setColorAt(i, col);

      col.setHex(skinPalette[i % skinPalette.length]);
      this.crowdHeadMesh.setColorAt(i, col);
      this.crowdHandLMesh.setColorAt(i, col);
      this.crowdHandRMesh.setColorAt(i, col);

      const hHex = hairPalette[(i * 7 + 1) % hairPalette.length];
      col.setHex(hHex);
      this.crowdHairMesh.setColorAt(i, col);
      const accHex = i % 4 === 3 ? 0xf55b00 : hHex;
      col.setHex(accHex);
      this.crowdAccessoryMesh.setColorAt(i * 2, col);
      this.crowdAccessoryMesh.setColorAt(i * 2 + 1, col);

      col.setHex(stickPalette[sc.side === -1 ? 0 : 1]);
      this.crowdStickMesh.setColorAt(i, col);
    }

    const meshes = [
      this.crowdLegsMesh,
      this.crowdTorsoMesh,
      this.crowdCollarMesh,
      this.crowdHeadMesh,
      this.crowdHairMesh,
      this.crowdAccessoryMesh,
      this.crowdEyeMesh,
      this.crowdCheekMesh,
      this.crowdArmLMesh,
      this.crowdArmRMesh,
      this.crowdHandLMesh,
      this.crowdHandRMesh,
      this.crowdStickMesh,
      this.crowdStickGripMesh,
    ];
    for (const m of meshes) {
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      this.scene.add(m);
    }

    this.updateCrowdPose(0);
  }

  private updateCrowdPose(dt: number): void {
    const cheer = this.crowdCheerTimer > 0;
    if (cheer) this.crowdCheerTimer = Math.max(0, this.crowdCheerTimer - dt);
    const excited = cheer || this.feverLevel > 0;

    // 实时平滑追踪球 Z 坐标，让全场观众自然转头观赛
    const targetTrack = this.crowdBallTrackZ !== null ? this.crowdBallTrackZ : Math.sin(this.elapsed * 0.45) * 4.0;
    this.crowdLookZ += (targetTrack - this.crowdLookZ) * Math.min(1, dt * 4.5 + 0.02);

    const cheerWaveProg = cheer ? (1.8 - this.crowdCheerTimer) * 18 : -999;

    for (let i = 0; i < this.crowdCount; i++) {
      const bp = this.crowdBasePos[i];
      const phase = this.crowdPhases[i];
      const sc = this.crowdScales[i];
      const baseYaw = this.crowdBaseYaw[i];

      // 墨西哥人浪（得分/欢呼沿 Z 轴传播）
      const waveDist = Math.abs(bp.z - (this.crowdCheerOriginZ + (cheer ? cheerWaveProg - 12 : -999)));
      const mexWave = cheer ? Math.max(0, 1 - waveDist / 5.5) : 0;
      const bounce = excited
        ? mexWave * 0.36 + Math.abs(Math.sin(this.elapsed * (this.feverLevel >= 2 ? 9.5 : 6.8) + phase)) * (cheer ? 0.14 : 0.12)
        : Math.abs(Math.sin(this.elapsed * 2.2 + phase)) * 0.03;

      this._cPos.set(bp.x, bp.y + bounce, bp.z);
      this._cEuler.set(0, baseYaw, 0);
      this._cQuat.setFromEuler(this._cEuler);
      this._cScale.set(sc, sc, sc);
      this._cBaseMat.compose(this._cPos, this._cQuat, this._cScale);

      // 坐姿裤腿
      this._cPos.set(0, 0.10, 0.08);
      this._cEuler.set(0, 0, 0);
      this._cQuat.setFromEuler(this._cEuler);
      this._cScale.set(1, 1, 1);
      this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
      this._cFinalMat.multiplyMatrices(this._cBaseMat, this._cPartMat);
      this.crowdLegsMesh.setMatrixAt(i, this._cFinalMat);

      // 上衣躯干
      this._cPos.set(0, 0.34, 0);
      this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
      this._cFinalMat.multiplyMatrices(this._cBaseMat, this._cPartMat);
      this.crowdTorsoMesh.setMatrixAt(i, this._cFinalMat);

      // 撞色衣领
      this._cPos.set(0, 0.51, 0);
      this._cEuler.set(Math.PI / 2, 0, 0);
      this._cQuat.setFromEuler(this._cEuler);
      this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
      this._cFinalMat.multiplyMatrices(this._cBaseMat, this._cPartMat);
      this.crowdCollarMesh.setMatrixAt(i, this._cFinalMat);

      // 计算观众转头看球的偏航角
      const dz = this.crowdLookZ - bp.z;
      const dx = -bp.x;
      const targetLookYaw = Math.atan2(dx, dz) - baseYaw;
      const clampedHeadYaw = THREE.MathUtils.clamp(((targetLookYaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI, -0.55, 0.55);

      this._cPos.set(0, 0.69, 0.01);
      this._cEuler.set(0, clampedHeadYaw, 0);
      this._cQuat.setFromEuler(this._cEuler);
      this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
      this._cHeadMat.multiplyMatrices(this._cBaseMat, this._cPartMat);
      this.crowdHeadMesh.setMatrixAt(i, this._cHeadMat);

      // 发型帽子
      this._cPos.set(0, 0.02, -0.012);
      this._cEuler.set(-0.22, 0, 0);
      this._cQuat.setFromEuler(this._cEuler);
      this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
      this._cFinalMat.multiplyMatrices(this._cHeadMat, this._cPartMat);
      this.crowdHairMesh.setMatrixAt(i, this._cFinalMat);

      // 4 种随机头饰（0=短发隐藏 1=双丸子 2=鸭舌帽前檐 3=电竞耳机耳罩）
      const style = this.crowdHeadStyle[i];
      if (style === 1) {
        this._cEuler.set(0, 0, 0);
        this._cQuat.setFromEuler(this._cEuler);
        this._cScale.set(1, 1, 1);
        this._cPos.set(-0.2, 0.16, -0.06);
        this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
        this._cFinalMat.multiplyMatrices(this._cHeadMat, this._cPartMat);
        this.crowdAccessoryMesh.setMatrixAt(i * 2, this._cFinalMat);
        this._cPos.set(0.2, 0.16, -0.06);
        this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
        this._cFinalMat.multiplyMatrices(this._cHeadMat, this._cPartMat);
        this.crowdAccessoryMesh.setMatrixAt(i * 2 + 1, this._cFinalMat);
      } else if (style === 2) {
        this._cEuler.set(0.12, 0, 0);
        this._cQuat.setFromEuler(this._cEuler);
        this._cScale.set(1.5, 0.28, 1.1);
        this._cPos.set(0, 0.09, 0.19);
        this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
        this._cFinalMat.multiplyMatrices(this._cHeadMat, this._cPartMat);
        this.crowdAccessoryMesh.setMatrixAt(i * 2, this._cFinalMat);
        this._cScale.set(0, 0, 0);
        this._cPos.set(0, -10, 0);
        this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
        this._cFinalMat.multiplyMatrices(this._cHeadMat, this._cPartMat);
        this.crowdAccessoryMesh.setMatrixAt(i * 2 + 1, this._cFinalMat);
      } else if (style === 3) {
        this._cEuler.set(0, 0, 0);
        this._cQuat.setFromEuler(this._cEuler);
        this._cScale.set(0.55, 1.0, 0.9);
        this._cPos.set(-0.22, 0.01, 0.0);
        this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
        this._cFinalMat.multiplyMatrices(this._cHeadMat, this._cPartMat);
        this.crowdAccessoryMesh.setMatrixAt(i * 2, this._cFinalMat);
        this._cPos.set(0.22, 0.01, 0.0);
        this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
        this._cFinalMat.multiplyMatrices(this._cHeadMat, this._cPartMat);
        this.crowdAccessoryMesh.setMatrixAt(i * 2 + 1, this._cFinalMat);
      } else {
        this._cScale.set(0, 0, 0);
        this._cPos.set(0, -10, 0);
        this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
        this._cFinalMat.multiplyMatrices(this._cHeadMat, this._cPartMat);
        this.crowdAccessoryMesh.setMatrixAt(i * 2, this._cFinalMat);
        this.crowdAccessoryMesh.setMatrixAt(i * 2 + 1, this._cFinalMat);
      }

      // 眼睛与腮红（绑定到头部矩阵，随转头同步运动）
      this._cEuler.set(0, 0, 0);
      this._cQuat.setFromEuler(this._cEuler);
      this._cScale.set(1, 1, 1);
      for (const [k, ex] of [[0, -0.072], [1, 0.072]] as Array<[number, number]>) {
        this._cPos.set(ex, 0.0, 0.195);
        this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
        this._cFinalMat.multiplyMatrices(this._cHeadMat, this._cPartMat);
        this.crowdEyeMesh.setMatrixAt(i * 2 + k, this._cFinalMat);

        this._cPos.set(ex * 1.48, -0.048, 0.175);
        this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
        this._cFinalMat.multiplyMatrices(this._cHeadMat, this._cPartMat);
        this.crowdCheekMesh.setMatrixAt(i * 2 + k, this._cFinalMat);
      }

      // 肩关节枢轴左右臂 + 肤色小手 + 双节应援荧光棒
      const wave = Math.sin(this.elapsed * (excited ? 12.0 : 2.8) + phase);
      const liftL = excited ? 2.45 + mexWave * 0.4 + wave * 0.3 : 0.25 + wave * 0.14;
      const liftR = excited ? 2.45 + mexWave * 0.4 - wave * 0.3 : this.crowdHasStick[i] ? 1.85 + wave * 0.4 : 0.25 - wave * 0.14;

      this._cPos.set(-0.20, 0.47, 0.02);
      this._cEuler.set(0.18, 0, -liftL);
      this._cQuat.setFromEuler(this._cEuler);
      this._cScale.set(1, 1, 1);
      this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
      this._cFinalMat.multiplyMatrices(this._cBaseMat, this._cPartMat);
      this.crowdArmLMesh.setMatrixAt(i, this._cFinalMat);

      this._cPos.set(0, -0.28, 0);
      this._cEuler.set(0, 0, 0);
      this._cQuat.setFromEuler(this._cEuler);
      this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
      this._cFinalMat.multiply(this._cPartMat);
      this.crowdHandLMesh.setMatrixAt(i, this._cFinalMat);

      this._cPos.set(0.20, 0.47, 0.02);
      this._cEuler.set(0.18, 0, liftR);
      this._cQuat.setFromEuler(this._cEuler);
      this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
      this._cFinalMat.multiplyMatrices(this._cBaseMat, this._cPartMat);
      this.crowdArmRMesh.setMatrixAt(i, this._cFinalMat);

      this._cPos.set(0, -0.28, 0);
      this._cEuler.set(0, 0, 0);
      this._cQuat.setFromEuler(this._cEuler);
      this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
      this._cFinalMat.multiply(this._cPartMat);
      this.crowdHandRMesh.setMatrixAt(i, this._cFinalMat);

      if (this.crowdHasStick[i]) {
        this._cPos.set(0, -0.02, 0.04);
        this._cEuler.set(Math.PI * 0.42, 0, 0);
        this._cQuat.setFromEuler(this._cEuler);
        this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
        this._cFinalMat.multiply(this._cPartMat);
        this.crowdStickGripMesh.setMatrixAt(i, this._cFinalMat);

        this._cPos.set(0, 0.25, 0);
        this._cEuler.set(0, 0, 0);
        this._cQuat.setFromEuler(this._cEuler);
        this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
        this._cFinalMat.multiply(this._cPartMat);
        this.crowdStickMesh.setMatrixAt(i, this._cFinalMat);
      } else {
        this._cPos.set(0, -10, 0);
        this._cScale.set(0, 0, 0);
        this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
        this._cFinalMat.multiplyMatrices(this._cBaseMat, this._cPartMat);
        this.crowdStickGripMesh.setMatrixAt(i, this._cFinalMat);
        this.crowdStickMesh.setMatrixAt(i, this._cFinalMat);
      }
    }

    this.crowdLegsMesh.instanceMatrix.needsUpdate = true;
    this.crowdTorsoMesh.instanceMatrix.needsUpdate = true;
    this.crowdCollarMesh.instanceMatrix.needsUpdate = true;
    this.crowdHeadMesh.instanceMatrix.needsUpdate = true;
    this.crowdHairMesh.instanceMatrix.needsUpdate = true;
    this.crowdAccessoryMesh.instanceMatrix.needsUpdate = true;
    this.crowdEyeMesh.instanceMatrix.needsUpdate = true;
    this.crowdCheekMesh.instanceMatrix.needsUpdate = true;
    this.crowdArmLMesh.instanceMatrix.needsUpdate = true;
    this.crowdArmRMesh.instanceMatrix.needsUpdate = true;
    this.crowdHandLMesh.instanceMatrix.needsUpdate = true;
    this.crowdHandRMesh.instanceMatrix.needsUpdate = true;
    this.crowdStickMesh.instanceMatrix.needsUpdate = true;
    this.crowdStickGripMesh.instanceMatrix.needsUpdate = true;
  }

  // 2D 地面落点有效区边界框 + 动态十字投影坐标线（支持对方半场前后左右自由瞄准）
  private createAimZone2D(colorHex: number, oppSign: -1 | 1): AimZone2D {
    const group = new THREE.Group();
    const zoneW = AIM_MAX_X * 2;
    const zoneD = AIM_MAX_Z - AIM_MIN_Z;
    const centerZ = oppSign * ((AIM_MIN_Z + AIM_MAX_Z) * 0.5);

    const frameMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
    });
    const borderT = 0.09;
    // 前后边
    for (const zEdge of [oppSign * AIM_MIN_Z, oppSign * AIM_MAX_Z]) {
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(zoneW + borderT, borderT), frameMat);
      bar.rotation.x = -Math.PI / 2;
      bar.position.set(0, 0.062, zEdge);
      bar.renderOrder = 5;
      group.add(bar);
    }
    // 左右边
    for (const xEdge of [-AIM_MAX_X, AIM_MAX_X]) {
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(borderT, zoneD + borderT), frameMat);
      bar.rotation.x = -Math.PI / 2;
      bar.position.set(xEdge, 0.062, centerZ);
      bar.renderOrder = 5;
      group.add(bar);
    }

    const crossMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const hLine = new THREE.Mesh(new THREE.PlaneGeometry(zoneW, 0.07), crossMat);
    hLine.rotation.x = -Math.PI / 2;
    hLine.position.set(0, 0.066, centerZ);
    hLine.renderOrder = 6;
    group.add(hLine);

    const vLine = new THREE.Mesh(new THREE.PlaneGeometry(0.07, zoneD), crossMat);
    vLine.rotation.x = -Math.PI / 2;
    vLine.position.set(0, 0.066, centerZ);
    vLine.renderOrder = 6;
    group.add(vLine);

    group.visible = false;
    return { group, hLine, vLine, oppSign };
  }

  private createAimBeam(colorHex: number): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(0.22, 1);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.064;
    m.renderOrder = 5;
    m.visible = false;
    return m;
  }

  private createAimMarker(colorHex: number): THREE.Group {
    const g = new THREE.Group();

    // 深色高对比外描边底盘（铺满大冰面也绝不发白）
    const backdrop = new THREE.Mesh(
      new THREE.RingGeometry(0.68, 1.18, 36),
      new THREE.MeshBasicMaterial({
        color: 0x05101f,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      }),
    );
    backdrop.rotation.x = -Math.PI / 2;
    backdrop.position.y = 0.07;
    backdrop.renderOrder = 5;
    g.add(backdrop);

    // 旋转外准星环
    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.76, 0.96, 32),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
      }),
    );
    outerRing.name = 'aim_outer';
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = 0.074;
    outerRing.renderOrder = 7;
    g.add(outerRing);

    // 内柔和落点盘
    const innerGlow = new THREE.Mesh(
      new THREE.CircleGeometry(0.74, 28),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      }),
    );
    innerGlow.rotation.x = -Math.PI / 2;
    innerGlow.position.y = 0.072;
    innerGlow.renderOrder = 6;
    g.add(innerGlow);

    // 亮白精准中心点
    const dot = new THREE.Mesh(
      new THREE.CircleGeometry(0.2, 16),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.98,
        depthWrite: false,
      }),
    );
    dot.rotation.x = -Math.PI / 2;
    dot.position.y = 0.078;
    dot.renderOrder = 8;
    g.add(dot);

    // 四向战术准星刻度（随外框微旋）
    const tickGroup = new THREE.Group();
    tickGroup.name = 'aim_ticks';
    for (const [w, h, ox, oz] of [
      [0.42, 0.09, -1.08, 0],
      [0.42, 0.09, 1.08, 0],
      [0.09, 0.42, 0, -1.08],
      [0.09, 0.42, 0, 1.08],
    ]) {
      const tick = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.94, depthWrite: false }),
      );
      tick.rotation.x = -Math.PI / 2;
      tick.position.set(ox, 0.076, oz);
      tick.renderOrder = 8;
      tickGroup.add(tick);
    }
    g.add(tickGroup);

    g.visible = false;
    return g;
  }

  private buildIndicators(): void {
    this.meteorWarnMesh = new THREE.Mesh(
      new THREE.CircleGeometry(2.1, 32),
      new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.28, side: THREE.DoubleSide }),
    );
    this.meteorWarnMesh.rotation.x = -Math.PI / 2;
    this.meteorWarnMesh.position.y = 0.05;
    this.meteorWarnMesh.visible = false;
    this.scene.add(this.meteorWarnMesh);

    this.meteorWarnRing = new THREE.Mesh(
      new THREE.RingGeometry(1.8, 2.15, 32),
      new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.92, side: THREE.DoubleSide }),
    );
    this.meteorWarnRing.rotation.x = -Math.PI / 2;
    this.meteorWarnRing.position.y = 0.06;
    this.meteorWarnRing.visible = false;
    this.scene.add(this.meteorWarnRing);

    this.goldenSmashMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.35, 32),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.92, side: THREE.DoubleSide }),
    );
    this.goldenSmashMesh.rotation.x = -Math.PI / 2;
    this.goldenSmashMesh.position.y = 0.06;
    this.goldenSmashMesh.visible = false;
    this.scene.add(this.goldenSmashMesh);

    // 极窄窗口精确时机回击反制必杀地面收缩提示环
    this.parryGroup = new THREE.Group();
    this.parrySweetRing = new THREE.Mesh(
      new THREE.RingGeometry(0.96, 1.18, 36),
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.parrySweetRing.rotation.x = -Math.PI / 2;
    this.parrySweetRing.position.y = 0.082;
    this.parrySweetRing.renderOrder = 9;
    this.parryGroup.add(this.parrySweetRing);

    this.parryOuterRing = new THREE.Mesh(
      new THREE.RingGeometry(1.06, 1.24, 36),
      new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.parryOuterRing.rotation.x = -Math.PI / 2;
    this.parryOuterRing.position.y = 0.085;
    this.parryOuterRing.renderOrder = 9;
    this.parryGroup.add(this.parryOuterRing);

    this.parryCoreDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.95, 32),
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.parryCoreDisc.rotation.x = -Math.PI / 2;
    this.parryCoreDisc.position.y = 0.08;
    this.parryCoreDisc.renderOrder = 8;
    this.parryGroup.add(this.parryCoreDisc);

    this.parryGroup.visible = false;
    this.scene.add(this.parryGroup);
  }

  private initParticlePool(count: number): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1 });
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.particlePool.push({
        mesh,
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        gravity: -9.8,
        scale0: 1,
        expand: false,
        baseOpacity: 1,
        active: false,
      });
    }
  }

  private initPostProcessing(): void {
    try {
      const rt = new THREE.WebGLRenderTarget(this.width, this.height, {
        type: THREE.HalfFloatType,
        samples: 0,
      });
      this.composer = new EffectComposer(this.renderer, rt);
      // 半分辨率 Bloom 降采样，双相机分屏仅运行 1 次（高阈值 1.55 / 轻强度 0.18，确保白色角色与球网零泛光刺眼）
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.floor(this.width * 0.5)), Math.max(1, Math.floor(this.height * 0.5))),
        0.18,
        0.22,
        1.55,
      );
      const outputPass = new OutputPass();
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(outputPass);
      this.useComposer = true;
    } catch {
      this.composer = null;
      this.bloomPass = null;
      this.useComposer = false;
    }
  }

  public resize(width: number, height: number): void {
    this.width = Math.max(320, Math.floor(width));
    this.height = Math.max(180, Math.floor(height));
    this.renderer.setSize(this.width, this.height, false);
    if (this.composer && this.bloomPass) {
      this.composer.setSize(this.width, this.height);
      this.bloomPass.resolution.set(
        Math.max(1, Math.floor(this.width * 0.5)),
        Math.max(1, Math.floor(this.height * 0.5)),
      );
    }
  }

  public renderFrame(
    splitScreen: boolean,
    cam1: THREE.PerspectiveCamera,
    cam2: THREE.PerspectiveCamera,
    onBeforeCamera?: (camIndex: 0 | 1) => void,
    onAfterRender?: () => void,
  ): void {
    // 单帧只更新 1 次主光 ShadowMap，双相机共享阴影
    this.renderer.shadowMap.needsUpdate = true;

    const target = this.useComposer && this.composer ? this.composer.readBuffer : null;
    const prevAutoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;

    const rtW = target ? target.width : this.width;
    const rtH = target ? target.height : this.height;

    if (!splitScreen) {
      if (target) {
        target.viewport.set(0, 0, rtW, rtH);
        target.scissor.set(0, 0, rtW, rtH);
        target.scissorTest = false;
      }
      this.renderer.setRenderTarget(target);
      this.renderer.setViewport(0, 0, this.width, this.height);
      this.renderer.setScissor(0, 0, this.width, this.height);
      this.renderer.setScissorTest(false);
      this.renderer.clear(true, true, true);

      cam1.aspect = this.width / this.height;
      cam1.updateProjectionMatrix();
      this.ledGroup.visible = cam1.position.z > -13.0;
      onBeforeCamera?.(0);
      this.renderer.render(this.scene, cam1);
      onAfterRender?.();
      this.ledGroup.visible = true;
    } else {
      const halfW = Math.floor(this.width / 2);
      const rightW = this.width - halfW;
      const rtHalfW = Math.floor(rtW / 2);
      const rtRightW = rtW - rtHalfW;

      if (target) {
        target.viewport.set(0, 0, rtW, rtH);
        target.scissor.set(0, 0, rtW, rtH);
        target.scissorTest = false;
      }
      this.renderer.setRenderTarget(target);
      this.renderer.setScissorTest(false);
      this.renderer.clear(true, true, true);

      // 左半屏 P1
      cam1.aspect = halfW / this.height;
      cam1.updateProjectionMatrix();
      if (target) {
        target.viewport.set(0, 0, rtHalfW, rtH);
        target.scissor.set(0, 0, rtHalfW, rtH);
        target.scissorTest = true;
        this.renderer.setRenderTarget(target);
      } else {
        this.renderer.setViewport(0, 0, halfW, this.height);
        this.renderer.setScissor(0, 0, halfW, this.height);
        this.renderer.setScissorTest(true);
      }
      this.ledGroup.visible = cam1.position.z > -13.0;
      onBeforeCamera?.(0);
      this.renderer.render(this.scene, cam1);

      // 右半屏 P2（复用同帧 ShadowMap）
      this.renderer.shadowMap.needsUpdate = false;
      cam2.aspect = rightW / this.height;
      cam2.updateProjectionMatrix();
      if (target) {
        target.viewport.set(rtHalfW, 0, rtRightW, rtH);
        target.scissor.set(rtHalfW, 0, rtRightW, rtH);
        target.scissorTest = true;
        this.renderer.setRenderTarget(target);
      } else {
        this.renderer.setViewport(halfW, 0, rightW, this.height);
        this.renderer.setScissor(halfW, 0, rightW, this.height);
        this.renderer.setScissorTest(true);
      }
      this.renderer.clear(true, true, true);
      this.ledGroup.visible = false;
      onBeforeCamera?.(1);
      this.renderer.render(this.scene, cam2);
      onAfterRender?.();
      this.ledGroup.visible = true;

      if (target) {
        target.viewport.set(0, 0, rtW, rtH);
        target.scissor.set(0, 0, rtW, rtH);
        target.scissorTest = false;
      }
      this.renderer.setViewport(0, 0, this.width, this.height);
      this.renderer.setScissor(0, 0, this.width, this.height);
      this.renderer.setScissorTest(false);
    }

    this.renderer.autoClear = prevAutoClear;

    if (this.useComposer && this.composer) {
      if (this.bloomPass) {
        const readBuf = this.composer.readBuffer;
        const writeBuf = this.composer.writeBuffer;
        readBuf.viewport.set(0, 0, readBuf.width, readBuf.height);
        readBuf.scissor.set(0, 0, readBuf.width, readBuf.height);
        readBuf.scissorTest = false;
        this.bloomPass.render(this.renderer, writeBuf, readBuf, 0.016, false);
        const lastPass = this.composer.passes[this.composer.passes.length - 1];
        if (lastPass) {
          this.renderer.setRenderTarget(null);
          this.renderer.setViewport(0, 0, this.width, this.height);
          this.renderer.setScissor(0, 0, this.width, this.height);
          this.renderer.setScissorTest(false);
          lastPass.renderToScreen = true;
          lastPass.render(this.renderer, writeBuf, readBuf, 0.016, false);
        }
      }
    }
  }

  public updateScoreboard(p1Score: number, p2Score: number, rally: number, label: string): void {
    const ctx = this.ledCtx;
    const w = this.ledCanvas.width;
    const h = this.ledCanvas.height;
    ctx.fillStyle = '#08111f';
    ctx.fillRect(0, 0, w, h);

    // 顶部细竞技条
    ctx.fillStyle = '#0ea5e9';
    ctx.fillRect(0, 0, w * 0.5, 6);
    ctx.fillStyle = '#f55b00';
    ctx.fillRect(w * 0.5, 0, w * 0.5, 6);

    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 2;
    ctx.strokeRect(4, 10, w - 8, h - 14);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 20px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, w * 0.5, 36);

    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 50);
    ctx.lineTo(w * 0.5, h - 18);
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 72px system-ui, sans-serif';
    ctx.fillText(String(p1Score), w * 0.25, 120);

    ctx.fillStyle = '#f55b00';
    ctx.font = '700 72px system-ui, sans-serif';
    ctx.fillText(String(p2Score), w * 0.75, 120);

    if (rally >= 2) {
      ctx.fillStyle = rally >= 8 ? '#fbbf24' : '#e2e8f0';
      ctx.font = '600 18px system-ui, sans-serif';
      ctx.fillText(`${rally} 连拍`, w * 0.5, 146);
    }
    this.ledTexture.needsUpdate = true;
  }

  public triggerNetRipple(hitX: number): void {
    this.netRippleAmp = 0.28;
    this.netRippleX = hitX;
    this.netRippleTime = 0;
  }

  public triggerCrowdCheer(duration = 1.8): void {
    this.crowdCheerTimer = Math.max(this.crowdCheerTimer, duration);
    this.crowdCheerOriginZ = 0;
  }

  public setBallTrackZ(z: number | null): void {
    this.crowdBallTrackZ = z;
  }

  public setJumbotronVisible(visible: boolean): void {
    this.ledGroup.visible = visible;
  }

  private buildConfetti(): void {
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    this.confettiMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.28, 0.12), mat, this.confettiCount);
    const palette = [0xf55b00, 0x0ea5e9, 0xfacc15, 0x22c55e, 0xf8fafc];
    const col = new THREE.Color();
    for (let i = 0; i < this.confettiCount; i++) {
      this.confettiPos.push(new THREE.Vector3((Math.random() - 0.5) * 14, 7 + Math.random() * 6, (Math.random() - 0.5) * 14));
      this.confettiVel.push(new THREE.Vector3((Math.random() - 0.5) * 1.4, -(1.6 + Math.random() * 1.5), (Math.random() - 0.5) * 1.4));
      this.confettiRot.push(new THREE.Vector3(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28));
      col.setHex(palette[i % palette.length]);
      this.confettiMesh.setColorAt(i, col);
    }
    if (this.confettiMesh.instanceColor) this.confettiMesh.instanceColor.needsUpdate = true;
    this.confettiMesh.visible = false;
    this.scene.add(this.confettiMesh);
  }

  public triggerConfetti(duration = 5.5, centerX = 0, centerZ = 0): void {
    this.confettiTimer = Math.max(this.confettiTimer, duration);
    for (let i = 0; i < this.confettiCount; i++) {
      this.confettiPos[i].set(
        centerX + (Math.random() - 0.5) * 8.5,
        1.2 + Math.random() * 4.8,
        centerZ + (Math.random() - 0.5) * 6.5,
      );
    }
    this.confettiMesh.visible = true;
  }

  public clearConfetti(): void {
    this.confettiTimer = 0;
    this.confettiMesh.visible = false;
  }

  public setCourtTheme(theme: CourtThemeId): void {
    if (this.courtTheme === theme && this.courtTextures[theme]) return;
    this.courtTheme = theme;
    if (!this.courtTextures[theme]) {
      this.courtTextures[theme] = this.createCourtTexture(theme);
    }
    if (!this.skyTextures[theme]) {
      this.skyTextures[theme] = this.createSkyTexture(theme);
    }
    this.floorMat.map = this.courtTextures[theme]!;
    this.floorMat.needsUpdate = true;
    this.skyMat.map = this.skyTextures[theme]!;
    this.skyMat.needsUpdate = true;

    this.themePropGroups.neon.visible = theme === 'neon';
    this.themePropGroups.ice.visible = theme === 'ice';
    this.themePropGroups.volcano.visible = theme === 'volcano';

    const cfg =
      theme === 'ice'
        ? {
            bg: 0x061526,
            outer: 0x071728,
            wall: 0x15324e,
            hemiSky: 0xd9f0ff,
            hemiGnd: 0x0c4a6e,
            key: 0xeaf6ff,
            rimL: 0x67e8f9,
            rimR: 0x38bdf8,
            neon: [0x67e8f9, 0x38bdf8] as [number, number],
            sticks: [0x7dd3fc, 0xe0f2fe] as [number, number],
            mote: 0xe0f2fe,
          }
        : theme === 'volcano'
          ? {
              bg: 0x16090b,
              outer: 0x14080a,
              wall: 0x381918,
              hemiSky: 0xffe4cc,
              hemiGnd: 0x450a0a,
              key: 0xffeedc,
              rimL: 0xf97316,
              rimR: 0xef4444,
              neon: [0xf97316, 0xfbbf24] as [number, number],
              sticks: [0xfb923c, 0xfde047] as [number, number],
              mote: 0xfb923c,
            }
          : {
              bg: 0x0b1526,
              outer: 0x0b1526,
              wall: 0x16263d,
              hemiSky: 0xcbe0fa,
              hemiGnd: 0x0b1220,
              key: 0xfff5eb,
              rimL: 0x38bdf8,
              rimR: 0xfb923c,
              neon: [0x0ea5e9, 0xf55b00] as [number, number],
              sticks: [0x38bdf8, 0xf97316] as [number, number],
              mote: 0x93c5fd,
            };

    this.scene.background = new THREE.Color(cfg.bg);
    this.scene.fog = new THREE.FogExp2(cfg.bg, 0.0072);
    this.outerFloorMat.color.setHex(cfg.outer);
    this.wallMat.color.setHex(cfg.wall);
    this.hemiLight.color.setHex(cfg.hemiSky);
    this.hemiLight.groundColor.setHex(cfg.hemiGnd);
    this.keyLight.color.setHex(cfg.key);
    this.rimLightL.color.setHex(cfg.rimL);
    this.rimLightR.color.setHex(cfg.rimR);
    this.neonBaseColors = cfg.neon;
    (this.ambientMotes.material as THREE.MeshBasicMaterial).color.setHex(cfg.mote);
    for (let i = 0; i < this.coneMats.length; i++) {
      this.coneMats[i].color.setHex(i < 2 ? cfg.neon[0] : cfg.neon[1]);
    }

    const col = new THREE.Color();
    for (let i = 0; i < this.crowdCount; i++) {
      const bp = this.crowdBasePos[i];
      col.setHex(cfg.sticks[bp.x < 0 ? 0 : 1]);
      this.crowdStickMesh.setColorAt(i, col);
    }
    if (this.crowdStickMesh.instanceColor) {
      this.crowdStickMesh.instanceColor.needsUpdate = true;
    }
  }

  public setFeverLevel(level: 0 | 1 | 2): void {
    this.feverLevel = level;
  }

  public setCourtEventVisual(ev: CourtEventType, windDir: -1 | 0 | 1 = 0): void {
    this.activeEvent = ev;
    this.activeWindDir = windDir;
  }

  public setAimMarker(idx: 0 | 1, visible: boolean, x = 0, z = 0, _playerX?: number, _playerZ?: number): void {
    const m = this.aimMarkers[idx];
    const zone = this.aimZones[idx];
    const beam = this.aimBeams[idx];
    // 极简高显眼地面光标：隐藏轨道框与脚下长连线，仅保留对方半场深底高对比 2D 靶标
    zone.group.visible = false;
    beam.visible = false;
    m.visible = visible;
    if (visible) {
      m.position.set(x, 0, z);
      const pulse = 1 + Math.sin(this.elapsed * 7.5) * 0.08;
      m.scale.set(pulse, 1, pulse);
      const ticks = m.getObjectByName('aim_ticks');
      if (ticks) {
        ticks.rotation.y = this.elapsed * 1.1;
      }
      const outer = m.getObjectByName('aim_outer');
      if (outer) {
        outer.rotation.z = -this.elapsed * 0.9;
      }
    }
  }

  public setMeteorWarning(visible: boolean, x = 0, z = 0, progress = 0): void {
    this.meteorWarnMesh.visible = visible;
    this.meteorWarnRing.visible = visible;
    if (visible) {
      this.meteorWarnMesh.position.set(x, 0.05, z);
      this.meteorWarnRing.position.set(x, 0.06, z);
      const shrink = Math.max(0.28, 1.15 - progress * 0.85);
      this.meteorWarnRing.scale.set(shrink, 1, shrink);
    }
  }

  private createWhalePredictRing(): THREE.Group {
    const g = new THREE.Group();
    const outer = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.18, 36),
      new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
    );
    outer.rotation.x = -Math.PI / 2;
    g.add(outer);
    const fill = new THREE.Mesh(
      new THREE.CircleGeometry(0.95, 32),
      new THREE.MeshBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.24, side: THREE.DoubleSide, depthWrite: false }),
    );
    fill.rotation.x = -Math.PI / 2;
    g.add(fill);
    const cross = new THREE.Mesh(
      new THREE.RingGeometry(0.22, 0.34, 24),
      new THREE.MeshBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
    );
    cross.rotation.x = -Math.PI / 2;
    cross.position.y = 0.01;
    g.add(cross);
    g.position.y = 0.055;
    g.visible = false;
    return g;
  }

  public setWhalePredictRing(idx: 0 | 1, visible: boolean, x = 0, z = 0): void {
    const g = this.whalePredictRings[idx];
    g.visible = visible;
    if (visible) {
      g.position.set(x, 0.055, z);
      const s = 0.94 + Math.sin(this.elapsed * 10) * 0.07;
      g.scale.set(s, 1, s);
    }
  }

  public setGoldenSmashZone(visible: boolean, x = 0, z = 0): void {
    this.goldenSmashMesh.visible = visible;
    if (visible) {
      this.goldenSmashMesh.position.set(x, 0.06, z);
      const pulse = 1 + Math.sin(this.elapsed * 12) * 0.14;
      this.goldenSmashMesh.scale.set(pulse, 1, pulse);
    }
  }

  // 必杀技极窄窗口精确时机回击地面收缩环（外圈收缩贴合内环瞬间亮金白提示出拍）
  public setParryWindowIndicator(
    visible: boolean,
    x = 0,
    z = 0,
    progress = 0,
    inPerfectWindow = false,
  ): void {
    this.parryGroup.visible = visible;
    if (!visible) return;
    this.parryGroup.position.set(x, 0, z);
    const clamped = Math.max(0, Math.min(1, progress));
    const outerScale = Math.max(0.95, 2.55 - clamped * 1.6);
    this.parryOuterRing.scale.set(outerScale, 1, outerScale);

    const outerMat = this.parryOuterRing.material as THREE.MeshBasicMaterial;
    const sweetMat = this.parrySweetRing.material as THREE.MeshBasicMaterial;
    const coreMat = this.parryCoreDisc.material as THREE.MeshBasicMaterial;

    if (inPerfectWindow) {
      const flash = 1.06 + Math.sin(this.elapsed * 42) * 0.08;
      this.parrySweetRing.scale.set(flash, 1, flash);
      outerMat.color.setHex(0xffffff);
      outerMat.opacity = 1.0;
      sweetMat.color.setHex(0xfef08a);
      sweetMat.opacity = 1.0;
      coreMat.color.setHex(0xffffff);
      coreMat.opacity = 0.42;
    } else {
      this.parrySweetRing.scale.set(1, 1, 1);
      outerMat.color.setHex(clamped > 0.72 ? 0xf59e0b : 0xef4444);
      outerMat.opacity = 0.85;
      sweetMat.color.setHex(0xfacc15);
      sweetMat.opacity = 0.75;
      coreMat.color.setHex(0xef4444);
      coreMat.opacity = 0.14;
    }
  }

  public spawnBurst(
    pos: THREE.Vector3,
    colorHex: number,
    count: number,
    speed = 5,
    scale = 1,
    gravity = -11,
  ): void {
    let spawned = 0;
    for (const p of this.particlePool) {
      if (p.active) continue;
      p.active = true;
      p.life = 0;
      p.maxLife = 0.25 + Math.random() * 0.45;
      p.gravity = gravity;
      p.scale0 = scale * (0.7 + Math.random() * 0.7);
      p.expand = false;
      p.baseOpacity = 1;
      p.mesh.position.copy(pos);
      const angle = Math.random() * Math.PI * 2;
      const elev = Math.random() * 0.9;
      const spd = speed * (0.45 + Math.random() * 0.8);
      p.vel.set(Math.cos(angle) * spd, (0.35 + elev) * spd, Math.sin(angle) * spd);
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.color.setHex(colorHex);
      mat.opacity = 1;
      p.mesh.scale.setScalar(p.scale0);
      p.mesh.visible = true;
      spawned++;
      if (spawned >= count) break;
    }
  }

  // 上升膨胀烟雾/寒雾/余烬粒子
  public spawnSmoke(pos: THREE.Vector3, count = 2, colorHex = 0x18181b, scale = 1.45): void {
    let spawned = 0;
    for (const p of this.particlePool) {
      if (p.active) continue;
      p.active = true;
      p.life = 0;
      p.maxLife = 0.45 + Math.random() * 0.35;
      p.gravity = 1.4;
      p.scale0 = scale * (0.8 + Math.random() * 0.45);
      p.expand = true;
      p.baseOpacity = 0.78;
      p.mesh.position.set(
        pos.x + (Math.random() - 0.5) * 0.24,
        pos.y + (Math.random() - 0.5) * 0.14,
        pos.z + (Math.random() - 0.5) * 0.24,
      );
      p.vel.set((Math.random() - 0.5) * 0.9, 1.3 + Math.random() * 1.1, (Math.random() - 0.5) * 0.9);
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.color.setHex(colorHex);
      mat.opacity = p.baseOpacity;
      p.mesh.scale.setScalar(p.scale0);
      p.mesh.visible = true;
      spawned++;
      if (spawned >= count) break;
    }
  }

  // 精确时机反制必杀成功时的金白爆闪冲击波与星火
  public spawnParryFlash(pos: THREE.Vector3, accentHex = 0xfacc15): void {
    this.spawnShockwave(pos, 0xffffff, 3.8, false);
    this.spawnShockwave(pos, accentHex, 4.4, true);
    this.spawnBurst(pos, 0xffffff, 18, 8.5, 1.15, -4);
    this.spawnBurst(pos, accentHex, 22, 9.5, 1.25, -6);
  }

  // 挥拍瞬间拍面轨迹半透明弧光斩痕
  public spawnSwingSlash(
    pos: THREE.Vector3,
    facingSign: 1 | -1,
    side: 'left' | 'right' | 'dual',
    colorHex: number,
    scale = 1.0,
  ): void {
    const arcLen = side === 'dual' ? Math.PI * 1.1 : Math.PI * 0.88;
    const geo = new THREE.RingGeometry(0.62 * scale, 1.42 * scale, 22, 1, -arcLen * 0.5, arcLen);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos.x, Math.max(0.85, pos.y), pos.z + (facingSign === 1 ? -0.35 : 0.35));
    mesh.rotation.x = -Math.PI * 0.5 + (side === 'dual' ? 0.45 : side === 'left' ? -0.28 : 0.28);
    mesh.rotation.z = (facingSign === 1 ? Math.PI * 0.5 : -Math.PI * 0.5) + (side === 'left' ? 0.55 : -0.55);
    this.scene.add(mesh);

    this.slashEffects.push({
      mesh,
      life: 0,
      maxLife: 0.18,
      spinDir: side === 'left' ? -1 : 1,
      baseOpacity: 0.82,
    });
  }

  // 双层扩散冲击波环（重扣 / 精确反制 / 砸中本体 / 陨石落地）
  public spawnShockwave(
    pos: THREE.Vector3,
    colorHex: number,
    maxScale = 2.6,
    horizontal = false,
  ): void {
    const outerGeo = new THREE.RingGeometry(0.42, 0.62, 32);
    const outerMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const outer = new THREE.Mesh(outerGeo, outerMat);
    outer.position.copy(pos);
    if (horizontal) {
      outer.rotation.x = -Math.PI / 2;
      outer.position.y = Math.max(0.08, pos.y);
    }

    const innerGeo = new THREE.RingGeometry(0.18, 0.34, 28);
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const inner = new THREE.Mesh(innerGeo, innerMat);
    inner.position.copy(outer.position);
    if (horizontal) {
      inner.rotation.x = -Math.PI / 2;
      inner.position.y += 0.01;
    }

    this.scene.add(outer, inner);
    this.shockwaves.push({
      outer,
      inner,
      life: 0,
      maxLife: 0.28,
      maxScale,
    });
  }

  public addIceZone(x: number, z: number, radius: number, ownerIndex: 0 | 1, ttl: number, isGiant: boolean): void {
    if (!isGiant) {
      const normals = this.iceZones.filter((iz) => !iz.isGiant);
      if (normals.length >= 2) {
        const oldest = normals[0];
        this.scene.remove(oldest.mesh);
        oldest.mesh.geometry.dispose();
        (oldest.mesh.material as THREE.Material).dispose();
        this.iceZones = this.iceZones.filter((iz) => iz.id !== oldest.id);
      }
    }
    const geo = new THREE.PlaneGeometry(radius * 2.15, radius * 2.15);
    const mat = new THREE.MeshStandardMaterial({
      map: this.iceDecalTex,
      color: 0xe0f2fe,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.36,
      roughness: 0.08,
      metalness: 0.28,
      transparent: true,
      opacity: isGiant ? 0.88 : 0.82,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.random() * Math.PI * 2;
    mesh.position.set(x, 0.036, z);
    this.scene.add(mesh);

    this.iceZones.push({
      id: this.iceIdSeq++,
      x,
      z,
      radius,
      ownerIndex,
      ttl,
      maxTtl: ttl,
      isGiant,
      mesh,
    });
  }

  public addCrater(x: number, z: number, ttl = 5.0): void {
    const geo = new THREE.PlaneGeometry(4.2, 4.2);
    const mat = new THREE.MeshStandardMaterial({
      map: this.craterDecalTex,
      emissive: 0x9a3412,
      emissiveIntensity: 0.55,
      roughness: 0.92,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.random() * Math.PI * 2;
    mesh.position.set(x, 0.039, z);
    this.scene.add(mesh);
    this.craters.push({ mesh, x, z, ttl, maxTtl: ttl, emberAccum: 0 });
  }

  public addSkidMarks(x: number, zStart: number, zEnd: number): void {
    const len = Math.max(0.6, Math.abs(zEnd - zStart));
    const midZ = (zStart + zEnd) * 0.5;
    for (const offset of [-0.26, 0.26]) {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(0.16, len),
        new THREE.MeshBasicMaterial({ color: 0x111827, transparent: true, opacity: 0.72 }),
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x + offset, 0.032, midZ);
      this.scene.add(mesh);
      this.skids.push({ mesh, ttl: 4.0 });
    }
  }

  public addLaserTrail(start: THREE.Vector3, end: THREE.Vector3, ttl = 1.0): void {
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = dir.length();
    if (len < 0.05) return;
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.22, len, 10, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x00d4ff,
        transparent: true,
        opacity: 0.7,
        side: THREE.DoubleSide,
      }),
    );
    mesh.position.copy(start).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    this.scene.add(mesh);
    this.laserTrails.push({ mesh, ttl, maxTtl: ttl });
  }

  public clearRoundDecals(): void {
    for (const iz of this.iceZones) {
      this.scene.remove(iz.mesh);
      iz.mesh.geometry.dispose();
      (iz.mesh.material as THREE.Material).dispose();
    }
    this.iceZones = [];
    for (const c of this.craters) {
      this.scene.remove(c.mesh);
      c.mesh.geometry.dispose();
      (c.mesh.material as THREE.Material).dispose();
    }
    this.craters = [];
    for (const s of this.skids) {
      this.scene.remove(s.mesh);
      s.mesh.geometry.dispose();
      (s.mesh.material as THREE.Material).dispose();
    }
    this.skids = [];
    for (const l of this.laserTrails) {
      this.scene.remove(l.mesh);
      l.mesh.geometry.dispose();
      (l.mesh.material as THREE.Material).dispose();
    }
    this.laserTrails = [];
    for (const m of this.mines) {
      this.removeMineObject(m);
    }
    this.mines = [];
    for (const sz of this.slowZones) {
      this.scene.remove(sz.group);
      sz.group.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry.dispose();
          (mesh.material as THREE.Material).dispose();
        }
      });
    }
    this.slowZones = [];
    for (const sl of this.slashEffects) {
      this.scene.remove(sl.mesh);
      sl.mesh.geometry.dispose();
      (sl.mesh.material as THREE.Material).dispose();
    }
    this.slashEffects = [];
    for (const sw of this.shockwaves) {
      this.scene.remove(sw.outer, sw.inner);
      sw.outer.geometry.dispose();
      (sw.outer.material as THREE.Material).dispose();
      sw.inner.geometry.dispose();
      (sw.inner.material as THREE.Material).dispose();
    }
    this.shockwaves = [];
    this.meteorWarnMesh.visible = false;
    this.meteorWarnRing.visible = false;
    this.goldenSmashMesh.visible = false;
    this.parryGroup.visible = false;
  }

  public addMagmaMine(x: number, z: number, ownerIndex: 0 | 1, ttl = 7.0): void {
    const owned = this.mines.filter((m) => m.ownerIndex === ownerIndex);
    if (owned.length >= 3) {
      const oldest = owned[0];
      this.removeMineObject(oldest);
      this.mines = this.mines.filter((m) => m !== oldest);
    }
    const group = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.CircleGeometry(0.68, 20),
      new THREE.MeshBasicMaterial({ color: 0x9a3412, transparent: true, opacity: 0.78, depthWrite: false }),
    );
    core.rotation.x = -Math.PI / 2;
    const outerMat = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.64, 0.86, 24), outerMat);
    ring.rotation.x = -Math.PI / 2;
    group.add(core, ring);
    group.position.set(x, 0.042, z);
    this.scene.add(group);
    this.mines.push({ group, outerMat, x, z, ownerIndex, ttl, phase: Math.random() * Math.PI * 2 });
  }

  private removeMineObject(m: MagmaMine): void {
    this.scene.remove(m.group);
    m.group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
    });
  }

  public checkTriggerMagmaMine(x: number, z: number, victimIdx: 0 | 1): { x: number; z: number } | null {
    for (let i = 0; i < this.mines.length; i++) {
      const m = this.mines[i];
      if (m.ownerIndex !== victimIdx && Math.hypot(x - m.x, z - m.z) <= 1.2) {
        this.removeMineObject(m);
        this.mines.splice(i, 1);
        return { x: m.x, z: m.z };
      }
    }
    return null;
  }

  public addSlowZone(x: number, z: number, ownerIndex: 0 | 1, ttl = 5.5): void {
    for (let i = this.slowZones.length - 1; i >= 0; i--) {
      if (this.slowZones[i].ownerIndex === ownerIndex) {
        const old = this.slowZones[i];
        this.scene.remove(old.group);
        old.group.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.geometry.dispose();
            (mesh.material as THREE.Material).dispose();
          }
        });
        this.slowZones.splice(i, 1);
      }
    }
    const radius = 2.2;
    const group = new THREE.Group();
    const discMat = new THREE.MeshBasicMaterial({
      color: 0x6b21a8,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(radius, 32), discMat);
    disc.rotation.x = -Math.PI / 2;
    const inner = new THREE.Mesh(
      new THREE.RingGeometry(radius * 0.56, radius * 0.68, 6),
      new THREE.MeshBasicMaterial({
        color: 0xc084fc,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    inner.rotation.x = -Math.PI / 2;
    inner.position.y = 0.004;
    group.add(disc, inner);
    group.position.set(x, 0.038, z);
    this.scene.add(group);
    this.slowZones.push({ group, inner, discMat, x, z, radius, ownerIndex, ttl });
  }

  public isPointInSlowZone(x: number, z: number, victimIdx: 0 | 1): boolean {
    for (const sz of this.slowZones) {
      if (sz.ownerIndex !== victimIdx && Math.hypot(x - sz.x, z - sz.z) <= sz.radius) {
        return true;
      }
    }
    return false;
  }

  public isPointOnIce(x: number, z: number): boolean {
    for (const iz of this.iceZones) {
      if (Math.hypot(x - iz.x, z - iz.z) <= iz.radius) {
        return true;
      }
    }
    return false;
  }

  public update(dt: number): void {
    this.elapsed += dt;

    const pulseFreq = this.feverLevel >= 2 ? 12.0 : this.feverLevel === 1 ? 7.5 : 2.8;
    const pulseAmp = this.feverLevel >= 2 ? 0.9 : this.feverLevel === 1 ? 0.65 : 0.35;
    const glow = (this.feverLevel > 0 ? 1.85 : 1.45) + Math.sin(this.elapsed * pulseFreq) * pulseAmp;
    for (let i = 0; i < this.neonStrips.length; i++) {
      const mat = this.neonStrips[i];
      const baseHex =
        this.activeEvent === 'double_point'
          ? 0xfacc15
          : this.activeEvent === 'low_gravity'
            ? 0xc084fc
            : this.neonBaseColors[i % 2];
      mat.emissive.setHex(baseHex);
      mat.color.setHex(baseHex);
      mat.emissiveIntensity = glow;
    }

    if (this.activeEvent === 'crosswind' && this.activeWindDir !== 0) {
      this.windParticleAccum += dt;
      if (this.windParticleAccum >= 0.085) {
        this.windParticleAccum = 0;
        const p = this.particlePool.find((it) => !it.active);
        if (p) {
          p.active = true;
          p.life = 0;
          p.maxLife = 0.72;
          p.gravity = 0;
          p.expand = false;
          p.scale0 = 0.85;
          p.baseOpacity = 0.68;
          p.mesh.visible = true;
          p.mesh.position.set(
            -this.activeWindDir * 7.5,
            0.7 + Math.random() * 2.8,
            (Math.random() - 0.5) * 14,
          );
          p.vel.set(this.activeWindDir * 15, (Math.random() - 0.5) * 0.6, 0);
          (p.mesh.material as THREE.MeshBasicMaterial).color.setHex(0xbae6fd);
          (p.mesh.material as THREE.MeshBasicMaterial).opacity = p.baseOpacity;
        }
      }
    }

    if (this.netRippleAmp > 0.005) {
      this.netRippleTime += dt;
      this.netRippleAmp *= Math.max(0, 1 - dt * 4.5);
      const pos = this.netMesh.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const bx = this.netBasePositions[i * 3];
        const by = this.netBasePositions[i * 3 + 1];
        const dist = Math.abs(bx - this.netRippleX);
        const wave = Math.sin(this.netRippleTime * 28 - dist * 1.4) * this.netRippleAmp * Math.exp(-dist * 0.25);
        pos.setZ(i, wave * (0.4 + (by + NET_H * 0.5) / NET_H));
      }
      pos.needsUpdate = true;
    }

    this.updateCrowdPose(dt);

    // 驱动轻量主题环境微粒（雪落 / 火山余烬上浮 / 霓虹浮尘）
    if (this.ambientMotes) {
      const dirY = this.courtTheme === 'ice' ? -1.0 : this.courtTheme === 'volcano' ? 1.0 : 0.25;
      for (let i = 0; i < this.ambientMoteCount; i++) {
        const mp = this.ambientMotePos[i];
        const mv = this.ambientMoteVel[i];
        mp.x += mv.x * dt;
        mp.y += mv.y * dirY * dt;
        mp.z += mv.z * dt;
        if (mp.y < 0.2) mp.y = 11.5;
        if (mp.y > 12.2) mp.y = 0.4;
        if (mp.x < -17) mp.x = 17;
        if (mp.x > 17) mp.x = -17;
        if (mp.z < -17) mp.z = 17;
        if (mp.z > 17) mp.z = -17;
        this._cPos.copy(mp);
        this._cEuler.set(this.elapsed + i, this.elapsed * 0.7, 0);
        this._cQuat.setFromEuler(this._cEuler);
        const ms = 0.7 + ((i * 13) % 8) * 0.08;
        this._cScale.set(ms, ms, ms);
        this._cFinalMat.compose(this._cPos, this._cQuat, this._cScale);
        this.ambientMotes.setMatrixAt(i, this._cFinalMat);
      }
      this.ambientMotes.instanceMatrix.needsUpdate = true;
    }

    if (this.confettiTimer > 0 && this.confettiMesh.visible) {
      this.confettiTimer = Math.max(0, this.confettiTimer - dt);
      for (let i = 0; i < this.confettiCount; i++) {
        const cp = this.confettiPos[i];
        const cv = this.confettiVel[i];
        const cr = this.confettiRot[i];
        cp.x += (cv.x + Math.sin(this.elapsed * 3.2 + i) * 0.65) * dt;
        cp.y += cv.y * dt;
        cp.z += (cv.z + Math.cos(this.elapsed * 2.7 + i) * 0.55) * dt;
        if (cp.y < 0.08 && this.confettiTimer > 0.6) {
          cp.y = 7.5 + Math.random() * 4.5;
          cp.x = (Math.random() - 0.5) * 12;
          cp.z = (Math.random() - 0.5) * 12;
        }
        cr.x += dt * (2.6 + (i % 5) * 0.45);
        cr.y += dt * (3.1 + (i % 4) * 0.5);
        cr.z += dt * (1.8 + (i % 3) * 0.6);
        this._cPos.copy(cp);
        this._cEuler.set(cr.x, cr.y, cr.z);
        this._cQuat.setFromEuler(this._cEuler);
        this._cScale.set(1, 1, 1);
        this._cFinalMat.compose(this._cPos, this._cQuat, this._cScale);
        this.confettiMesh.setMatrixAt(i, this._cFinalMat);
      }
      this.confettiMesh.instanceMatrix.needsUpdate = true;
      if (this.confettiTimer <= 0) {
        this.confettiMesh.visible = false;
      }
    }

    for (const p of this.particlePool) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.vel.y += p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      const progress = p.life / p.maxLife;
      const t = 1 - progress;
      const scale = p.expand ? p.scale0 * (0.8 + progress * 1.35) : Math.max(0.05, p.scale0 * t);
      p.mesh.scale.setScalar(scale);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = t * p.baseOpacity;
    }

    for (let i = this.slashEffects.length - 1; i >= 0; i--) {
      const sl = this.slashEffects[i];
      sl.life += dt;
      if (sl.life >= sl.maxLife) {
        this.scene.remove(sl.mesh);
        sl.mesh.geometry.dispose();
        (sl.mesh.material as THREE.Material).dispose();
        this.slashEffects.splice(i, 1);
      } else {
        const prog = sl.life / sl.maxLife;
        sl.mesh.rotation.z += sl.spinDir * dt * 11.5;
        sl.mesh.scale.setScalar(0.88 + prog * 0.42);
        (sl.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - prog) * sl.baseOpacity;
      }
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life += dt;
      if (sw.life >= sw.maxLife) {
        this.scene.remove(sw.outer, sw.inner);
        sw.outer.geometry.dispose();
        (sw.outer.material as THREE.Material).dispose();
        sw.inner.geometry.dispose();
        (sw.inner.material as THREE.Material).dispose();
        this.shockwaves.splice(i, 1);
      } else {
        const prog = sw.life / sw.maxLife;
        const ease = 1 - Math.pow(1 - prog, 3);
        const sOuter = 0.5 + ease * sw.maxScale;
        const sInner = 0.45 + ease * sw.maxScale * 0.72;
        sw.outer.scale.setScalar(sOuter);
        sw.inner.scale.setScalar(sInner);
        (sw.outer.material as THREE.MeshBasicMaterial).opacity = (1 - prog) * 0.9;
        (sw.inner.material as THREE.MeshBasicMaterial).opacity = (1 - prog) * 0.95;
      }
    }

    for (let i = this.iceZones.length - 1; i >= 0; i--) {
      const iz = this.iceZones[i];
      iz.ttl -= dt;
      if (iz.ttl <= 0) {
        this.scene.remove(iz.mesh);
        iz.mesh.geometry.dispose();
        (iz.mesh.material as THREE.Material).dispose();
        this.iceZones.splice(i, 1);
      } else if (iz.ttl < 0.8) {
        (iz.mesh.material as THREE.MeshStandardMaterial).opacity = (iz.ttl / 0.8) * (iz.isGiant ? 0.88 : 0.82);
      }
    }
    for (let i = this.craters.length - 1; i >= 0; i--) {
      const c = this.craters[i];
      c.ttl -= dt;
      c.emberAccum += dt;
      if (c.emberAccum >= 0.16 && c.ttl > 0.6) {
        c.emberAccum = 0;
        const ang = Math.random() * Math.PI * 2;
        const dist = Math.random() * 1.45;
        this.spawnBurst(
          new THREE.Vector3(c.x + Math.cos(ang) * dist, 0.08, c.z + Math.sin(ang) * dist),
          Math.random() > 0.45 ? 0xf55b00 : 0xfacc15,
          1,
          1.4,
          0.65,
          2.2,
        );
      }
      if (c.ttl <= 0) {
        this.scene.remove(c.mesh);
        c.mesh.geometry.dispose();
        (c.mesh.material as THREE.Material).dispose();
        this.craters.splice(i, 1);
      } else if (c.ttl < 1.0) {
        (c.mesh.material as THREE.MeshStandardMaterial).opacity = (c.ttl / 1.0) * 0.95;
      }
    }
    for (let i = this.skids.length - 1; i >= 0; i--) {
      const s = this.skids[i];
      s.ttl -= dt;
      if (s.ttl <= 0) {
        this.scene.remove(s.mesh);
        s.mesh.geometry.dispose();
        (s.mesh.material as THREE.Material).dispose();
        this.skids.splice(i, 1);
      } else if (s.ttl < 1.0) {
        (s.mesh.material as THREE.MeshBasicMaterial).opacity = (s.ttl / 1.0) * 0.7;
      }
    }
    for (let i = this.laserTrails.length - 1; i >= 0; i--) {
      const l = this.laserTrails[i];
      l.ttl -= dt;
      if (l.ttl <= 0) {
        this.scene.remove(l.mesh);
        l.mesh.geometry.dispose();
        (l.mesh.material as THREE.Material).dispose();
        this.laserTrails.splice(i, 1);
      } else {
        const ratio = l.ttl / l.maxTtl;
        (l.mesh.material as THREE.MeshBasicMaterial).opacity = ratio * 0.75;
        l.mesh.scale.set(ratio, 1, ratio);
      }
    }
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      m.ttl -= dt;
      m.phase += dt * 7.5;
      const pulse = 0.92 + Math.sin(m.phase) * 0.14;
      m.group.scale.set(pulse, 1, pulse);
      m.outerMat.opacity = (m.ttl < 1.0 ? m.ttl : 1.0) * (0.72 + Math.sin(m.phase) * 0.22);
      if (m.ttl <= 0) {
        this.removeMineObject(m);
        this.mines.splice(i, 1);
      }
    }
    for (let i = this.slowZones.length - 1; i >= 0; i--) {
      const sz = this.slowZones[i];
      sz.ttl -= dt;
      sz.inner.rotation.z += dt * 0.85;
      sz.discMat.opacity = (sz.ttl < 1.0 ? sz.ttl : 1.0) * 0.42;
      if (sz.ttl <= 0) {
        this.scene.remove(sz.group);
        sz.group.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.geometry.dispose();
            (mesh.material as THREE.Material).dispose();
          }
        });
        this.slowZones.splice(i, 1);
      }
    }
  }
}
