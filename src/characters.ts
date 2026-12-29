import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { AnimStateKey, CHARACTER_ORDER, CHARACTERS, CharacterId, PlayerIndex } from './types';

// 通用公开动作库（Mesh2Motion / Quaternius / Mixamo / 混元）Clip 名称模糊映射表
const ANIM_ALIAS_MAP: Record<AnimStateKey, string[]> = {
  Idle: ['Idle', 'idle', 'Standing', 'Breath', 'Wait', 'Idle_Neutral', 'Combat_Idle'],
  Run: ['Run', 'run', 'Jog', 'Sprint', 'Walk', 'Locomotion', 'FastRun'],
  ServeToss: ['ServeToss', 'Throw', 'Cast', 'Jump', 'Serve'],
  Charge_L: ['Charge_L', 'Guard', 'Prepare', 'Idle'],
  Charge_R: ['Charge_R', 'Charge', 'Prepare', 'Idle'],
  Swing_L: ['Swing_L', 'Slash', 'Attack_1', 'Attack', 'Forehand', 'Punch_L', 'Swing'],
  Swing_R: ['Swing_R', 'HeavyAttack', 'Attack_2', 'Slash', 'Attack', 'Backhand', 'Smash', 'Swing'],
  Block: ['Block', 'Guard', 'Defend', 'Parry'],
  PerfectParry: ['PerfectParry', 'Parry', 'Slash', 'Counter', 'Attack_2', 'Swing_R'],
  UltCharge: ['UltCharge', 'PowerUp', 'Charge', 'Cast', 'Spell'],
  Frozen: ['Frozen', 'Idle'],
  HitWall: ['HitWall', 'Hit', 'Damage', 'Impact', 'Knockback', 'Fall', 'Death'],
  Shock: ['Shock', 'Hit', 'Stun', 'Electric'],
  Dive_MissHand: ['Dive_MissHand', 'Hit', 'Damage', 'Dive', 'Stumble'],
  Win: ['Win', 'Victory', 'Cheer', 'Wave', 'Celebrate', 'Dance', 'Emote'],
};

const RIGHT_HAND_BONE_RE = /(socket_racket_r|mixamorig:?righthand|right.?hand|hand[._-]?r\b|wrist[._-]?r\b|r_hand)/i;

const RACKET_REST_OFFSETS: Record<CharacterId, [number, number, number]> = {
  penguin: [0.42, 0.66, 0.16],
  lion: [0.48, 0.68, 0.24],
  mecha: [0.38, 0.56, 0.14],
  frog: [0.44, 0.66, 0.16],
  whale: [0.42, 0.62, 0.18],
};

// 骨骼挂拍（Socket_Racket_R）逐角色精细缩放与握点偏移
const GLB_SOCKET_RACKET_TUNE: Record<
  CharacterId,
  { scale: number; offset: [number, number, number]; rot: [number, number, number] }
> = {
  // 正 rotation.z 向外侧(-X)展开避开脸/耳罩/长发；负 x 偏移确保背面视角球拍完整露出
  mecha: { scale: 0.72, offset: [-0.11, 0.04, 0.05], rot: [0.35, -0.15, 0.48] },
  lion: { scale: 0.68, offset: [-0.10, 0.02, 0.02], rot: [0.42, -0.22, 0.56] },
  penguin: { scale: 0.72, offset: [0.03, 0.025, 0.02], rot: [0.34, 0.08, -0.22] },
  frog: { scale: 0.72, offset: [-0.03, 0.02, 0.04], rot: [0.22, -0.18, 0.56] },
  whale: { scale: 0.64, offset: [-0.055, 0.025, 0.055], rot: [0.20, -0.20, 0.56] },
};

function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  g.addColorStop(0, 'rgba(3, 8, 18, 0.68)');
  g.addColorStop(0.55, 'rgba(3, 8, 18, 0.34)');
  g.addColorStop(1, 'rgba(3, 8, 18, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

interface FlashMatEntry {
  mat: THREE.MeshStandardMaterial;
  baseEmissive: THREE.Color;
  baseIntensity: number;
}

function createRacketMesh(accentHex: number): THREE.Group {
  const g = new THREE.Group();
  const handle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.038, 0.42, 12),
    new THREE.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.62, metalness: 0.18 }),
  );
  handle.position.y = 0.21;
  g.add(handle);

  const gripCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.044, 0.040, 0.055, 12),
    new THREE.MeshStandardMaterial({ color: accentHex, emissive: accentHex, emissiveIntensity: 0.22, roughness: 0.35 }),
  );
  gripCap.position.y = 0.02;
  g.add(gripCap);

  const throat = new THREE.Mesh(
    new THREE.ConeGeometry(0.10, 0.22, 10),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.34, metalness: 0.58 }),
  );
  throat.rotation.x = Math.PI;
  throat.scale.set(1, 1, 0.32);
  throat.position.y = 0.5;
  g.add(throat);

  // 深碳灰金属拍框底 + 亮色外涂装圈
  const frameBase = new THREE.Mesh(
    new THREE.TorusGeometry(0.275, 0.024, 12, 32),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.32, metalness: 0.68 }),
  );
  frameBase.scale.set(0.86, 1.15, 1.0);
  frameBase.position.y = 0.85;
  frameBase.castShadow = true;
  g.add(frameBase);

  const frameAccent = new THREE.Mesh(
    new THREE.TorusGeometry(0.285, 0.011, 10, 32),
    new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.28, metalness: 0.45 }),
  );
  frameAccent.scale.set(0.86, 1.15, 1.0);
  frameAccent.position.y = 0.85;
  g.add(frameAccent);

  // 拍面网格弦
  const stringMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.58 });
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
  torsoGroup: THREE.Group;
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

  const torsoGroup = new THREE.Group();
  body.add(torsoGroup);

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
    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 20), primaryMat);
    torso.scale.set(1.0, 1.15, 0.92);
    torso.castShadow = true;
    torsoGroup.add(torso);

    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.34, 20, 16), secondaryMat);
    belly.position.set(0, -0.02, 0.19);
    belly.scale.set(0.9, 1.02, 0.65);
    torsoGroup.add(belly);

    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.075, 12, 24), accentMat);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 0.34;
    torsoGroup.add(scarf);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.34, 0.06), accentMat);
    tail.position.set(0.24, 0.18, 0.26);
    tail.rotation.z = -0.22;
    torsoGroup.add(tail);

    const headBall = new THREE.Mesh(new THREE.SphereGeometry(0.35, 24, 20), primaryMat);
    headBall.castShadow = true;
    head.add(headBall);

    const faceMask = new THREE.Mesh(new THREE.SphereGeometry(0.28, 20, 16), secondaryMat);
    faceMask.position.set(0, -0.03, 0.14);
    faceMask.scale.set(0.98, 0.86, 0.62);
    head.add(faceMask);

    const beak = new THREE.Mesh(
      new THREE.ConeGeometry(0.11, 0.22, 14),
      new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.3 }),
    );
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, -0.04, 0.36);
    head.add(beak);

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

    const footMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.32 });
    const fL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.34), footMat);
    fL.position.set(0, -0.27, 0.09);
    legL.add(fL);
    const fR = fL.clone();
    legR.add(fR);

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
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.38, 12, 20), primaryMat);
    torso.castShadow = true;
    torsoGroup.add(torso);

    const chest = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 14), secondaryMat);
    chest.position.set(0, 0.02, 0.2);
    chest.scale.set(0.95, 1.05, 0.55);
    torsoGroup.add(chest);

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

    const headband = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.045, 10, 24), accentMat);
    headband.rotation.x = Math.PI / 2 - 0.1;
    headband.position.y = 0.16;
    head.add(headband);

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
  } else if (charId === 'frog') {
    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.42, 20, 18), primaryMat);
    torso.scale.set(1.05, 1.0, 0.92);
    torso.castShadow = true;
    torsoGroup.add(torso);
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 14), secondaryMat);
    belly.position.set(0, -0.04, 0.2);
    belly.scale.set(0.95, 1.0, 0.55);
    torsoGroup.add(belly);
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.28 });
    for (const side of [-1, 1]) {
      const brow = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), eyeMat);
      brow.position.set(side * 0.2, 0.28, 0.14);
      head.add(brow);
    }
  } else if (charId === 'whale') {
    const torso = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.78, 18), primaryMat);
    torso.castShadow = true;
    torsoGroup.add(torso);
    const apron = new THREE.Mesh(new THREE.SphereGeometry(0.26, 14, 12), secondaryMat);
    apron.position.set(0, -0.04, 0.22);
    apron.scale.set(0.9, 1.0, 0.5);
    torsoGroup.add(apron);
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.42, 10), primaryMat);
    fin.position.set(0, -0.18, -0.34);
    fin.rotation.x = -0.9;
    torsoGroup.add(fin);
  } else {
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.66, 0.46), primaryMat);
    torso.castShadow = true;
    torsoGroup.add(torso);

    const core = new THREE.Mesh(
      new THREE.CylinderGeometry(0.13, 0.13, 0.06, 18),
      new THREE.MeshStandardMaterial({
        color: 0xf55b00,
        emissive: 0xf55b00,
        emissiveIntensity: 1.4,
      }),
    );
    core.rotation.x = Math.PI / 2;
    core.position.set(0, 0.06, 0.24);
    torsoGroup.add(core);

    const chestTrim = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.14, 0.5), secondaryMat);
    chestTrim.position.y = 0.24;
    torsoGroup.add(chestTrim);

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

  const racket = createRacketMesh(spec.accentColor);
  racket.position.set(0.08, -0.32, 0.16);
  racket.rotation.set(0.95, 0, -0.3);
  armR.add(racket);

  return { root, body, torsoGroup, head, armL, armR, legL, legR, racket };
}

function buildAimArrowGroup(colorHex: number): THREE.Group {
  const g = new THREE.Group();
  g.position.y = 0.048;

  const arc = new THREE.Mesh(
    new THREE.RingGeometry(1.08, 1.2, 32, 1, -Math.PI * 0.48, Math.PI * 0.96),
    new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  arc.rotation.x = -Math.PI / 2;
  arc.rotation.z = -Math.PI / 2;
  arc.renderOrder = 2;
  g.add(arc);

  const pointer = new THREE.Group();
  pointer.name = 'aim_pointer';
  g.add(pointer);

  const shaft = new THREE.Mesh(
    new THREE.PlaneGeometry(0.18, 1.7),
    new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  shaft.rotation.x = -Math.PI / 2;
  shaft.position.z = 2.15;
  shaft.renderOrder = 2;
  pointer.add(shaft);

  const arrowShape = new THREE.Shape();
  arrowShape.moveTo(0, 0.5);
  arrowShape.lineTo(-0.4, -0.16);
  arrowShape.lineTo(0, 0.02);
  arrowShape.lineTo(0.4, -0.16);
  arrowShape.closePath();
  const tipGeo = new THREE.ShapeGeometry(arrowShape);
  const tipMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.95,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const tip = new THREE.Mesh(tipGeo, tipMat);
  tip.rotation.x = Math.PI / 2;
  tip.position.z = 3.22;
  tip.renderOrder = 2;
  pointer.add(tip);

  const innerTip = new THREE.Mesh(
    tipGeo,
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  innerTip.rotation.x = Math.PI / 2;
  innerTip.scale.set(0.55, 0.55, 1);
  innerTip.position.set(0, 0.004, 3.22);
  innerTip.renderOrder = 2;
  pointer.add(innerTip);

  g.visible = false;
  return g;
}

function buildUltPillarGroup(): { group: THREE.Group; outerMat: THREE.MeshBasicMaterial; ringMat: THREE.MeshBasicMaterial } {
  const group = new THREE.Group();
  const outerMat = new THREE.MeshBasicMaterial({
    color: 0x00d4ff,
    transparent: true,
    opacity: 0.34,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const outer = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.25, 6.2, 24, 1, true), outerMat);
  outer.position.y = 3.1;
  group.add(outer);

  const inner = new THREE.Mesh(
    new THREE.CylinderGeometry(0.45, 0.65, 6.2, 18, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.32,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  inner.position.y = 3.1;
  group.add(inner);

  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x00d4ff,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const baseRing = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.48, 32), ringMat);
  baseRing.rotation.x = -Math.PI / 2;
  baseRing.position.y = 0.06;
  group.add(baseRing);

  group.visible = false;
  return { group, outerMat, ringMat };
}

function buildMechaHoloScope(): THREE.Group {
  const group = new THREE.Group();
  group.position.set(0, 1.26, 1.48);

  const cyanMat = new THREE.MeshBasicMaterial({
    color: 0x00d4ff,
    transparent: true,
    opacity: 0.88,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const brightMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.95,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const hexRing = new THREE.Mesh(new THREE.RingGeometry(0.86, 0.96, 6), cyanMat);
  hexRing.name = 'holo_outer';
  group.add(hexRing);

  const innerRing = new THREE.Mesh(new THREE.RingGeometry(0.44, 0.5, 24), brightMat);
  innerRing.name = 'holo_inner';
  group.add(innerRing);

  for (const [x, y, w, h] of [
    [-0.68, 0, 0.34, 0.04],
    [0.68, 0, 0.34, 0.04],
    [0, -0.68, 0.04, 0.34],
    [0, 0.68, 0.04, 0.34],
  ]) {
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(w, h), brightMat);
    bar.position.set(x, y, 0.01);
    group.add(bar);
  }

  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const hBar = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.055), cyanMat);
      hBar.position.set(sx * 0.92, sy * 1.05, 0.01);
      group.add(hBar);
      const vBar = new THREE.Mesh(new THREE.PlaneGeometry(0.055, 0.32), cyanMat);
      vBar.position.set(sx * 1.05, sy * 0.92, 0.01);
      group.add(vBar);
    }
  }

  group.visible = false;
  return group;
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
  private glbRacketAttachedToSocket = false;
  private glbInvModelScale = 1;
  private activeAnim: AnimStateKey = 'Idle';
  private animTimer = 0;

  // 受击瞬闪材质缓存
  private flashMaterials: FlashMatEntry[] = [];
  private hitFlashTimer = 0;
  private hitFlashColor = new THREE.Color(0xffffff);

  // 状态视觉件
  private chargeArcMesh: THREE.Mesh;
  private ultHaloMesh: THREE.Mesh;
  private magnetHaloMesh: THREE.Mesh;
  private frogDiveHaloMesh: THREE.Mesh;
  private diveLeanTimer = 0;
  private diveLeanDur = 0.46;
  private diveLeanDirX = 0;
  private diveLeanDirZ = 0;
  private aimArrowGroup: THREE.Group;
  private aimPointerGroup: THREE.Object3D | null = null;
  private ultPillar: ReturnType<typeof buildUltPillarGroup>;
  private mechaHoloScope: THREE.Group;
  private frozenCubeMesh: THREE.Mesh;
  private burnFlameGroup = new THREE.Group();
  private starGroup = new THREE.Group();
  private shockArcGroup = new THREE.Group();
  private elapsed = 0;

  // 运行时覆盖（支持超频乱斗同类卡牌线性叠加）
  private racketScaleTarget = 1.0;
  private racketScaleCur = 1.0;
  private fpvBodyHidden = false;

  constructor(playerIndex: PlayerIndex, initialChar: CharacterId) {
    this.playerIndex = playerIndex;
    this.root.add(this.modelContainer);

    // 脚底深色柔和接地阴影（Contact AO，防角色在准备页与场地上发飘）
    const blobShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.68, 28),
      new THREE.MeshBasicMaterial({
        map: createContactShadowTexture(),
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      }),
    );
    blobShadow.rotation.x = -Math.PI / 2;
    blobShadow.position.y = 0.018;
    blobShadow.renderOrder = 2;
    this.root.add(blobShadow);

    // 脚下线性扳机实时力度环
    this.chargeArcMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.68, 0.92, 32),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.9, side: THREE.DoubleSide }),
    );
    this.chargeArcMesh.rotation.x = -Math.PI / 2;
    this.chargeArcMesh.position.y = 0.05;
    this.chargeArcMesh.visible = false;
    this.root.add(this.chargeArcMesh);

    // 脚下 180° 发光指向箭头
    this.aimArrowGroup = buildAimArrowGroup(playerIndex === 0 ? 0x00d4ff : 0xf55b00);
    this.aimPointerGroup = this.aimArrowGroup.getObjectByName('aim_pointer') ?? null;
    this.root.add(this.aimArrowGroup);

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

    // 奶蛙飞扑就绪绿色光环
    this.frogDiveHaloMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1.12, 36),
      new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.62, side: THREE.DoubleSide }),
    );
    this.frogDiveHaloMesh.rotation.x = -Math.PI / 2;
    this.frogDiveHaloMesh.position.y = 0.042;
    this.frogDiveHaloMesh.visible = false;
    this.root.add(this.frogDiveHaloMesh);

    // 必杀聚能光柱 + 超频机甲全息瞄准框
    this.ultPillar = buildUltPillarGroup();
    this.root.add(this.ultPillar.group);
    this.mechaHoloScope = buildMechaHoloScope();
    this.root.add(this.mechaHoloScope);

    // 极寒企鹅必杀未精确接中：半透明折射大冰块
    this.frozenCubeMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.42, 1.82, 1.42),
      new THREE.MeshPhysicalMaterial({
        color: 0x7dd3fc,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.35,
        roughness: 0.08,
        metalness: 0.05,
        transmission: 0.5,
        transparent: true,
        opacity: 0.66,
      }),
    );
    this.frozenCubeMesh.position.y = 0.94;
    this.frozenCubeMesh.visible = false;
    this.root.add(this.frozenCubeMesh);

    // 烈焰墨墨姬必杀未精确接中：周身灼烧跳动火焰环
    const flameMatOuter = new THREE.MeshBasicMaterial({
      color: 0xf55b00,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const flameMatInner = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.16, 0.52 + (i % 2) * 0.18, 7),
        i % 2 === 0 ? flameMatOuter : flameMatInner,
      );
      cone.position.set(Math.cos(a) * 0.56, 0.55 + (i % 3) * 0.28, Math.sin(a) * 0.56);
      this.burnFlameGroup.add(cone);
    }
    this.burnFlameGroup.visible = false;
    this.root.add(this.burnFlameGroup);

    // 烈焰墨墨姬大招贴墙晕眩立体金星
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

    // 超频机甲大招触电青色电弧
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

  private collectFlashMaterials(obj: THREE.Object3D): void {
    this.flashMaterials = [];
    const seen = new Set<THREE.MeshStandardMaterial>();
    obj.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (m && (m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const sm = m as THREE.MeshStandardMaterial;
          if (!seen.has(sm)) {
            seen.add(sm);
            this.flashMaterials.push({
              mat: sm,
              baseEmissive: sm.emissive.clone(),
              baseIntensity: sm.emissiveIntensity,
            });
          }
        }
      }
    });
  }

  public triggerHitFlash(colorHex = 0xffffff, duration = 0.06): void {
    this.hitFlashColor.setHex(colorHex);
    this.hitFlashTimer = Math.max(this.hitFlashTimer, duration);
  }

  // 第一视角必杀特写期间隐藏易遮挡镜头的角色头部/躯干，保留前景持拍与必杀光效
  public setFpvBodyHidden(hidden: boolean): void {
    this.fpvBodyHidden = hidden;
    if (this.glbRoot && !this.glbRacketAttachedToSocket) {
      this.glbRoot.visible = !hidden;
    }
    if (this.proceduralParts) {
      this.proceduralParts.head.visible = !hidden;
      this.proceduralParts.torsoGroup.visible = !hidden;
      this.proceduralParts.legL.visible = !hidden;
      this.proceduralParts.legR.visible = !hidden;
      this.proceduralParts.armL.visible = !hidden;
    }
  }

  public setAimArrow(visible: boolean, targetX = 0, targetZ = 0, playerX = 0, playerZ = 0): void {
    this.aimArrowGroup.visible = visible;
    if (!visible || !this.aimPointerGroup) return;
    const dxWorld = targetX - playerX;
    const dzWorld = targetZ - playerZ;
    const forwardDist = Math.max(0.4, this.playerIndex === 0 ? -dzWorld : dzWorld);
    const localX = this.playerIndex === 0 ? -dxWorld : dxWorld;
    const angle = Math.max(-Math.PI * 0.46, Math.min(Math.PI * 0.46, Math.atan2(localX, forwardDist)));
    this.aimPointerGroup.rotation.y = angle;
    const stretch = 0.92 + Math.min(0.28, Math.hypot(dxWorld, dzWorld) * 0.016);
    this.aimPointerGroup.scale.set(1, 1, stretch);
  }

  public getRacketWorldPosition(out = new THREE.Vector3()): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    if (this.glbRacket) {
      out.set(0, 0.78, 0);
      return this.glbRacket.localToWorld(out);
    }
    if (this.proceduralParts?.racket) {
      out.set(0, 0.78, 0);
      return this.proceduralParts.racket.localToWorld(out);
    }
    out.set(0.42, 1.1, 0.25);
    return this.root.localToWorld(out);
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
    this.glbRacketAttachedToSocket = false;
    this.hitFlashTimer = 0;

    this.proceduralParts = buildProceduralCharacter(charId);
    this.proceduralParts.racket.scale.setScalar(this.racketScaleCur);
    this.modelContainer.add(this.proceduralParts.root);
    this.collectFlashMaterials(this.proceduralParts.root);
    this.magnetHaloMesh.visible = charId === 'mecha';
    this.frogDiveHaloMesh.visible = charId === 'frog';
    this.ultPillar.outerMat.color.setHex(CHARACTERS[charId].accentColor);
    this.ultPillar.ringMat.color.setHex(CHARACTERS[charId].accentColor);
    this.setFpvBodyHidden(this.fpvBodyHidden);
  }

  public attachGlbModel(gltfScene: THREE.Object3D, animations: THREE.AnimationClip[], charId: CharacterId): void {
    if (this.charId !== charId) return;
    // 使用 SkeletonUtils.clone 保障带骨 SkinnedMesh 双人同角互不抢骨架
    const cloned = cloneSkinned(gltfScene);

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
      if (mesh.isMesh && mesh.material) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
          // 防止骨骼动画移动顶点超出初始包围盒后被视锥剔除
          mesh.frustumCulled = false;
        }
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map((m) => m.clone());
        } else {
          mesh.material = mesh.material.clone();
        }
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (m && (m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
            const sm = m as THREE.MeshStandardMaterial;
            if (charId === 'whale') {
              // 鲸鱼姬原贴图白裙/皮肤接近纯白，压低高光溢白并拉高粗糙度，恢复腮红与蕾丝褶皱锐度
              sm.color.setHex(0xd4dde8);
              sm.roughness = 0.90;
              sm.metalness = 0.0;
              sm.envMapIntensity = 0.18;
            } else if (charId === 'frog') {
              sm.color.setHex(0xe8eef4);
              sm.roughness = 0.82;
              sm.envMapIntensity = 0.28;
            } else {
              sm.envMapIntensity = 0.34;
            }
            sm.side = THREE.DoubleSide;
          }
        }
      }
    });

    const animPivot = new THREE.Group();
    animPivot.add(cloned);

    const racket = createRacketMesh(CHARACTERS[charId].accentColor);
    racket.scale.setScalar(this.racketScaleCur);
    const racketPivot = new THREE.Group();
    let socketR: THREE.Object3D | null = cloned.getObjectByName('Socket_Racket_R') ?? null;
    if (!socketR) {
      cloned.traverse((obj) => {
        if (!socketR && RIGHT_HAND_BONE_RE.test(obj.name)) {
          socketR = obj;
        }
      });
    }
    if (socketR) {
      // 补偿父级模型缩放并套用逐角色精细挂拍参数
      const tune = GLB_SOCKET_RACKET_TUNE[charId];
      const invParentScale = scale > 0.01 ? 1 / scale : 1;
      this.glbInvModelScale = invParentScale * tune.scale;
      racket.scale.setScalar(this.racketScaleCur * this.glbInvModelScale);
      racket.position.set(
        tune.offset[0] * invParentScale,
        tune.offset[1] * invParentScale,
        tune.offset[2] * invParentScale,
      );
      racket.rotation.set(tune.rot[0], tune.rot[1], tune.rot[2]);
      socketR.add(racket);
      this.glbRacketAttachedToSocket = true;
    } else {
      this.glbInvModelScale = 1;
      const [rx, ry, rz] = RACKET_REST_OFFSETS[charId];
      racketPivot.position.set(rx, ry, rz);
      racket.position.set(0.03, -0.06, 0.06);
      racket.rotation.set(0.85, 0, -0.2);
      racketPivot.add(racket);
      animPivot.add(racketPivot);
      this.glbRacketAttachedToSocket = false;
    }

    this.modelContainer.clear();
    this.proceduralParts = null;
    this.glbRoot = cloned;
    this.glbAnimPivot = animPivot;
    this.glbRacketPivot = racketPivot;
    this.glbRacket = racket;
    this.modelContainer.add(animPivot);
    this.collectFlashMaterials(animPivot);
    this.setFpvBodyHidden(this.fpvBodyHidden);

    this.glbActions.clear();
    if (animations.length > 0) {
      this.glbMixer = new THREE.AnimationMixer(cloned);
      const findClip = (aliases: string[]): THREE.AnimationClip | null => {
        for (const a of aliases) {
          const exact = animations.find((c) => c.name.toLowerCase() === a.toLowerCase());
          if (exact) return exact;
        }
        for (const a of aliases) {
          const fuzzy = animations.find((c) => c.name.toLowerCase().includes(a.toLowerCase()));
          if (fuzzy) return fuzzy;
        }
        return null;
      };
      (Object.keys(ANIM_ALIAS_MAP) as AnimStateKey[]).forEach((stateKey) => {
        const clip = findClip(ANIM_ALIAS_MAP[stateKey]);
        if (clip && this.glbMixer) {
          const action = this.glbMixer.clipAction(clip);
          const isLoop = stateKey === 'Idle' || stateKey === 'Run' || stateKey === 'Win' || stateKey === 'UltCharge';
          action.setLoop(isLoop ? THREE.LoopRepeat : THREE.LoopOnce, isLoop ? Infinity : 1);
          action.clampWhenFinished = !isLoop;
          this.glbActions.set(stateKey, action);
        }
      });
      // 若无 Idle 兜底取首条剪辑，保证带骨模型默认活起来
      if (!this.glbActions.has('Idle') && animations[0]) {
        this.glbActions.set('Idle', this.glbMixer.clipAction(animations[0]));
      }
      const startAct = this.glbActions.get('Idle');
      if (startAct) startAct.play();
    } else {
      this.glbMixer = null;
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

  // 支持超频乱斗同类卡牌线性叠加放大（1.0 -> 1.25 -> 1.50 -> 1.75 ...）
  public setRacketScale(scale: number): void {
    this.racketScaleTarget = Math.max(0.6, Math.min(3.5, scale));
  }

  public getRacketScale(): number {
    return this.racketScaleTarget;
  }

  public setFrogDiveReady(ready: boolean): void {
    this.frogDiveHaloMesh.visible = this.charId === 'frog' && ready && !this.fpvBodyHidden;
  }

  public triggerDiveLunge(dx: number, dz: number): void {
    const len = Math.max(0.01, Math.hypot(dx, dz));
    this.diveLeanDirX = dx / len;
    this.diveLeanDirZ = dz / len;
    this.diveLeanDur = 0.46;
    this.diveLeanTimer = 0.46;
  }

  public updateVisuals(
    dt: number,
    moveLen: number,
    chargeSide: 'left' | 'right' | 'dual' | null,
    chargeDepth: number,
    ultReady: boolean,
    _heat: number,
    _overheated: boolean,
    frozen: boolean,
    hitWall: boolean,
    shocked: boolean,
    ultChanneling = false,
    burning = false,
    fpvUltActive = false,
  ): void {
    this.elapsed += dt;
    this.racketScaleCur += (this.racketScaleTarget - this.racketScaleCur) * Math.min(1, dt * 12);

    // 受击 2~3 帧纯白/红橙瞬闪
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
      const flashing = this.hitFlashTimer > 0;
      for (const entry of this.flashMaterials) {
        if (flashing) {
          entry.mat.emissive.copy(this.hitFlashColor);
          entry.mat.emissiveIntensity = 1.65;
        } else {
          entry.mat.emissive.copy(entry.baseEmissive);
          entry.mat.emissiveIntensity = entry.baseIntensity;
        }
      }
    }

    if (this.animTimer > 0) {
      this.animTimer = Math.max(0, this.animTimer - dt);
      if (this.animTimer === 0 && !frozen && !hitWall && !shocked) {
        this.activeAnim = ultChanneling ? 'UltCharge' : moveLen > 0.15 ? 'Run' : 'Idle';
      }
    } else if (!frozen && !hitWall && !shocked) {
      if (ultChanneling) this.activeAnim = 'UltCharge';
      else if (chargeSide === 'left') this.activeAnim = 'Charge_L';
      else if (chargeSide === 'right') this.activeAnim = 'Charge_R';
      else this.activeAnim = moveLen > 0.15 ? 'Run' : 'Idle';
    }

    // 脚下线性扳机力度弧（LT 青蓝 / RT ≥80% 橙红）
    if (chargeSide !== null && chargeSide !== 'dual' && chargeDepth > 0.1 && !fpvUltActive) {
      this.chargeArcMesh.visible = true;
      const s = 0.72 + chargeDepth * 0.65;
      this.chargeArcMesh.scale.set(s, 1, s);
      const mat = this.chargeArcMesh.material as THREE.MeshBasicMaterial;
      if (chargeSide === 'left') mat.color.setHex(0x22d3ee);
      else if (chargeDepth >= 0.8) mat.color.setHex(0xf55b00);
      else mat.color.setHex(0xfb923c);
      mat.opacity = 0.45 + chargeDepth * 0.5;
    } else {
      this.chargeArcMesh.visible = false;
    }

    // 满能量脚下光环
    this.ultHaloMesh.visible = ultReady && !fpvUltActive;
    if (this.ultHaloMesh.visible) {
      const pulse = 1 + Math.sin(this.elapsed * 8) * 0.08;
      this.ultHaloMesh.scale.set(pulse, 1, pulse);
    }

    // 必杀聚能光柱与超频机甲全息瞄准框
    this.ultPillar.group.visible = ultChanneling;
    if (ultChanneling) {
      this.ultPillar.group.rotation.y += dt * 5.2;
      const pScale = 0.92 + Math.sin(this.elapsed * 22) * 0.1;
      this.ultPillar.group.scale.set(pScale, 1 + Math.sin(this.elapsed * 16) * 0.12, pScale);
      this.ultPillar.outerMat.opacity = fpvUltActive ? 0.11 : 0.18 + Math.sin(this.elapsed * 18) * 0.06;
    }

    const showMechaHolo = ultChanneling && this.charId === 'mecha';
    this.mechaHoloScope.visible = showMechaHolo;
    if (showMechaHolo) {
      const outer = this.mechaHoloScope.getObjectByName('holo_outer');
      const inner = this.mechaHoloScope.getObjectByName('holo_inner');
      if (outer) outer.rotation.z += dt * 3.8;
      if (inner) inner.rotation.z -= dt * 5.6;
      const s = fpvUltActive ? 0.68 + Math.sin(this.elapsed * 18) * 0.04 : 0.94 + Math.sin(this.elapsed * 18) * 0.06;
      this.mechaHoloScope.scale.setScalar(s);
    }

    // 机甲磁吸光环微旋（同步受球拍增大卡牌影响）
    if (this.magnetHaloMesh.visible) {
      const pulse = (1 + Math.sin(this.elapsed * 3.5) * 0.03) * Math.min(2.2, this.racketScaleCur);
      this.magnetHaloMesh.scale.set(pulse, 1, pulse);
    }

    // 负面状态 3D 特效：冰块 / 灼烧火焰 / 金星 / 触电电弧
    this.frozenCubeMesh.visible = frozen;
    if (frozen) {
      const icePulse = 1 + Math.sin(this.elapsed * 16) * 0.025;
      this.frozenCubeMesh.scale.set(icePulse, 1, icePulse);
    }

    this.burnFlameGroup.visible = burning;
    if (burning) {
      this.burnFlameGroup.rotation.y += dt * 7.5;
      const children = this.burnFlameGroup.children;
      for (let i = 0; i < children.length; i++) {
        const c = children[i];
        const flicker = 0.78 + Math.sin(this.elapsed * 24 + i * 1.3) * 0.32;
        c.scale.set(1, flicker, 1);
      }
    }

    this.starGroup.visible = hitWall;
    if (hitWall) {
      this.starGroup.rotation.y += dt * 6;
    }

    this.shockArcGroup.visible = shocked;
    if (shocked) {
      this.shockArcGroup.rotation.y += dt * 16;
      this.modelContainer.position.x = (Math.random() - 0.5) * 0.14;
      this.modelContainer.position.y = Math.abs(Math.sin(this.elapsed * 34)) * 0.24;
    } else if (frozen) {
      this.modelContainer.position.x = Math.sin(this.elapsed * 42) * 0.025;
      this.modelContainer.position.y = 0;
    } else if (this.diveLeanTimer > 0) {
      this.diveLeanTimer = Math.max(0, this.diveLeanTimer - dt);
      const prog = 1 - this.diveLeanTimer / Math.max(0.01, this.diveLeanDur);
      const arc = Math.sin(prog * Math.PI);
      // 将世界扑救方向变换到角色本地坐标系，做出大幅腾空鱼跃横扑超人姿态
      const yaw = this.root.rotation.y;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const localX = this.diveLeanDirX * cosY - this.diveLeanDirZ * sinY;
      const localZ = this.diveLeanDirX * sinY + this.diveLeanDirZ * cosY;
      this.modelContainer.position.x = 0;
      this.modelContainer.position.y = arc * 1.12;
      this.modelContainer.rotation.z = -localX * arc * 1.15;
      this.modelContainer.rotation.x = localZ * arc * 1.05;
      this.modelContainer.scale.set(1 - arc * 0.08, 1 + arc * 0.14, 1 + arc * 0.08);
    } else {
      this.modelContainer.position.x = 0;
      this.modelContainer.position.y = 0;
      this.modelContainer.rotation.x = 0;
      this.modelContainer.rotation.z = 0;
      this.modelContainer.scale.set(1, 1, 1);
    }

    // 驱动 GLB 骨骼或程序化潮玩骨骼姿态
    const hasSkeletalClip = this.glbMixer !== null && this.glbActions.has(this.activeAnim);
    if (this.glbMixer) {
      const targetAct = this.glbActions.get(this.activeAnim) ?? this.glbActions.get('Idle');
      if (targetAct && !targetAct.isRunning()) {
        for (const act of this.glbActions.values()) {
          if (act !== targetAct) act.fadeOut(0.1);
        }
        targetAct.reset().fadeIn(0.1).play();
      }
      this.glbMixer.update(dt);
    }
    if (this.glbRacket) {
      const mul = this.glbRacketAttachedToSocket ? this.glbInvModelScale : 1;
      this.glbRacket.scale.setScalar(this.racketScaleCur * mul);
      this.glbRacket.visible = !shocked;
    }
    if (this.glbAnimPivot && !this.proceduralParts) {
      const pv = this.glbAnimPivot;
      const rp = this.glbRacketPivot;
      const lerpG = Math.min(1, dt * 16);
      if (hasSkeletalClip) {
        // 已有真实骨骼动作轨时，收敛刚体整体缩放摇晃，只保留自然微幅位移
        pv.position.y += (0 - pv.position.y) * lerpG;
        pv.rotation.set(0, 0, 0);
        pv.scale.set(1, 1, 1);
      } else {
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
        case 'ServeToss': {
          pv.position.y = 0.08;
          pv.rotation.x = -0.18;
          pv.rotation.y = -0.28;
          pv.scale.set(0.96, 1.07, 0.96);
          if (rp) {
            rp.position.set(0.46, 1.18, -0.08);
            rp.rotation.set(-0.65, -0.35, -0.82);
          }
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
        case 'PerfectParry': {
          pv.position.y = 0.12;
          pv.rotation.y = 0.72;
          pv.scale.set(1.08, 1.06, 1.08);
          if (rp) {
            rp.position.set(0.18, 1.05, 0.62);
            rp.rotation.set(-1.25, 0.55, -0.45);
          }
          break;
        }
        case 'UltCharge': {
          const vib = Math.sin(this.elapsed * 32) * 0.03;
          pv.position.y = fpvUltActive ? 0 : 0.08 + vib;
          pv.rotation.x = fpvUltActive ? 0 : -0.14;
          pv.scale.set(1.04, 1.04, 1.04);
          if (rp) {
            if (fpvUltActive) {
              // 第一视角前景持拍蓄力特写位姿（位于眼部右前方，清晰可见拍面高举震颤）
              rp.position.set(0.54 + vib, 0.88 + vib * 0.6, 0.78);
              rp.rotation.set(-0.32 + vib * 1.5, -0.58, -0.42);
            } else {
              rp.position.set(0.52, 1.24, 0.22);
              rp.rotation.set(-0.55, -0.5, -0.68);
            }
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
          const j = Math.abs(Math.sin(this.elapsed * 10.5));
          pv.position.y = j * 0.44;
          pv.scale.set(1 - j * 0.05, 1 + j * 0.09, 1 - j * 0.05);
          if (rp) rp.rotation.set(-0.85, 0, -0.45);
          break;
        }
        default:
          break;
      }
      }
      return;
    }

    // 程序化多部件潮玩动作
    const p = this.proceduralParts;
    if (!p) return;
    p.racket.scale.setScalar(this.racketScaleCur);
    p.racket.visible = !shocked;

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
      case 'ServeToss': {
        p.body.position.y = 0.78;
        p.body.rotation.x = -0.16;
        p.armL.rotation.set(-1.35, 0, 0.25);
        p.armR.rotation.set(-0.6, -0.45, -0.95);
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
      case 'PerfectParry': {
        p.body.position.y = 0.82;
        p.body.rotation.y = 0.85;
        p.armR.rotation.set(-1.35, 0.65, -0.35);
        p.racket.rotation.set(1.32, -0.15, -0.15);
        break;
      }
      case 'UltCharge': {
        const vib = Math.sin(this.elapsed * 32) * 0.04;
        p.body.position.y = 0.78 + vib;
        p.body.rotation.x = -0.14;
        p.armL.rotation.set(-0.8, 0.3, 0.45);
        p.armR.rotation.set(-0.95 + vib, -0.42, -0.55);
        p.racket.rotation.set(0.42, -0.2, -0.25);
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
        p.body.rotation.x = -0.25;
        p.armL.rotation.z = 1.4;
        p.armR.rotation.z = -1.4;
        p.legL.rotation.z = 0.65;
        p.legR.rotation.z = -0.65;
        break;
      }
      case 'Win': {
        const j = Math.abs(Math.sin(this.elapsed * 10.5));
        p.body.position.y = 0.75 + j * 0.46;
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
    frog: false,
    whale: false,
  };
  private cache = new Map<CharacterId, { scene: THREE.Object3D; animations: THREE.AnimationClip[] }>();

  constructor() {
    this.draco.setDecoderPath('./assets/draco/');
    this.loader.setDRACOLoader(this.draco);
  }

  public async preloadAvailable(onLoaded?: (charId: CharacterId) => void): Promise<void> {
    try {
      const resp = await fetch(`./assets/models/manifest.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!resp.ok) return;
      const manifest = (await resp.json()) as { models?: string[]; generatedAt?: string };
      const list = manifest.models ?? [];
      const ver = encodeURIComponent(manifest.generatedAt || String(Date.now()));
      for (const charId of CHARACTER_ORDER) {
        const filename = `${charId}.glb`;
        if (!list.includes(filename)) continue;
        this.loader.load(
          `./assets/models/${filename}?v=${ver}`,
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
