// Voice pipeline: microphone -> private Os.edu Node endpoints -> the site's AI services
// (Claude for answers; ElevenLabs or OpenAI for speech). Falls back to the browser's own speech
// recognition and speechSynthesis where the server has no speech key.

const PASS_KEY = "cyberos-voice-pass";

export class Voice {
  constructor(onState = () => {}) {
    this.onState = onState;
    this.enabled = false;      // server can answer questions
    this.serverStt = false;    // server can transcribe; otherwise use the browser's recognizer
    this.recog = null; this.heard = null;
    this.needsPass = false;
    this.stream = null;
    this.rec = null;
    this.chunks = [];
    this.ctx = null;
    this.source = null;
    this.history = [];
    this.state = "idle";       // idle | listening | transcribing | thinking | speaking | error
    this.maxMs = 15000;
    this.starting = false;
    this.disposed = false;
  }

  get passcode() { try { return sessionStorage.getItem(PASS_KEY) || ""; } catch { return ""; } }
  set passcode(v) { try { sessionStorage.setItem(PASS_KEY, v); } catch {} }

  set(state, detail = "") { this.state = state; this.onState(state, detail); }

  async init() {
    try {
      const r = await fetch("/api/cyber/status", { cache: "no-store" });
      const j = await r.json();
      this.enabled = !!j.voice; this.needsPass = !!j.passcode; this.serverStt = !!j.stt;
    } catch { this.enabled = false; }
    return this.enabled;
  }

  // Must be called from a user gesture (button click) so audio can play later.
  unlockAudio() {
    try {
      if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (this.ctx.state === "suspended") this.ctx.resume();
    } catch {}
    try { speechSynthesis.getVoices(); } catch {}
  }

  async ensureMic() {
    if (this.stream && this.stream.active) return true;
    if (!navigator.mediaDevices?.getUserMedia) return false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (this.disposed) { stream.getTracks().forEach(track => track.stop()); return false; }
      this.stream = stream;
      return true;
    } catch { return false; }
  }

  headers(json = true) {
    const h = {};
    if (json) h["Content-Type"] = "application/json";
    if (this.passcode) h["X-App-Passcode"] = this.passcode;
    return h;
  }

  async start() {
    if (this.state === "listening") return true;
    if (this.starting || this.disposed) return false;
    this.starting = true;
    try {
      this.stopSpeaking();
      if (!this.enabled) { this.set("error", "Voice assistant is not configured for this site"); return false; }
      if (!this.serverStt) {
        const R = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!R) { this.set("error", "Voice input needs a speech key on this site"); return false; }
        const rec = new R(); let out = "";
        rec.lang = "en-US"; rec.interimResults = false; rec.maxAlternatives = 1;
        this.heard = new Promise(resolve => {
          rec.onresult = e => { out = e.results[0]?.[0]?.transcript || ""; };
          rec.onerror = () => {};
          rec.onend = () => { this.recog = null; resolve(out); if (this.state === "listening") this.onAutoStop?.(); };
        });
        this.recog = rec; rec.start(); this.t0 = performance.now(); this.set("listening");
        clearTimeout(this.cap); this.cap = setTimeout(() => { try { rec.stop(); } catch {} }, this.maxMs);
        return true;
      }
      // Preferred: the shared Os.edu capture (AudioWorklet -> 16 kHz WAV), the same path every other app uses.
      try {
        const sdk = await import("/shared/alvernia-voice.js");
        this.capture ??= new sdk.MicCapture();
        await this.capture.start();
        this.take = this.capture.listen({ manual: true, startTimeoutMs: 0, maxMs: this.maxMs });
        this.t0 = performance.now(); this.set("listening");
        clearTimeout(this.cap); this.cap = setTimeout(() => this.onAutoStop?.(), this.maxMs);
        return true;
      } catch (error) {
        this.take = null;
        if (error?.name === "NotAllowedError" || error?.name === "SecurityError") { this.set("error", "Microphone blocked — allow mic access for this site"); return false; }
      }
      if (!(await this.ensureMic())) { this.set("error", "Microphone blocked — allow mic access for this site"); return false; }
      const types = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
      const mimeType = types.find(t => window.MediaRecorder?.isTypeSupported?.(t)) || "";
      this.rec = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined);
      this.chunks = [];
      this.rec.ondataavailable = e => { if (e.data.size) this.chunks.push(e.data); };
      this.rec.start(250); this.t0 = performance.now(); this.set("listening");
      clearTimeout(this.cap); this.cap = setTimeout(() => this.onAutoStop?.(), this.maxMs);
      return true;
    } catch {
      this.releaseMic(); this.set("error", "Recording isn't supported in this browser"); return false;
    } finally { this.starting = false; }
  }

  stopRecording() {
    clearTimeout(this.cap);
    if (this.take) {
      const take = this.take; this.take = null;
      this.capture.finish("done");
      return take.then(r => { this.capture.stop(); return r ? { blob: r.blob, ms: r.ms, type: "audio/wav" } : null; });
    }
    return new Promise(resolve => {
      if (!this.rec || this.rec.state === "inactive") { this.releaseMic(); return resolve(null); }
      this.rec.onstop = () => {
        const type = this.rec.mimeType || "audio/webm";
        this.releaseMic();
        resolve({ blob: new Blob(this.chunks, { type }), ms: performance.now() - this.t0, type });
      };
      this.rec.stop();
    });
  }

  releaseMic() { this.stream?.getTracks().forEach(track => track.stop()); this.stream = null; try { this.capture?.stop(); } catch {} }
  dispose() { this.disposed = true; clearTimeout(this.cap); this.cancel(); this.stopSpeaking(); this.releaseMic(); }
  cancel() {
    try { this.recog?.abort(); } catch {} this.recog = null; this.heard = null;
    if (this.take) { this.take = null; try { this.capture.cancel(); this.capture.stop(); } catch {} }
    this.stopRecording(); this.set("idle");
  }

  // Every speech service accepts 16 kHz mono WAV, including the free one that runs on this server,
  // so convert the recorder's WebM/MP4 before sending. Falls back to the original if decoding fails.
  async toWav(blob) {
    if (/wav/.test(blob.type)) return { blob, type: "audio/wav" };
    try {
      const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      const probe = new (window.AudioContext || window.webkitAudioContext)();
      const decoded = await probe.decodeAudioData(await blob.arrayBuffer());
      probe.close?.();
      const rate = 16000, frames = Math.ceil(decoded.duration * rate);
      const off = new Ctx(1, frames, rate), src = off.createBufferSource();
      src.buffer = decoded; src.connect(off.destination); src.start();
      const pcm = (await off.startRendering()).getChannelData(0);
      const view = new DataView(new ArrayBuffer(44 + pcm.length * 2));
      const put = (o, t) => { for (let i = 0; i < t.length; i++) view.setUint8(o + i, t.charCodeAt(i)); };
      put(0, "RIFF"); view.setUint32(4, 36 + pcm.length * 2, true); put(8, "WAVEfmt "); view.setUint32(16, 16, true);
      view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
      view.setUint16(32, 2, true); view.setUint16(34, 16, true); put(36, "data"); view.setUint32(40, pcm.length * 2, true);
      for (let i = 0; i < pcm.length; i++) { const v = Math.max(-1, Math.min(1, pcm[i])); view.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true); }
      return { blob: new Blob([view.buffer], { type: "audio/wav" }), type: "audio/wav" };
    } catch { return { blob, type: blob.type }; }
  }

  async transcribe(rec) {
    const audio = await this.toWav(rec.blob);
    const r = await fetch("/api/cyber/stt", {
      method: "POST", body: audio.blob,
      headers: { ...this.headers(false), "Content-Type": audio.type || rec.type },
      signal: AbortSignal.timeout(60000)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Transcription failed");
    return j.text || "";
  }

  async chat(question, context) {
    const r = await fetch("/api/cyber/chat", {
      method: "POST", headers: this.headers(),
      body: JSON.stringify({ question, history: this.history.slice(-6), ...context }), signal: AbortSignal.timeout(60000)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Assistant failed");
    this.history.push({ role: "user", content: question }, { role: "assistant", content: j.answer });
    return j;
  }

  async speak(text) {
    if (!text) return;
    this.set("speaking");
    try {
      const r = await fetch("/api/cyber/tts", { method: "POST", headers: this.headers(), body: JSON.stringify({ text }), signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error("tts");
      const buf = await r.arrayBuffer();
      this.unlockAudio();
      const audio = await this.ctx.decodeAudioData(buf);
      await new Promise(res => {
        const src = this.ctx.createBufferSource();
        src.buffer = audio; src.connect(this.ctx.destination);
        src.onended = res; this.source = src; src.start();
      });
    } catch {
      await this.browserSpeak(text);
    }
    this.source = null;
    if (this.state === "speaking") this.set("idle");
  }

  browserSpeak(text) {
    return new Promise(res => {
      try {
        const u = new SpeechSynthesisUtterance(text);
        u.rate = 1.02; u.onend = res; u.onerror = res;
        speechSynthesis.cancel(); speechSynthesis.speak(u);
      } catch { res(); }
    });
  }

  stopSpeaking() {
    try { this.source?.stop(); } catch {}
    try { speechSynthesis.cancel(); } catch {}
  }

  // Full round trip after the user stops talking.
  async finish(contextFn) {
    const heard = this.heard; this.heard = null;
    let rec = null;
    if (heard) { clearTimeout(this.cap); try { this.recog?.stop(); } catch {} }
    else {
      rec = await this.stopRecording();
      if (!rec || rec.ms < 450 || rec.blob.size < 1500) { this.set("idle", "Too short — hold the mic a bit longer"); return null; }
    }
    try {
      this.set("transcribing");
      const question = (heard ? await heard : await this.transcribe(rec)).trim();
      if (!question) { this.set("idle", "Didn't catch that — try again"); return null; }
      this.set("thinking", question);
      const res = await this.chat(question, contextFn());
      return { question, ...res };
    } catch (e) {
      this.set("error", e.message);
      return null;
    }
  }
}
