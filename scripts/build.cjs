'use strict';
// CyberOS build step for Hostinger and other managed Node hosts (`npm run build`). Nothing to compile: it checks
// the upload is complete, reports whether Threat Atlas uploads can use Python here, and downloads the free voice
// models (~280 MB; skip with SKIP_VOICE_MODELS=1). It never fails the build except for missing files.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
for (const file of ['server.js', 'server.mjs', 'public/index.html', 'public/atlas/index.html', 'public/atlas/out/events.js',
  'public/vendor/cesium/Cesium.js', 'runtime/cyber.mjs', 'runtime/atlas.mjs', 'runtime/ai.mjs', 'voice/alvernia-voice.js', 'cyber-atlas/coordinator.py']) {
  if (!fs.existsSync(path.join(root, file))) { console.error(`[build] missing ${file}: upload the whole project (package.json at the top of the zip)`); process.exit(1); }
}

const py = [process.env.ATLAS_PYTHON, 'python3', 'python'].filter(Boolean).map((cmd) => {
  const r = spawnSync(cmd, ['--version'], { encoding: 'utf8', timeout: 10000, windowsHide: true });
  const v = `${r.stdout || ''}${r.stderr || ''}`.match(/Python (3)\.(\d+)/);
  return !r.error && r.status === 0 && v && Number(v[2]) >= 9 ? `${cmd} (${v[0]})` : null;
}).find(Boolean);
console.log(py ? `[atlas] CSV uploads run coordinator.py with ${py}` : '[atlas] no Python 3.9+ here: CSV uploads use the same scoring rules in the browser (no process queue).');

if (process.env.SKIP_VOICE_MODELS) console.log('[voice] model download skipped (SKIP_VOICE_MODELS)');
else {
  const r = spawnSync(process.execPath, [path.join(root, 'runtime', 'local-voice.mjs'), '--download'], { cwd: root, stdio: 'inherit', timeout: 20 * 60 * 1000 });
  if (r.error || r.status !== 0) console.log('[voice] model download did not finish: voice falls back to the browser. ' + (r.error?.message || ''));
}
console.log('CyberOS ready. Entry file: server.js (start: npm start). Globe: /  Threat Atlas: /atlas/  Health: /healthz');
