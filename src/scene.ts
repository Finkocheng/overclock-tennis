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
  private floorMat!: THREE.MeshStandardMaterial;
  private outerFloorMat!: THREE.MeshStandardMaterial;
  private wallMat!: THREE.MeshStandardMaterial;
  private hemiLight!: THREE.HemisphereLight;
  private keyLight!: THREE.DirectionalLight;
  private rimLightL!: THREE.DirectionalLight;
  private rimLightR!: THREE.DirectionalLight;
  private feverLevel: 0 | 1 | 2 = 0;
  private activeEvent: CourtEventType = 'none';
  private activeWindDir: -1 | 0 | 1 = 0;
  private windParticleAccum = 0;

  private crowdTorsoMesh!: THREE.InstancedMesh;
  private crowdHeadMesh!: THREE.InstancedMesh;
  private crowdHairMesh!: THREE.InstancedMesh;
  private crowdVisorMesh!: THREE.InstancedMesh;
  private crowdEyeMesh!: THREE.InstancedMesh;
  private crowdArmLMesh!: THREE.InstancedMesh;
  private crowdArmRMesh!: THREE.InstancedMesh;
  private crowdStickMesh!: THREE.InstancedMesh;
  private crowdCount = 96;
  private crowdBasePos: THREE.Vector3[] = [];
  private crowdPhases: number[] = [];
  private crowdScales: number[] = [];
  private crowdHasCap: boolean[] = [];
  private crowdHasStick: boolean[] = [];
  private crowdCheerTimer = 0;
  private _cBaseMat = new THREE.Matrix4();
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
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false; // 单帧仅更新 1 次，双相机共享阴影

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x132238);
    this.scene.fog = new THREE.FogExp2(0x132238, 0.011);

    // 明亮潮玩 PBR 环境光（RoomEnvironment IBL）
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.iceDecalTex = this.createIceDecalTexture();
    this.craterDecalTex = this.createCraterDecalTexture();

    this.setupLights();
    this.buildArena();
    this.buildCrowd();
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
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.58);
    this.hemiLight = hemi;
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.48);
    keyLight.position.set(11, 22, 14);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 55;
    keyLight.shadow.camera.left = -16;
    keyLight.shadow.camera.right = 16;
    keyLight.shadow.camera.top = 18;
    keyLight.shadow.camera.bottom = -18;
    keyLight.shadow.bias = -0.0005;
    this.keyLight = keyLight;
    this.scene.add(keyLight);

    const rimCyan = new THREE.DirectionalLight(0x38bdf8, 0.55);
    rimCyan.position.set(-14, 10, -14);
    this.rimLightL = rimCyan;
    this.scene.add(rimCyan);

    const rimOrange = new THREE.DirectionalLight(0xfb923c, 0.45);
    rimOrange.position.set(14, 9, -12);
    this.rimLightR = rimOrange;
    this.scene.add(rimOrange);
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
        ? { outer: '#0a2a43', c0: '#165e8c', c1: '#38bdf8', border: 'rgba(103,232,249,0.85)', line: '#f0f9ff', mid: 'rgba(224,242,254,0.12)' }
        : theme === 'volcano'
          ? { outer: '#1f1014', c0: '#451a1a', c1: '#7c2d12', border: 'rgba(251,146,60,0.85)', line: '#fef3c7', mid: 'rgba(254,215,170,0.08)' }
          : { outer: '#0f3f5c', c0: '#1d6fa5', c1: '#2584c4', border: 'rgba(245,91,0,0.65)', line: '#f8fafc', mid: 'rgba(255,255,255,0.05)' };

    const cw = 1024;
    const ch = 1536;
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = palette.outer;
    ctx.fillRect(0, 0, cw, ch);

    ctx.fillStyle = 'rgba(255,255,255,0.028)';
    for (let i = 0; i < 6500; i++) {
      const px = Math.random() * cw;
      const py = Math.random() * ch;
      ctx.fillRect(px, py, 2, 2);
    }

    const padX = (1 - COURT_W / 18.0) * cw * 0.5;
    const padY = (1 - COURT_L / 30.0) * ch * 0.5;
    const innerW = cw - padX * 2;
    const innerH = ch - padY * 2;

    const grad = ctx.createLinearGradient(0, padY, 0, padY + innerH);
    grad.addColorStop(0, palette.c0);
    grad.addColorStop(0.5, palette.c1);
    grad.addColorStop(1, palette.c0);
    ctx.fillStyle = grad;
    ctx.fillRect(padX, padY, innerW, innerH);

    ctx.fillStyle = palette.mid;
    ctx.fillRect(padX, padY + innerH * 0.42, innerW, innerH * 0.16);

    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 10;
    ctx.strokeRect(padX - 18, padY - 18, innerW + 36, innerH + 36);

    ctx.strokeStyle = palette.line;
    ctx.lineWidth = 10;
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
    ctx.stroke();

    ctx.save();
    ctx.translate(cw * 0.5, ch * 0.2);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.font = 'bold 42px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('MOJHON', 0, 0);
    ctx.restore();

    ctx.save();
    ctx.translate(cw * 0.5, ch * 0.82);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.font = 'bold 42px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('MOJHON', 0, 0);
    ctx.restore();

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

  private createAdTexture(text: string, bg: string, accent: string): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 96;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, 14, c.height);
    ctx.fillRect(c.width - 14, 0, 14, c.height);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 42px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, c.width * 0.5, c.height * 0.52);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildArena(): void {
    const courtTex = this.createCourtTexture('neon');
    this.courtTextures.neon = courtTex;
    const floorGeo = new THREE.PlaneGeometry(18, 30);
    const floorMat = new THREE.MeshStandardMaterial({
      map: courtTex,
      roughness: 0.68,
      metalness: 0.04,
      envMapIntensity: 0.25,
    });
    this.floorMat = floorMat;
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const outerFloorMat = new THREE.MeshStandardMaterial({ color: 0x0f1f33, roughness: 0.72, metalness: 0.15 });
    this.outerFloorMat = outerFloorMat;
    const outerFloor = new THREE.Mesh(new THREE.PlaneGeometry(60, 66), outerFloorMat);
    outerFloor.rotation.x = -Math.PI / 2;
    outerFloor.position.y = -0.02;
    outerFloor.receiveShadow = true;
    this.scene.add(outerFloor);

    const netGeo = new THREE.PlaneGeometry(COURT_W + 1.0, NET_H, 24, 6);
    this.netBasePositions = new Float32Array(netGeo.attributes.position.array);
    const netMat = new THREE.MeshStandardMaterial({
      map: this.createNetTexture(),
      transparent: true,
      alphaTest: 0.15,
      side: THREE.DoubleSide,
      roughness: 0.65,
    });
    this.netMesh = new THREE.Mesh(netGeo, netMat);
    this.netMesh.position.set(0, NET_H * 0.5 + 0.04, 0);
    this.netMesh.castShadow = true;
    this.scene.add(this.netMesh);

    const topBand = new THREE.Mesh(
      new THREE.BoxGeometry(COURT_W + 1.05, 0.09, 0.08),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 }),
    );
    topBand.position.set(0, NET_H + 0.06, 0);
    this.scene.add(topBand);

    const postGeo = new THREE.CylinderGeometry(0.11, 0.14, NET_H + 0.32, 16);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.28, metalness: 0.7 });
    const postRingMat = new THREE.MeshStandardMaterial({ color: 0xf55b00, emissive: 0xf55b00, emissiveIntensity: 1.5 });
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(side * (HALF_W + 0.56), (NET_H + 0.32) * 0.5, 0);
      post.castShadow = true;
      this.scene.add(post);

      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.03, 10, 20), postRingMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(side * (HALF_W + 0.56), NET_H + 0.18, 0);
      this.scene.add(ring);
    }

    const wallMat = new THREE.MeshStandardMaterial({ color: 0x1e334f, roughness: 0.52, metalness: 0.32 });
    this.wallMat = wallMat;
    const cyanStrip = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x00d4ff,
      emissiveIntensity: 1.65,
    });
    const orangeStrip = new THREE.MeshStandardMaterial({
      color: 0xff7b29,
      emissive: 0xf55b00,
      emissiveIntensity: 1.65,
    });
    this.neonStrips.push(cyanStrip, orangeStrip);

    const adSideTex = this.createAdTexture('MOJHON · 墨将', '#0b192c', '#f55b00');
    const adSideMat = new THREE.MeshStandardMaterial({ map: adSideTex, roughness: 0.38, emissive: 0x0f172a, emissiveIntensity: 0.35 });
    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.35, BACK_WALL_Z * 2), wallMat);
      wall.position.set(side * (WALL_HALF_W + 0.28), 0.675, 0);
      wall.receiveShadow = true;
      this.scene.add(wall);

      const adPanel = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 1.05), adSideMat);
      adPanel.position.set(side * (WALL_HALF_W - 0.02), 0.72, 0);
      adPanel.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
      this.scene.add(adPanel);

      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, BACK_WALL_Z * 2), side === -1 ? cyanStrip : orangeStrip);
      strip.position.set(side * (WALL_HALF_W + 0.02), 1.39, 0);
      this.scene.add(strip);
    }

    const adBackTex = this.createAdTexture('OVERCLOCK TENNIS', '#0d2238', '#00d4ff');
    const adBackMat = new THREE.MeshStandardMaterial({ map: adBackTex, roughness: 0.38 });
    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(WALL_HALF_W * 2 + 1.1, 2.5, 0.65), wallMat);
      wall.position.set(0, 1.25, side * (BACK_WALL_Z + 0.32));
      wall.receiveShadow = true;
      this.scene.add(wall);

      const adPanel = new THREE.Mesh(new THREE.PlaneGeometry(10.5, 1.4), adBackMat);
      adPanel.position.set(0, 1.25, side * (BACK_WALL_Z - 0.03));
      adPanel.rotation.y = side === -1 ? 0 : Math.PI;
      this.scene.add(adPanel);

      const strip = new THREE.Mesh(new THREE.BoxGeometry(WALL_HALF_W * 2 + 1.1, 0.1, 0.14), side === -1 ? orangeStrip : cyanStrip);
      strip.position.set(0, 2.54, side * (BACK_WALL_Z + 0.02));
      this.scene.add(strip);
    }

    this.ledCanvas = document.createElement('canvas');
    this.ledCanvas.width = 512;
    this.ledCanvas.height = 160;
    this.ledCtx = this.ledCanvas.getContext('2d')!;
    this.ledTexture = new THREE.CanvasTexture(this.ledCanvas);
    this.ledTexture.colorSpace = THREE.SRGBColorSpace;
    this.updateScoreboard(0, 0, 0, '超频网球');

    const ledBox = new THREE.Mesh(
      new THREE.BoxGeometry(6.8, 2.05, 0.45),
      new THREE.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.35, metalness: 0.7 }),
    );
    ledBox.position.set(0, 6.2, -14.8);
    this.ledGroup.add(ledBox);

    const ledScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(6.4, 1.75),
      new THREE.MeshBasicMaterial({ map: this.ledTexture }),
    );
    ledScreen.position.set(0, 6.2, -14.55);
    this.ledGroup.add(ledScreen);
    this.scene.add(this.ledGroup);

    const pillarGeo = new THREE.CylinderGeometry(0.18, 0.24, 11.5, 12);
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.65 });
    const lampMat = new THREE.MeshStandardMaterial({ color: 0xe0f2fe, emissive: 0xbae6fd, emissiveIntensity: 2.0 });
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pillar = new THREE.Mesh(pillarGeo, pillarMat);
        pillar.position.set(sx * 9.8, 5.75, sz * 13.8);
        this.scene.add(pillar);
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.28, 0.42), lampMat);
        lamp.position.set(sx * 9.2, 10.6, sz * 13.2);
        lamp.lookAt(0, 0, 0);
        this.scene.add(lamp);
      }
    }
  }

  private buildCrowd(): void {
    const standMat = new THREE.MeshStandardMaterial({ color: 0x172b45, roughness: 0.8 });
    for (const side of [-1, 1]) {
      for (let tier = 0; tier < 3; tier++) {
        const step = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.9, 25), standMat);
        step.position.set(side * (9.2 + tier * 1.35), 0.45 + tier * 0.9, 0);
        this.scene.add(step);
      }
    }

    const jerseyPalette = [0xf55b00, 0x00d4ff, 0x38bdf8, 0xfacc15, 0x34d399, 0xf472b6, 0xf1f5f9, 0x334155];
    const skinPalette = [0xffdfc4, 0xf5c7a1, 0xe6b289];
    const hairPalette = [0x1e293b, 0x451a03, 0x0f172a, 0xf55b00, 0x0284c7, 0xcbd5e1];
    const stickPalette = [0xff7a00, 0xfef08a];

    const bodyMat = new THREE.MeshStandardMaterial({ roughness: 0.56, metalness: 0.04, envMapIntensity: 0.3 });
    const skinMat = new THREE.MeshStandardMaterial({ roughness: 0.65, metalness: 0.0, envMapIntensity: 0.25 });
    const hairMat = new THREE.MeshStandardMaterial({ roughness: 0.52, metalness: 0.06, envMapIntensity: 0.3 });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
    const stickMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

    this.crowdTorsoMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.17, 0.23, 0.44, 10), bodyMat, this.crowdCount);
    this.crowdHeadMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.22, 12, 10), skinMat, this.crowdCount);
    this.crowdHairMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.24, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
      hairMat,
      this.crowdCount,
    );
    this.crowdVisorMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.26, 0.05, 0.16), hairMat, this.crowdCount);
    this.crowdEyeMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.044, 6, 6), eyeMat, this.crowdCount * 2);
    const armGeo = new THREE.CapsuleGeometry(0.062, 0.24, 5, 8);
    this.crowdArmLMesh = new THREE.InstancedMesh(armGeo, bodyMat, this.crowdCount);
    this.crowdArmRMesh = new THREE.InstancedMesh(armGeo, bodyMat, this.crowdCount);
    this.crowdStickMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.04, 0.04, 0.5, 6), stickMat, this.crowdCount);

    const col = new THREE.Color();
    let idx = 0;
    for (const side of [-1, 1]) {
      for (let tier = 0; tier < 3; tier++) {
        for (let row = 0; row < 16; row++) {
          if (idx >= this.crowdCount) break;
          const x = side * (9.2 + tier * 1.35) + (Math.random() - 0.5) * 0.22;
          const yBase = 0.9 + tier * 0.9;
          const z = -10.5 + row * 1.4 + (Math.random() - 0.5) * 0.25;
          this.crowdBasePos.push(new THREE.Vector3(x, yBase, z));
          this.crowdPhases.push(Math.random() * Math.PI * 2);
          this.crowdScales.push(0.92 + Math.random() * 0.18);
          this.crowdHasCap.push((idx * 7 + tier) % 5 < 2);
          this.crowdHasStick.push((idx + tier + row) % 2 === 0);

          col.setHex(jerseyPalette[(idx + tier * 3) % jerseyPalette.length]);
          this.crowdTorsoMesh.setColorAt(idx, col);
          this.crowdArmLMesh.setColorAt(idx, col);
          this.crowdArmRMesh.setColorAt(idx, col);

          col.setHex(skinPalette[idx % skinPalette.length]);
          this.crowdHeadMesh.setColorAt(idx, col);

          const hairHex = hairPalette[(idx * 3 + tier) % hairPalette.length];
          col.setHex(hairHex);
          this.crowdHairMesh.setColorAt(idx, col);
          this.crowdVisorMesh.setColorAt(idx, col);

          col.setHex(stickPalette[side === -1 ? 1 : 0]);
          this.crowdStickMesh.setColorAt(idx, col);
          idx++;
        }
      }
    }

    const meshes = [
      this.crowdTorsoMesh,
      this.crowdHeadMesh,
      this.crowdHairMesh,
      this.crowdVisorMesh,
      this.crowdEyeMesh,
      this.crowdArmLMesh,
      this.crowdArmRMesh,
      this.crowdStickMesh,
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
    const bounceAmp = cheer ? 0.28 : this.feverLevel >= 2 ? 0.22 : this.feverLevel === 1 ? 0.15 : 0.05;
    const bounceFreq = cheer ? 11.0 : this.feverLevel >= 2 ? 9.5 : this.feverLevel === 1 ? 6.8 : 2.6;

    for (let i = 0; i < this.crowdCount; i++) {
      const bp = this.crowdBasePos[i];
      const phase = this.crowdPhases[i];
      const sc = this.crowdScales[i];
      const yaw = bp.x < 0 ? Math.PI / 2 : -Math.PI / 2;
      const bounce = Math.abs(Math.sin(this.elapsed * bounceFreq + phase)) * bounceAmp;

      this._cPos.set(bp.x, bp.y + bounce, bp.z);
      this._cEuler.set(0, yaw, 0);
      this._cQuat.setFromEuler(this._cEuler);
      this._cScale.set(sc, sc, sc);
      this._cBaseMat.compose(this._cPos, this._cQuat, this._cScale);

      this._cPos.set(0, 0.24, 0);
      this._cEuler.set(0, 0, 0);
      this._cQuat.setFromEuler(this._cEuler);
      this._cScale.set(1, 1, 1);
      this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
      this._cFinalMat.multiplyMatrices(this._cBaseMat, this._cPartMat);
      this.crowdTorsoMesh.setMatrixAt(i, this._cFinalMat);

      this._cPos.set(0, 0.64, 0.01);
      this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
      this._cFinalMat.multiplyMatrices(this._cBaseMat, this._cPartMat);
      this.crowdHeadMesh.setMatrixAt(i, this._cFinalMat);

      this._cPos.set(0, 0.655, -0.015);
      this._cEuler.set(-0.24, 0, 0);
      this._cQuat.setFromEuler(this._cEuler);
      this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
      this._cFinalMat.multiplyMatrices(this._cBaseMat, this._cPartMat);
      this.crowdHairMesh.setMatrixAt(i, this._cFinalMat);

      if (this.crowdHasCap[i]) {
        this._cPos.set(0, 0.72, 0.19);
        this._cEuler.set(0.08, 0, 0);
        this._cQuat.setFromEuler(this._cEuler);
        this._cScale.set(1, 1, 1);
      } else {
        this._cPos.set(0, -10, 0);
        this._cScale.set(0, 0, 0);
      }
      this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
      this._cFinalMat.multiplyMatrices(this._cBaseMat, this._cPartMat);
      this.crowdVisorMesh.setMatrixAt(i, this._cFinalMat);

      this._cEuler.set(0, 0, 0);
      this._cQuat.setFromEuler(this._cEuler);
      this._cScale.set(1, 1, 1);
      this._cPos.set(-0.075, 0.64, 0.205);
      this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
      this._cFinalMat.multiplyMatrices(this._cBaseMat, this._cPartMat);
      this.crowdEyeMesh.setMatrixAt(i * 2, this._cFinalMat);

      this._cPos.set(0.075, 0.64, 0.205);
      this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
      this._cFinalMat.multiplyMatrices(this._cBaseMat, this._cPartMat);
      this.crowdEyeMesh.setMatrixAt(i * 2 + 1, this._cFinalMat);

      const wave = Math.sin(this.elapsed * (excited ? (this.feverLevel >= 2 ? 15 : 12.5) : 3.2) + phase);
      const armRaiseL = excited ? 2.45 + wave * 0.35 : 0.25 + wave * 0.16;
      const armRaiseR = excited ? 2.45 - wave * 0.35 : this.crowdHasStick[i] ? 1.85 + wave * 0.5 : 0.25 - wave * 0.16;

      const lx = -0.24 - Math.sin(armRaiseL) * 0.08;
      const ly = 0.36 + (excited ? 0.16 : 0.0) - Math.cos(armRaiseL) * 0.08;
      this._cPos.set(lx, ly, 0.03);
      this._cEuler.set(0, 0, -armRaiseL);
      this._cQuat.setFromEuler(this._cEuler);
      this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
      this._cFinalMat.multiplyMatrices(this._cBaseMat, this._cPartMat);
      this.crowdArmLMesh.setMatrixAt(i, this._cFinalMat);

      const rx = 0.24 + Math.sin(armRaiseR) * 0.08;
      const ry = 0.36 + (cheer || this.crowdHasStick[i] ? 0.14 : 0.0) - Math.cos(armRaiseR) * 0.08;
      this._cPos.set(rx, ry, 0.04);
      this._cEuler.set(0, 0, armRaiseR);
      this._cQuat.setFromEuler(this._cEuler);
      this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
      this._cFinalMat.multiplyMatrices(this._cBaseMat, this._cPartMat);
      this.crowdArmRMesh.setMatrixAt(i, this._cFinalMat);

      if (this.crowdHasStick[i]) {
        const sx = rx + Math.sin(armRaiseR) * 0.2;
        const sy = ry - Math.cos(armRaiseR) * 0.2 + 0.18;
        this._cPos.set(sx, sy, 0.11);
        this._cEuler.set(0.18, 0, armRaiseR * 0.65);
        this._cQuat.setFromEuler(this._cEuler);
        this._cScale.set(1, 1, 1);
      } else {
        this._cPos.set(0, -10, 0);
        this._cScale.set(0, 0, 0);
      }
      this._cPartMat.compose(this._cPos, this._cQuat, this._cScale);
      this._cFinalMat.multiplyMatrices(this._cBaseMat, this._cPartMat);
      this.crowdStickMesh.setMatrixAt(i, this._cFinalMat);
    }

    this.crowdTorsoMesh.instanceMatrix.needsUpdate = true;
    this.crowdHeadMesh.instanceMatrix.needsUpdate = true;
    this.crowdHairMesh.instanceMatrix.needsUpdate = true;
    this.crowdVisorMesh.instanceMatrix.needsUpdate = true;
    this.crowdEyeMesh.instanceMatrix.needsUpdate = true;
    this.crowdArmLMesh.instanceMatrix.needsUpdate = true;
    this.crowdArmRMesh.instanceMatrix.needsUpdate = true;
    this.crowdStickMesh.instanceMatrix.needsUpdate = true;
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
      // 半分辨率 Bloom 降采样，双相机分屏仅运行 1 次（高阈值 1.15 / 强度 0.24 防球场雾化）
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.floor(this.width * 0.5)), Math.max(1, Math.floor(this.height * 0.5))),
        0.24,
        0.25,
        1.15,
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
    ctx.fillStyle = '#071222';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#00d4ff';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, w - 12, h - 12);

    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, w * 0.5, 36);

    ctx.fillStyle = '#00d4ff';
    ctx.font = 'bold 74px system-ui, sans-serif';
    ctx.fillText(String(p1Score), w * 0.25, 118);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 46px system-ui, sans-serif';
    ctx.fillText(':', w * 0.5, 110);

    ctx.fillStyle = '#f55b00';
    ctx.font = 'bold 74px system-ui, sans-serif';
    ctx.fillText(String(p2Score), w * 0.75, 118);

    if (rally >= 2) {
      ctx.fillStyle = rally >= 8 ? '#facc15' : '#fb923c';
      ctx.font = 'bold 20px system-ui, sans-serif';
      ctx.fillText(`${rally} 连击`, w * 0.5, 144);
    }
    this.ledTexture.needsUpdate = true;
  }

  public triggerNetRipple(hitX: number): void {
    this.netRippleAmp = 0.28;
    this.netRippleX = hitX;
    this.netRippleTime = 0;
  }

  public triggerCrowdCheer(duration = 1.4): void {
    this.crowdCheerTimer = Math.max(this.crowdCheerTimer, duration);
  }

  public setCourtTheme(theme: CourtThemeId): void {
    if (this.courtTheme === theme && this.courtTextures[theme]) return;
    this.courtTheme = theme;
    if (!this.courtTextures[theme]) {
      this.courtTextures[theme] = this.createCourtTexture(theme);
    }
    this.floorMat.map = this.courtTextures[theme]!;
    this.floorMat.needsUpdate = true;

    const cfg =
      theme === 'ice'
        ? {
            bg: 0x0a1e33,
            outer: 0x081a2c,
            wall: 0x163858,
            hemiSky: 0xe0f2fe,
            hemiGnd: 0x0c4a6e,
            key: 0xf0f9ff,
            rimL: 0x67e8f9,
            rimR: 0x38bdf8,
            neon: [0x67e8f9, 0x38bdf8] as [number, number],
            sticks: [0x7dd3fc, 0xe0f2fe] as [number, number],
          }
        : theme === 'volcano'
          ? {
              bg: 0x1f0d10,
              outer: 0x180a0c,
              wall: 0x3f1d1d,
              hemiSky: 0xffedd5,
              hemiGnd: 0x450a0a,
              key: 0xfff1dc,
              rimL: 0xf97316,
              rimR: 0xef4444,
              neon: [0xf97316, 0xfacc15] as [number, number],
              sticks: [0xfb923c, 0xfde047] as [number, number],
            }
          : {
              bg: 0x132238,
              outer: 0x0f1f33,
              wall: 0x1e334f,
              hemiSky: 0xdbeafe,
              hemiGnd: 0x0f172a,
              key: 0xfff7ed,
              rimL: 0x38bdf8,
              rimR: 0xfb923c,
              neon: [0x00d4ff, 0xf55b00] as [number, number],
              sticks: [0x00d4ff, 0xf55b00] as [number, number],
            };

    this.scene.background = new THREE.Color(cfg.bg);
    this.scene.fog = new THREE.FogExp2(cfg.bg, 0.011);
    this.outerFloorMat.color.setHex(cfg.outer);
    this.wallMat.color.setHex(cfg.wall);
    this.hemiLight.color.setHex(cfg.hemiSky);
    this.hemiLight.groundColor.setHex(cfg.hemiGnd);
    this.keyLight.color.setHex(cfg.key);
    this.rimLightL.color.setHex(cfg.rimL);
    this.rimLightR.color.setHex(cfg.rimR);
    this.neonBaseColors = cfg.neon;

    const col = new THREE.Color();
    for (let i = 0; i < this.crowdCount; i++) {
      const bp = this.crowdBasePos[i];
      col.setHex(cfg.sticks[bp.x < 0 ? 1 : 0]);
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
