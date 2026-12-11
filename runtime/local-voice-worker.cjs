'use strict';
// Child process for the free local voice (see local-voice.mjs). Loads Kokoro at start and Moonshine on
// first use, then answers {op:'tts'} and {op:'stt'} messages one at a time.
const path = require('node:path');
const sherpa = require(process.env.VOICE_ENGINE);
const root = process.env.VOICE_ROOT;
const threads = Math.max(1, Number(process.env.VOICE_THREADS) || 2);
const K = path.join(root, 'kokoro-int8-multi-lang-v1_0');
const M = path.join(root, 'sherpa-onnx-moonshine-tiny-en-int8');

let tts = null, asr = null;
const queue = [];
let busy = false;

function wav(samples, rate) {
  const out = Buffer.alloc(44 + samples.length * 2);
  out.write('RIFF', 0); out.writeUInt32LE(36 + samples.length * 2, 4); out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22); out.writeUInt32LE(rate, 24);
  out.writeUInt32LE(rate * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write('data', 36); out.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    out.writeInt16LE(Math.round(s < 0 ? s * 32768 : s * 32767), 44 + i * 2);
  }
  return out;
}

async function recognizer() {
  if (!asr) {
    asr = await sherpa.OfflineRecognizer.createAsync({
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: {
        moonshine: { preprocessor: path.join(M, 'preprocess.onnx'), encoder: path.join(M, 'encode.int8.onnx'),
          uncachedDecoder: path.join(M, 'uncached_decode.int8.onnx'), cachedDecoder: path.join(M, 'cached_decode.int8.onnx') },
        tokens: path.join(M, 'tokens.txt'), numThreads: threads, provider: 'cpu', debug: 0,
      },
    });
  }
  return asr;
}

async function run(m) {
  if (m.op === 'tts') {
    const text = String(m.text || '').slice(0, 1200);
    const audio = await tts.generateAsync({ text, sid: Number(m.sid) || 0, speed: Math.min(1.4, Math.max(0.7, Number(m.speed) || 1)) });
    return { wav: wav(audio.samples, audio.sampleRate) };
  }
  if (m.op === 'stt') {
    const r = await recognizer();
    const stream = r.createStream();
    stream.acceptWaveform({ sampleRate: m.sampleRate, samples: m.samples });
    await r.decodeAsync(stream);
    return { text: r.getResult(stream).text };
  }
  throw new Error('unknown request');
}

async function drain() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const m = queue.shift();
    try { process.send({ id: m.id, ok: true, ...(await run(m)) }); }
    catch (e) { process.send({ id: m.id, ok: false, error: e && e.message ? e.message : String(e) }); }
  }
  busy = false;
}

process.on('message', (m) => { queue.push(m); drain(); });
process.on('disconnect', () => process.exit(0));

(async () => {
  tts = await sherpa.OfflineTts.createAsync({
    model: { kokoro: { model: path.join(K, 'model.int8.onnx'), voices: path.join(K, 'voices.bin'), tokens: path.join(K, 'tokens.txt'),
      lexicon: path.join(K, 'lexicon-us-en.txt'), dataDir: path.join(K, 'espeak-ng-data'), lang: 'en-us' }, numThreads: threads, provider: 'cpu', debug: 0 },
    maxNumSentences: 1,
  });
  process.send({ type: 'ready' });
})().catch((e) => { process.stderr.write(`could not load the voice model: ${e && e.message}\n`); process.exit(1); });
