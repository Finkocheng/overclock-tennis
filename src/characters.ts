import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { AnimStateKey, CHARACTERS, CharacterId, PlayerIndex } from './types';

const RACKET_REST_OFFSETS: Record<CharacterId, [number, number, number]> = {
  penguin: [0.42, 0.66, 0.16],
  lion: [0.48, 0.68, 0.24],
  mecha: [0.38, 0.56, 0.14],
};

function createRacketMesh(accentHex: number): THREE.Group {
  const g = new THREE.Group();
  const handle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.044, 0.42, 12),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.55, metalness: 0.25 }),
  );
  handle.position.y = 0.21;
  g.add(handle);

  const gripCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.046, 0.06, 12),
    new THREE.MeshStandardMaterial({ color: accentHex, emissive: accentHex, emissiveIntensity: 0.45, roughness: 0.3 }),
  );
  gripCap.position.y = 0.02;
  g.add(gripCap);

  const throat = new THREE.Mesh(
    new THREE.ConeGeometry(0.11, 0.24, 10),
    new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.24, metalness: 0.45 }),
  );
  throat.rotation.x = Math.PI;
  throat.scale.set(1, 1, 0.35);
  throat.position.y = 0.5;
  g.add(throat);

  const frame = new THREE.Mesh(
    new THREE.TorusGeometry(0.28, 0.032, 12, 28),
    new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.2, metalness: 0.55 }),
  );
  frame.scale.set(0.86, 1.15, 1.0);
  frame.position.y = 0.85;
  frame.castShadow = true;
  g.add(frame);

  // 拍面网格弦
  const stringMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.65 });
  for (let i = -2; i <= 2; i++) {
    const v = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.58, 0.008), stringMat);
    v.position.set(i * 0.08, 0.85, 0);
    g.add(v);
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.008, 0.008), stringMat);
    h.position.set(0, 0.85 + i * 0.1, 0);
    g.add(h);
  }
  return g;
}

function buildProceduralCharacter(charId: CharacterId): {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  racket: THREE.Group;
} {
  const spec = CHARACTERS[charId];
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 0.72;
  root.add(body);

  const head = new THREE.Group();
  head.position.y = 0.6;
  body.add(head);

  const armL = new THREE.Group();
  armL.position.set(-0.44, 0.26, 0);
  body.add(armL);

  const armR = new THREE.Group();
  armR.position.set(0.44, 0.26, 0);
  body.add(armR);

  const legL = new THREE.Group();
  legL.position.set(-0.19, 0.34, 0);
  root.add(legL);

  const legR = new THREE.Group();
  legR.position.set(0.19, 0.34, 0);
  root.add(legR);

  const primaryMat = new THREE.MeshStandardMaterial({
    color: spec.primaryColor,
    roughness: charId === 'mecha' ? 0.22 : 0.28,
    metalness: charId === 'mecha' ? 0.45 : 0.12,
  });
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: spec.secondaryColor,
    roughness: 0.35,
    metalness: charId === 'mecha' ? 0.5 : 0.06,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: spec.accentColor,
    emissive: spec.accentColor,
    emissiveIntensity: 0.55,
    roughness: 0.22,
    metalness: 0.3,
  });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.1, metalness: 0.2 });
  const highlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  if (charId === 'penguin') {
    // 圆润潮玩极寒企鹅
    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 20), primaryMat);
    torso.scale.set(1.0, 1.15, 0.92);
    torso.castShadow = true;
    body.add(torso);

    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.34, 20, 16), secondaryMat);
    belly.position.set(0, -0.02, 0.19);
    belly.scale.set(0.9, 1.02, 0.65);
    body.add(belly);

    // 围巾
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.075, 12, 24), accentMat);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 0.34;
    body.add(scarf);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.34, 0.06), accentMat);
    tail.position.set(0.24, 0.18, 0.26);
    tail.rotation.z = -0.22;
    body.add(tail);

    const headBall = new THREE.Mesh(new THREE.SphereGeometry(0.35, 24, 20), primaryMat);
    headBall.castShadow = true;
    head.add(headBall);

    const faceMask = new THREE.Mesh(new THREE.SphereGeometry(0.28, 20, 16), secondaryMat);
    faceMask.position.set(0, -0.03, 0.14);
    faceMask.scale.set(0.98, 0.86, 0.62);
    head.add(faceMask);

    // 橙色圆嘴
    const beak = new THREE.Mesh(
      new THREE.ConeGeometry(0.11, 0.22, 14),
      new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.3 }),
    );
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, -0.04, 0.36);
    head.add(beak);

    // 额头滑雪护目镜
    const goggleBand = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.032, 10, 24), eyeMat);
    goggleBand.rotation.x = Math.PI / 2 + 0.18;
    goggleBand.position.y = 0.14;
    head.add(goggleBand);
    for (const sx of [-0.14, 0.14]) {
      const lens = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 12), accentMat);
      lens.scale.set(1.15, 0.82, 0.55);
      lens.position.set(sx, 0.2, 0.29);
      head.add(lens);
    }

    // 脚蹼
    const footMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.32 });
    const fL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.34), footMat);
    fL.position.set(0, -0.27, 0.09);
    legL.add(fL);
    const fR = fL.clone();
    legR.add(fR);

    // 翅膀手
    const wL = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.32, 8, 12), primaryMat);
    wL.position.set(-0.04, -0.14, 0);
    wL.rotation.z = 0.28;
    wL.castShadow = true;
    armL.add(wL);
    const wR = wL.clone();
    wR.position.x = 0.04;
    wR.rotation.z = -0.28;
    armR.add(wR);
  } else if (charId === 'lion') {
    // 烈焰狂狮
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.38, 12, 20), primaryMat);
    torso.castShadow = true;
    body.add(torso);

    const chest = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 14), secondaryMat);
    chest.position.set(0, 0.02, 0.2);
    chest.scale.set(0.95, 1.05, 0.55);
    body.add(chest);

    // 环状火焰鬃毛
    const maneGroup = new THREE.Group();
    head.add(maneGroup);
    const maneMat = new THREE.MeshStandardMaterial({
      color: 0xf55b00,
      emissive: 0xea580c,
      emissiveIntensity: 0.25,
      roughness: 0.38,
    });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 12), maneMat);
      puff.position.set(Math.cos(a) * 0.34, Math.sin(a) * 0.34, -0.05);
      puff.castShadow = true;
      maneGroup.add(puff);
    }

    const headBall = new THREE.Mesh(new THREE.SphereGeometry(0.33, 22, 18), primaryMat);
    headBall.castShadow = true;
    head.add(headBall);

    const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 12), secondaryMat);
    muzzle.position.set(0, -0.08, 0.27);
    muzzle.scale.set(1.2, 0.8, 0.72);
    head.add(muzzle);

    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), eyeMat);
    nose.position.set(0, -0.04, 0.39);
    head.add(nose);

    // 运动护额
    const headband = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.045, 10, 24), accentMat);
    headband.rotation.x = Math.PI / 2 - 0.1;
    headband.position.y = 0.16;
    head.add(headband);

    // 强壮四肢
    const aL = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.32, 8, 12), primaryMat);
    aL.position.set(-0.04, -0.14, 0);
    aL.rotation.z = 0.24;
    aL.castShadow = true;
    armL.add(aL);
    const aR = aL.clone();
    aR.position.x = 0.04;
    aR.rotation.z = -0.24;
    armR.add(aR);

    const lL = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.24, 8, 12), primaryMat);
    lL.position.set(0, -0.15, 0);
    lL.castShadow = true;
    legL.add(lL);
    const lR = lL.clone();
    legR.add(lR);
    const shoeMat = new THREE.MeshStandardMaterial({ color: 0xf55b00, roughness: 0.25 });
    const sL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.11, 0.34), shoeMat);
    sL.position.set(0, -0.27, 0.08);
    legL.add(sL);
    legR.add(sL.clone());
  } else {
    // 超频机甲（白橙钛灰潮玩机甲）
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.66, 0.46), primaryMat);
    torso.castShadow = true;
    body.add(torso);

    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.06, 18), new THREE.MeshStandardMaterial({
      color: 0xf55b00,
      emissive: 0xf55b00,
      emissiveIntensity: 1.4,
    }));
    core.rotation.x = Math.PI / 2;
    core.position.set(0, 0.06, 0.24);
    body.add(core);

    const chestTrim = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.14, 0.5), secondaryMat);
    chestTrim.position.y = 0.24;
    body.add(chestTrim);

    const headBox = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.46, 0.48), primaryMat);
    headBox.castShadow = true;
    head.add(headBox);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.1), accentMat);
    visor.position.set(0, 0.03, 0.22);
    head.add(visor);

    for (const sx of [-0.26, 0.26]) {
      const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.28, 10), secondaryMat);
      ear.position.set(sx, 0.26, 0);
      ear.rotation.z = sx < 0 ? 0.28 : -0.28;
      head.add(ear);
    }

    // 机械臂与肩甲
    const sL = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 12), secondaryMat);
    armL.add(sL);
    const aL = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.1, 0.42, 12), primaryMat);
    aL.position.set(-0.04, -0.2, 0);
    aL.rotation.z = 0.2;
    aL.castShadow = true;
    armL.add(aL);

    const sR = sL.clone();
    armR.add(sR);
    const aR = aL.clone();
    aR.position.x = 0.04;
    aR.rotation.z = -0.2;
    armR.add(aR);

    const lL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.36, 0.24), secondaryMat);
    lL.position.set(0, -0.14, 0);
    lL.castShadow = true;
    legL.add(lL);
    legR.add(lL.clone());
    const footL = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.12, 0.38), primaryMat);
    footL.position.set(0, -0.28, 0.08);
    legL.add(footL);
    legR.add(footL.clone());
  }

  // 非机甲角色加亮晶晶大眼睛（盲盒感）
  if (charId !== 'mecha') {
    for (const sx of [-0.12, 0.12]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 12), eyeMat);
      eye.position.set(sx, 0.04, 0.31);
      head.add(eye);
      const specDot = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 8), highlightMat);
      specDot.position.set(sx + 0.02, 0.06, 0.36);
      head.add(specDot);
    }
  }

  // 专属 3D 球拍挂载到右手臂末端
  const racket = createRacketMesh(spec.accentColor);
  racket.position.set(0.08, -0.32, 0.16);
  racket.rotation.set(0.95, 0, -0.3);
  armR.add(racket);

  return { root, body, head, armL, armR, legL, legR, racket };
}

export class CharacterRig {
  public readonly playerIndex: PlayerIndex;
  public readonly root = new THREE.Group();
  public charId: CharacterId = 'penguin';

  private modelContainer = new THREE.Group();
  private proceduralParts: ReturnType<typeof buildProceduralCharacter> | null = null;
  private glbRoot: THREE.Object3D | null = null;
  private glbAnimPivot: THREE.Group | null = null;
  private glbRacketPivot: THREE.Group | null = null;
  private glbMixer: THREE.AnimationMixer | null = null;
  private glbActions = new Map<string, THREE.AnimationAction>();
  private glbRacket: THREE.Group | null = null;
  private activeAnim: AnimStateKey = 'Idle';
  private animTimer = 0;

  // 状态视觉件
  private chargeArcMesh: THREE.Mesh;
  private ultHaloMesh: THREE.Mesh;
  private magnetHaloMesh: THREE.Mesh;
  private frozenCubeMesh: THREE.Mesh;
  private starGroup = new THREE.Group();
  private shockArcGroup = new THREE.Group();
  private heatPips: THREE.Mesh[] = [];
  private elapsed = 0;

  // 运行时覆盖
  private racketScaleTarget = 1.0;
  private racketScaleCur = 1.0;

  constructor(playerIndex: PlayerIndex, initialChar: CharacterId) {
    this.playerIndex = playerIndex;
    this.root.add(this.modelContainer);

    // 脚下线性扳机实时力度环
    this.chargeArcMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.68, 0.92, 32),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.9, side: THREE.DoubleSide }),
    );
    this.chargeArcMesh.rotation.x = -Math.PI / 2;
    this.chargeArcMesh.position.y = 0.05;
    this.chargeArcMesh.visible = false;
    this.root.add(this.chargeArcMesh);

    // 满能量专属光环
    this.ultHaloMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.86, 1.08, 36),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
    );
    this.ultHaloMesh.rotation.x = -Math.PI / 2;
    this.ultHaloMesh.position.y = 0.045;
    this.ultHaloMesh.visible = false;
    this.root.add(this.ultHaloMesh);

    // 超频机甲常驻磁吸光环（可视化 +30% 接球半径）
    this.magnetHaloMesh = new THREE.Mesh(
      new THREE.RingGeometry(1.75, 1.92, 48),
      new THREE.MeshBasicMaterial({ color: 0x00d4ff, transparent: true, opacity: 0.35, side: THREE.DoubleSide }),
    );
    this.magnetHaloMesh.rotation.x = -Math.PI / 2;
    this.magnetHaloMesh.position.y = 0.04;
    this.magnetHaloMesh.visible = false;
    this.root.add(this.magnetHaloMesh);

    // 球拍旁常驻 3 格过热热量条
    const pipGeo = new THREE.BoxGeometry(0.18, 0.08, 0.06);
    for (let i = 0; i < 3; i++) {
      const pip = new THREE.Mesh(
        pipGeo,
        new THREE.MeshBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.85 }),
      );
      pip.position.set(-0.22 + i * 0.22, 2.08, 0);
      this.root.add(pip);
      this.heatPips.push(pip);
    }

    // 极寒企鹅必杀：半透明折射大冰块
    this.frozenCubeMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.38, 1.78, 1.38),
      new THREE.MeshPhysicalMaterial({
        color: 0x7dd3fc,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.25,
        roughness: 0.08,
        metalness: 0.05,
        transmission: 0.5,
        transparent: true,
        opacity: 0.62,
      }),
    );
    this.frozenCubeMesh.position.y = 0.92;
    this.frozenCubeMesh.visible = false;
    this.root.add(this.frozenCubeMesh);

    // 狂狮大招贴墙晕眩立体金星
    const starMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), starMat);
      star.position.set(Math.cos(a) * 0.45, 0, Math.sin(a) * 0.45);
      this.starGroup.add(star);
    }
    this.starGroup.position.y = 1.95;
    this.starGroup.visible = false;
    this.root.add(this.starGroup);

    // 机甲大招触电青色电弧
    const arcMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
    for (let i = 0; i < 5; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.45 + (i % 2) * 0.14, 0.025, 6, 16), arcMat);
      ring.position.y = 0.4 + i * 0.26;
      ring.rotation.set(Math.random() * 1.4, Math.random() * 1.4, 0);
      this.shockArcGroup.add(ring);
    }
    this.shockArcGroup.visible = false;
    this.root.add(this.shockArcGroup);

    this.setCharacter(initialChar);
  }

  public setCharacter(charId: CharacterId): void {
    this.charId = charId;
    this.modelContainer.clear();
    this.glbRoot = null;
    this.glbAnimPivot = null;
    this.glbRacketPivot = null;
    this.glbMixer = null;
    this.glbActions.clear();
    this.glbRacket = null;

    this.proceduralParts = buildProceduralCharacter(charId);
    this.modelContainer.add(this.proceduralParts.root);
    this.magnetHaloMesh.visible = charId === 'mecha';
  }

  public attachGlbModel(gltfScene: THREE.Object3D, animations: THREE.AnimationClip[], charId: CharacterId): void {
    if (this.charId !== charId) return;
    const cloned = gltfScene.clone(true);

    // 自动归一化身高至 1.65，脚底对齐 y = 0
    const box = new THREE.Box3().setFromObject(cloned);
    const size = new THREE.Vector3();
    box.getSize(size);
    const height = Math.max(0.1, size.y);
    const scale = 1.65 / height;
    cloned.scale.setScalar(scale);
    cloned.updateMatrixWorld(true);
    const scaledBox = new THREE.Box3().setFromObject(cloned);
    const center = new THREE.Vector3();
    scaledBox.getCenter(center);
    cloned.position.x -= center.x;
    cloned.position.z -= center.z;
    cloned.position.y -= scaledBox.min.y;

    cloned.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (m && (m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
            const sm = m as THREE.MeshStandardMaterial;
            sm.envMapIntensity = 0.55;
            sm.side = THREE.DoubleSide; // 兼容切片边缘薄片面
          }
        }
      }
    });

    const animPivot = new THREE.Group();
    animPivot.add(cloned);

    // 查找标准挂点并挂接独立球拍枢轴，便于静态 .glb 完整左右挥拍
    const racket = createRacketMesh(CHARACTERS[charId].accentColor);
    const racketPivot = new THREE.Group();
    const socketR = cloned.getObjectByName('Socket_Racket_R');
    if (socketR) {
      socketR.add(racket);
    } else {
      const [rx, ry, rz] = RACKET_REST_OFFSETS[charId];
      racketPivot.position.set(rx, ry, rz);
      racket.position.set(0.03, -0.06, 0.06);
      racket.rotation.set(0.85, 0, -0.2);
      racketPivot.add(racket);
      animPivot.add(racketPivot);
    }

    this.modelContainer.clear();
    this.proceduralParts = null;
    this.glbRoot = cloned;
    this.glbAnimPivot = animPivot;
    this.glbRacketPivot = racketPivot;
    this.glbRacket = racket;
    this.modelContainer.add(animPivot);

    if (animations.length > 0) {
      this.glbMixer = new THREE.AnimationMixer(cloned);
      for (const clip of animations) {
        this.glbActions.set(clip.name, this.glbMixer.clipAction(clip));
      }
    }
  }

  public playAnim(state: AnimStateKey, duration = 0.28): void {
    this.activeAnim = state;
    this.animTimer = duration;
    if (this.glbMixer && this.glbActions.has(state)) {
      const next = this.glbActions.get(state)!;
      for (const act of this.glbActions.values()) {
        if (act !== next) act.fadeOut(0.08);
      }
      next.reset().fadeIn(0.08).play();
    }
  }

  public setRacketScale(scale: number): void {
    this.racketScaleTarget = scale;
  }

  public updateVisuals(
    dt: number,
    moveLen: number,
    chargeSide: 'left' | 'right' | 'dual' | null,
    chargeDepth: number,
    ultReady: boolean,
    heat: number,
    overheated: boolean,
    frozen: boolean,
    hitWall: boolean,
    shocked: boolean,
  ): void {
    this.elapsed += dt;
    this.racketScaleCur += (this.racketScaleTarget - this.racketScaleCur) * Math.min(1, dt * 12);

    if (this.animTimer > 0) {
      this.animTimer = Math.max(0, this.animTimer - dt);
      if (this.animTimer === 0 && !frozen && !hitWall && !shocked) {
        this.activeAnim = moveLen > 0.15 ? 'Run' : 'Idle';
      }
    } else if (!frozen && !hitWall && !shocked) {
      if (chargeSide === 'dual') this.activeAnim = 'Block';
      else if (chargeSide === 'left') this.activeAnim = 'Charge_L';
      else if (chargeSide === 'right') this.activeAnim = 'Charge_R';
      else this.activeAnim = moveLen > 0.15 ? 'Run' : 'Idle';
    }

    // 脚下线性扳机力度弧（青蓝 30%~65% / 橙红 ≥85%）
    if (chargeSide !== null && chargeDepth > 0.1) {
      this.chargeArcMesh.visible = true;
      const s = 0.72 + chargeDepth * 0.65;
      this.chargeArcMesh.scale.set(s, 1, s);
      const mat = this.chargeArcMesh.material as THREE.MeshBasicMaterial;
      if (chargeDepth >= 0.85) mat.color.setHex(0xf55b00);
      else if (chargeDepth >= 0.3) mat.color.setHex(0x22d3ee);
      else mat.color.setHex(0xe2e8f0);
      mat.opacity = 0.45 + chargeDepth * 0.5;
    } else {
      this.chargeArcMesh.visible = false;
    }

    // 满能量脚下光环
    this.ultHaloMesh.visible = ultReady;
    if (ultReady) {
      const pulse = 1 + Math.sin(this.elapsed * 8) * 0.08;
      this.ultHaloMesh.scale.set(pulse, 1, pulse);
    }

    // 机甲磁吸光环微旋
    if (this.magnetHaloMesh.visible) {
      const pulse = 1 + Math.sin(this.elapsed * 3.5) * 0.03;
      this.magnetHaloMesh.scale.set(pulse, 1, pulse);
    }

    // 3 格过热热量条
    for (let i = 0; i < 3; i++) {
      const mat = this.heatPips[i].material as THREE.MeshBasicMaterial;
      if (overheated) {
        mat.color.setHex(Math.sin(this.elapsed * 18) > 0 ? 0xef4444 : 0x111827);
        mat.opacity = 0.98;
      } else if (i < heat) {
        mat.color.setHex(i === 2 ? 0xef4444 : 0xf97316);
        mat.opacity = 0.95;
      } else {
        mat.color.setHex(0x334155);
        mat.opacity = 0.45;
      }
    }

    // 冰块 / 金星 / 触电特效
    this.frozenCubeMesh.visible = frozen;
    this.starGroup.visible = hitWall;
    if (hitWall) {
      this.starGroup.rotation.y += dt * 6;
    }
    this.shockArcGroup.visible = shocked;
    if (shocked) {
      this.shockArcGroup.rotation.y += dt * 16;
      this.modelContainer.position.x = (Math.random() - 0.5) * 0.14;
      this.modelContainer.position.y = Math.abs(Math.sin(this.elapsed * 34)) * 0.24;
    } else {
      this.modelContainer.position.x = 0;
      this.modelContainer.position.y = 0;
    }

    // 驱动 GLB 骨骼或程序化潮玩骨骼姿态
    if (this.glbMixer) {
      this.glbMixer.update(dt);
    }
    if (this.glbRacket) {
      this.glbRacket.scale.setScalar(this.racketScaleCur);
      this.glbRacket.visible = !shocked;
    }
    if (this.glbAnimPivot && !this.proceduralParts) {
      const pv = this.glbAnimPivot;
      const rp = this.glbRacketPivot;
      const lerpG = Math.min(1, dt * 16);
      pv.position.y += (Math.sin(this.elapsed * 2.8) * 0.025 - pv.position.y) * lerpG;
      pv.rotation.x += (0 - pv.rotation.x) * lerpG;
      pv.rotation.y += (0 - pv.rotation.y) * lerpG;
      pv.rotation.z += (0 - pv.rotation.z) * lerpG;
      pv.scale.set(1, 1 + Math.sin(this.elapsed * 2.8) * 0.015, 1);

      if (rp) {
        const [rx, ry, rz] = RACKET_REST_OFFSETS[this.charId];
        rp.rotation.set(0, 0, 0);
        rp.position.set(rx, ry, rz);
      }

      switch (this.activeAnim) {
        case 'Run': {
          const s = Math.sin(this.elapsed * 14);
          pv.position.y = Math.abs(s) * 0.15;
          pv.rotation.x = 0.14;
          pv.rotation.z = Math.cos(this.elapsed * 14) * 0.09;
          pv.scale.set(1 + (1 - Math.abs(s)) * 0.05, 1 - (1 - Math.abs(s)) * 0.04, 1);
          break;
        }
        case 'Charge_L': {
          pv.position.y = -0.05;
          pv.rotation.y = 0.42;
          pv.scale.set(1.06, 0.92, 1.06);
          if (rp) {
            rp.position.set(-0.48, 0.86, 0.12);
            rp.rotation.set(-0.25, 0.85, 0.65);
          }
          break;
        }
        case 'Charge_R': {
          pv.position.y = -0.05;
          pv.rotation.y = -0.42;
          pv.scale.set(1.06, 0.92, 1.06);
          if (rp) {
            rp.position.set(0.55, 0.86, 0.08);
            rp.rotation.set(-0.2, -0.85, -0.65);
          }
          break;
        }
        case 'Swing_L': {
          pv.rotation.y = -0.58;
          pv.rotation.z = 0.16;
          if (rp) {
            rp.position.set(-0.25, 0.92, 0.45);
            rp.rotation.set(-1.1, -0.9, 0.85);
          }
          break;
        }
        case 'Swing_R': {
          pv.rotation.y = 0.58;
          pv.rotation.z = -0.16;
          if (rp) {
            rp.position.set(0.32, 0.92, 0.45);
            rp.rotation.set(-1.15, 0.9, -0.85);
          }
          break;
        }
        case 'Block': {
          pv.position.y = -0.06;
          pv.scale.set(1.06, 0.94, 1.04);
          if (rp) {
            rp.position.set(0.0, 0.82, 0.46);
            rp.rotation.set(-0.4, 0, Math.PI * 0.45);
          }
          break;
        }
        case 'Dive_MissHand': {
          pv.position.y = 0.08;
          pv.rotation.z = 0.58;
          if (rp) rp.rotation.set(-1.35, 0, -0.9);
          break;
        }
        case 'Frozen': {
          pv.rotation.z = 0.18;
          break;
        }
        case 'HitWall': {
          pv.rotation.x = -0.32;
          pv.scale.set(1.18, 0.88, 0.55);
          break;
        }
        case 'Shock': {
          pv.rotation.y = Math.sin(this.elapsed * 42) * 0.2;
          break;
        }
        case 'Win': {
          const j = Math.abs(Math.sin(this.elapsed * 9));
          pv.position.y = j * 0.42;
          pv.scale.set(1 - j * 0.04, 1 + j * 0.08, 1 - j * 0.04);
          if (rp) rp.rotation.set(-0.85, 0, -0.45);
          break;
        }
        default:
          break;
      }
      return;
    }

    // 程序化多部件潮玩动作
    const p = this.proceduralParts;
    if (!p) return;
    p.racket.scale.setScalar(this.racketScaleCur);
    p.racket.visible = !shocked;

    // 默认姿态复位
    const lerp = Math.min(1, dt * 16);
    p.body.position.y += (0.72 + Math.sin(this.elapsed * 3.1) * 0.028 - p.body.position.y) * lerp;
    p.body.rotation.set(0, 0, 0);
    p.armL.rotation.set(0, 0, 0);
    p.armR.rotation.set(0, 0, 0);
    p.legL.rotation.set(0, 0, 0);
    p.legR.rotation.set(0, 0, 0);
    p.racket.rotation.set(0.95, 0, -0.3);

    switch (this.activeAnim) {
      case 'Run': {
        const s = Math.sin(this.elapsed * 14);
        p.body.position.y = 0.74 + Math.abs(s) * 0.12;
        p.body.rotation.x = 0.18;
        p.legL.rotation.x = s * 0.65;
        p.legR.rotation.x = -s * 0.65;
        p.armL.rotation.x = -s * 0.45;
        p.armR.rotation.x = s * 0.35;
        break;
      }
      case 'Charge_L': {
        p.body.rotation.y = 0.48;
        p.armR.rotation.set(-0.2, 0.9, -0.5);
        p.body.position.y = 0.67;
        break;
      }
      case 'Charge_R': {
        p.body.rotation.y = -0.52;
        p.armR.rotation.set(-0.15, -0.75, -0.8);
        p.body.position.y = 0.67;
        break;
      }
      case 'Swing_L': {
        p.body.rotation.y = -0.75;
        p.armR.rotation.set(-1.15, -0.8, 0.45);
        p.racket.rotation.set(1.25, 0.2, 0.2);
        break;
      }
      case 'Swing_R': {
        p.body.rotation.y = 0.72;
        p.armR.rotation.set(-1.25, 0.7, -0.55);
        p.racket.rotation.set(1.25, -0.2, -0.2);
        break;
      }
      case 'Block': {
        p.body.position.y = 0.65;
        p.armL.rotation.set(-1.1, 0.5, 0.2);
        p.armR.rotation.set(-1.1, -0.5, -0.2);
        p.racket.rotation.set(0.3, 0, 0);
        break;
      }
      case 'Dive_MissHand': {
        // 错手劈叉滑稽救球
        p.body.position.y = 0.48;
        p.body.rotation.z = 0.62;
        p.legL.rotation.z = 0.95;
        p.legR.rotation.z = -0.95;
        p.armR.rotation.set(-1.4, 0, -1.0);
        break;
      }
      case 'Frozen': {
        p.body.rotation.z = 0.28;
        p.armR.rotation.z = -1.2;
        break;
      }
      case 'HitWall': {
        // 大字贴墙定格滑落
        p.body.rotation.x = -0.25;
        p.armL.rotation.z = 1.4;
        p.armR.rotation.z = -1.4;
        p.legL.rotation.z = 0.65;
        p.legR.rotation.z = -0.65;
        break;
      }
      case 'Win': {
        const j = Math.abs(Math.sin(this.elapsed * 9));
        p.body.position.y = 0.75 + j * 0.45;
        p.armL.rotation.z = 2.4;
        p.armR.rotation.z = -2.4;
        break;
      }
      default:
        break;
    }
  }
}

export class ModelRepository {
  private loader = new GLTFLoader();
  private draco = new DRACOLoader();
  public loadedMap: Record<CharacterId, boolean> = {
    penguin: false,
    lion: false,
    mecha: false,
  };
  private cache = new Map<CharacterId, { scene: THREE.Object3D; animations: THREE.AnimationClip[] }>();

  constructor() {
    this.draco.setDecoderPath('./assets/draco/');
    this.loader.setDRACOLoader(this.draco);
  }

  public async preloadAvailable(onLoaded?: (charId: CharacterId) => void): Promise<void> {
    try {
      const resp = await fetch('./assets/models/manifest.json', { cache: 'no-store' });
      if (!resp.ok) return;
      const manifest = (await resp.json()) as { models?: string[] };
      const list = manifest.models ?? [];
      for (const charId of ['penguin', 'lion', 'mecha'] as CharacterId[]) {
        const filename = `${charId}.glb`;
        if (!list.includes(filename)) continue;
        this.loader.load(
          `./assets/models/${filename}`,
          (gltf) => {
            this.cache.set(charId, { scene: gltf.scene, animations: gltf.animations });
            this.loadedMap[charId] = true;
            onLoaded?.(charId);
          },
          undefined,
          () => {
            // 保持程序化潮玩模型兜底，不抛未捕获错误
          },
        );
      }
    } catch {
      // 无外部模型清单时静默走程序化潮玩模型
    }
  }

  public applyIfLoaded(rig: CharacterRig): void {
    const cached = this.cache.get(rig.charId);
    if (cached) {
      rig.attachGlbModel(cached.scene, cached.animations, rig.charId);
    }
  }
}
