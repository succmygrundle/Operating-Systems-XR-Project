'use strict';

// CommonJS entry intentionally starts on BOTH `node server.js` and `require()`.
// Managed hosting may load this file from its own startup wrapper.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const ROOT = path.join(__dirname, 'public');
const VERSION = '1.1.0';
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.mp3': 'audio/mpeg',
  '.wasm': 'application/wasm', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.bin': 'application/octet-stream'
};
let aiPromise;
let cyberPromise;
function cyber() {
  if (!cyberPromise) cyberPromise = import(pathToFileURL(path.join(__dirname, 'runtime/cyber.mjs')).href);
  return cyberPromise;
}
function ai() {
  // Existing tutor functions, byte-for-byte unchanged. No key needed to boot.
  if (!aiPromise) aiPromise = import(pathToFileURL(path.join(__dirname, 'runtime/core.mjs')).href);
  return aiPromise;
}
function json(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}
async function read(req) {
  const chunks = []; let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 8e6) throw Object.assign(new Error('Request too large'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function handle(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-AlverniaOS-Version', VERSION);
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/healthz') return json(res, 200, { ok: true, app: 'AlverniaOS', version: VERSION });
    if (url.pathname === '/api/health') return json(res, 200, { ...(await ai()).health(), app: 'AlverniaOS', version: VERSION });
    if (url.pathname.startsWith('/api/cyber/')) return await (await cyber()).handle(req, res, url);
    if (url.pathname.startsWith('/api/')) {
      if (!['/api/tutor', '/api/stt', '/api/tts'].includes(url.pathname)) return json(res, 404, { error: 'Unknown API route' });
      if (req.method !== 'POST') return json(res, 405, { error: 'POST required' });
      const core = await ai();
      if (url.pathname === '/api/tutor') return json(res, 200, await core.tutor(JSON.parse(await read(req))));
      if (url.pathname === '/api/stt') {
        if (!core.health().stt) return json(res, 503, { error: 'Voice transcription is not configured' });
        return json(res, 200, await core.stt(await read(req), req.headers['content-type'] || 'audio/webm'));
      }
      if (!core.health().tts) return json(res, 503, { error: 'Voice output is not configured' });
      const audio = await core.tts(JSON.parse(await read(req)).text);
      res.writeHead(200, { 'content-type': 'audio/mpeg', 'cache-control': 'no-store' }); return res.end(audio);
    }
    if (!['GET', 'HEAD'].includes(req.method)) return json(res, 405, { error: 'GET required' });
    if (['/tutor','/diamond','/meditate','/cyber'].includes(url.pathname)) { res.writeHead(308, { location: url.pathname + '/' + url.search }); return res.end(); }
    const decoded = decodeURIComponent(url.pathname);
    if (decoded.includes('\0') || decoded.includes('\\')) return json(res, 400, { error: 'Invalid path' });
    if (decoded.split('/').some(part => part.startsWith('.'))) return json(res, 404, { error: 'Not found' });
    const target = path.resolve(ROOT, '.' + (decoded.endsWith('/') ? decoded + 'index.html' : decoded));
    if (!target.startsWith(ROOT + path.sep)) return json(res, 403, { error: 'Forbidden' });
    const stat = await fs.promises.stat(target).catch(() => null);
    if (!stat || !stat.isFile()) return json(res, 404, { error: 'File not found' });
    res.writeHead(200, {
      'content-type': TYPES[path.extname(target)] || 'application/octet-stream',
      'content-length': stat.size,
      'cache-control': /\.(html|js|mjs|json)$/.test(target) ? 'no-cache' : 'public, max-age=300'
    });
    if (req.method === 'HEAD') return res.end();
    const file = fs.createReadStream(target); file.on('error', () => res.destroy()); file.pipe(res);
  } catch (error) {
    if (res.headersSent) return res.destroy();
    json(res, error instanceof SyntaxError ? 400 : error.status || 500, { error: error instanceof SyntaxError ? 'Invalid JSON' : error.message });
  }
}

// Hostinger's standard TCP port is 3000; respect any assigned runtime PORT.
// Also accept --port / --host for local preview tools.
function arg(name) { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; }
const rawPort = process.env.PORT || arg('--port') || '3000';
const listenTarget = /^\d+$/.test(rawPort) ? Number(rawPort) : rawPort;
const host = arg('--host') || '0.0.0.0';
const server = http.createServer(handle);
server.on('error', error => {
  console.error('[AlverniaOS] Startup failed:', error.code || error.name, error.message);
  process.exitCode = 1;
});
function ready() {
  const address = server.address();
  console.log('[AlverniaOS] v' + VERSION + ' ready on ' + (typeof listenTarget === 'number' ? host + ':' + (address && address.port || listenTarget) : 'assigned socket'));
  console.log('[AlverniaOS] Menu: / | Tutor: /tutor/ | Health: /healthz');
}
if (typeof listenTarget === 'number') server.listen(listenTarget, host, ready);
else server.listen(listenTarget, ready);
process.once('SIGTERM', () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 5000).unref(); });
module.exports = server;
