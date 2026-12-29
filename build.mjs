import { build } from 'esbuild';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.join(root, 'game.bundle.js');
const assetsDir = path.join(root, 'assets');
const modelsDir = path.join(assetsDir, 'models');
const dracoDst = path.join(assetsDir, 'draco');
const distDir = path.join(root, '发布包_静态网站');

fs.mkdirSync(modelsDir, { recursive: true });

// 复制 Three.js 自带的 Draco 解码器到 assets/draco/，保障离线与 GitHub Pages 可用
const dracoSrc = path.join(root, 'node_modules', 'three', 'examples', 'jsm', 'libs', 'draco', 'gltf');
if (fs.existsSync(dracoSrc)) {
  if (fs.existsSync(dracoDst)) {
    fs.rmSync(dracoDst, { recursive: true, force: true });
  }
  fs.cpSync(dracoSrc, dracoDst, { recursive: true, force: true });
}

await build({
  entryPoints: [path.join(root, 'src', 'main.ts')],
  bundle: true,
  format: 'iife',
  target: 'es2020',
  outfile: outFile,
  minify: true,
  logLevel: 'info',
  sourcemap: false,
});

// 扫描 assets/models/ 里已就绪的外部 .glb 清单，避免网页对缺失文件发起 404 请求导致控制台报错
const knownModels = ['penguin.glb', 'lion.glb', 'mecha.glb', 'frog.glb', 'whale.glb', 'racket_default.glb'];
const availableModels = knownModels.filter((name) => fs.existsSync(path.join(modelsDir, name)));
const modelManifest = {
  models: availableModels,
  generatedAt: new Date().toISOString(),
};
fs.writeFileSync(path.join(modelsDir, 'manifest.json'), JSON.stringify(modelManifest, null, 2), 'utf8');

// 同步纯净静态发布包到 发布包_静态网站/，并给 index.html 引用注入短内容哈希防 GitHub Pages 旧缓存
fs.mkdirSync(distDir, { recursive: true });
for (const fileName of ['styles.css', 'game.bundle.js']) {
  const srcPath = path.join(root, fileName);
  if (fs.existsSync(srcPath)) {
    fs.copyFileSync(srcPath, path.join(distDir, fileName));
  }
}
const shortHash = (p) => crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex').slice(0, 8);
const cssHash = shortHash(path.join(root, 'styles.css'));
const jsHash = shortHash(path.join(root, 'game.bundle.js'));
const htmlSrc = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const htmlVersioned = htmlSrc
  .replace('./styles.css', `./styles.css?v=${cssHash}`)
  .replace('./game.bundle.js', `./game.bundle.js?v=${jsHash}`);
fs.writeFileSync(path.join(distDir, 'index.html'), htmlVersioned, 'utf8');

const assetsDist = path.join(distDir, 'assets');
if (fs.existsSync(assetsDist)) {
  fs.rmSync(assetsDist, { recursive: true, force: true });
}
fs.cpSync(assetsDir, assetsDist, {
  recursive: true,
  force: true,
  filter: (src) => {
    const base = path.basename(src);
    if (base.startsWith('.') || base === 'README.txt') return false;
    return true;
  },
});

console.log(`BUILD_OK bundle=${fs.statSync(outFile).size}B models=[${availableModels.join(',')}]`);
