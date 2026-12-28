// 零依赖本地静态服务器：node server.mjs [--open]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec } from 'node:child_process';

const root = path.dirname(fileURLToPath(import.meta.url));
const assetsRoot = path.resolve(root, 'assets');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.wasm': 'application/wasm',
};

const EXACT_ALLOW = new Set(['/index.html', '/styles.css', '/game.bundle.js']);

function resolveSafeFile(urlPath) {
  if (EXACT_ALLOW.has(urlPath)) {
    return path.join(root, urlPath.slice(1));
  }
  if (urlPath.startsWith('/assets/')) {
    const rel = urlPath.slice('/assets/'.length);
    if (!rel || rel.includes('\0')) return null;
    const candidate = path.resolve(assetsRoot, rel);
    if (candidate !== assetsRoot && !candidate.startsWith(assetsRoot + path.sep)) {
      return null;
    }
    return candidate;
  }
  return null;
}

const server = http.createServer((req, res) => {
  let reqPath = '/';
  try {
    reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
  } catch {
    res.writeHead(400);
    res.end('bad request');
    return;
  }

  if (reqPath === '/') reqPath = '/index.html';
  if (reqPath === '/favicon.ico') {
    res.writeHead(204);
    res.end();
    return;
  }

  const filePath = resolveSafeFile(reqPath);
  if (!filePath) {
    res.writeHead(404);
    res.end('not found');
    return;
  }

  fs.stat(filePath, (statErr, stat) => {
    if (statErr || !stat.isFile()) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    fs.readFile(filePath, (readErr, buf) => {
      if (readErr) {
        res.writeHead(404);
        res.end('not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      res.end(buf);
    });
  });
});

function listen(port, tries) {
  const onError = (e) => {
    if (e.code === 'EADDRINUSE' && tries > 0) {
      listen(port + 1, tries - 1);
    } else {
      console.error(e);
      process.exit(1);
    }
  };
  server.once('error', onError);
  server.listen({ port, host: '127.0.0.1', exclusive: true }, () => {
    server.removeListener('error', onError);
    const url = `http://127.0.0.1:${port}/`;
    console.log('Overclock Tennis server started: ' + url);
    if (process.argv.includes('--open') && process.env.MOJHON_NO_OPEN !== '1') {
      exec(`start "" "${url}"`);
    }
  });
}

listen(8780, 10);
