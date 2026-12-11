#!/usr/bin/env node
// CyberOS server: the CVE globe (/), the Threat Atlas (/atlas/), their APIs (/api/cyber/*) and the optional
// shared voice layer (/api/ai/*, /shared/alvernia-voice.js). Node 20.19+, no npm packages required.
//
//   npm start                                   http://localhost:8080   (Hostinger and other hosts: entry file server.js)
//   NVD_API_KEY=...        optional: faster NVD refreshes (the app works from its bundled snapshot without it)
//   ANTHROPIC_API_KEY=...  optional: the Analyst and Sentinel answer free-form questions with Claude
//   npm run voice:download optional: free local voice (Kokoro + Moonshine, ~280 MB, no key, no per-use cost)
//   ATLAS_PYTHON=...       optional: Python 3 used for Threat Atlas CSV uploads (default python3, then python)
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, 'public');
const SDK = path.join(HERE, 'voice', 'alvernia-voice.js');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.geojson': 'application/geo+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.wasm': 'application/wasm', '.woff': 'font/woff',
  '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml',
  '.ktx2': 'image/ktx2', '.map': 'application/json', '.bin': 'application/octet-stream', '.md': 'text/plain; charset=utf-8',
};

const lazy = (file) => { let p; return () => (p ??= import(pathToFileURL(path.join(HERE, 'runtime', file)).href)); };
const cyber = lazy('cyber.mjs');
const ai = lazy('ai.mjs');

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function sendFile(req, res, file) {
  const stat = await fs.promises.stat(file).catch(() => null);
  if (!stat?.isFile()) return json(res, 404, { error: 'File not found' });
  res.writeHead(200, {
    'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
    'content-length': stat.size,
    'cache-control': /\.(html|js|mjs|json|geojson)$/.test(file) ? 'no-cache' : 'public, max-age=300',
  });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

export async function handle(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/healthz') return json(res, 200, { ok: true, app: 'CyberOS' });
    if (url.pathname.startsWith('/api/cyber/')) return await (await cyber()).handle(req, res, url);
    if (url.pathname.startsWith('/api/')) return await (await ai()).handle(req, res, url);
    if (!['GET', 'HEAD'].includes(req.method)) return json(res, 405, { error: 'GET required' });
    if (url.pathname === '/shared/alvernia-voice.js') return await sendFile(req, res, SDK);
    if (['/atlas', '/guide'].includes(url.pathname)) { res.writeHead(308, { location: url.pathname + '/' + url.search }); return res.end(); }
    const decoded = decodeURIComponent(url.pathname);
    if (decoded.includes('\0') || decoded.includes('\\') || decoded.split('/').some((p) => p.startsWith('.'))) return json(res, 404, { error: 'Not found' });
    const target = path.resolve(ROOT, '.' + (decoded.endsWith('/') ? decoded + 'index.html' : decoded));
    if (!target.startsWith(ROOT + path.sep)) return json(res, 403, { error: 'Forbidden' });
    return await sendFile(req, res, target);
  } catch (error) {
    if (res.headersSent) return res.destroy();
    json(res, error instanceof SyntaxError ? 400 : error.status || 500, { error: error instanceof SyntaxError ? 'Invalid JSON' : error.message });
  }
}

export function createServer() {
  return http.createServer(handle);
}

/** Listen on PORT (default 8080). Called by server.js (the host entry file) and by `node server.mjs`. */
export function start({ port = Number(process.env.PORT || 8080), host = process.env.HOST || '0.0.0.0' } = {}) {
  const server = createServer();
  server.listen(port, host, () => {
    console.log(`[CyberOS] http://localhost:${server.address().port}  globe: /  Threat Atlas: /atlas/  health: /healthz`);
    ai().then((m) => m.ai()).catch((e) => console.warn('[CyberOS] voice layer did not start:', e.message));
  });
  process.once('SIGTERM', () => server.close(() => process.exit(0)));
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) start();
