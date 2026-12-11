// Free, private voice that runs on this server: Kokoro-82M for speaking, Moonshine for listening.
// No API key and no per-use charge. Both models are open source (Apache-2.0) and run through the
// sherpa-onnx engine (npm package sherpa-onnx-node, pinned to 1.13.x because 2.x dropped the espeak
// fallback that lets Kokoro say words that are not in its dictionary).
//
// The models (~280 MB unpacked) download from the sherpa-onnx GitHub releases during `npm run build`,
// or on first start if the build could not fetch them. Speech runs in a child process so a slow or
// failed synthesis never blocks or crashes the web server.
//
//   LOCAL_VOICE=off          turn it off
//   VOICE_MODELS_DIR=...     where the models live (default: voice-models/ next to the app)
//   LOCAL_VOICE_THREADS=2    CPU threads per request
import { fork, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RELEASES = 'https://github.com/k2-fsa/sherpa-onnx/releases/download';
export const MODELS = {
  tts: { dir: 'kokoro-int8-multi-lang-v1_0', url: `${RELEASES}/tts-models/kokoro-int8-multi-lang-v1_0.tar.bz2`, check: 'model.int8.onnx',
    trim: ['lexicon-zh.txt', 'lexicon-gb-en.txt', 'dict', 'date-zh.fst', 'number-zh.fst', 'phone-zh.fst'] },
  stt: { dir: 'sherpa-onnx-moonshine-tiny-en-int8', url: `${RELEASES}/asr-models/sherpa-onnx-moonshine-tiny-en-int8.tar.bz2`, check: 'encode.int8.onnx', trim: ['test_wavs'] },
};
// Speaker order inside the Kokoro v1.0 model (its own id2speaker metadata).
export const KOKORO_SPEAKERS = ['af_alloy', 'af_aoede', 'af_bella', 'af_heart', 'af_jessica', 'af_kore', 'af_nicole', 'af_nova', 'af_river', 'af_sarah', 'af_sky',
  'am_adam', 'am_echo', 'am_eric', 'am_fenrir', 'am_liam', 'am_michael', 'am_onyx', 'am_puck', 'am_santa', 'bf_alice', 'bf_emma', 'bf_isabella', 'bf_lily',
  'bm_daniel', 'bm_fable', 'bm_george', 'bm_lewis'];
export const speakerId = (name) => { const i = KOKORO_SPEAKERS.indexOf(String(name).trim().split(/[+(]/)[0]); return i < 0 ? 3 : i; };

/** Where the sherpa-onnx package can be loaded from, or null when it is not installed. */
export function findEngine() {
  for (const base of [HERE, process.cwd(), path.join(HERE, '..'), path.join(HERE, '..', '..')]) {
    try { return createRequire(path.join(base, 'x.js')).resolve('sherpa-onnx-node'); } catch { /* keep looking */ }
  }
  return null;
}

/** Candidate model folders, in order: env, next to the app, one level up (the app may run from dist/). */
export function modelRoots(env = process.env) {
  return [env.VOICE_MODELS_DIR, path.join(HERE, '..', 'voice-models'), path.join(HERE, '..', '..', 'voice-models'), path.join(process.cwd(), 'voice-models')]
    .filter(Boolean).map((p) => path.resolve(p));
}
const present = (root, m) => fs.existsSync(path.join(root, m.dir, m.check));
export function locateModels(env = process.env) {
  for (const root of modelRoots(env)) if (present(root, MODELS.tts) && present(root, MODELS.stt)) return root;
  return null;
}

async function fetchModel(root, model, log) {
  if (present(root, model)) return;
  const tmp = fs.mkdtempSync(path.join(root, '.download-'));
  try {
    log(`downloading ${model.dir} …`);
    const r = await fetch(model.url, { signal: AbortSignal.timeout(20 * 60 * 1000) });
    if (!r.ok || !r.body) throw new Error(`download failed (${r.status})`);
    await new Promise((resolve, reject) => {
      const tar = spawn('tar', ['-xjf', '-', '-C', tmp], { stdio: ['pipe', 'ignore', 'pipe'] });
      let err = '';
      tar.stderr.on('data', (d) => { err += d; });
      tar.on('error', (e) => reject(new Error(`tar is not available (${e.message})`)));
      tar.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`could not unpack ${model.dir}: ${err.trim().slice(0, 200)}`))));
      Readable.fromWeb(r.body).on('error', reject).pipe(tar.stdin);
    });
    for (const name of model.trim) fs.rmSync(path.join(tmp, model.dir, name), { recursive: true, force: true });
    fs.rmSync(path.join(root, model.dir), { recursive: true, force: true });
    fs.renameSync(path.join(tmp, model.dir), path.join(root, model.dir));
    log(`${model.dir} ready`);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

/** Download any missing model into the first writable root. Returns the root that holds both. */
export async function ensureModels({ env = process.env, log = (m) => console.log(`[voice] ${m}`) } = {}) {
  const found = locateModels(env);
  if (found) return found;
  let lastError;
  for (const root of modelRoots(env)) {
    try {
      fs.mkdirSync(root, { recursive: true });
      fs.accessSync(root, fs.constants.W_OK);
      await fetchModel(root, MODELS.tts, log);
      await fetchModel(root, MODELS.stt, log);
      return root;
    } catch (error) { lastError = error; log(`could not prepare ${root}: ${error.message}`); }
  }
  throw lastError ?? new Error('no writable folder for voice models');
}

/** WAV bytes -> mono Float32 samples. Accepts 16-bit PCM and 32-bit float. */
export function decodeWav(buffer) {
  const b = Buffer.from(buffer);
  if (b.length < 44 || b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') throw Object.assign(new Error('Send the recording as WAV audio.'), { status: 415 });
  let at = 12, fmt = null, data = null;
  while (at + 8 <= b.length) {
    const id = b.toString('ascii', at, at + 4), size = b.readUInt32LE(at + 4), body = at + 8;
    if (id === 'fmt ') fmt = { format: b.readUInt16LE(body), channels: b.readUInt16LE(body + 2), rate: b.readUInt32LE(body + 4), bits: b.readUInt16LE(body + 14) };
    else if (id === 'data') { data = b.subarray(body, Math.min(b.length, body + size)); break; }
    at = body + size + (size & 1);
  }
  if (!fmt || !data) throw Object.assign(new Error('The WAV recording is incomplete.'), { status: 400 });
  const { channels, bits, format, rate } = fmt;
  const step = (bits / 8) * channels, frames = Math.floor(data.length / step), out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) {
      const o = i * step + c * (bits / 8);
      sum += format === 3 && bits === 32 ? data.readFloatLE(o) : bits === 16 ? data.readInt16LE(o) / 32768 : bits === 8 ? (data[o] - 128) / 128 : data.readInt32LE(o) / 2147483648;
    }
    out[i] = sum / channels;
  }
  return { samples: out, sampleRate: rate };
}

export function createLocalVoice({ env = process.env, log = (m) => console.log(`[voice] ${m}`) } = {}) {
  const enabled = !/^(off|0|false|no)$/i.test(String(env.LOCAL_VOICE ?? ''));
  const engine = enabled ? findEngine() : null;
  let state = !enabled ? 'off' : engine ? 'idle' : 'unavailable';
  let error = engine || !enabled ? '' : 'The sherpa-onnx-node package is not installed (run npm install).';
  let child = null, starting = null, seq = 0, restarts = 0;
  const pending = new Map();

  function spawnWorker(root) {
    return new Promise((resolve, reject) => {
      const engineDir = path.dirname(path.dirname(engine)); // node_modules/
      const native = ['sherpa-onnx-linux-x64', 'sherpa-onnx-linux-arm64', 'sherpa-onnx-darwin-arm64', 'sherpa-onnx-darwin-x64'].map((d) => path.join(engineDir, d)).filter(fs.existsSync);
      const w = fork(path.join(HERE, 'local-voice-worker.cjs'), [], {
        serialization: 'advanced', stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
        env: { ...process.env, VOICE_ENGINE: engine, VOICE_ROOT: root, VOICE_THREADS: String(Math.max(1, Math.min(8, Number(env.LOCAL_VOICE_THREADS) || Math.min(4, os.cpus().length || 2)))),
          LD_LIBRARY_PATH: [...native, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':'), DYLD_LIBRARY_PATH: [...native, process.env.DYLD_LIBRARY_PATH].filter(Boolean).join(':') },
      });
      let stderr = '';
      w.stderr.on('data', (d) => { stderr = (stderr + d).slice(-2000); });
      w.on('message', (m) => {
        if (m?.type === 'ready') return resolve(w);
        const job = pending.get(m?.id);
        if (!job) return;
        pending.delete(m.id);
        if (m.ok) job.resolve(m); else job.reject(Object.assign(new Error(m.error || 'Local voice failed.'), { status: 502 }));
      });
      w.on('exit', (code, signal) => {
        const why = `voice worker stopped (${signal || code})${stderr ? `: ${stderr.trim().split('\n').at(-1)}` : ''}`;
        for (const job of pending.values()) job.reject(Object.assign(new Error('The local voice restarted. Try again.'), { status: 503 }));
        pending.clear();
        if (child === w) { child = null; if (state === 'ready') { state = 'idle'; log(why); } }
        reject(new Error(why));
      });
    });
  }

  /** Download models if needed and start the worker. Safe to call repeatedly. */
  function start() {
    if (!engine || state === 'ready') return Promise.resolve(state);
    if (starting) return starting;
    starting = (async () => {
      try {
        state = 'downloading';
        const root = await ensureModels({ env, log });
        state = 'loading';
        child = await spawnWorker(root);
        state = 'ready'; error = '';
        log('Kokoro voice and Moonshine listening are ready (local, free).');
      } catch (e) {
        state = 'failed'; error = e.message; log(`local voice unavailable: ${e.message}`);
      } finally { starting = null; }
      return state;
    })();
    return starting;
  }

  async function call(message, ms) {
    if (state !== 'ready' || !child) {
      if (engine && state !== 'downloading' && state !== 'loading' && restarts++ < 5) await start();
      if (state !== 'ready' || !child) throw Object.assign(new Error(state === 'downloading' || state === 'loading' ? 'The voice is still warming up. Try again in a minute.' : 'The local voice is not available on this server.'), { status: 503 });
    }
    const id = ++seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(Object.assign(new Error('The local voice took too long.'), { status: 504 })); }, ms);
      pending.set(id, { resolve: (m) => { clearTimeout(timer); resolve(m); }, reject: (e) => { clearTimeout(timer); reject(e); } });
      child.send({ id, ...message });
    });
  }

  return {
    get state() { return state; },
    get error() { return error; },
    get available() { return !!engine; },
    get ready() { return state === 'ready'; },
    start,
    /** Text -> WAV bytes in the given Kokoro voice. */
    async tts(text, { voice = 'af_heart', speed = 1 } = {}) {
      const m = await call({ op: 'tts', text, sid: speakerId(voice), speed }, 90000);
      return Buffer.from(m.wav);
    },
    /** WAV bytes -> text. */
    async stt(wavBytes) {
      const { samples, sampleRate } = decodeWav(wavBytes);
      if (samples.length < sampleRate * 0.2) return { text: '' };
      const m = await call({ op: 'stt', samples, sampleRate }, 60000);
      return { text: String(m.text || '').trim() };
    },
    stop() { try { child?.kill(); } catch { /* gone */ } child = null; if (state === 'ready') state = 'idle'; },
  };
}

// `node runtime/local-voice.mjs --download` fetches the models ahead of time (used by npm run build).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv.includes('--download')) {
  if (/^(off|0|false|no)$/i.test(String(process.env.LOCAL_VOICE ?? ''))) { console.log('[voice] LOCAL_VOICE is off; skipping model download.'); process.exit(0); }
  ensureModels().then((root) => console.log(`[voice] models ready in ${root}`), (e) => {
    console.log(`[voice] models not downloaded now (${e.message}). The server will try again when it starts.`);
  });
}
