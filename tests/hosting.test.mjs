// Hostinger / managed-host readiness: the entry file starts under `node` and under a host's require() wrapper,
// and package.json points the host at it.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function boot(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: ROOT,
      env: { ...process.env, PORT: '0', HOST: '127.0.0.1', LOCAL_VOICE: 'off', ANTHROPIC_API_KEY: '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('no start: ' + out)); }, 15000);
    child.stdout.on('data', (d) => {
      out += d;
      const m = out.match(/http:\/\/localhost:(\d+)/);
      if (m) { clearTimeout(timer); resolve({ child, base: `http://127.0.0.1:${m[1]}` }); }
    });
    child.stderr.on('data', (d) => { out += d; });
    child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`exited ${code}: ${out}`)); });
  });
}

for (const [name, args] of [['node server.js', ['server.js']], ['a host wrapper that require()s server.js', ['-e', "require('./server.js')"]]]) {
  test(`entry file starts with ${name}`, async () => {
    const { child, base } = await boot(args);
    try {
      assert.deepEqual(await (await fetch(base + '/healthz')).json(), { ok: true, app: 'CyberOS' });
      assert.equal((await fetch(base + '/atlas/')).status, 200);
      assert.equal((await fetch(base + '/server.js')).status, 404, 'server files are not served');
    } finally {
      child.removeAllListeners('exit');
      child.kill('SIGTERM');
    }
  });
}

test('package.json points managed hosts at the right files', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.main, 'server.js');
  assert.equal(pkg.scripts.start, 'node server.js');
  assert.equal(pkg.scripts.build, 'node scripts/build.cjs');
  assert.notEqual(pkg.type, 'module', 'server.js must stay CommonJS so require() wrappers can load it');
});
