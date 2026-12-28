import { NodeIO } from '@gltf-transform/core';
import { weld, simplify, prune } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import fs from 'node:fs';

const [, , srcPath, dstPath, ratioArg, errorArg] = process.argv;
if (!srcPath || !dstPath) {
  console.error('用法: node tools/decimate_glb.mjs <输入.glb> <输出.glb> [ratio=0.013] [error=0.015]');
  process.exit(1);
}

const targetRatio = Number(ratioArg ?? 0.013);
const targetError = Number(errorArg ?? 0.015);

await MeshoptSimplifier.ready;
const io = new NodeIO();
const doc = await io.read(srcPath);

function countTris(document) {
  let total = 0;
  for (const mesh of document.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const idx = prim.getIndices();
      if (idx) total += Math.floor(idx.getCount() / 3);
      else {
        const pos = prim.getAttribute('POSITION');
        if (pos) total += Math.floor(pos.getCount() / 3);
      }
    }
  }
  return total;
}

const beforeTris = countTris(doc);
await doc.transform(
  weld({ tolerance: 0.0005 }),
  simplify({ simplifier: MeshoptSimplifier, ratio: targetRatio, error: targetError, lockBorder: false }),
  prune(),
);
const afterTris = countTris(doc);

await io.write(dstPath, doc);
const beforeMb = fs.statSync(srcPath).size / (1024 * 1024);
const afterMb = fs.statSync(dstPath).size / (1024 * 1024);
console.log(
  `DECIMATE_OK: ${beforeMb.toFixed(2)}MB -> ${afterMb.toFixed(2)}MB | tris ${beforeTris} -> ${afterTris} (ratio=${targetRatio}, error=${targetError})`,
);
