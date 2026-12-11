// CyberOS Threat Atlas: runs Nicholas Koch's Python pipeline (cyber-atlas/coordinator.py) on an uploaded CSV.
// Python 3 is optional. Without it the viewer still shows the bundled sample output and parses CSVs in the browser.
// The script runs with an argument array (no shell), in a fresh temp folder, one run at a time, with a time limit.
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'cyber-atlas');
export const MAX_CSV_BYTES = 512 * 1024;

function run(cmd, args, { timeout = 20000, cwd } = {}) {
  return new Promise(resolve => {
    let out = '', err = '', done = false;
    let child;
    try { child = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); }
    catch (error) { resolve({ code: -1, out, err: String(error.message) }); return; }
    const timer = setTimeout(() => { if (!done) { child.kill('SIGKILL'); err += '\nTimed out'; } }, timeout);
    child.stdout.on('data', d => { if (out.length < 20000) out += d; });
    child.stderr.on('data', d => { if (err.length < 20000) err += d; });
    child.on('error', error => { if (done) return; done = true; clearTimeout(timer); resolve({ code: -1, out, err: String(error.message) }); });
    child.on('close', code => { if (done) return; done = true; clearTimeout(timer); resolve({ code, out, err }); });
  });
}

export function createAtlas({ env = process.env, root = ROOT } = {}) {
  let found, busy = false;
  // Finds a Python 3 interpreter once: ATLAS_PYTHON, then python3, then python.
  function python() {
    found ??= (async () => {
      if (env.ATLAS_PYTHON === 'off') return null;
      for (const cmd of [env.ATLAS_PYTHON, 'python3', 'python'].filter(Boolean)) {
        const r = await run(cmd, ['--version'], { timeout: 5000 });
        const version = (r.out + r.err).match(/Python (3\.\d+)(\.\d+)?/);
        if (r.code === 0 && version && Number(version[1].split('.')[1]) >= 9) return { cmd, version: version[0] };
      }
      return null;
    })();
    return found;
  }

  async function status() {
    const py = await python();
    let script = false;
    try { await fs.access(path.join(root, 'coordinator.py')); script = true; } catch {}
    return { python: py?.version ?? null, pipeline: script && !!py };
  }

  async function analyze(csv, { queueSize = 32 } = {}) {
    const py = await python();
    if (!py) throw Object.assign(new Error('Python 3.9+ is not installed on this server. The viewer parsed your file in the browser instead.'), { status: 503 });
    if (busy) throw Object.assign(new Error('Another analysis is running. Try again in a moment.'), { status: 429 });
    const text = Buffer.isBuffer(csv) ? csv.toString('utf8') : String(csv ?? '');
    if (!text.trim()) throw Object.assign(new Error('The CSV file is empty.'), { status: 400 });
    if (Buffer.byteLength(text) > MAX_CSV_BYTES) throw Object.assign(new Error('CSV files up to 512 KB only.'), { status: 413 });
    const size = Math.max(1, Math.min(4096, Math.round(Number(queueSize)) || 32));
    busy = true;
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-'));
    try {
      const input = path.join(dir, 'events.csv'), out = path.join(dir, 'out');
      await fs.writeFile(input, text);
      const r = await run(py.cmd, ['-I', path.join(root, 'coordinator.py'), input, '--out', out, '--queue-size', String(size)], { cwd: dir, timeout: 20000 });
      const read = async (name, parse) => { try { const t = await fs.readFile(path.join(out, name), 'utf8'); return parse ? JSON.parse(t) : t; } catch { return null; } };
      const [geojson, session, report, rejects] = await Promise.all([read('events.geojson', true), read('session-report.json', true), read('report.txt'), read('rejects.log')]);
      if (!report) throw Object.assign(new Error('The pipeline did not finish: ' + (r.err.trim().split('\n').pop() || 'no output')), { status: 422 });
      return {
        ok: r.code === 0, python: py.version, report: report.trim(), session,
        geojson: geojson ?? { type: 'FeatureCollection', features: [] },
        rejects: (rejects || '').split('\n').filter(Boolean).slice(0, 50),
      };
    } finally {
      busy = false;
      fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  }

  return { status, analyze, python };
}
