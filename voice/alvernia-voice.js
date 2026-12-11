// Os.edu Voice SDK (file name kept for compatibility) — one module gives any app a microphone, an AI brain and a human voice.
// No dependencies. Talks only to this site's own /api/ai/* routes; keys never reach the browser.
//
//   import { createVoice } from '/shared/alvernia-voice.js';
//   const voice = await createVoice({
//     app: 'sports',                               // persona id from runtime/personas.mjs
//     context: () => ({ lastPitch }),              // what the AI should know right now
//     commands: [{ match: /next pitch|throw/, run: () => { throwPitch(); return 'Here it comes.'; } }],
//     onAction: (action) => { ... },               // in-app actions the AI asked for
//     widget: true,                                // floating mic button + captions (2D pages)
//   });
//   voice.toggle();   // from any button, including an in-world XR button
//
// Flow: mic -> silence detection -> /api/ai/stt -> local commands (instant) -> /api/ai/chat -> /api/ai/tts.
// Each stage falls back to the browser's own speech engine where the device has one.

const API = '/api/ai';
const PASS_KEYS = ['alvernia-ai-pass', 'cyberos-voice-pass'];
const WORKLET = `class PcmTap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(2048); this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) for (let i = 0; i < ch.length; i++) {
      this.buf[this.n++] = ch[i];
      if (this.n === this.buf.length) { this.port.postMessage(this.buf.slice(0)); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('alvernia-pcm-tap', PcmTap);`;

let sharedCtx = null;
/** One AudioContext for capture and playback. Call from a user gesture at least once. */
export function audioContext() {
  if (!sharedCtx) sharedCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (sharedCtx.state === 'suspended') sharedCtx.resume().catch(() => {});
  return sharedCtx;
}

export const normalize = (text) => String(text ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();

function wav(chunks, length, fromRate, toRate = 16000) {
  const ratio = fromRate / toRate, outLength = Math.floor(length / ratio);
  const view = new DataView(new ArrayBuffer(44 + outLength * 2));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); view.setUint32(4, 36 + outLength * 2, true); str(8, 'WAVEfmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, toRate, true); view.setUint32(28, toRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); str(36, 'data'); view.setUint32(40, outLength * 2, true);
  const flat = new Float32Array(length); let at = 0;
  for (const c of chunks) { flat.set(c.subarray(0, Math.min(c.length, length - at)), at); at += c.length; if (at >= length) break; }
  for (let i = 0; i < outLength; i++) {          // box-filter downsample
    const a = Math.floor(i * ratio), b = Math.min(length, Math.floor((i + 1) * ratio));
    let sum = 0; for (let k = a; k < b; k++) sum += flat[k];
    const s = Math.max(-1, Math.min(1, sum / Math.max(1, b - a)));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([view.buffer], { type: 'audio/wav' });
}

/** Microphone capture with voice-activity detection. Produces 16 kHz mono WAV utterances. */
export class MicCapture {
  constructor({ onLevel } = {}) {
    this.onLevel = onLevel || (() => {});
    this.stream = null; this.node = null; this.source = null; this.sink = null;
    this.session = null; this.noise = 0.004; this.level = 0;
  }
  get open() { return !!(this.stream && this.stream.active); }

  async start() {
    if (this.open) return true;
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('This browser cannot use a microphone here.'), { name: 'NotSupportedError' });
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    const ctx = audioContext();
    this.stream = stream;
    this.source = ctx.createMediaStreamSource(stream);
    this.sink = ctx.createGain(); this.sink.gain.value = 0; this.sink.connect(ctx.destination);
    try {
      if (!ctx.audioWorklet) throw new Error('no worklet');
      if (!ctx.__alverniaTap) {
        const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
        try { await ctx.audioWorklet.addModule(url); ctx.__alverniaTap = true; } finally { URL.revokeObjectURL(url); }
      }
      this.node = new AudioWorkletNode(ctx, 'alvernia-pcm-tap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 });
      this.node.port.onmessage = (e) => this.feed(e.data);
    } catch {
      // Older engines: main-thread tap. Fine for push-to-talk.
      this.node = ctx.createScriptProcessor(2048, 1, 1);
      this.node.onaudioprocess = (e) => this.feed(new Float32Array(e.inputBuffer.getChannelData(0)));
    }
    this.source.connect(this.node); this.node.connect(this.sink);
    return true;
  }

  feed(chunk) {
    let sum = 0; for (let i = 0; i < chunk.length; i++) sum += chunk[i] * chunk[i];
    const rms = Math.sqrt(sum / chunk.length);
    this.level = rms; this.onLevel(rms);
    const s = this.session;
    if (!s || s.paused) { this.noise += (Math.min(rms, 0.05) - this.noise) * 0.05; return; }
    const rate = audioContext().sampleRate, chunkMs = (chunk.length / rate) * 1000;
    const threshold = Math.max(0.011, this.noise * 3.2);
    s.elapsed += chunkMs;
    if (!s.speaking) {
      s.pre.push(chunk); if (s.pre.length > 8) s.pre.shift();          // ~340 ms of lead-in
      if (rms > threshold) s.hot++; else { s.hot = 0; this.noise += (Math.min(rms, 0.05) - this.noise) * 0.08; }
      if (s.hot >= 2) { s.speaking = true; s.chunks = s.pre.splice(0); s.length = s.chunks.reduce((n, c) => n + c.length, 0); s.voiced = 0; s.quiet = 0; s.onSpeech?.(); }
      else if (s.startTimeoutMs && s.elapsed > s.startTimeoutMs) this.finish('timeout');
      return;
    }
    s.chunks.push(chunk); s.length += chunk.length;
    if (rms > threshold * 0.7) { s.quiet = 0; s.voiced += chunkMs; } else s.quiet += chunkMs;
    if ((!s.manual && s.quiet >= s.silenceMs) || s.length / rate * 1000 >= s.maxMs) this.finish('done');
  }

  /** Resolve with { blob, ms } after one utterance, or null when nothing was said. */
  listen({ maxMs = 15000, silenceMs = 900, startTimeoutMs = 7000, manual = false, onSpeech } = {}) {
    this.finish('replaced');
    return new Promise((resolve) => {
      const session = { resolve, maxMs, silenceMs, startTimeoutMs, manual, onSpeech, pre: [], chunks: [], length: 0, hot: 0, quiet: 0, voiced: 0, elapsed: 0, speaking: false, paused: false };
      this.session = session;
      // If audio never arrives (a suspended audio engine), do not leave the caller waiting forever.
      if (startTimeoutMs) setTimeout(() => { if (this.session === session) this.finish('done'); }, startTimeoutMs + maxMs + 1500);
    });
  }
  /** End the current utterance now and send what was captured. */
  finish(reason = 'done') {
    const s = this.session; if (!s) return;
    this.session = null;
    const rate = audioContext().sampleRate, ms = (s.length / rate) * 1000;
    if (reason === 'replaced' || reason === 'cancel' || !s.speaking || s.voiced < 180 || ms < 300) return s.resolve(null);
    s.resolve({ blob: wav(s.chunks, s.length, rate), ms });
  }
  cancel() { this.finish('cancel'); }
  pause(on) { if (this.session) this.session.paused = on; }
  get hearing() { return !!this.session?.speaking; }

  stop() {
    this.cancel();
    try { this.source?.disconnect(); this.node?.disconnect(); this.sink?.disconnect(); } catch { /* already gone */ }
    if (this.node?.port) this.node.port.onmessage = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = this.node = this.source = this.sink = null;
  }
}

/** First sentence on its own (so speech starts sooner), the remainder as one natural chunk. */
export function splitForSpeech(text) {
  const t = String(text).trim();
  if (t.length < 90) return [t];
  const m = t.match(/^(.{20,}?[.!?])\s+(.+)$/s);
  return m && m[2].length > 12 ? [m[1], m[2]] : [t];
}

function browserVoice() {
  try {
    const voices = speechSynthesis.getVoices();
    return voices.find((v) => /Natural|Samantha|Aria|Jenny|Ava|Google US English/i.test(v.name) && /^en/i.test(v.lang))
      || voices.find((v) => /^en[-_]US/i.test(v.lang)) || voices.find((v) => /^en/i.test(v.lang)) || null;
  } catch { return null; }
}

export class Voice {
  constructor(options = {}) {
    this.app = options.app || 'general';
    this.options = options;
    this.status = { chat: false, stt: false, tts: false, passcode: false };
    this.state = 'idle';            // idle | listening | transcribing | thinking | speaking | error
    this.detail = '';
    this.history = [];
    this.mic = new MicCapture({ onLevel: (v) => { this.inputLevel = v; } });
    this.inputLevel = 0; this.outputLevel = 0;
    this.handsFree = false; this.disposed = false;
    this.source = null; this.analyser = null; this.speakToken = 0;
    this.listeners = new Set();
    this.recognizer = null;
  }

  // ---------------------------------------------------------------- setup
  async init() {
    // A page that is busy loading a 3D scene can stall for seconds; allow for that, and try twice.
    for (const ms of [9000, 20000]) {
      try {
        const r = await fetch(`${API}/status`, { cache: 'no-store', signal: AbortSignal.timeout(ms) });
        if (r.ok && r.headers.get('content-type')?.includes('json')) this.status = await r.json();
        break;                                  // answered (or not an Os.edu server): stop trying
      } catch { /* slow, static hosting, or offline: fall back to browser speech */ }
    }
    return this;
  }
  get Recognition() { return window.SpeechRecognition || window.webkitSpeechRecognition || null; }
  get canListen() { return (this.status.stt && !!navigator.mediaDevices?.getUserMedia) || !!this.Recognition; }
  get canThink() { return !!this.status.chat; }
  get useful() { return this.canListen && (this.canThink || (this.options.commands?.length ?? 0) > 0); }
  get passcode() { for (const k of PASS_KEYS) { try { const v = sessionStorage.getItem(k); if (v) return v; } catch { /* storage blocked */ } } return ''; }
  set passcode(v) { try { sessionStorage.setItem(PASS_KEYS[0], v); } catch { /* storage blocked */ } }
  headers(json = true) { const h = {}; if (json) h['content-type'] = 'application/json'; if (this.passcode) h['x-app-passcode'] = this.passcode; return h; }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  set(state, detail = '') {
    this.state = state; this.detail = detail;
    try { this.options.onState?.(state, detail); } catch (e) { console.warn(e); }
    for (const fn of this.listeners) { try { fn(state, detail); } catch (e) { console.warn(e); } }
  }
  /** Call inside a click/pinch handler so audio can start later without another gesture. */
  unlock() { try { audioContext(); } catch { /* no audio */ } try { speechSynthesis.getVoices(); } catch { /* no synth */ } }

  // ---------------------------------------------------------------- listening
  /** Mic button behaviour: start listening; press again to send; press while speaking to interrupt. */
  async toggle() {
    this.unlock();
    if (this.handsFree) { if (this.state === 'speaking') this.stopSpeaking(); return; }   // already listening
    if (this.state === 'listening') { if (this.mic.hearing) this.mic.finish('done'); else { this.mic.cancel(); this.recognizer?.stop?.(); } return; }
    if (this.state === 'transcribing' || this.state === 'thinking') return;
    if (this.state === 'speaking') this.stopSpeaking();
    return this.listenOnce();
  }

  /** Listen once and answer: local commands first, then the AI. */
  async listenOnce() {
    const text = await this.hear();
    return text ? this.handleText(text, { spoken: true }) : null;
  }

  /** Listen once and return just the words (no command handling, no AI). */
  async hear() {
    if (this.disposed || this.state === 'listening') return null;
    if (this.status.passcode && !this.passcode) {
      const code = await (this.options.onNeedPasscode?.() ?? null);
      if (!code) return this.fail('This site asks for a voice passcode.');
      this.passcode = code;
    }
    if (!this.canListen) return this.fail(window.isSecureContext ? 'Voice input is not connected on this site yet.' : 'The microphone needs an HTTPS address.');
    let text = '';
    try {
      if (this.status.stt) {
        await this.mic.start();
        this.set('listening'); this.chime(660, 990);
        const take = await this.mic.listen(this.options.listen);
        if (!this.handsFree) this.mic.stop();
        if (!take) { this.set('idle', "I didn't hear anything."); return null; }
        this.set('transcribing');
        text = await this.transcribe(take.blob);
      } else text = await this.recognize();
    } catch (error) {
      if (!this.handsFree) this.mic.stop();
      return this.fail(error?.name === 'NotAllowedError' || error?.name === 'SecurityError' ? 'Microphone blocked. Allow the microphone for this site, then try again.'
        : error?.name === 'NotFoundError' ? 'No microphone was found.' : error?.message || 'Voice input failed. Try again.');
    }
    if (!text) { this.set('idle', "I didn't catch that."); return null; }
    this.set('idle');
    return text;
  }

  recognize() {
    return new Promise((resolve, reject) => {
      const R = this.Recognition; if (!R) return reject(new Error('Voice input is not available in this browser.'));
      const rec = new R(); let out = '';
      rec.lang = 'en-US'; rec.interimResults = false; rec.maxAlternatives = 1;
      rec.onresult = (e) => { out = e.results[0]?.[0]?.transcript ?? ''; };
      rec.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' })); };
      rec.onend = () => { this.recognizer = null; resolve(out.trim()); };
      this.recognizer = rec; this.set('listening'); this.chime(660, 990);
      try { rec.start(); setTimeout(() => { try { rec.stop(); } catch { /* ended */ } }, 12000); } catch (e) { reject(e); }
    });
  }

  async transcribe(blob) {
    const r = await fetch(`${API}/stt`, { method: 'POST', body: blob, headers: { ...this.headers(false), 'content-type': blob.type || 'audio/wav' }, signal: AbortSignal.timeout(45000) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { this.passcode = ''; }
    if (!r.ok) throw new Error(j.error || 'Transcription failed.');
    return String(j.text ?? '').trim();
  }

  /** Always-listening mode for hands-busy apps. `filter` decides which utterances count. */
  async setHandsFree(on) {
    this.unlock();
    if (on === this.handsFree) return on;
    if (!on) { this.handsFree = false; this.mic.stop(); if (this.state === 'listening') this.set('idle'); this.set(this.state, this.detail); return false; }
    if (!this.status.stt) { this.fail('Hands-free listening needs the site\'s speech service.'); return false; }
    try { await this.mic.start(); } catch (error) { this.fail(error?.name === 'NotAllowedError' ? 'Microphone blocked. Allow the microphone for this site.' : 'No microphone available.'); return false; }
    this.handsFree = true; this.set('idle', 'Hands-free on.');
    void this.loop();
    return true;
  }
  async loop() {
    const sent = [];                                   // noisy rooms must not turn into a stream of paid requests
    while (this.handsFree && !this.disposed) {
      if (this.state !== 'idle' && this.state !== 'error') { await new Promise((f) => setTimeout(f, 150)); continue; }
      while (sent.length && sent[0] < Date.now() - 60000) sent.shift();
      if (sent.length >= 24) { await new Promise((f) => setTimeout(f, 1500)); continue; }
      let voiced = false;
      const take = await this.mic.listen({ maxMs: 9000, silenceMs: 650, startTimeoutMs: 0, onSpeech: () => { voiced = true; if (this.state === 'idle' || this.state === 'error') this.set('listening'); } });
      if (!this.handsFree || this.disposed) break;
      if (!take) { if (voiced && this.state === 'listening') this.set('idle'); continue; }
      try {
        sent.push(Date.now());
        this.set('transcribing');
        const text = await this.transcribe(take.blob);
        const filter = this.options.handsFreeFilter;
        if (!text || (filter && !filter(normalize(text), text))) { this.set('idle'); continue; }
        await this.handleText(text, { spoken: true });
      } catch (error) { this.fail(error?.message || 'Voice input failed.'); await new Promise((f) => setTimeout(f, 1200)); if (this.state === 'error') this.set('idle'); }
    }
  }

  // ---------------------------------------------------------------- understanding
  /** Run text through local commands, then the AI. Returns { text, say, actions, command }. */
  async handleText(text, { spoken = false } = {}) {
    const raw = String(text ?? '').trim(); if (!raw) return null;
    const norm = normalize(raw);
    try { this.options.onTranscript?.(raw, { spoken }); } catch (e) { console.warn(e); }
    for (const command of this.options.commands ?? []) {
      const m = typeof command.match === 'function' ? command.match(norm, raw) : norm.match(command.match);
      if (!m) continue;
      let out;
      try { out = await command.run(m, raw, norm); } catch (e) { console.warn(e); out = "That didn't work just now."; }
      if (out === false) continue;                                   // command declined; keep looking
      const say = typeof out === 'string' ? out : out?.say ?? '';
      this.remember(raw, say);
      if (say) await this.say(say); else this.set('idle');
      return { text: raw, say, actions: [], command: command.name ?? true };
    }
    if (!this.canThink) { this.set('idle', 'AI answers are not connected on this site yet.'); return { text: raw, say: '', actions: [], command: false }; }
    this.set('thinking', raw);
    try {
      let context = {};
      try { context = (await this.options.context?.()) ?? {}; } catch (e) { console.warn(e); }
      const r = await fetch(`${API}/chat`, { method: 'POST', headers: this.headers(), signal: AbortSignal.timeout(45000),
        body: JSON.stringify({ app: this.app, message: raw, history: this.history.slice(-8), context }) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) this.passcode = '';
      if (!r.ok) throw new Error(j.error || 'The assistant could not answer.');
      this.remember(raw, j.say);
      for (const action of Array.isArray(j.actions) ? j.actions : []) { try { await this.options.onAction?.(action); } catch (e) { console.warn(e); } }
      await this.say(j.say);
      return { text: raw, say: j.say, actions: j.actions ?? [], command: false };
    } catch (error) { this.fail(error?.message || 'The assistant could not answer.'); return null; }
  }
  ask(text) { this.unlock(); return this.handleText(text, { spoken: false }); }
  remember(user, assistant) { this.history.push({ role: 'user', content: user }); if (assistant) this.history.push({ role: 'assistant', content: assistant }); this.history = this.history.slice(-12); }
  forget() { this.history = []; }

  // ---------------------------------------------------------------- speaking
  /** Speak a line in the app's voice. Resolves when it ends or is interrupted. */
  async say(text, { caption = true } = {}) {
    const line = String(text ?? '').trim(); if (!line || this.disposed) return;
    this.stopSpeaking();
    const token = ++this.speakToken;
    if (caption) { try { this.options.onReply?.(line); } catch (e) { console.warn(e); } }
    this.set('speaking', line);
    this.mic.pause(true);
    try {
      if (this.status.tts && !this.options.muted?.()) {
        // Start talking after the first sentence is ready; the rest is fetched at the same time.
        const parts = splitForSpeech(line);
        const jobs = parts.map((part) => this.fetchAudio(part));
        let played = 0;
        for (let i = 0; i < jobs.length; i++) {
          const buffer = await jobs[i];
          if (token !== this.speakToken) return;
          if (!buffer) break;
          await this.play(buffer, token); played++;
          if (token !== this.speakToken) return;
        }
        if (played === parts.length) return;
        if (token === this.speakToken) await this.browserSpeak(parts.slice(played).join(' '), token);
        return;
      }
      if (token !== this.speakToken) return;
      if (!this.options.muted?.()) await this.browserSpeak(line, token);
    } finally {
      this.mic.pause(false);
      if (token === this.speakToken && this.state === 'speaking') this.set('idle');
    }
  }
  async fetchAudio(text) {
    try {
      const r = await fetch(`${API}/tts`, { method: 'POST', headers: this.headers(), body: JSON.stringify({ text, app: this.app }), signal: AbortSignal.timeout(30000) });
      return r.ok ? await audioContext().decodeAudioData(await r.arrayBuffer()) : null;
    } catch { return null; }
  }
  play(buffer, token) {
    return new Promise((resolve) => {
      const ctx = audioContext(), src = ctx.createBufferSource();
      this.analyser = this.analyser || ctx.createAnalyser(); this.analyser.fftSize = 256;
      src.buffer = buffer; src.connect(this.analyser); this.analyser.connect(ctx.destination);
      const bins = new Uint8Array(this.analyser.fftSize);
      const meter = () => {
        if (this.source !== src) { this.outputLevel = 0; return; }
        this.analyser.getByteTimeDomainData(bins);
        let peak = 0; for (const b of bins) peak = Math.max(peak, Math.abs(b - 128));
        this.outputLevel = peak / 128; requestAnimationFrame(meter);
      };
      src.onended = () => { if (this.source === src) this.source = null; this.outputLevel = 0; resolve(); };
      this.source = src; src.start(); meter();
      if (token !== this.speakToken) { try { src.stop(); } catch { /* not started */ } }
    });
  }
  browserSpeak(text, token) {
    return new Promise((resolve) => {
      try {
        if (!('speechSynthesis' in window)) return resolve();
        const u = new SpeechSynthesisUtterance(text), v = browserVoice();
        if (v) u.voice = v; u.rate = 1.0;
        const done = () => { clearTimeout(timer); resolve(); };
        u.onend = done; u.onerror = done;
        const timer = setTimeout(done, Math.min(30000, 2500 + text.length * 90));   // some engines never fire onend
        speechSynthesis.cancel();
        if (token === this.speakToken) speechSynthesis.speak(u); else done();
      } catch { resolve(); }
    });
  }
  stopSpeaking() {
    this.speakToken++;
    try { this.source?.stop(); } catch { /* already stopped */ }
    this.source = null;
    try { speechSynthesis.cancel(); } catch { /* no synth */ }
    if (this.state === 'speaking') this.set('idle');
  }
  get speaking() { return this.state === 'speaking'; }

  chime(a, b) {
    if (this.options.chime === false || this.options.muted?.()) return;
    try {
      const ctx = audioContext(), g = ctx.createGain(); g.connect(ctx.destination);
      [a, b].forEach((f, i) => { const o = ctx.createOscillator(); o.frequency.value = f; o.connect(g);
        g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.09); g.gain.exponentialRampToValueAtTime(0.07, ctx.currentTime + i * 0.09 + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.09 + 0.11); o.start(ctx.currentTime + i * 0.09); o.stop(ctx.currentTime + i * 0.09 + 0.13); });
    } catch { /* audio is a nicety */ }
  }
  fail(message) { this.set('error', message); return null; }
  cancel() { this.mic.cancel(); try { this.recognizer?.abort?.(); } catch { /* ended */ } this.stopSpeaking(); if (this.state !== 'idle') this.set('idle'); }
  dispose() { this.disposed = true; this.handsFree = false; this.cancel(); this.mic.stop(); this.widget?.remove(); this.listeners.clear(); }
}

// -------------------------------------------------------------------- widget
const CSS = `
.av-root{position:fixed;z-index:2147483000;right:calc(16px + env(safe-area-inset-right,0px));bottom:calc(16px + env(safe-area-inset-bottom,0px));display:flex;flex-direction:column;align-items:flex-end;gap:10px;font:500 14px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#f4f1ea;pointer-events:none;max-width:min(360px,calc(100vw - 32px))}
.av-root.av-left{right:auto;left:calc(16px + env(safe-area-inset-left,0px));align-items:flex-start}
.av-root.av-top{bottom:auto;top:calc(16px + env(safe-area-inset-top,0px));flex-direction:column-reverse}
.av-root[hidden]{display:none}
.av-root>*{pointer-events:auto}
.av-bubble{background:rgba(15,17,23,.94);border:1px solid rgba(255,255,255,.14);border-radius:16px;padding:10px 14px;box-shadow:0 8px 30px rgba(0,0,0,.35);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)}
.av-bubble[hidden]{display:none}
.av-you{color:#a4aab8;font-size:12.5px;margin:0 0 4px}
.av-say{margin:0}
.av-row{display:flex;align-items:center;gap:8px}
.av-btn{appearance:none;border:0;cursor:pointer;display:inline-flex;align-items:center;gap:9px;min-height:52px;padding:0 20px 0 16px;border-radius:26px;background:var(--av-accent,#f2b84b);color:var(--av-ink,#1a1407);font:700 15px/1 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.35);touch-action:manipulation}
.av-btn:focus-visible,.av-chip:focus-visible{outline:3px solid #fff;outline-offset:2px}
.av-btn svg{width:22px;height:22px;flex:none}
.av-btn[data-state=listening]{background:#e5484d;color:#fff;animation:av-pulse 1.2s ease-in-out infinite}
.av-btn[data-state=transcribing],.av-btn[data-state=thinking]{background:#2b3140;color:#f4f1ea}
.av-btn[data-state=speaking]{background:#2b3140;color:var(--av-accent,#f2b84b)}
.av-btn[disabled]{opacity:.55;cursor:not-allowed}
.av-chip{appearance:none;cursor:pointer;min-height:40px;padding:0 14px;border-radius:20px;border:1px solid rgba(255,255,255,.22);background:rgba(15,17,23,.9);color:#f4f1ea;font:600 13px/1 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.av-chip[aria-pressed=true]{border-color:var(--av-accent,#f2b84b);color:var(--av-accent,#f2b84b)}
.av-note{font-size:12px;color:#a4aab8;margin:6px 0 0}
@keyframes av-pulse{50%{box-shadow:0 0 0 12px rgba(229,72,77,.18),0 8px 24px rgba(0,0,0,.35)}}
@media (prefers-reduced-motion:reduce){.av-btn[data-state=listening]{animation:none}}`;
const MIC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2.5" width="6" height="11.5" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3.5"/></svg>';

/** Floating mic button with live captions. Returns the root element. */
export function mountWidget(voice, { parent = document.body, label = 'Ask', position = 'bottom-right', accent, ink, handsFree = false, hint = '' } = {}) {
  if (!document.getElementById('av-style')) { const s = document.createElement('style'); s.id = 'av-style'; s.textContent = CSS; document.head.append(s); }
  const root = document.createElement('div');
  root.className = `av-root${position.includes('left') ? ' av-left' : ''}${position.includes('top') ? ' av-top' : ''}`;
  if (accent) root.style.setProperty('--av-accent', accent); if (ink) root.style.setProperty('--av-ink', ink);
  const bubble = document.createElement('div'); bubble.className = 'av-bubble'; bubble.hidden = true; bubble.setAttribute('role', 'status'); bubble.setAttribute('aria-live', 'polite');
  const you = document.createElement('p'); you.className = 'av-you';
  const say = document.createElement('p'); say.className = 'av-say';
  const note = document.createElement('p'); note.className = 'av-note'; note.hidden = true;
  bubble.append(you, say, note);
  const row = document.createElement('div'); row.className = 'av-row';
  const button = document.createElement('button'); button.type = 'button'; button.className = 'av-btn'; button.dataset.state = 'idle';
  const text = document.createElement('span'); button.innerHTML = MIC; button.append(text);
  let free = null;
  if (handsFree) {
    free = document.createElement('button'); free.type = 'button'; free.className = 'av-chip'; free.textContent = 'Hands-free'; free.setAttribute('aria-pressed', 'false');
    free.title = 'Keep listening for spoken commands';
    free.addEventListener('click', async () => { const on = await voice.setHandsFree(!voice.handsFree); free.setAttribute('aria-pressed', String(on)); });
    row.append(free);
  }
  row.append(button); root.append(bubble, row); parent.append(root);
  let hideTimer = 0, disclosed = false;
  const show = (ms = 9000) => { bubble.hidden = false; clearTimeout(hideTimer); if (ms) hideTimer = setTimeout(() => { if (voice.state === 'idle') bubble.hidden = true; }, ms); };
  const names = { idle: label, listening: 'Listening… tap to send', transcribing: 'Hearing you…', thinking: 'Thinking…', speaking: 'Tap to interrupt', error: label };
  const paint = (state, detail) => {
    button.dataset.state = state; text.textContent = voice.handsFree && state === 'idle' ? 'Listening for commands' : names[state] || label;
    button.setAttribute('aria-pressed', String(state === 'listening'));
    button.setAttribute('aria-label', state === 'listening' ? 'Stop and send' : state === 'speaking' ? 'Interrupt' : `${label} by voice`);
    if (free) free.setAttribute('aria-pressed', String(voice.handsFree));
    if (state === 'listening') { you.textContent = ''; say.textContent = 'Listening…'; show(0); }
    else if (state === 'thinking') { you.textContent = `You: ${detail}`; say.textContent = '…'; show(0); }
    else if (state === 'speaking') { say.textContent = detail; show(0); }
    else if (state === 'error') { say.textContent = detail; show(8000); }
    else if (state === 'idle') { if (detail) { say.textContent = detail; show(4000); } else if (!bubble.hidden) show(7000); }
  };
  voice.on(paint);
  const prevTranscript = voice.options.onTranscript;
  voice.options.onTranscript = (t, meta) => { you.textContent = `You: ${t}`; show(0); prevTranscript?.(t, meta); };
  voice.options.onNeedPasscode ??= () => { try { return window.prompt('Voice passcode for this site'); } catch { return null; } };
  button.addEventListener('click', () => {
    if (!disclosed && voice.status.stt) { disclosed = true; note.hidden = false; note.textContent = voice.status.voice?.stt === 'local' ? 'Your voice is turned into text on this site\'s own server, then the words go to Claude to answer you. Nothing is saved.' : 'Your voice is sent to this site\'s AI services to answer you. It is not saved.'; setTimeout(() => { note.hidden = true; }, 9000); }
    void voice.toggle();
  });
  if (hint) { say.textContent = hint; show(7000); }
  paint(voice.state, '');
  voice.widget = root;
  return root;
}

/** Create a voice for an app, check what the server offers, and optionally mount the mic widget. */
export async function createVoice(options = {}) {
  const voice = await new Voice(options).init();
  if (options.widget && (voice.useful || options.widget.always)) mountWidget(voice, options.widget === true ? {} : options.widget);
  addEventListener('pagehide', () => voice.dispose(), { once: true });
  return voice;
}
