import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { BACK_WALL_Z, COURT_L, COURT_W, HALF_L, HALF_W, NET_H, WALL_HALF_W } from './types';

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  scale0: number;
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
  ttl: number;
  maxTtl: number;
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
  private neonStrips: THREE.MeshStandardMaterial[] = [];

  private crowdMesh!: THREE.InstancedMesh;
  private crowdCount = 96;
  private crowdBasePos: THREE.Vector3[] = [];
  private crowdPhases: number[] = [];
  private crowdCheerTimer = 0;
  private dummy = new THREE.Object3D();

  // 粒子对象池
  private particlePool: Particle[] = [];
  private particleGeo = new THREE.SphereGeometry(0.08, 6, 6);

  // 地面持久贴花
  public iceZones: IceZone[] = [];
  private iceIdSeq = 1;
  private craters: CraterDecal[] = [];
  private skids: SkidDecal[] = [];
  private laserTrails: LaserTrail[] = [];

  // 瞄准辅助与预警圈
  private aimMarkers: [THREE.Group, THREE.Group];
  private meteorWarnMesh!: THREE.Mesh;
  private meteorWarnRing!: THREE.Mesh;
  private goldenSmashMesh!: THREE.Mesh;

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

    this.setupLights();
    this.buildArena();
    this.buildCrowd();
    this.initParticlePool(140);

    this.aimMarkers = [this.createAimMarker(0x00d4ff), this.createAimMarker(0xf55b00)];
    this.scene.add(this.aimMarkers[0], this.aimMarkers[1]);

    this.buildIndicators();
    this.initPostProcessing();
    this.resize(window.innerWidth, window.innerHeight);
  }

  private setupLights(): void {
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.58);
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
    this.scene.add(keyLight);

    const rimCyan = new THREE.DirectionalLight(0x38bdf8, 0.55);
    rimCyan.position.set(-14, 10, -14);
    this.scene.add(rimCyan);

    const rimOrange = new THREE.DirectionalLight(0xfb923c, 0.45);
    rimOrange.position.set(14, 9, -12);
    this.scene.add(rimOrange);
  }

  private createCourtTexture(): THREE.CanvasTexture {
    const cw = 1024;
    const ch = 1536;
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d')!;

    // 馆内明亮青蓝底 + 赛场深宝蓝防滑垫
    ctx.fillStyle = '#0f3f5c';
    ctx.fillRect(0, 0, cw, ch);

    // 微妙防滑颗粒纹理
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

    // 球场主区域（爽朗电光蓝）
    const grad = ctx.createLinearGradient(0, padY, 0, padY + innerH);
    grad.addColorStop(0, '#1d6fa5');
    grad.addColorStop(0.5, '#2584c4');
    grad.addColorStop(1, '#1d6fa5');
    ctx.fillStyle = grad;
    ctx.fillRect(padX, padY, innerW, innerH);

    // 微妙磨损与高光区
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fillRect(padX, padY + innerH * 0.42, innerW, innerH * 0.16);

    // 橙色潮流边框条
    ctx.strokeStyle = 'rgba(245,91,0,0.65)';
    ctx.lineWidth = 10;
    ctx.strokeRect(padX - 18, padY - 18, innerW + 36, innerH + 36);

    // 清晰白色专业界线
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 10;
    ctx.strokeRect(padX, padY, innerW, innerH);

    // 单打线与发球线
    const singlesInset = innerW * 0.1;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(padX + singlesInset, padY);
    ctx.lineTo(padX + singlesInset, padY + innerH);
    ctx.moveTo(padX + innerW - singlesInset, padY);
    ctx.lineTo(padX + innerW - singlesInset, padY + innerH);
    // 发球线
    ctx.moveTo(padX + singlesInset, padY + innerH * 0.24);
    ctx.lineTo(padX + innerW - singlesInset, padY + innerH * 0.24);
    ctx.moveTo(padX + singlesInset, padY + innerH * 0.76);
    ctx.lineTo(padX + innerW - singlesInset, padY + innerH * 0.76);
    // 中线
    ctx.moveTo(cw * 0.5, padY + innerH * 0.24);
    ctx.lineTo(cw * 0.5, padY + innerH * 0.76);
    // 中网基准线
    ctx.moveTo(padX, cw * 0 + padY + innerH * 0.5);
    ctx.lineTo(padX + innerW, padY + innerH * 0.5);
    ctx.stroke();

    // 球场中心低对比度品牌圆标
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
    // 1. 专业球场地面
    const courtTex = this.createCourtTexture();
    const floorGeo = new THREE.PlaneGeometry(18, 30);
    const floorMat = new THREE.MeshStandardMaterial({
      map: courtTex,
      roughness: 0.68,
      metalness: 0.04,
      envMapIntensity: 0.25,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // 外圈场馆平台
    const outerFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 66),
      new THREE.MeshStandardMaterial({ color: 0x0f1f33, roughness: 0.72, metalness: 0.15 }),
    );
    outerFloor.rotation.x = -Math.PI / 2;
    outerFloor.position.y = -0.02;
    outerFloor.receiveShadow = true;
    this.scene.add(outerFloor);

    // 2. 弹性网格球网与网柱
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

    // 网顶亮白包边带
    const topBand = new THREE.Mesh(
      new THREE.BoxGeometry(COURT_W + 1.05, 0.09, 0.08),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 }),
    );
    topBand.position.set(0, NET_H + 0.06, 0);
    this.scene.add(topBand);

    // 两侧赛博网柱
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

    // 3. 环绕赛博围墙 + 广告灯箱 + 动态灯条
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x1e334f, roughness: 0.52, metalness: 0.32 });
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

    // 左右侧墙（机甲轨道激光折射墙）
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

    // 前后墙（狂狮大招贴墙撞击面）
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

    // 4. 顶部悬浮 LED 实时记分大屏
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
    this.scene.add(ledBox);

    const ledScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(6.4, 1.75),
      new THREE.MeshBasicMaterial({ map: this.ledTexture }),
    );
    ledScreen.position.set(0, 6.2, -14.55);
    this.scene.add(ledScreen);

    // 场馆聚光灯柱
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
    // 阶梯看台
    const standMat = new THREE.MeshStandardMaterial({ color: 0x172b45, roughness: 0.8 });
    for (const side of [-1, 1]) {
      for (let tier = 0; tier < 3; tier++) {
        const step = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.9, 25), standMat);
        step.position.set(side * (9.2 + tier * 1.35), 0.45 + tier * 0.9, 0);
        this.scene.add(step);
      }
    }

    // 潮玩豆豆观众（InstancedMesh 高性能欢呼动画）
    const geo = new THREE.CapsuleGeometry(0.28, 0.4, 6, 10);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.58, metalness: 0.02, envMapIntensity: 0.28 });
    this.crowdMesh = new THREE.InstancedMesh(geo, mat, this.crowdCount);
    const palette = [0x38bdf8, 0xf55b00, 0xfacc15, 0x34d399, 0xf472b6, 0xe2e8f0];
    const col = new THREE.Color();

    let idx = 0;
    for (const side of [-1, 1]) {
      for (let tier = 0; tier < 3; tier++) {
        for (let row = 0; row < 16; row++) {
          if (idx >= this.crowdCount) break;
          const x = side * (9.2 + tier * 1.35) + (Math.random() - 0.5) * 0.22;
          const y = 1.3 + tier * 0.9;
          const z = -10.5 + row * 1.4 + (Math.random() - 0.5) * 0.25;
          this.crowdBasePos.push(new THREE.Vector3(x, y, z));
          this.crowdPhases.push(Math.random() * Math.PI * 2);
          col.setHex(palette[idx % palette.length]);
          this.crowdMesh.setColorAt(idx, col);
          this.dummy.position.set(x, y, z);
          this.dummy.rotation.set(0, side === -1 ? Math.PI / 2 : -Math.PI / 2, 0);
          this.dummy.scale.setScalar(0.88 + Math.random() * 0.22);
          this.dummy.updateMatrix();
          this.crowdMesh.setMatrixAt(idx, this.dummy.matrix);
          idx++;
        }
      }
    }
    this.crowdMesh.instanceMatrix.needsUpdate = true;
    if (this.crowdMesh.instanceColor) this.crowdMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.crowdMesh);
  }

  private createAimMarker(colorHex: number): THREE.Group {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.62, 28),
      new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide, transparent: true, opacity: 0.78 }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    g.add(ring);

    const dot = new THREE.Mesh(
      new THREE.CircleGeometry(0.16, 16),
      new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }),
    );
    dot.rotation.x = -Math.PI / 2;
    dot.position.y = 0.045;
    g.add(dot);
    g.visible = false;
    return g;
  }

  private buildIndicators(): void {
    // 狂狮大招 0.6s 收缩红色爆炸准星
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

    // 格挡高球金色扣杀圈
    this.goldenSmashMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.35, 32),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.92, side: THREE.DoubleSide }),
    );
    this.goldenSmashMesh.rotation.x = -Math.PI / 2;
    this.goldenSmashMesh.position.y = 0.06;
    this.goldenSmashMesh.visible = false;
    this.scene.add(this.goldenSmashMesh);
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
      // 半分辨率 Bloom 降采样，双相机分屏仅运行 1 次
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
  ): void {
    // 单帧只更新 1 次主光 ShadowMap，双相机共享阴影
    this.renderer.shadowMap.needsUpdate = true;

    const target = this.useComposer && this.composer ? this.composer.readBuffer : null;
    this.renderer.setRenderTarget(target);
    this.renderer.setScissorTest(false);
    this.renderer.clear();

    if (!splitScreen) {
      cam1.aspect = this.width / this.height;
      cam1.updateProjectionMatrix();
      this.renderer.setViewport(0, 0, this.width, this.height);
      this.renderer.setScissorTest(false);
      this.renderer.render(this.scene, cam1);
    } else {
      const halfW = Math.floor(this.width / 2);
      const rightW = this.width - halfW;

      this.renderer.setScissorTest(true);

      // 左半屏 P1
      cam1.aspect = halfW / this.height;
      cam1.updateProjectionMatrix();
      this.renderer.setViewport(0, 0, halfW, this.height);
      this.renderer.setScissor(0, 0, halfW, this.height);
      this.renderer.render(this.scene, cam1);

      // 右半屏 P2（复用同帧 ShadowMap）
      this.renderer.shadowMap.needsUpdate = false;
      cam2.aspect = rightW / this.height;
      cam2.updateProjectionMatrix();
      this.renderer.setViewport(halfW, 0, rightW, this.height);
      this.renderer.setScissor(halfW, 0, rightW, this.height);
      this.renderer.render(this.scene, cam2);

      this.renderer.setScissorTest(false);
    }

    if (this.useComposer && this.composer) {
      // 跳过内置 RenderPass，直接对已合并的 readBuffer 执行 1 次半分辨率 Bloom + OutputPass
      if (this.bloomPass) {
        const readBuf = this.composer.readBuffer;
        const writeBuf = this.composer.writeBuffer;
        this.bloomPass.render(this.renderer, writeBuf, readBuf, 0.016, false);
        const lastPass = this.composer.passes[this.composer.passes.length - 1];
        if (lastPass) {
          this.renderer.setRenderTarget(null);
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

  public setAimMarker(idx: 0 | 1, visible: boolean, x = 0, z = 0): void {
    const m = this.aimMarkers[idx];
    m.visible = visible;
    if (visible) {
      m.position.set(x, 0, z);
      const pulse = 1 + Math.sin(this.elapsed * 7) * 0.08;
      m.scale.set(pulse, 1, pulse);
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

  public setGoldenSmashZone(visible: boolean, x = 0, z = 0): void {
    this.goldenSmashMesh.visible = visible;
    if (visible) {
      this.goldenSmashMesh.position.set(x, 0.06, z);
      const pulse = 1 + Math.sin(this.elapsed * 12) * 0.14;
      this.goldenSmashMesh.scale.set(pulse, 1, pulse);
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

  public addIceZone(x: number, z: number, radius: number, ownerIndex: 0 | 1, ttl: number, isGiant: boolean): void {
    // 常规冰面最多同时存在 2 块
    if (!isGiant) {
      const normals = this.iceZones.filter((iz) => !iz.isGiant);
      if (normals.length >= 2) {
        const oldest = normals[0];
        this.scene.remove(oldest.mesh);
        oldest.mesh.geometry.dispose();
        this.iceZones = this.iceZones.filter((iz) => iz.id !== oldest.id);
      }
    }
    const geo = new THREE.CircleGeometry(radius, 32);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xbae6fd,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.45,
      roughness: 0.08,
      metalness: 0.25,
      transparent: true,
      opacity: isGiant ? 0.74 : 0.65,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.035, z);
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
    const geo = new THREE.CircleGeometry(1.9, 24);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x1c1917,
      emissive: 0x7c2d12,
      emissiveIntensity: 0.7,
      roughness: 0.95,
      transparent: true,
      opacity: 0.9,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.038, z);
    this.scene.add(mesh);
    this.craters.push({ mesh, ttl, maxTtl: ttl });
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
    }
    this.iceZones = [];
    for (const c of this.craters) {
      this.scene.remove(c.mesh);
      c.mesh.geometry.dispose();
    }
    this.craters = [];
    for (const s of this.skids) {
      this.scene.remove(s.mesh);
      s.mesh.geometry.dispose();
    }
    this.skids = [];
    for (const l of this.laserTrails) {
      this.scene.remove(l.mesh);
      l.mesh.geometry.dispose();
    }
    this.laserTrails = [];
    this.meteorWarnMesh.visible = false;
    this.meteorWarnRing.visible = false;
    this.goldenSmashMesh.visible = false;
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

    // 霓虹灯条呼吸
    const glow = 1.45 + Math.sin(this.elapsed * 2.8) * 0.35;
    for (const mat of this.neonStrips) {
      mat.emissiveIntensity = glow;
    }

    // 球网受击波浪晃动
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

    // 观众席律动 / 得分欢呼
    const cheer = this.crowdCheerTimer > 0;
    if (cheer) this.crowdCheerTimer = Math.max(0, this.crowdCheerTimer - dt);
    const bounceAmp = cheer ? 0.32 : 0.06;
    const bounceFreq = cheer ? 11.0 : 2.6;
    for (let i = 0; i < this.crowdCount; i++) {
      const bp = this.crowdBasePos[i];
      const by = bp.y + Math.abs(Math.sin(this.elapsed * bounceFreq + this.crowdPhases[i])) * bounceAmp;
      this.dummy.position.set(bp.x, by, bp.z);
      this.dummy.rotation.set(0, bp.x < 0 ? Math.PI / 2 : -Math.PI / 2, 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.crowdMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.crowdMesh.instanceMatrix.needsUpdate = true;

    // 更新粒子池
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
      const t = 1 - p.life / p.maxLife;
      p.mesh.scale.setScalar(Math.max(0.05, p.scale0 * t));
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = t;
    }

    // 更新冰面 / 陨石坑 / 刹车痕 / 激光残影
    for (let i = this.iceZones.length - 1; i >= 0; i--) {
      const iz = this.iceZones[i];
      iz.ttl -= dt;
      if (iz.ttl <= 0) {
        this.scene.remove(iz.mesh);
        iz.mesh.geometry.dispose();
        this.iceZones.splice(i, 1);
      } else if (iz.ttl < 0.8) {
        (iz.mesh.material as THREE.MeshStandardMaterial).opacity = (iz.ttl / 0.8) * 0.65;
      }
    }
    for (let i = this.craters.length - 1; i >= 0; i--) {
      const c = this.craters[i];
      c.ttl -= dt;
      if (c.ttl <= 0) {
        this.scene.remove(c.mesh);
        c.mesh.geometry.dispose();
        this.craters.splice(i, 1);
      } else if (c.ttl < 1.0) {
        (c.mesh.material as THREE.MeshStandardMaterial).opacity = (c.ttl / 1.0) * 0.9;
      }
    }
    for (let i = this.skids.length - 1; i >= 0; i--) {
      const s = this.skids[i];
      s.ttl -= dt;
      if (s.ttl <= 0) {
        this.scene.remove(s.mesh);
        s.mesh.geometry.dispose();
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
        this.laserTrails.splice(i, 1);
      } else {
        const ratio = l.ttl / l.maxTtl;
        (l.mesh.material as THREE.MeshBasicMaterial).opacity = ratio * 0.75;
        l.mesh.scale.set(ratio, 1, ratio);
      }
    }
  }
}
