import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  LOOP_CLIPS,
  LocoClipName,
  SWING_CLIP_META,
  SwingClipName,
  buildTennisClips,
  calibrateRigFromGlb,
} from './tennisAnims';
import { AnimStateKey, CHARACTER_ORDER, CHARACTERS, CharacterId, PlayerIndex } from './types';

export type SwingKind = 'drive' | 'slice' | 'smash' | 'serve' | 'parry';
export type SwingHand = 'fore' | 'back';

export interface ClipPenetrationEntry {
  clip: string;
  minHandDist: number;
  minRacketDist: number;
  headR: number;
  pass: boolean;
}

const RIGHT_HAND_BONE_RE = /(socket_racket_r|mixamorig:?righthand|right.?hand|hand[._-]?r\b|wrist[._-]?r\b|r_hand)/i;
const OUTLINE_COLOR_HEX = 0x2a2038;
const RIBBON_SAMPLES = 10;

let sharedToonGradientMap: THREE.DataTexture | null = null;
function getToonGradientMap(): THREE.DataTexture {
  if (sharedToonGradientMap) return sharedToonGradientMap;
  // 3 阶卡通色阶：0.62 / 0.86 / 1.0，必须使用 NoColorSpace 防止 sRGB 解码把暗部压成黑块
  const data = new Uint8Array([158, 158, 158, 255, 219, 219, 219, 255, 255, 255, 255, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  sharedToonGradientMap = tex;
  return tex;
}

function ensureOutlineNormalAttribute(geo: THREE.BufferGeometry): void {
  if (geo.userData.hasOutlineNormal) return;
  const pos = geo.attributes.position;
  if (!pos) return;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const nrm = geo.attributes.normal;
  const acc = new Map<string, [number, number, number]>();
  const count = pos.count;

  for (let i = 0; i < count; i++) {
    const key = `${Math.round(pos.getX(i) * 1e5)},${Math.round(pos.getY(i) * 1e5)},${Math.round(pos.getZ(i) * 1e5)}`;
    const prev = acc.get(key);
    const nx = nrm.getX(i);
    const ny = nrm.getY(i);
    const nz = nrm.getZ(i);
    if (prev) {
      prev[0] += nx;
      prev[1] += ny;
      prev[2] += nz;
    } else {
      acc.set(key, [nx, ny, nz]);
    }
  }

  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(pos.getX(i) * 1e5)},${Math.round(pos.getY(i) * 1e5)},${Math.round(pos.getZ(i) * 1e5)}`;
    const sum = acc.get(key)!;
    let lx = sum[0];
    let ly = sum[1];
    let lz = sum[2];
    const len = Math.hypot(lx, ly, lz);
    if (len < 1e-6) {
      lx = nrm.getX(i);
      ly = nrm.getY(i);
      lz = nrm.getZ(i);
      const l2 = Math.hypot(lx, ly, lz);
      if (l2 > 1e-6) {
        lx /= l2;
        ly /= l2;
        lz /= l2;
      } else {
        lx = 0;
        ly = 1;
        lz = 0;
      }
    } else {
      lx /= len;
      ly /= len;
      lz /= len;
    }
    out[i * 3] = lx;
    out[i * 3 + 1] = ly;
    out[i * 3 + 2] = lz;
  }

  geo.setAttribute('aOutlineNormal', new THREE.BufferAttribute(out, 3));
  geo.userData.hasOutlineNormal = true;
}

function makeToonMaterial(src: THREE.Material, charId: CharacterId): THREE.MeshToonMaterial {
  const std = src as THREE.MeshStandardMaterial;
  const map = std.map ?? null;
  if (map) {
    map.anisotropy = 4;
  }
  const mat = new THREE.MeshToonMaterial({
    map,
    color: 0xffffff,
    gradientMap: getToonGradientMap(),
    side: THREE.DoubleSide,
    transparent: Boolean(std.transparent),
    opacity: typeof std.opacity === 'number' ? std.opacity : 1,
    alphaTest: typeof std.alphaTest === 'number' ? std.alphaTest : 0,
  });
  const rimColor = new THREE.Color(CHARACTERS[charId].accentColor);
  const rimStrength = charId === 'lion' ? '0.45' : '0.34';
  const ultGlowUniform = { value: 0 };
  const darkLiftCode =
    charId === 'lion'
      ? 'float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));\nfloat darkMask = smoothstep(0.28, 0.05, lum);\noutgoingLight = mix(outgoingLight, outgoingLight * vec3(1.28, 1.02, 0.80) + vec3(0.058, 0.026, 0.012), darkMask * 0.86);\n'
      : '';
  mat.userData.ultGlowUniform = ultGlowUniform;
  mat.customProgramCacheKey = () => (charId === 'lion' ? 'toon-rim-lion-v4' : 'toon-rim-v4');
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: rimColor };
    shader.uniforms.uUltGlow = ultGlowUniform;
    shader.fragmentShader = shader.fragmentShader.replace(
      'void main() {',
      'uniform vec3 uRimColor;\nuniform float uUltGlow;\nvoid main() {',
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `${darkLiftCode}float rimNdv = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);\nvec3 activeRimColor = mix(uRimColor, vec3(1.0, 0.84, 0.16), uUltGlow);\nfloat rimEdgeStart = mix(0.55, 0.42, uUltGlow);\nfloat rimPow = ${rimStrength} + uUltGlow * 0.92;\noutgoingLight += activeRimColor * smoothstep(rimEdgeStart, 0.78, 1.0 - rimNdv) * rimPow;\n#include <opaque_fragment>`,
    );
  };
  return mat;
}

function createOutlineMaterial(outlineWidthLocal: number, zBiasLocal: number, polyOffset = 3.0): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({
    color: OUTLINE_COLOR_HEX,
    side: THREE.BackSide,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: polyOffset,
    polygonOffsetUnits: polyOffset,
  });
  mat.userData.isOutline = true;
  mat.customProgramCacheKey = () => 'skinned-outline-v2';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uOutlineWidth = { value: outlineWidthLocal };
    shader.uniforms.uOutlineBias = { value: zBiasLocal };
    shader.vertexShader = shader.vertexShader.replace(
      'void main() {',
      'attribute vec3 aOutlineNormal;\nuniform float uOutlineWidth;\nuniform float uOutlineBias;\nvoid main() {',
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <beginnormal_vertex>',
      'vec3 objectNormal = vec3( aOutlineNormal );',
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <skinning_vertex>',
      '#include <skinning_vertex>\ntransformed += normalize( objectNormal + vec3( 1e-6 ) ) * uOutlineWidth;',
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\nmvPosition.z -= uOutlineBias;\ngl_Position = projectionMatrix * mvPosition;',
    );
  };
  return mat;
}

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

// 超级赛亚人风格黄金烈焰贴图（离屏单次生成，三叉锯齿焰舌：琥珀外沿 → 亮金主焰 → 白金焰心）
let cachedSsjFlameTex: THREE.CanvasTexture | null = null;
function getSsjFlameTexture(): THREE.CanvasTexture {
  if (cachedSsjFlameTex) return cachedSsjFlameTex;
  const w = 256;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  const drawFlamePath = (scaleX: number, scaleY: number, tipOffsetX: number, baseW: number) => {
    const cx = w * 0.5;
    const by = h * 0.96;
    const topY = by - h * 0.90 * scaleY;
    const hw = baseW * scaleX;
    ctx.beginPath();
    ctx.moveTo(cx - hw * 0.55, by);
    // 左外侧锯齿三叉向上窜
    ctx.bezierCurveTo(cx - hw * 1.15, by - h * 0.16 * scaleY, cx - hw * 1.18, by - h * 0.34 * scaleY, cx - hw * 0.78, by - h * 0.50 * scaleY);
    ctx.quadraticCurveTo(cx - hw * 0.94, by - h * 0.62 * scaleY, cx - hw * 0.62 + tipOffsetX * 0.4, by - h * 0.72 * scaleY);
    ctx.quadraticCurveTo(cx - hw * 0.38, by - h * 0.64 * scaleY, cx - hw * 0.28, by - h * 0.58 * scaleY);
    // 中央主焰尖
    ctx.bezierCurveTo(cx - hw * 0.34, by - h * 0.74 * scaleY, cx - hw * 0.14 + tipOffsetX, by - h * 0.86 * scaleY, cx + tipOffsetX, topY);
    ctx.bezierCurveTo(cx + hw * 0.18 + tipOffsetX, by - h * 0.84 * scaleY, cx + hw * 0.34, by - h * 0.72 * scaleY, cx + hw * 0.28, by - h * 0.55 * scaleY);
    // 右侧锯齿副焰尖
    ctx.quadraticCurveTo(cx + hw * 0.48, by - h * 0.62 * scaleY, cx + hw * 0.68 + tipOffsetX * 0.3, by - h * 0.70 * scaleY);
    ctx.quadraticCurveTo(cx + hw * 0.94, by - h * 0.56 * scaleY, cx + hw * 0.80, by - h * 0.44 * scaleY);
    ctx.bezierCurveTo(cx + hw * 1.14, by - h * 0.30 * scaleY, cx + hw * 1.12, by - h * 0.14 * scaleY, cx + hw * 0.55, by);
    ctx.closePath();
  };

  // 第 1 层：琥珀金锐利外晕（边缘收紧、减少模糊糊团感）
  ctx.save();
  ctx.filter = 'blur(5px)';
  const gOuter = ctx.createLinearGradient(0, h * 0.96, 0, h * 0.04);
  gOuter.addColorStop(0.0, 'rgba(245, 158, 11, 0.0)');
  gOuter.addColorStop(0.18, 'rgba(245, 158, 11, 0.72)');
  gOuter.addColorStop(0.58, 'rgba(250, 204, 21, 0.65)');
  gOuter.addColorStop(1.0, 'rgba(253, 224, 71, 0.0)');
  ctx.fillStyle = gOuter;
  drawFlamePath(0.92, 1.0, 3, 72);
  ctx.fill();
  ctx.restore();

  // 第 2 层：高对比动漫锯齿亮金主焰舌（中段偏薄、尖端锐利冲天）
  const gMid = ctx.createLinearGradient(0, h * 0.95, 0, h * 0.05);
  gMid.addColorStop(0.0, 'rgba(245, 158, 11, 0.0)');
  gMid.addColorStop(0.16, 'rgba(250, 204, 21, 0.88)');
  gMid.addColorStop(0.55, 'rgba(253, 224, 71, 0.78)');
  gMid.addColorStop(0.86, 'rgba(254, 240, 138, 0.52)');
  gMid.addColorStop(1.0, 'rgba(254, 249, 195, 0.0)');
  ctx.fillStyle = gMid;
  drawFlamePath(0.68, 0.95, -2, 68);
  ctx.fill();

  // 第 3 层：极细锐白金焰心（防叠加白块过曝）
  const gCore = ctx.createLinearGradient(0, h * 0.92, 0, h * 0.30);
  gCore.addColorStop(0.0, 'rgba(255, 253, 231, 0.0)');
  gCore.addColorStop(0.24, 'rgba(255, 253, 231, 0.70)');
  gCore.addColorStop(0.68, 'rgba(254, 249, 195, 0.45)');
  gCore.addColorStop(1.0, 'rgba(254, 240, 138, 0.0)');
  ctx.fillStyle = gCore;
  drawFlamePath(0.32, 0.62, 1, 56);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedSsjFlameTex = tex;
  return tex;
}

// 黄金气浪辐射地面环贴图（中心镂空不遮脚底投影，外缘带火焰锯齿光纹）
let cachedGoldenHaloTex: THREE.CanvasTexture | null = null;
function getGoldenGroundHaloTexture(): THREE.CanvasTexture {
  if (cachedGoldenHaloTex) return cachedGoldenHaloTex;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const cx = s * 0.5;
  const cy = s * 0.5;
  ctx.clearRect(0, 0, s, s);

  const g = ctx.createRadialGradient(cx, cy, s * 0.26, cx, cy, s * 0.49);
  g.addColorStop(0.0, 'rgba(250, 204, 21, 0.0)');
  g.addColorStop(0.24, 'rgba(250, 204, 21, 0.42)');
  g.addColorStop(0.46, 'rgba(245, 158, 11, 0.76)');
  g.addColorStop(0.68, 'rgba(245, 158, 11, 0.42)');
  g.addColorStop(0.90, 'rgba(245, 158, 11, 0.08)');
  g.addColorStop(1.0, 'rgba(245, 158, 11, 0.0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, s * 0.49, 0, Math.PI * 2);
  ctx.fill();

  // 20 道赛亚气浪辐射锯齿锋芒
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const len = i % 2 === 0 ? s * 0.47 : s * 0.40;
    const hw = i % 2 === 0 ? 7.5 : 5;
    ctx.save();
    ctx.rotate(a);
    const rg = ctx.createLinearGradient(0, s * 0.22, 0, len);
    rg.addColorStop(0, 'rgba(255, 253, 231, 0.0)');
    rg.addColorStop(0.25, 'rgba(255, 253, 231, 0.85)');
    rg.addColorStop(0.75, 'rgba(250, 204, 21, 0.55)');
    rg.addColorStop(1, 'rgba(245, 158, 11, 0.0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.moveTo(-hw, s * 0.22);
    ctx.lineTo(0, len);
    ctx.lineTo(hw, s * 0.22);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedGoldenHaloTex = tex;
  return tex;
}

interface SsjBladeEntry {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  baseY: number;
  baseScaleX: number;
  baseScaleY: number;
  baseOpacity: number;
  phase: number;
  speed: number;
}

interface SsjSparkEntry {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  angle: number;
  radius: number;
  phase: number;
  speed: number;
  baseScale: number;
}

interface SsjUltAura {
  group: THREE.Group;
  outerBlades: SsjBladeEntry[];
  innerBlades: SsjBladeEntry[];
  sparks: SsjSparkEntry[];
  groundRing: THREE.Mesh;
  groundRipple: THREE.Mesh;
  groundRippleMat: THREE.MeshBasicMaterial;
}

// 构造微弯上翘的火焰叶片（底部锚定 y=0，顶边轻微外张并沿 X 弧弯包裹身体）
function createCurvedFlameGeo(width: number, height: number, curveDepth: number, flareTop: number): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(width, height, 3, 5);
  geo.translate(0, height * 0.5, 0);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const u = Math.max(0, Math.min(1, y / Math.max(0.01, height)));
    const nx = x / Math.max(0.01, width * 0.5);
    const bend = (1 - nx * nx) * curveDepth;
    const flare = u * u * flareTop;
    pos.setZ(i, bend + flare);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildSsjUltAuraGroup(): SsjUltAura {
  const group = new THREE.Group();
  const flameTex = getSsjFlameTexture();
  const haloTex = getGoldenGroundHaloTexture();

  const outerBlades: SsjBladeEntry[] = [];
  const innerBlades: SsjBladeEntry[] = [];
  const sparks: SsjSparkEntry[] = [];

  const outerGeo = createCurvedFlameGeo(0.76, 2.22, 0.10, 0.26);
  const innerGeo = createCurvedFlameGeo(0.48, 1.32, 0.08, 0.12);

  // 外层 12 片外扩黄金烈焰翼：正宗赛亚人「内实外虚」——环绕角色外轮廓向斜上方炸开，正前/正后中心留出清晰视窗不糊人物与球拍！
  const bladeAngles = [
    -2.55, -2.18, -1.78, -1.36, -0.95, -0.62,
    0.62, 0.95, 1.36, 1.78, 2.18, 2.55,
  ];
  for (let i = 0; i < bladeAngles.length; i++) {
    const angle = bladeAngles[i];
    const absA = Math.abs(angle);
    const isSide = absA >= 1.1 && absA <= 2.1;
    const radius = isSide ? 0.68 : 0.72;
    const mat = new THREE.MeshBasicMaterial({
      map: flameTex,
      color: i % 2 === 0 ? 0xfacc15 : 0xf59e0b,
      transparent: true,
      opacity: isSide ? 0.78 : 0.54,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(outerGeo, mat);
    const baseScaleX = isSide ? 1.05 + (i % 2) * 0.18 : 0.86 + (i % 2) * 0.12;
    const baseScaleY = isSide ? 1.08 + (i % 3) * 0.08 : 0.94 + (i % 2) * 0.10;
    const baseY = -0.02 + (i % 2) * 0.04;
    mesh.position.set(Math.sin(angle) * radius, baseY, Math.cos(angle) * radius);
    // 让火焰叶片切向稍微外扭，从前/后/侧各个角度都呈炸裂轮廓而非纸片圆筒
    mesh.rotation.y = angle + Math.PI * 0.18 * (angle >= 0 ? 1 : -1);
    mesh.rotation.x = 0.09;
    mesh.scale.set(baseScaleX, baseScaleY, 1);
    mesh.renderOrder = 6;
    group.add(mesh);
    outerBlades.push({
      mesh,
      mat,
      baseY,
      baseScaleX,
      baseScaleY,
      baseOpacity: isSide ? 0.76 : 0.52,
      phase: i * 1.17,
      speed: 12.5 + (i % 4) * 2.1,
    });
  }

  // 内层 4 片白金短焰（只点缀脚踝与腰部两侧，绝不挡脸或盖住躯干球拍）
  const innerAngles = [-1.82, -1.28, 1.28, 1.82];
  for (let i = 0; i < innerAngles.length; i++) {
    const angle = innerAngles[i];
    const radius = 0.58;
    const mat = new THREE.MeshBasicMaterial({
      map: flameTex,
      color: 0xfff59d,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(innerGeo, mat);
    const baseScaleX = 0.85 + (i % 2) * 0.12;
    const baseScaleY = 0.92 + (i % 2) * 0.14;
    const baseY = 0.02;
    mesh.position.set(Math.sin(angle) * radius, baseY, Math.cos(angle) * radius);
    mesh.rotation.y = angle + Math.PI * 0.5;
    mesh.scale.set(baseScaleX, baseScaleY, 1);
    mesh.renderOrder = 7;
    group.add(mesh);
    innerBlades.push({
      mesh,
      mat,
      baseY,
      baseScaleX,
      baseScaleY,
      baseOpacity: 0.40,
      phase: i * 1.63 + 0.4,
      speed: 17.5 + (i % 3) * 2.8,
    });
  }

  // 20 枚升腾黄金气劲火花（分布外圈，锐利细长向上窜动）
  const sparkGeo = new THREE.PlaneGeometry(0.048, 0.28);
  for (let i = 0; i < 20; i++) {
    const angle = (i / 20) * Math.PI * 2 + (i % 3) * 0.17;
    const radius = 0.56 + (i % 4) * 0.14;
    const mat = new THREE.MeshBasicMaterial({
      color: i % 3 === 0 ? 0xfffde7 : 0xfacc15,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(sparkGeo, mat);
    mesh.position.set(Math.sin(angle) * radius, 0.2, Math.cos(angle) * radius);
    mesh.rotation.y = angle;
    mesh.renderOrder = 8;
    group.add(mesh);
    sparks.push({
      mesh,
      mat,
      angle,
      radius,
      phase: i / 20,
      speed: 0.92 + (i % 5) * 0.18,
      baseScale: 0.80 + (i % 3) * 0.24,
    });
  }

  // 地面黄金辐射气浪底盘（中心镂空，温和金辉不过曝发白）
  const groundRing = new THREE.Mesh(
    new THREE.PlaneGeometry(2.75, 2.75),
    new THREE.MeshBasicMaterial({
      map: haloTex,
      color: 0xfacc15,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  groundRing.rotation.x = -Math.PI / 2;
  groundRing.position.y = 0.045;
  groundRing.renderOrder = 3;
  group.add(groundRing);

  // 地面周期扩散黄金气浪冲击波细环
  const groundRippleMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const groundRipple = new THREE.Mesh(new THREE.RingGeometry(0.68, 0.82, 36), groundRippleMat);
  groundRipple.rotation.x = -Math.PI / 2;
  groundRipple.position.y = 0.052;
  groundRipple.renderOrder = 4;
  group.add(groundRipple);

  group.visible = false;
  return { group, outerBlades, innerBlades, sparks, groundRing, groundRipple, groundRippleMat };
}

interface FlashMatEntry {
  mat: THREE.MeshStandardMaterial | THREE.MeshToonMaterial;
  baseEmissive: THREE.Color;
  baseIntensity: number;
}

function createRacketOutlineMat(): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ color: OUTLINE_COLOR_HEX, side: THREE.BackSide });
  mat.userData.isOutline = true;
  return mat;
}

function createRacketMesh(accentHex: number): THREE.Group {
  const g = new THREE.Group();
  const grad = getToonGradientMap();
  const outlineMat = createRacketOutlineMat();

  const handleGeo = new THREE.CylinderGeometry(0.032, 0.038, 0.42, 12);
  const handle = new THREE.Mesh(
    handleGeo,
    new THREE.MeshToonMaterial({ color: 0x162033, gradientMap: grad }),
  );
  handle.position.y = 0.21;
  g.add(handle);
  const handleOut = new THREE.Mesh(handleGeo, outlineMat);
  handleOut.position.y = 0.21;
  handleOut.scale.set(1.16, 1.02, 1.16);
  g.add(handleOut);

  const gripCapGeo = new THREE.CylinderGeometry(0.044, 0.040, 0.055, 12);
  const gripCap = new THREE.Mesh(
    gripCapGeo,
    new THREE.MeshToonMaterial({ color: accentHex, emissive: accentHex, emissiveIntensity: 0.22, gradientMap: grad }),
  );
  gripCap.position.y = 0.02;
  g.add(gripCap);

  const throatGeo = new THREE.ConeGeometry(0.10, 0.22, 10);
  const throat = new THREE.Mesh(
    throatGeo,
    new THREE.MeshToonMaterial({ color: 0x24344d, gradientMap: grad }),
  );
  throat.rotation.x = Math.PI;
  throat.scale.set(1, 1, 0.34);
  throat.position.y = 0.5;
  g.add(throat);
  const throatOut = new THREE.Mesh(throatGeo, outlineMat);
  throatOut.rotation.x = Math.PI;
  throatOut.scale.set(1.12, 1.06, 0.42);
  throatOut.position.y = 0.5;
  g.add(throatOut);

  // 三渲二深碳灰拍框底 + 亮色涂装圈 + BackSide 描边外壳
  const frameBaseGeo = new THREE.TorusGeometry(0.275, 0.025, 12, 32);
  const frameBase = new THREE.Mesh(
    frameBaseGeo,
    new THREE.MeshToonMaterial({ color: 0x25344d, gradientMap: grad }),
  );
  frameBase.scale.set(0.86, 1.15, 1.0);
  frameBase.position.y = 0.85;
  frameBase.castShadow = true;
  g.add(frameBase);

  const frameOut = new THREE.Mesh(frameBaseGeo, outlineMat);
  frameOut.scale.set(0.86 * 1.06, 1.15 * 1.06, 1.12);
  frameOut.position.y = 0.85;
  g.add(frameOut);

  const frameAccent = new THREE.Mesh(
    new THREE.TorusGeometry(0.286, 0.012, 10, 32),
    new THREE.MeshToonMaterial({ color: accentHex, gradientMap: grad }),
  );
  frameAccent.scale.set(0.86, 1.15, 1.0);
  frameAccent.position.y = 0.85;
  g.add(frameAccent);

  // 拍面网格弦
  const stringMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9, transparent: true, opacity: 0.7 });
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

  // 受击瞬闪材质缓存 + 超级赛亚人黄金轮廓光 uniform 列表
  private flashMaterials: FlashMatEntry[] = [];
  private ultGlowUniforms: Array<{ value: number }> = [];
  private ultGlowCur = 0;
  private hitFlashTimer = 0;
  private hitFlashColor = new THREE.Color(0xffffff);

  // 状态视觉件
  private chargeArcMesh: THREE.Mesh;
  private ultAura: SsjUltAura;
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

  // 零 GC 网球动作状态机 + 分层混合 + 拍面弧光拖尾
  private glbModelScale = 1;
  private glbHeadBounds = { neckLocalY: 0.4, topLocalY: 0.9 };
  private locoClip: LocoClipName = 'Ready';
  private locoSpeed = 0;
  private splitStepTimer = 0;
  private activeLocoAction: THREE.AnimationAction | null = null;
  private activeSwingClip: SwingClipName | null = null;
  private activeSwingUseUpper = false;
  private activeSwingAction: THREE.AnimationAction | null = null;
  private swingRemaining = 0;
  private swingTimeScale = 1;
  private swingContactStart = 0;
  private swingContactEnd = 0;
  private swingElapsed = 0;
  private activeOverrideClip: 'Win' | 'UltCharge' | 'Dive' | 'HitReact' | 'Frozen' | 'ServeToss' | null = null;
  private overrideTimer = 0;
  private activeOverrideAction: THREE.AnimationAction | null = null;
  private anticipationHand: SwingHand | null = null;
  private anticipationKind: 'drive' | 'slice' | 'smash' = 'drive';
  private anticipationClip: SwingClipName | null = null;
  private anticipationWeight = 0;
  private lastAnticipationHand: SwingHand = 'fore';
  private previewFreezeActive = false;

  // 预分配拍面拖尾 ribbon 缓冲区（零 GC）
  private ribbonMesh: THREE.Mesh;
  private ribbonGeo: THREE.BufferGeometry;
  private ribbonMat: THREE.MeshBasicMaterial;
  private ribbonPositions: Float32Array;
  private ribbonTopHistory: Float32Array;
  private ribbonBotHistory: Float32Array;
  private ribbonCount = 0;
  private ribbonFade = 0;
  private diveRibbonTimer = 0;
  private swingArcMesh: THREE.Mesh;
  private swingArcMat: THREE.MeshBasicMaterial;
  private swingArcTimer = 0;
  private swingArcDur = 0.28;
  private swingArcStartRot = 0;
  private swingArcSweepDir = 1;
  private tmpTop = new THREE.Vector3();
  private tmpBot = new THREE.Vector3();
  private tmpHand = new THREE.Vector3();
  private tmpRacket = new THREE.Vector3();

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

    // 满能量超级赛亚人黄金烈焰气场 + 地面辐射气浪环
    this.ultAura = buildSsjUltAuraGroup();
    this.root.add(this.ultAura.group);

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

    // 预分配拍面弧光拖尾（10 个采样截面 = 20 顶点 = 54 索引，加色融合，零运行时 GC）
    this.ribbonPositions = new Float32Array(RIBBON_SAMPLES * 2 * 3);
    this.ribbonTopHistory = new Float32Array(RIBBON_SAMPLES * 3);
    this.ribbonBotHistory = new Float32Array(RIBBON_SAMPLES * 3);
    const indices: number[] = [];
    for (let i = 0; i < RIBBON_SAMPLES - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    this.ribbonGeo = new THREE.BufferGeometry();
    this.ribbonGeo.setAttribute('position', new THREE.BufferAttribute(this.ribbonPositions, 3));
    this.ribbonGeo.setIndex(indices);
    this.ribbonMat = new THREE.MeshBasicMaterial({
      color: CHARACTERS[initialChar].accentColor,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ribbonMesh = new THREE.Mesh(this.ribbonGeo, this.ribbonMat);
    this.ribbonMesh.frustumCulled = false;
    this.ribbonMesh.visible = false;
    this.root.add(this.ribbonMesh);

    // 预分配 155° 锐利月牙挥拍刀光弧（depthTest:false + 高 renderOrder，任何视角绝不被遮挡）
    const arcCanvas = document.createElement('canvas');
    arcCanvas.width = 256;
    arcCanvas.height = 256;
    const actx = arcCanvas.getContext('2d')!;
    const cx = 128;
    const cy = 128;
    const gradArc = actx.createRadialGradient(cx, cy, 48, cx, cy, 126);
    gradArc.addColorStop(0.0, 'rgba(255,255,255,0)');
    gradArc.addColorStop(0.36, 'rgba(255,255,255,0.18)');
    gradArc.addColorStop(0.68, 'rgba(255,255,255,0.82)');
    gradArc.addColorStop(0.89, 'rgba(255,255,255,1.0)');
    gradArc.addColorStop(0.96, 'rgba(255,255,255,0.85)');
    gradArc.addColorStop(1.0, 'rgba(255,255,255,0)');
    actx.fillStyle = gradArc;
    actx.fillRect(0, 0, 256, 256);
    const arcTex = new THREE.CanvasTexture(arcCanvas);
    arcTex.needsUpdate = true;
    this.swingArcMat = new THREE.MeshBasicMaterial({
      color: CHARACTERS[initialChar].accentColor,
      map: arcTex,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
    });
    this.swingArcMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 1.65, 28, 1, -Math.PI * 0.42, Math.PI * 0.85),
      this.swingArcMat,
    );
    this.swingArcMesh.rotation.x = -Math.PI * 0.44;
    this.swingArcMesh.position.set(0, 0.96, 0.16);
    this.swingArcMesh.renderOrder = 12;
    this.swingArcMesh.visible = false;
    this.root.add(this.swingArcMesh);

    this.setCharacter(initialChar);
  }

  private collectFlashMaterials(obj: THREE.Object3D): void {
    this.flashMaterials = [];
    this.ultGlowUniforms = [];
    const seen = new Set<THREE.MeshStandardMaterial | THREE.MeshToonMaterial>();
    const seenGlow = new Set<{ value: number }>();
    obj.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m || m.userData?.isOutline) continue;
        const glowU = m.userData?.ultGlowUniform as { value: number } | undefined;
        if (glowU && !seenGlow.has(glowU)) {
          seenGlow.add(glowU);
          this.ultGlowUniforms.push(glowU);
        }
        const isStd = (m as THREE.MeshStandardMaterial).isMeshStandardMaterial;
        const isToon = (m as THREE.MeshToonMaterial).isMeshToonMaterial;
        if (isStd || isToon) {
          const sm = m as THREE.MeshStandardMaterial | THREE.MeshToonMaterial;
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
    this.activeLocoAction = null;
    this.activeSwingAction = null;
    this.activeSwingClip = null;
    this.activeOverrideAction = null;
    this.activeOverrideClip = null;
    this.swingRemaining = 0;
    this.overrideTimer = 0;
    this.anticipationHand = null;
    this.anticipationClip = null;
    this.anticipationWeight = 0;
    this.previewFreezeActive = false;
    this.glbRacket = null;
    this.glbRacketAttachedToSocket = false;
    this.hitFlashTimer = 0;
    this.ribbonMat.color.setHex(CHARACTERS[charId].accentColor);
    this.ribbonMesh.visible = false;
    this.ribbonCount = 0;
    this.ribbonFade = 0;
    this.swingArcMat.color.setHex(CHARACTERS[charId].accentColor);
    this.swingArcMesh.visible = false;
    this.swingArcTimer = 0;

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

  public attachGlbModel(gltfScene: THREE.Object3D, _animations: THREE.AnimationClip[], charId: CharacterId): void {
    if (this.charId !== charId) return;
    // 使用 SkeletonUtils.clone 保障带骨 SkinnedMesh 双人同角互不抢骨架
    const cloned = cloneSkinned(gltfScene);

    const box = new THREE.Box3().setFromObject(cloned);
    const size = new THREE.Vector3();
    box.getSize(size);
    const height = Math.max(0.1, size.y);
    const scale = 1.65 / height;
    this.glbModelScale = scale;
    cloned.scale.setScalar(scale);
    cloned.updateMatrixWorld(true);
    const scaledBox = new THREE.Box3().setFromObject(cloned);
    const center = new THREE.Vector3();
    scaledBox.getCenter(center);
    cloned.position.x -= center.x;
    cloned.position.z -= center.z;
    cloned.position.y -= scaledBox.min.y;

    // 收集静止骨骼高度用于后续穿模审计
    const neckBone = cloned.getObjectByName('neck_01');
    const neckW = new THREE.Vector3();
    if (neckBone) neckBone.getWorldPosition(neckW);
    this.glbHeadBounds = {
      neckLocalY: neckBone ? neckW.y : 1.0,
      topLocalY: scaledBox.max.y,
    };

    // 先把所有原网格转为三渲二 MeshToon + 轮廓光，并收集 SkinnedMesh 挂载反向外壳描边
    const origSkinned: THREE.SkinnedMesh[] = [];
    cloned.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.material) {
        mesh.castShadow = true;
        mesh.receiveShadow = false;
        if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
          mesh.frustumCulled = false;
          origSkinned.push(mesh as THREE.SkinnedMesh);
        }
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map((m) => makeToonMaterial(m, charId));
        } else {
          mesh.material = makeToonMaterial(mesh.material, charId);
        }
      }
    });

    // mecha 接缝与脚背碎边单独收窄描边 + 加大深度偏移；lion/whale 薄片发丝蕾丝温和收敛
    const worldOutlineW = charId === 'mecha' ? 0.0042 : charId === 'lion' || charId === 'whale' ? 0.0056 : 0.0066;
    const outlineWidthLocal = worldOutlineW / Math.max(0.01, scale);
    const zBiasLocal = charId === 'mecha' ? 0.055 : charId === 'lion' || charId === 'whale' ? 0.032 : 0.018;
    const polyOffset = charId === 'mecha' ? 4.5 : 3.0;
    for (const skMesh of origSkinned) {
      if (!skMesh.parent) continue;
      ensureOutlineNormalAttribute(skMesh.geometry);
      const outlineMat = createOutlineMaterial(outlineWidthLocal, zBiasLocal, polyOffset);
      const outlineMesh = new THREE.SkinnedMesh(skMesh.geometry, outlineMat);
      outlineMesh.name = `${skMesh.name}_outline`;
      outlineMesh.position.copy(skMesh.position);
      outlineMesh.rotation.copy(skMesh.rotation);
      outlineMesh.scale.copy(skMesh.scale);
      outlineMesh.bind(skMesh.skeleton, skMesh.bindMatrix);
      outlineMesh.frustumCulled = false;
      outlineMesh.castShadow = false;
      outlineMesh.receiveShadow = false;
      skMesh.parent.add(outlineMesh);
    }

    const animPivot = new THREE.Group();
    animPivot.add(cloned);

    // 温和增量动作校准（保持自然 A-pose 零拉丝）+ 独立刚体节点 Racket_Swing_Pivot
    const calib = calibrateRigFromGlb(cloned, scale);
    const racket = createRacketMesh(CHARACTERS[charId].accentColor);
    racket.scale.setScalar(this.racketScaleCur);
    const racketPivot = new THREE.Group();
    const handR = cloned.getObjectByName('hand_r') ?? null;
    let socketR: THREE.Object3D | null = handR ?? cloned.getObjectByName('Socket_Racket_R') ?? null;
    if (!socketR) {
      cloned.traverse((obj) => {
        if (!socketR && RIGHT_HAND_BONE_RE.test(obj.name)) {
          socketR = obj;
        }
      });
    }
    if (socketR) {
      const tuneScale = GLB_SOCKET_RACKET_TUNE[charId].scale;
      const invParentScale = scale > 0.01 ? 1 / scale : 1;
      this.glbInvModelScale = invParentScale * tuneScale;

      // 命名必须精确匹配 tennisAnims.ts 中的 'Racket_Swing_Pivot'，以便 AnimationMixer 刚体驱动拍面朝向
      const swingPivot = new THREE.Group();
      swingPivot.name = 'Racket_Swing_Pivot';
      const offWorld: [number, number, number] =
        charId === 'whale'
          ? [-0.12, 0.0, 0.11]
          : charId === 'lion'
            ? [-0.09, 0.02, 0.09]
            : charId === 'penguin'
              ? [-0.08, 0.02, 0.08]
              : [-0.07, 0.02, 0.07];
      swingPivot.position.set(
        offWorld[0] * invParentScale,
        offWorld[1] * invParentScale,
        offWorld[2] * invParentScale,
      );
      socketR.add(swingPivot);

      racket.scale.setScalar(this.racketScaleCur * this.glbInvModelScale);
      // 手掌稳握拍柄中段（柄长 0.42m），拍面零偏转交由 Racket_Swing_Pivot 统一动画驱动
      racket.position.set(0, -0.10 * invParentScale, 0);
      racket.rotation.set(0, 0, 0);
      swingPivot.add(racket);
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

    // 使用代码手K夸张卡通网球动作库替换旧 GLB 内置剪辑
    this.glbActions.clear();
    this.activeLocoAction = null;
    this.activeSwingAction = null;
    this.activeSwingClip = null;
    this.activeOverrideAction = null;
    this.activeOverrideClip = null;
    this.swingRemaining = 0;
    this.overrideTimer = 0;
    this.anticipationWeight = 0;
    this.previewFreezeActive = false;

    const tennisClips = buildTennisClips(calib);
    this.glbMixer = new THREE.AnimationMixer(cloned);
    tennisClips.forEach((clip, clipName) => {
      if (!this.glbMixer) return;
      const action = this.glbMixer.clipAction(clip);
      const isLoop = LOOP_CLIPS.has(clipName);
      action.setLoop(isLoop ? THREE.LoopRepeat : THREE.LoopOnce, isLoop ? Infinity : 1);
      action.clampWhenFinished = !isLoop;
      action.enabled = true;
      action.setEffectiveWeight(0);
      this.glbActions.set(clipName, action);
    });

    const readyAct = this.glbActions.get('Ready');
    if (readyAct) {
      readyAct.setEffectiveWeight(1);
      readyAct.play();
      this.activeLocoAction = readyAct;
    }
  }

  private resolveSwingClip(kind: SwingKind, hand: SwingHand): SwingClipName {
    if (kind === 'serve') return 'Serve';
    if (kind === 'smash' || kind === 'parry') return 'Smash';
    if (kind === 'slice') return hand === 'back' ? 'BackSlice' : 'ForeSlice';
    return hand === 'back' ? 'BackDrive' : 'ForeDrive';
  }

  public setLocomotion(localX: number, localZ: number): void {
    const spd = Math.hypot(localX, localZ);
    this.locoSpeed = spd;
    if (spd < 0.12) {
      this.locoClip = 'Ready';
    } else if (Math.abs(localX) > Math.abs(localZ) * 1.15) {
      // 模型局部朝 +Z 时右手在 -X，因此 localX < 0 为向右滑步
      this.locoClip = localX < 0 ? 'ShuffleR' : 'ShuffleL';
    } else {
      this.locoClip = 'Run';
    }
  }

  public setAnticipation(hand: SwingHand | null, kind: 'drive' | 'slice' | 'smash' = 'drive'): void {
    if (hand) {
      this.lastAnticipationHand = hand;
      this.anticipationHand = hand;
      this.anticipationKind = kind;
      this.anticipationClip = this.resolveSwingClip(kind, hand);
    } else {
      this.anticipationHand = null;
    }
  }

  public playSplitStep(): void {
    if (this.activeSwingAction || this.activeOverrideClip) return;
    this.splitStepTimer = 0.25;
    const act = this.glbActions.get('SplitStep');
    if (act && this.glbMixer) {
      act.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
    }
  }

  public playSwing(kind: SwingKind, hand: SwingHand, connected: boolean): void {
    this.lastAnticipationHand = hand;
    this.activeAnim = kind === 'parry' ? 'PerfectParry' : kind === 'slice' ? 'Swing_L' : 'Swing_R';
    const clipName = this.resolveSwingClip(kind, hand);
    const meta = SWING_CLIP_META[clipName];
    const ts = connected ? (kind === 'parry' ? 1.3 : 1.0) : 1.6;
    const startT = connected ? Math.max(0, meta.contact - 0.05) : 0;

    this.activeSwingClip = clipName;
    this.activeSwingUseUpper = this.locoSpeed > 0.15;
    this.swingTimeScale = ts;
    this.swingRemaining = Math.max(0.12, (meta.end - startT) / ts);
    this.swingContactStart = Math.max(0, meta.contact - 0.05);
    this.swingContactEnd = meta.contact + 0.15;
    this.swingElapsed = startT;
    this.animTimer = this.swingRemaining;
    this.anticipationWeight = 0;
    this.activeOverrideClip = null;
    this.overrideTimer = 0;
    this.ribbonCount = 0;
    this.ribbonFade = 0;
    this.swingArcDur = kind === 'parry' ? 0.42 : 0.38;
    this.swingArcTimer = this.swingArcDur;
    this.swingArcSweepDir = hand === 'back' ? -1 : 1;
    this.swingArcStartRot = hand === 'back' ? 0.55 : -0.85;
    this.swingArcMesh.rotation.x = kind === 'smash' || kind === 'serve' ? -0.18 : -Math.PI * 0.44;
    this.swingArcMesh.position.set(0, kind === 'smash' || kind === 'serve' ? 1.48 : 0.96, 0.16);

    if (this.glbMixer) {
      const targetName = this.activeSwingUseUpper ? `${clipName}_Upper` : clipName;
      const next = this.glbActions.get(targetName) ?? this.glbActions.get(clipName);
      if (next) {
        if (this.activeSwingAction && this.activeSwingAction !== next) {
          this.activeSwingAction.setEffectiveWeight(0);
          this.activeSwingAction.stop();
        }
        next.reset();
        next.time = startT;
        next.setEffectiveTimeScale(ts);
        next.setEffectiveWeight(1);
        next.play();
        this.activeSwingAction = next;
      }
    }
  }

  public playAnim(state: AnimStateKey, duration = 0.28): void {
    this.activeAnim = state;
    this.animTimer = duration;

    if (!this.glbMixer || this.glbActions.size === 0) return;

    switch (state) {
      case 'Swing_L':
        this.playSwing('slice', this.lastAnticipationHand, true);
        return;
      case 'Swing_R':
        this.playSwing('drive', this.lastAnticipationHand, true);
        return;
      case 'PerfectParry':
        this.playSwing('parry', this.lastAnticipationHand, true);
        return;
      case 'ServeToss': {
        this.activeOverrideClip = 'ServeToss';
        this.overrideTimer = Math.max(0.18, duration);
        this.activeSwingAction = null;
        this.activeSwingClip = null;
        this.swingRemaining = 0;
        const act = this.glbActions.get('Serve');
        if (act) {
          act.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
          this.activeOverrideAction = act;
        }
        return;
      }
      case 'Frozen': {
        this.activeOverrideClip = 'Frozen';
        this.overrideTimer = Math.max(0.1, duration);
        this.activeSwingAction = null;
        this.activeSwingClip = null;
        this.swingRemaining = 0;
        const act = this.glbActions.get('HitReact');
        if (act) {
          act.reset();
          act.time = 0.1;
          act.setEffectiveTimeScale(0).setEffectiveWeight(1).play();
          this.activeOverrideAction = act;
        }
        return;
      }
      case 'HitWall':
      case 'Shock': {
        this.activeOverrideClip = 'HitReact';
        this.overrideTimer = Math.max(0.35, duration);
        this.activeSwingAction = null;
        this.activeSwingClip = null;
        this.swingRemaining = 0;
        const act = this.glbActions.get('HitReact');
        if (act) {
          act.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
          this.activeOverrideAction = act;
        }
        return;
      }
      case 'Dive_MissHand': {
        this.activeOverrideClip = 'Dive';
        this.overrideTimer = Math.max(0.42, duration);
        this.diveRibbonTimer = 0.34;
        this.ribbonCount = 0;
        // RingGeometry theta=0 默认指向本地 +X；经 p1 rotation.y=π 后变画面左侧，
        // 因此加上 π 把月牙弧肚甩到本地 -X（画面右侧持拍侧）！
        this.swingArcDur = 0.42;
        this.swingArcTimer = 0.42;
        this.swingArcSweepDir = 1;
        this.swingArcStartRot = Math.PI - 0.55;
        this.swingArcMesh.rotation.x = -Math.PI * 0.42;
        this.swingArcMesh.position.set(-0.32, 0.92, 0.34);
        this.activeSwingAction = null;
        this.activeSwingClip = null;
        this.swingRemaining = 0;
        const act = this.glbActions.get('Dive');
        if (act) {
          act.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
          this.activeOverrideAction = act;
        }
        return;
      }
      case 'UltCharge': {
        this.activeOverrideClip = 'UltCharge';
        this.overrideTimer = Math.max(0.4, duration);
        this.activeSwingAction = null;
        this.activeSwingClip = null;
        this.swingRemaining = 0;
        const act = this.glbActions.get('UltCharge');
        if (act) {
          act.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
          this.activeOverrideAction = act;
        }
        return;
      }
      case 'Win': {
        this.activeOverrideClip = 'Win';
        this.overrideTimer = Math.max(0.6, duration);
        this.activeSwingAction = null;
        this.activeSwingClip = null;
        this.swingRemaining = 0;
        const act = this.glbActions.get('Win');
        if (act) {
          act.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
          this.activeOverrideAction = act;
        }
        return;
      }
      default:
        break;
    }
  }

  public freezePoseForPreview(clipName: string | null, timeSec = 0): void {
    if (!this.glbMixer) {
      this.previewFreezeActive = false;
      return;
    }
    if (clipName === null) {
      this.previewFreezeActive = false;
      this.glbActions.forEach((act) => {
        act.stop();
        act.setEffectiveWeight(0);
      });
      const readyAct = this.glbActions.get('Ready');
      if (readyAct) {
        readyAct.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
        this.activeLocoAction = readyAct;
      }
      this.glbMixer.update(0);
      return;
    }
    this.previewFreezeActive = true;
    this.ribbonMesh.visible = false;
    this.swingArcMesh.visible = false;
    this.glbActions.forEach((act) => {
      act.stop();
      act.setEffectiveWeight(0);
    });
    const target = this.glbActions.get(clipName) ?? this.glbActions.get('Ready');
    if (target) {
      target.reset();
      target.play();
      target.time = Math.max(0, Math.min(target.getClip().duration, timeSec));
      target.setEffectiveTimeScale(0);
      target.setEffectiveWeight(1);
    }
    this.glbMixer.update(0);
    this.root.updateMatrixWorld(true);
  }

  public auditClipsPenetration(): ClipPenetrationEntry[] {
    if (!this.glbMixer || !this.glbRoot) return [];
    const savedFreeze = this.previewFreezeActive;
    const savedRootPos = this.root.position.clone();
    const savedRootRotY = this.root.rotation.y;
    this.root.position.set(0, 0, 0);
    this.root.rotation.y = 0;

    const neckObj = this.glbRoot.getObjectByName('neck_01');
    const handObj = this.glbRoot.getObjectByName('hand_r');
    const clipsToAudit = ['Ready', 'ForeDrive', 'BackDrive', 'ForeSlice', 'BackSlice', 'Smash', 'Serve', 'Dive', 'Win'];
    const headBaseW = new THREE.Vector3();
    const headTopY = this.glbHeadBounds.topLocalY;
    const results: ClipPenetrationEntry[] = [];

    for (const clipName of clipsToAudit) {
      const act = this.glbActions.get(clipName);
      if (!act) continue;
      const dur = act.getClip().duration;
      let minHand = Infinity;
      let minRacket = Infinity;
      let headR = 0.25;

      for (let t = 0; t <= dur + 1e-4; t += 0.04) {
        this.freezePoseForPreview(clipName, Math.min(dur, t));
        if (neckObj) neckObj.getWorldPosition(headBaseW);
        else headBaseW.set(0, this.glbHeadBounds.neckLocalY, 0);

        const headH = Math.max(0.18, headTopY - this.glbHeadBounds.neckLocalY);
        const hCenterY = headBaseW.y + (this.charId === 'frog' ? headH * 0.48 : headH * 0.5);
        headR = this.charId === 'frog' ? Math.max(headH * 0.45, 0.22) : headH * 0.42;

        if (handObj) {
          handObj.getWorldPosition(this.tmpHand);
          const dH = Math.hypot(this.tmpHand.x - headBaseW.x, this.tmpHand.y - hCenterY, this.tmpHand.z - headBaseW.z);
          if (dH < minHand) minHand = dH;
        }
        this.getRacketWorldPosition(this.tmpRacket);
        const dR = Math.hypot(this.tmpRacket.x - headBaseW.x, this.tmpRacket.y - hCenterY, this.tmpRacket.z - headBaseW.z);
        if (dR < minRacket) minRacket = dR;
      }

      results.push({
        clip: clipName,
        minHandDist: Number(minHand.toFixed(3)),
        minRacketDist: Number(minRacket.toFixed(3)),
        headR: Number(headR.toFixed(3)),
        pass: minHand >= headR && minRacket >= headR,
      });
    }

    this.root.position.copy(savedRootPos);
    this.root.rotation.y = savedRootRotY;
    if (!savedFreeze) this.freezePoseForPreview(null);
    return results;
  }

  private updateRacketRibbon(dt: number): void {
    if (this.diveRibbonTimer > 0) {
      this.diveRibbonTimer = Math.max(0, this.diveRibbonTimer - dt);
    }
    const active =
      !this.previewFreezeActive &&
      this.glbRacket !== null &&
      ((this.swingRemaining > 0 &&
        this.swingElapsed >= this.swingContactStart &&
        this.swingElapsed <= this.swingContactEnd) ||
        this.diveRibbonTimer > 0);

    if (active && this.glbRacket) {
      this.root.updateMatrixWorld(true);
      this.tmpTop.set(0, 1.15, 0);
      this.tmpBot.set(0, 0.52, 0);
      this.glbRacket.localToWorld(this.tmpTop);
      this.glbRacket.localToWorld(this.tmpBot);
      this.root.worldToLocal(this.tmpTop);
      this.root.worldToLocal(this.tmpBot);

      // 历史队列整体右移 1 槽
      for (let i = RIBBON_SAMPLES - 1; i > 0; i--) {
        const dst = i * 3;
        const src = (i - 1) * 3;
        this.ribbonTopHistory[dst] = this.ribbonTopHistory[src];
        this.ribbonTopHistory[dst + 1] = this.ribbonTopHistory[src + 1];
        this.ribbonTopHistory[dst + 2] = this.ribbonTopHistory[src + 2];
        this.ribbonBotHistory[dst] = this.ribbonBotHistory[src];
        this.ribbonBotHistory[dst + 1] = this.ribbonBotHistory[src + 1];
        this.ribbonBotHistory[dst + 2] = this.ribbonBotHistory[src + 2];
      }
      this.ribbonTopHistory[0] = this.tmpTop.x;
      this.ribbonTopHistory[1] = this.tmpTop.y;
      this.ribbonTopHistory[2] = this.tmpTop.z;
      this.ribbonBotHistory[0] = this.tmpBot.x;
      this.ribbonBotHistory[1] = this.tmpBot.y;
      this.ribbonBotHistory[2] = this.tmpBot.z;
      this.ribbonCount = Math.min(RIBBON_SAMPLES, this.ribbonCount + 1);
      this.ribbonFade = 0.86;
    } else if (this.ribbonFade > 0) {
      this.ribbonFade = Math.max(0, this.ribbonFade - (dt / 0.24) * 0.86);
    }

    if (this.ribbonFade > 0.01 && this.ribbonCount >= 2) {
      for (let i = 0; i < RIBBON_SAMPLES; i++) {
        const s = Math.min(i, this.ribbonCount - 1);
        const s3 = s * 3;
        const t = i / (RIBBON_SAMPLES - 1);
        const tx = this.ribbonTopHistory[s3];
        const ty = this.ribbonTopHistory[s3 + 1];
        const tz = this.ribbonTopHistory[s3 + 2];
        const bx = this.ribbonBotHistory[s3];
        const by = this.ribbonBotHistory[s3 + 1];
        const bz = this.ribbonBotHistory[s3 + 2];
        // 尾端渐窄收束
        const midX = (tx + bx) * 0.5;
        const midY = (ty + by) * 0.5;
        const midZ = (tz + bz) * 0.5;
        const narrow = 1 - t * 0.72;
        const vTop = i * 6;
        const vBot = vTop + 3;
        this.ribbonPositions[vTop] = midX + (tx - midX) * narrow;
        this.ribbonPositions[vTop + 1] = midY + (ty - midY) * narrow;
        this.ribbonPositions[vTop + 2] = midZ + (tz - midZ) * narrow;
        this.ribbonPositions[vBot] = midX + (bx - midX) * narrow;
        this.ribbonPositions[vBot + 1] = midY + (by - midY) * narrow;
        this.ribbonPositions[vBot + 2] = midZ + (bz - midZ) * narrow;
      }
      (this.ribbonGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      this.ribbonMat.opacity = this.ribbonFade;
      this.ribbonMesh.visible = true;
    } else {
      this.ribbonMesh.visible = false;
      if (this.ribbonFade <= 0) this.ribbonCount = 0;
    }

    // 同步驱动 153° 月牙挥拍刀光弧（前 40% 保持 0.92 高亮，后 60% 流畅淡出）
    if (this.swingArcTimer > 0 && !this.previewFreezeActive) {
      this.swingArcTimer = Math.max(0, this.swingArcTimer - dt);
      const u = 1 - this.swingArcTimer / Math.max(0.01, this.swingArcDur);
      this.swingArcMesh.visible = true;
      this.swingArcMesh.rotation.z = this.swingArcStartRot + this.swingArcSweepDir * u * 1.45;
      const sc = (0.92 + u * 0.42) * Math.min(1.8, this.racketScaleCur);
      this.swingArcMesh.scale.setScalar(sc);
      const fade = u < 0.45 ? 1.0 : Math.pow(Math.max(0, 1 - (u - 0.45) / 0.55), 1.3);
      this.swingArcMat.opacity = fade * 0.78;
    } else {
      this.swingArcMesh.visible = false;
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

    // 满能量超级赛亚人黄金烈焰气场（角色轮廓光 + 双层锯齿金焰 + 升腾火花 + 地面气浪）
    const showUltAura = ultReady && !fpvUltActive;
    if (dt === 0 && showUltAura) {
      this.ultGlowCur = 1;
    } else {
      this.ultGlowCur += ((showUltAura ? 1 : 0) - this.ultGlowCur) * Math.min(1, Math.max(0.016, dt) * 8);
    }
    const glowPulse = this.ultGlowCur * (0.78 + 0.22 * Math.sin(this.elapsed * 12));
    for (let i = 0; i < this.ultGlowUniforms.length; i++) {
      this.ultGlowUniforms[i].value = glowPulse;
    }
    this.ultAura.group.visible = showUltAura;
    if (showUltAura) {
      this.ultAura.group.position.y = this.modelContainer.position.y;
      const t = this.elapsed;
      for (let i = 0; i < this.ultAura.outerBlades.length; i++) {
        const b = this.ultAura.outerBlades[i];
        const w1 = Math.sin(t * b.speed + b.phase);
        const w2 = Math.sin(t * (b.speed * 0.63) + b.phase * 1.4);
        b.mesh.scale.set(b.baseScaleX * (0.92 + w2 * 0.10), b.baseScaleY * (0.98 + w1 * 0.18), 1);
        b.mesh.position.y = b.baseY + Math.max(0, w1) * 0.10;
        b.mat.opacity = Math.max(0.18, b.baseOpacity + w1 * 0.14);
      }
      for (let i = 0; i < this.ultAura.innerBlades.length; i++) {
        const b = this.ultAura.innerBlades[i];
        const w = Math.sin(t * b.speed + b.phase);
        b.mesh.scale.set(b.baseScaleX * (0.90 + w * 0.10), b.baseScaleY * (1.02 + w * 0.20), 1);
        b.mesh.position.y = b.baseY + Math.max(0, w) * 0.08;
        b.mat.opacity = Math.max(0.18, b.baseOpacity + w * 0.10);
      }
      for (let i = 0; i < this.ultAura.sparks.length; i++) {
        const sp = this.ultAura.sparks[i];
        const p = (t * sp.speed + sp.phase) % 1;
        const a = sp.angle + p * 0.65;
        const r = sp.radius * (0.96 - p * 0.18);
        sp.mesh.position.set(Math.sin(a) * r, 0.12 + p * 2.35, Math.cos(a) * r);
        sp.mesh.rotation.y = a;
        const sy = sp.baseScale * (0.6 + p * 0.9);
        sp.mesh.scale.set(sp.baseScale * (1 - p * 0.3), sy, 1);
        sp.mat.opacity = Math.sin(p * Math.PI) * 0.92;
      }
      this.ultAura.groundRing.rotation.z += dt * 1.15;
      const gPulse = 1 + Math.sin(t * 7.5) * 0.07;
      this.ultAura.groundRing.scale.set(gPulse, gPulse, 1);
      const rp = (t * 1.33) % 1;
      const rScale = 0.72 + rp * 0.85;
      this.ultAura.groundRipple.scale.set(rScale, rScale, 1);
      this.ultAura.groundRippleMat.opacity = (1 - rp) * 0.72;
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
      this.modelContainer.rotation.z = -localX * arc * 0.65;
      this.modelContainer.rotation.x = localZ * arc * 0.85;
      this.modelContainer.scale.set(1 - arc * 0.08, 1 + arc * 0.14, 1 + arc * 0.08);
    } else {
      this.modelContainer.position.x = 0;
      this.modelContainer.position.y = 0;
      this.modelContainer.rotation.x = 0;
      this.modelContainer.rotation.z = 0;
      this.modelContainer.scale.set(1, 1, 1);
    }

    // 驱动代码手K网球动作库（分层混合 + 提前引拍 + 拍面拖尾）
    if (this.glbRacket) {
      const mul = this.glbRacketAttachedToSocket ? this.glbInvModelScale : 1;
      this.glbRacket.scale.setScalar(this.racketScaleCur * mul);
      this.glbRacket.visible = !shocked;
    }
    if (this.glbAnimPivot && !this.proceduralParts) {
      const pv = this.glbAnimPivot;
      pv.position.y = 0;
      pv.rotation.set(0, 0, 0);
      pv.scale.set(1, 1, 1);

      if (this.glbMixer && !this.previewFreezeActive) {
        // 状态覆盖优先级（Win / UltCharge / Dive / HitReact / Frozen / ServeToss）
        if (ultChanneling && this.activeOverrideClip !== 'UltCharge') {
          this.playAnim('UltCharge', 0.5);
        } else if (frozen && this.activeOverrideClip !== 'Frozen') {
          this.playAnim('Frozen', 0.4);
        } else if ((hitWall || shocked) && this.activeOverrideClip !== 'HitReact') {
          this.playAnim('HitWall', 0.4);
        }

        if (this.overrideTimer > 0) {
          this.overrideTimer = Math.max(0, this.overrideTimer - dt);
          if (this.overrideTimer === 0 && !ultChanneling && !frozen && !hitWall && !shocked) {
            this.activeOverrideClip = null;
            this.activeOverrideAction = null;
          }
        }

        if (this.swingRemaining > 0) {
          this.swingRemaining = Math.max(0, this.swingRemaining - dt);
          this.swingElapsed += dt * this.swingTimeScale;
          if (this.swingRemaining === 0) {
            this.activeSwingAction = null;
            this.activeSwingClip = null;
          }
        }

        if (this.splitStepTimer > 0) {
          this.splitStepTimer = Math.max(0, this.splitStepTimer - dt);
        }

        // 提前引拍平滑权重渐变
        const canAnticipate = !this.activeOverrideClip && this.swingRemaining <= 0 && !frozen && !hitWall && !shocked;
        const targetAntW = canAnticipate && this.anticipationHand && this.anticipationClip ? 1 : 0;
        this.anticipationWeight += (targetAntW - this.anticipationWeight) * Math.min(1, dt * 10);

        const movingNow = this.locoSpeed > 0.15;
        const upperActive = this.swingRemaining > 0 || this.anticipationWeight > 0.05;
        const wantLayered = movingNow && upperActive && !this.activeOverrideClip;

        // 1. 先归零所有权重（下一帧前会按当前活跃层精准赋值，避免旧轨道残留）
        let keepLoco: THREE.AnimationAction | null = null;
        let keepSwing: THREE.AnimationAction | null = null;
        let keepAnt: THREE.AnimationAction | null = null;
        let keepOvr: THREE.AnimationAction | null = null;

        if (this.activeOverrideClip && this.activeOverrideAction) {
          keepOvr = this.activeOverrideAction;
        } else {
          if (this.swingRemaining > 0 && this.activeSwingClip) {
            const desiredSwingName = wantLayered ? `${this.activeSwingClip}_Upper` : this.activeSwingClip;
            const swAct = this.glbActions.get(desiredSwingName) ?? this.glbActions.get(this.activeSwingClip) ?? null;
            if (swAct) {
              if (this.activeSwingAction && this.activeSwingAction !== swAct) {
                swAct.reset();
                swAct.time = Math.min(swAct.getClip().duration, this.activeSwingAction.time);
              }
              swAct.setEffectiveTimeScale(this.swingTimeScale);
              swAct.setEffectiveWeight(1);
              if (!swAct.isRunning()) swAct.play();
              this.activeSwingAction = swAct;
              keepSwing = swAct;
            }
          } else if (this.anticipationWeight > 0.02 && this.anticipationClip) {
            const antName = wantLayered ? `${this.anticipationClip}_Upper` : this.anticipationClip;
            const antAct = this.glbActions.get(antName) ?? this.glbActions.get(this.anticipationClip) ?? null;
            if (antAct) {
              const meta = SWING_CLIP_META[this.anticipationClip];
              antAct.time = meta.windupPeak;
              antAct.setEffectiveTimeScale(0);
              antAct.setEffectiveWeight(this.anticipationWeight);
              if (!antAct.isRunning()) antAct.play();
              keepAnt = antAct;
            }
          }

          if (!keepSwing || wantLayered) {
            const effectiveLoco: LocoClipName =
              this.splitStepTimer > 0 && !movingNow
                ? 'SplitStep'
                : this.locoSpeed > 0.12
                  ? this.locoClip
                  : moveLen > 0.15
                    ? 'Run'
                    : 'Ready';
            const locoName = wantLayered ? `${effectiveLoco}_Lower` : effectiveLoco;
            const lAct = this.glbActions.get(locoName) ?? this.glbActions.get(effectiveLoco) ?? this.glbActions.get('Ready') ?? null;
            if (lAct) {
              const locoW = keepAnt ? Math.max(0.05, wantLayered ? 1 : 1 - this.anticipationWeight) : 1;
              if (this.activeLocoAction && this.activeLocoAction !== lAct && lAct.isRunning() === false) {
                lAct.reset();
              }
              lAct.setEffectiveTimeScale(1);
              lAct.setEffectiveWeight(locoW);
              if (!lAct.isRunning()) lAct.play();
              this.activeLocoAction = lAct;
              keepLoco = lAct;
            }
          }
        }

        if (keepOvr) {
          keepOvr.setEffectiveWeight(1);
          if (!keepOvr.isRunning()) keepOvr.play();
        }

        this.glbActions.forEach((act) => {
          if (act !== keepLoco && act !== keepSwing && act !== keepAnt && act !== keepOvr) {
            const w = act.getEffectiveWeight();
            if (w > 0.001) {
              const nextW = Math.max(0, w - dt * 10);
              act.setEffectiveWeight(nextW);
              if (nextW === 0) act.stop();
            }
          }
        });

        this.glbMixer.update(dt);
      }

      this.updateRacketRibbon(dt);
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
