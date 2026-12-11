'use strict';
// Contract tests for the shared AI + voice layer. Upstream providers are mocked; no paid calls.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const { pathToFileURL } = require('node:url');
const ROOT = path.resolve(__dirname, '..');
const load = file => import(pathToFileURL(path.join(ROOT, 'runtime', file)).href);

function request(method, url, { headers = {}, body } = {}) {
  const req = new PassThrough();
  req.method = method; req.url = url; req.headers = { host: 'alvernia.test', ...headers }; req.socket = { remoteAddress: '10.0.0.1' };
  req.end(body === undefined ? undefined : Buffer.isBuffer(body) ? body : typeof body === 'string' ? body : JSON.stringify(body));
  return req;
}
function response() {
  const chunks = [];
  return { status: 0, headers: {}, headersSent: false, body: null,
    writeHead(status, headers) { this.status = status; this.headers = headers || {}; this.headersSent = true; },
    end(chunk) { if (chunk) chunks.push(Buffer.from(chunk)); this.body = Buffer.concat(chunks); },
    destroy() { this.destroyed = true; },
    json() { return JSON.parse(this.body.toString('utf8')); } };
}
async function call(handler, method, pathname, options) {
  const res = response();
  await handler(request(method, pathname, options), res, new URL(pathname, 'http://alvernia.test'));
  return res;
}
const jsonResponse = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
const MP3 = Buffer.alloc(900, 7);
function providers(log, overrides = {}) {
  return async (url, init = {}) => {
    const u = String(url); log.push({ url: u, init });
    for (const [match, reply] of Object.entries(overrides)) if (u.includes(match)) { const out = await reply(u, init); if (out) return out; }
    if (u.includes('api.anthropic.com')) return jsonResponse({ content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"say":"Try the **hint** first.","actions":[{"do":"gesture","name":"point"},{"do":"rm","path":"/"}]}' }] });
    if (u.includes('/v2/voices')) return jsonResponse({ voices: [{ voice_id: 'v-brian', name: 'Brian - Deep' }, { voice_id: 'v-sarah', name: 'Sarah' }, { voice_id: 'v-lily', name: 'Lily' }] });
    if (u.includes('/v1/text-to-speech/')) return new Response(MP3, { status: 200, headers: { 'content-type': 'audio/mpeg' } });
    if (u.includes('/v1/speech-to-text')) return jsonResponse({ text: '  next   pitch  ' });
    if (u.includes('/audio/speech')) return new Response(MP3, { status: 200 });
    if (u.includes('/audio/transcriptions')) return jsonResponse({ text: 'hello there' });
    if (u.includes('/chat/completions')) return jsonResponse({ choices: [{ message: { content: '{"say":"From the fallback brain.","actions":[]}' } }] });
    return jsonResponse({ error: 'unexpected ' + u }, 500);
  };
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'alvernia-ai-test-'));

test('with no keys: status is all off and every paid route answers 503 "not configured"', async () => {
  const { createAI } = await load('ai.mjs');
  const log = [];
  const ai = createAI({ env: {}, fetchImpl: providers(log), cacheDir: tmp() });
  const status = (await call(ai.handle, 'GET', '/api/ai/status')).json();
  assert.deepEqual([status.chat, status.stt, status.tts, status.brain], [false, false, false, null]);
  assert.ok(status.personas.includes('tutor') && status.personas.includes('sports') && status.personas.includes('meditate'));
  for (const [route, body] of [['/api/ai/chat', { app: 'tutor', message: 'hi' }], ['/api/ai/tts', { text: 'hi' }], ['/api/tutor', { question: 'hi' }], ['/api/tts', { text: 'hi' }]]) {
    const res = await call(ai.handle, 'POST', route, { body, headers: { 'content-type': 'application/json' } });
    assert.equal(res.status, 503, route); assert.match(res.json().error, /not configured/);
  }
  const res = await call(ai.handle, 'POST', '/api/ai/stt', { body: Buffer.alloc(4000), headers: { 'content-type': 'audio/wav' } });
  assert.equal(res.status, 503);
  assert.equal(log.length, 0, 'no provider is contacted without a key');
  assert.equal((await call(ai.handle, 'GET', '/api/ai/nope')).status, 404);
  assert.equal((await call(ai.handle, 'GET', '/api/ai/chat')).status, 405);
});

test('Claude Haiku is the brain: fast request shape, text blocks only, actions filtered to the persona', async () => {
  const { createAI } = await load('ai.mjs');
  const log = [];
  const ai = createAI({ env: { ANTHROPIC_API_KEY: 'sk-ant-test', OPENAI_API_KEY: 'sk-openai', TUTOR_MODEL: 'gpt-old' }, fetchImpl: providers(log), cacheDir: tmp() });
  assert.deepEqual(ai.status().brain, { provider: 'anthropic', model: 'claude-haiku-5-5' });
  const res = await call(ai.handle, 'POST', '/api/ai/chat', { headers: { 'content-type': 'application/json', origin: 'https://alvernia.test' },
    body: { app: 'tutor', message: 'I am stuck', context: { course: 'DS 110' }, history: [{ role: 'assistant', content: 'dangling' }, { role: 'user', content: 'what is K?' }, { role: 'assistant', content: 'How many neighbours vote.' }] } });
  assert.equal(res.status, 200);
  const out = res.json();
  assert.equal(out.say, 'Try the hint first.', 'markdown is stripped for speech');
  assert.deepEqual(out.actions, [{ do: 'gesture', name: 'point' }], 'unknown actions are dropped');
  const sent = JSON.parse(log[0].init.body);
  assert.equal(log[0].url, 'https://api.anthropic.com/v1/messages');
  assert.equal(log[0].init.headers['x-api-key'], 'sk-ant-test');
  assert.equal(sent.model, 'claude-haiku-5-5');
  assert.deepEqual(sent.thinking, { type: 'disabled' }); assert.deepEqual(sent.output_config, { effort: 'low' });
  assert.ok(!('temperature' in sent) && !('top_p' in sent));
  assert.deepEqual(sent.messages.map(m => m.role), ['user', 'assistant', 'user'], 'starts and ends on a user turn');
  assert.match(sent.system, /You are Vera/); assert.match(sent.system, /DS 110/);
});

test('a 400 on the tuned request falls back to a plain request; key errors are reported without leaking keys', async () => {
  const { createAI } = await load('ai.mjs');
  let log = [], n = 0;
  let ai = createAI({ env: { ANTHROPIC_API_KEY: 'sk-ant-test', AI_MODEL: 'claude-sonnet-5-5' }, cacheDir: tmp(),
    fetchImpl: providers(log, { 'api.anthropic.com': () => (n++ === 0 ? jsonResponse({ error: { message: 'output_config: unknown' } }, 400) : null) }) });
  const out = await ai.chat({ app: 'sports', message: 'how was that' });
  assert.equal(out.persona, 'Coach'); assert.equal(log.length, 2);
  assert.ok(!('thinking' in JSON.parse(log[1].init.body))); assert.ok(JSON.parse(log[1].init.body).max_tokens >= 2000);
  log = [];
  ai = createAI({ env: { ANTHROPIC_API_KEY: 'sk-ant-bad' }, cacheDir: tmp(), fetchImpl: providers(log, { 'api.anthropic.com': () => jsonResponse({ error: {} }, 401) }) });
  const res = await call(ai.handle, 'POST', '/api/ai/chat', { body: { app: 'general', message: 'hi' } });
  assert.equal(res.status, 502); assert.match(res.json().error, /key was rejected/); assert.ok(!res.body.toString().includes('sk-ant-bad'));
});

test('ElevenLabs speaks and listens; voices resolve by persona; repeats come from the cache', async () => {
  const { createAI } = await load('ai.mjs');
  const log = [], dir = tmp();
  const ai = createAI({ env: { ANTHROPIC_API_KEY: 'a', ELEVENLABS_API_KEY: 'el-key', OPENAI_API_KEY: 'o' }, fetchImpl: providers(log), cacheDir: dir });
  assert.deepEqual([ai.status().voice.tts, ai.status().voice.stt, ai.status().voice.premium], ['elevenlabs', 'elevenlabs', true]);
  assert.equal(ai.health().voiceMode, 'live');
  let res = await call(ai.handle, 'POST', '/api/ai/tts', { body: { text: 'Nice swing. *Stay* back.', app: 'sports' } });
  assert.equal(res.status, 200); assert.equal(res.headers['content-type'], 'audio/mpeg'); assert.equal(res.headers['x-tts-cache'], 'miss'); assert.ok(res.body.equals(MP3));
  const speech = log.find(c => c.url.includes('/v1/text-to-speech/'));
  assert.match(speech.url, /text-to-speech\/v-brian\?output_format=mp3_44100_128$/, 'Coach gets the first preferred voice the account has');
  assert.equal(speech.init.headers['xi-api-key'], 'el-key');
  assert.deepEqual(JSON.parse(speech.init.body), { text: 'Nice swing. Stay back.', model_id: 'eleven_v4_turbo' });
  const before = log.length;
  res = await call(ai.handle, 'POST', '/api/ai/tts', { body: { text: 'Nice swing. *Stay* back.', app: 'sports' } });
  assert.equal(res.headers['x-tts-cache'], 'hit'); assert.equal(log.length, before, 'no second provider call');
  res = await call(ai.handle, 'POST', '/api/tts', { body: { text: 'Welcome to the learning studio.' } });
  assert.match(log.at(-1).url, /text-to-speech\/v-sarah/, 'the tutor route speaks as Vera');
  res = await call(ai.handle, 'POST', '/api/ai/stt', { body: Buffer.alloc(5000, 1), headers: { 'content-type': 'audio/wav' } });
  assert.deepEqual(res.json(), { text: 'next pitch', model: 'scribe_v3' });
  const form = log.at(-1).init.body;
  assert.equal(form.get('model_id'), 'scribe_v3'); assert.equal(form.get('language_code'), 'en'); assert.equal(form.get('file').type, 'audio/wav');
  res = await call(ai.handle, 'POST', '/api/ai/stt', { body: Buffer.alloc(5000, 1), headers: { 'content-type': 'text/plain' } });
  assert.equal(res.status, 415);
  const voices = (await call(ai.handle, 'GET', '/api/ai/voices')).json();
  assert.equal(voices.chosen.meditate, 'v-lily'); assert.equal(voices.voices.length, 3);
  await new Promise(r => setTimeout(r, 60));
  assert.ok(fs.readdirSync(dir).some(f => f.endsWith('.mp3')), 'clips persist to the disk cache');
});

test('speech model fallback, env voice override, and OpenAI-only setups keep working', async () => {
  const { createAI } = await load('ai.mjs');
  let log = [];
  let ai = createAI({ env: { ELEVENLABS_API_KEY: 'el', ELEVENLABS_VOICE_TUTOR: 'voice-vera' }, cacheDir: tmp(),
    fetchImpl: providers(log, { '/v1/text-to-speech/': (u, init) => (JSON.parse(init.body).model_id === 'eleven_v4_turbo' ? jsonResponse({ detail: { status: 'model_not_found', message: 'model' } }, 400) : null) }) });
  const first = await ai.tts('Hello there', { app: 'tutor' });
  assert.ok(first.audio.equals(MP3));
  const calls = log.filter(c => c.url.includes('/v1/text-to-speech/'));
  assert.deepEqual(calls.map(c => JSON.parse(c.init.body).model_id), ['eleven_v4_turbo', 'eleven_flash_v2_5']);
  assert.ok(calls.every(c => c.url.includes('/voice-vera?')), 'an explicit voice id wins and skips the voice lookup');
  assert.ok(!log.some(c => c.url.includes('/v2/voices')));
  assert.equal(ai.status().voice.ttsModel, 'eleven_flash_v2_5', 'the working model is remembered');
  log = [];
  ai = createAI({ env: { OPENAI_API_KEY: 'sk-o', TTS_MODEL: 'tts-x', TTS_VOICE: 'nova', STT_MODEL: 'stt-x' }, cacheDir: tmp(), fetchImpl: providers(log) });
  assert.equal(ai.status().brain.provider, 'openai'); assert.equal(ai.health().voiceMode, 'clips');
  assert.equal((await ai.chat({ app: 'menu', message: 'hi' })).say, 'From the fallback brain.');
  await ai.tts('Hi', { app: 'tutor' });
  assert.deepEqual(JSON.parse(log.at(-1).init.body), { model: 'tts-x', voice: 'nova', input: 'Hi', response_format: 'mp3' });
  assert.equal((await ai.stt(Buffer.alloc(3000), 'audio/webm;codecs=opus')).text, 'hello there');
});

test('guards: cross-site calls, passcode, per-minute and per-day allowances', async () => {
  const { createAI } = await load('ai.mjs');
  const log = [];
  let t = Date.parse('2026-11-16T12:00:00Z');
  const ai = createAI({ env: { ANTHROPIC_API_KEY: 'a', ELEVENLABS_API_KEY: 'e', AI_PASSCODE: 'gold', AI_RATE_PER_MINUTE: '5', AI_DAILY_LIMIT: '50' }, fetchImpl: providers(log), now: () => t, cacheDir: tmp() });
  const body = { app: 'general', message: 'hello' };
  assert.equal((await call(ai.handle, 'POST', '/api/ai/chat', { body, headers: { origin: 'https://evil.example', 'x-app-passcode': 'gold' } })).status, 403);
  assert.equal((await call(ai.handle, 'POST', '/api/ai/chat', { body })).status, 401);
  assert.equal(log.length, 0);
  for (let i = 0; i < 5; i++) assert.equal((await call(ai.handle, 'POST', '/api/ai/chat', { body, headers: { 'x-app-passcode': 'gold' } })).status, 200);
  assert.equal((await call(ai.handle, 'POST', '/api/ai/chat', { body, headers: { 'x-app-passcode': 'gold' } })).status, 429);
  assert.equal((await call(ai.handle, 'POST', '/api/tutor', { body: { question: 'still limited?' } })).status, 429, 'the tutor route shares the allowance but needs no passcode');
  for (let i = 0; i < 9; i++) { t += 61000; for (let k = 0; k < 5; k++) await call(ai.handle, 'POST', '/api/ai/chat', { body, headers: { 'x-app-passcode': 'gold' } }); }
  t += 61000;
  const capped = await call(ai.handle, 'POST', '/api/ai/chat', { body, headers: { 'x-app-passcode': 'gold' } });
  assert.equal(capped.status, 429); assert.match(capped.json().error, /allowance/);
  t += 86400000;
  assert.equal((await call(ai.handle, 'POST', '/api/ai/chat', { body, headers: { 'x-app-passcode': 'gold' } })).status, 200, 'the daily allowance resets');
});

test('CyberOS answers through the shared brain and keeps its {answer, focus} contract', async () => {
  const { createCyberHandler } = await load('cyber.mjs');
  const log = [];
  const fetchImpl = providers(log, { 'api.anthropic.com': () => jsonResponse({ content: [{ type: 'text', text: 'Sure. {"answer":"Cisco leads this week.","focus":"CVE-2026-1234"}' }] }) });
  const handler = createCyberHandler({ env: { ANTHROPIC_API_KEY: 'a', ELEVENLABS_API_KEY: 'e', CYBER_VOICE_PASSCODE: 'pw' }, fetchImpl });
  let res = await call(handler, 'GET', '/api/cyber/status');
  assert.deepEqual(res.json(), { voice: true, passcode: true, runtime: 'node', app: 'CyberOS', stt: true, tts: true, brain: 'anthropic', speech: 'elevenlabs' });
  const body = { question: 'what matters most?', events: [{ id: 'CVE-2026-1234', vendor: 'Cisco', cvss: 9.8 }, { id: 'not-a-cve' }], history: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }] };
  assert.equal((await call(handler, 'POST', '/api/cyber/chat', { body })).status, 401);
  res = await call(handler, 'POST', '/api/cyber/chat', { body, headers: { 'x-app-passcode': 'pw' } });
  assert.deepEqual(res.json(), { answer: 'Cisco leads this week.', focus: 'CVE-2026-1234', model: 'claude-haiku-5-5' });
  const sent = JSON.parse(log.find(c => c.url.includes('anthropic')).init.body);
  assert.match(sent.system, /CVE-2026-1234/); assert.ok(!sent.system.includes('not-a-cve'));
  res = await call(handler, 'POST', '/api/cyber/tts', { body: { text: 'Cisco leads.' }, headers: { 'x-app-passcode': 'pw' } });
  assert.equal(res.status, 200); assert.ok(res.body.equals(MP3));
  res = await call(handler, 'POST', '/api/cyber/stt', { body: Buffer.alloc(4000), headers: { 'x-app-passcode': 'pw', 'content-type': 'audio/webm' } });
  assert.equal(res.json().text, 'next pitch');
  const none = createCyberHandler({ env: {}, fetchImpl });
  assert.equal((await call(none, 'GET', '/api/cyber/status')).json().voice, false);
  assert.equal((await call(none, 'POST', '/api/cyber/chat', { body })).status, 503);
});

test('parseReply and speakable tolerate messy model output', async () => {
  const { parseReply, speakable } = await load('ai.mjs');
  assert.deepEqual(parseReply('Here you go: {"say":"Breathe in.","actions":[{"do":"go","space":"still"},"junk",{"do":"hack"}]}', ['go']), { say: 'Breathe in.', actions: [{ do: 'go', space: 'still' }] });
  assert.deepEqual(parseReply('Just plain words.', ['go']), { say: 'Just plain words.', actions: [] });
  assert.equal(speakable('See **this** `code` https://x.y/z now 🎉'), 'See this code now');
});

test('open-source voice: one DeepInfra key gives Kokoro speech and Whisper listening', async () => {
  const { createAI } = await load('ai.mjs');
  const log = [];
  const ai = createAI({ env: { ANTHROPIC_API_KEY: 'a', DEEPINFRA_API_KEY: 'di-key' }, cacheDir: tmp(), fetchImpl: providers(log, {
    'api.deepinfra.com/v1/audio/speech': () => new Response(MP3, { status: 200 }),
    'api.deepinfra.com/v1/audio/transcriptions': () => jsonResponse({ text: 'throw a curveball' }) }) });
  const s = ai.status();
  assert.deepEqual([s.voice.tts, s.voice.ttsModel, s.voice.stt, s.voice.sttModel, s.voice.premium], ['kokoro', 'hexgrad/Kokoro-82M', 'whisper', 'openai/whisper-large-v3-turbo', true]);
  assert.equal(ai.health().voiceMode, 'live', 'Vera speaks every line with Kokoro');
  const res = await call(ai.handle, 'POST', '/api/ai/tts', { body: { text: 'Breathe in slowly.', app: 'meditate' } });
  assert.equal(res.status, 200); assert.equal(res.headers['content-type'], 'audio/mpeg');
  const speech = log.find(c => c.url.endsWith('/v1/audio/speech'));
  assert.equal(speech.url, 'https://api.deepinfra.com/v1/audio/speech'); assert.equal(speech.init.headers.authorization, 'Bearer di-key');
  assert.deepEqual(JSON.parse(speech.init.body), { model: 'hexgrad/Kokoro-82M', input: 'Breathe in slowly.', voice: 'af_nicole', response_format: 'mp3', speed: 1 });
  await ai.tts('Hi.', { app: 'tutor' }); assert.equal(JSON.parse(log.at(-1).init.body).voice, 'af_heart');
  await ai.tts('Hi.', { app: 'sports' }); assert.equal(JSON.parse(log.at(-1).init.body).voice, 'am_michael');
  const heard = await ai.stt(Buffer.alloc(4000), 'audio/wav');
  assert.equal(heard.text, 'throw a curveball');
  assert.equal(log.at(-1).init.body.get('model'), 'openai/whisper-large-v3-turbo');
  const voices = (await call(ai.handle, 'GET', '/api/ai/voices')).json();
  assert.equal(voices.chosen.becoming, 'af_bella'); assert.ok(voices.voices.some(v => v.id === 'af_heart'));
});

test('self-hosted Kokoro and NVIDIA Magpie, TTS_PROVIDER choice, and voice overrides', async () => {
  const { createAI } = await load('ai.mjs');
  let log = [];
  let ai = createAI({ env: { KOKORO_BASE_URL: 'http://vps:8880/v1/', KOKORO_VOICE_TUTOR: 'bf_emma', TTS_SPEED: '1.1', ELEVENLABS_API_KEY: 'e', TTS_PROVIDER: 'kokoro' }, cacheDir: tmp(),
    fetchImpl: providers(log, { 'vps:8880': () => new Response(MP3, { status: 200 }) }) });
  assert.equal(ai.status().voice.tts, 'kokoro', 'TTS_PROVIDER wins over ElevenLabs');
  await ai.tts('Hello.', { app: 'tutor' });
  assert.equal(log.at(-1).url, 'http://vps:8880/v1/audio/speech'); assert.ok(!('authorization' in log.at(-1).init.headers));
  assert.deepEqual(JSON.parse(log.at(-1).init.body), { model: 'kokoro', input: 'Hello.', voice: 'bf_emma', response_format: 'mp3', speed: 1.1 });
  log = [];
  const WAV = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(900, 1)]);
  ai = createAI({ env: { MAGPIE_TTS_URL: 'http://gpu:9000' }, cacheDir: tmp(), fetchImpl: providers(log, { 'gpu:9000': () => new Response(WAV, { status: 200 }) }) });
  const res = await call(ai.handle, 'POST', '/api/ai/tts', { body: { text: 'Welcome back.', app: 'menu' } });
  assert.equal(res.status, 200); assert.equal(res.headers['content-type'], 'audio/wav');
  const form = log.at(-1).init.body;
  assert.equal(log.at(-1).url, 'http://gpu:9000/v1/audio/synthesize');
  assert.deepEqual([form.get('language'), form.get('text'), form.get('voice')], ['en-US', 'Welcome back.', 'Magpie-Multilingual.EN-US.Aria']);
});

test('free local voice is the default when no paid speech is chosen, and WAV is required for listening', async () => {
  const { createAI } = await load('ai.mjs');
  const WAV = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(2000, 1)]);
  const calls = [];
  const localVoice = { available: true, ready: true, state: 'ready', error: '',
    tts: async (text, o) => { calls.push(['tts', text, o]); return WAV; },
    stt: async (buf) => { calls.push(['stt', buf.length]); return { text: 'next pass' }; } };
  const log = [];
  const ai = createAI({ env: { ANTHROPIC_API_KEY: 'a', OPENAI_API_KEY: 'sk-paid' }, localVoice, cacheDir: tmp(), fetchImpl: providers(log) });
  const s = ai.status();
  assert.deepEqual([s.tts, s.stt, s.voice.tts, s.voice.stt, s.voice.free], [true, true, 'local', 'local', true], 'an OpenAI key alone does not switch to paid speech');
  assert.equal(ai.health().voiceMode, 'clips');
  const res = await call(ai.handle, 'POST', '/api/ai/tts', { body: { text: 'Pass incoming.', app: 'lacrosse' } });
  assert.equal(res.status, 200); assert.equal(res.headers['content-type'], 'audio/wav');
  assert.deepEqual(calls[0], ['tts', 'Pass incoming.', { voice: 'am_michael', speed: 1 }]);
  await ai.tts('Hello.', { app: 'forensics' }); assert.equal(calls.at(-1)[2].voice, 'bf_emma');
  assert.deepEqual((await call(ai.handle, 'POST', '/api/ai/stt', { body: WAV, headers: { 'content-type': 'audio/wav' } })).json(), { text: 'next pass', model: 'moonshine-tiny-en (this server)' });
  assert.equal((await call(ai.handle, 'POST', '/api/ai/stt', { body: WAV, headers: { 'content-type': 'audio/webm' } })).status, 415);
  assert.ok(!log.some(c => c.url.includes('openai')), 'no paid speech calls');
  const warming = createAI({ env: { ANTHROPIC_API_KEY: 'a' }, localVoice: { ...localVoice, ready: false, state: 'downloading' }, cacheDir: tmp(), fetchImpl: providers([]) });
  assert.deepEqual([warming.status().tts, warming.status().voice.local.state], [false, 'downloading']);
  const r = await call(warming.handle, 'POST', '/api/ai/tts', { body: { text: 'hi' } });
  assert.equal(r.status, 503); assert.match(r.json().error, /warming up/);
  const paid = createAI({ env: { ANTHROPIC_API_KEY: 'a', OPENAI_API_KEY: 'sk-paid', TTS_PROVIDER: 'openai' }, localVoice, cacheDir: tmp(), fetchImpl: providers([]) });
  assert.deepEqual([paid.status().voice.tts, paid.status().voice.stt], ['openai', 'local'], 'paid speech only when chosen');
});

test('local voice helpers: WAV decoding and speaker ids', async () => {
  const { decodeWav, speakerId } = await load('local-voice.mjs');
  const n = 1600, b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { b.writeInt16LE(16384, 44 + i * 4); b.writeInt16LE(0, 46 + i * 4); }
  const { samples, sampleRate } = decodeWav(b);
  assert.equal(sampleRate, 8000); assert.equal(samples.length, n); assert.ok(Math.abs(samples[10] - 0.25) < 1e-6, 'stereo is mixed to mono');
  assert.throws(() => decodeWav(Buffer.from('not audio at all, definitely not')), /WAV/);
  assert.deepEqual(['af_heart', 'am_michael', 'bf_emma', 'af_nicole', 'nope'].map(speakerId), [3, 16, 21, 6, 3]);
});
