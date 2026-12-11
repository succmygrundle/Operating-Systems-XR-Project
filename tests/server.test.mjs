// CyberOS server: globe, Threat Atlas, APIs, voice SDK, private files. Runs with no keys and no network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const k of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'ELEVENLABS_API_KEY', 'DEEPINFRA_API_KEY']) delete process.env[k];
process.env.LOCAL_VOICE = 'off';
const { createServer } = await import('../server.mjs');

async function withServer(fn) {
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try { await fn(`http://127.0.0.1:${server.address().port}`); } finally { await new Promise((r) => server.close(r)); }
}

test('globe, Threat Atlas, guide and local CesiumJS are served', async () => {
  await withServer(async (base) => {
    assert.deepEqual(await (await fetch(base + '/healthz')).json(), { ok: true, app: 'CyberOS' });
    const home = await (await fetch(base + '/')).text();
    assert.match(home, /href="atlas\/"/);
    assert.match(home, /id="campusHome"/, 'element kept: app.js wires it');
    const atlas = await (await fetch(base + '/atlas/')).text();
    assert.match(atlas, /Threat <span>Atlas<\/span>/);
    assert.match(await (await fetch(base + '/atlas/out/events.js')).text(), /THREAT_ATLAS_DATA/);
    const globeJs = await (await fetch(base + '/atlas/atlas-globe.js')).text();
    // Regression: three.js gives its canvas an inline display:block; if it isn't hidden it covers the CesiumJS globe
    // and swallows every click, drag, scroll and touch.
    assert.match(globeJs, /el\.style\.display = 'none'/);
    assert.match(globeJs, /squeezestart/, 'controller grip recenters');
    assert.match(globeJs, /gamepad\?\.axes/, 'thumbstick spins');
    assert.match(atlas, /document\.addEventListener\("keydown"/, 'keyboard controls');
    assert.equal((await fetch(base + '/vendor/cesium/Cesium.js')).status, 200);
    assert.match(await (await fetch(base + '/guide/')).text(), /Threat Atlas/);
    assert.equal((await fetch(base + '/atlas', { redirect: 'manual' })).status, 308);
    const sdk = await fetch(base + '/shared/alvernia-voice.js');
    assert.equal(sdk.status, 200);
  });
});

test('APIs: status, voice off without keys, cross-site uploads refused, private files hidden', async () => {
  await withServer(async (base) => {
    const status = await (await fetch(base + '/api/cyber/status')).json();
    assert.equal(status.app, 'CyberOS');
    assert.equal(status.voice, false);
    assert.equal((await fetch(base + '/api/ai/status')).status, 200);
    const r = await fetch(base + '/api/cyber/atlas', { method: 'POST', headers: { origin: 'https://elsewhere.example', 'content-type': 'text/csv' }, body: 'id' });
    assert.equal(r.status, 403);
    for (const p of ['/runtime/cyber.mjs', '/server.mjs', '/../cyber-atlas/coordinator.py', '/%2e%2e/package.json', '/.env']) assert.notEqual((await fetch(base + p)).status, 200, p);
  });
});

test('Threat Atlas: an uploaded CSV runs through the Python pipeline (when Python 3 is installed)', async (t) => {
  await withServer(async (base) => {
    const pipeline = await (await fetch(base + '/api/cyber/atlas')).json();
    assert.equal(typeof pipeline.pipeline, 'boolean');
    if (!pipeline.pipeline) return t.skip('Python 3 not found');
    const csv = fs.readFileSync(path.join(ROOT, 'cyber-atlas/data/sample-events.csv'), 'utf8')
      + 'EVT-001,2026-11-18T09:00:00Z,192.0.2.10,198.51.100.20,40.7,-74.0,failed_login,duplicate\n'
      + 'BAD,2026-11-18T09:00:00Z,1,2,999,0,port_scan,out of range\n';
    const r = await fetch(base + '/api/cyber/atlas?queue=32', { method: 'POST', headers: { 'content-type': 'text/csv' }, body: csv });
    const run = await r.json();
    assert.equal(r.status, 200, JSON.stringify(run));
    assert.equal(run.geojson.features.length, 10);
    assert.match(run.report, /duplicates: 1/);
    assert.match(run.report, /rejected: 1/);
    assert.match(run.report, /accounting_ok: True/);
  });
});
