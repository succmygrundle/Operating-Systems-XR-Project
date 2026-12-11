// CyberOS adapter for the Os.edu Node server. No packages required.
// This file stays OUTSIDE public/. Keys are read only from server environment variables.
// Voice and answers run on the shared Os.edu AI layer (runtime/ai.mjs): Claude when
// ANTHROPIC_API_KEY is set, ElevenLabs or OpenAI for speech.
import { createAI, ai as sharedAI, fail, clean, sendJSON as json, readBody as read, readJSON } from './ai.mjs';
import { PERSONAS } from './personas.mjs';
import { createAtlas, MAX_CSV_BYTES } from './atlas.mjs';

const validID = value => typeof value === 'string' && /^CVE-\d{4}-\d{4,}$/.test(value);

export function createCyberHandler({ env = process.env, fetchImpl = globalThis.fetch,
  now = Date.now, pause = ms => new Promise(resolve => setTimeout(resolve, ms)), ai, atlas } = {}) {
  atlas ??= createAtlas({ env });
  let cache = null, cacheUntil = 0, retryAfter = 0, pending = null, lastNVDRequest = 0;
  // Tests inject env/fetch; production shares the process-wide AI instance (and its caches/limits).
  ai ??= env === process.env && fetchImpl === globalThis.fetch ? sharedAI() : createAI({ env, fetchImpl, now });
  const passcode = env.CYBER_VOICE_PASSCODE || env.AI_PASSCODE || '';
  const voiceReady = () => ai.configured.chat;

  function guard(req) {
    ai.sameOrigin(req);
    if (!voiceReady()) throw fail('Voice is not configured. Set ANTHROPIC_API_KEY in the server environment.', 503);
    ai.checkPass(req, passcode);
  }

  async function nvdRefresh() {
    const end = new Date(now()), start = new Date(end.getTime() - 30 * 86400000);
    const date = d => d.toISOString();
    const queries = [
      { pubStartDate: date(start), pubEndDate: date(end), cvssV3Severity: 'CRITICAL', noRejected: '' },
      { hasKev: '', kevStartDate: date(start), kevEndDate: date(end), noRejected: '' },
    ];
    const records = new Map(); let successes = 0, partial = false;
    for (const query of queries) {
      for (let page = 0; page < 4; page++) {
        const spacing = env.NVD_API_KEY ? 650 : 6100;
        if (lastNVDRequest) await pause(Math.max(0, spacing - (now() - lastNVDRequest)));
        lastNVDRequest = now();
        const params = new URLSearchParams({ ...query, resultsPerPage: '2000', startIndex: String(page * 2000) });
        try {
          const headers = { 'User-Agent': 'OsEdu-CyberOS/1.0', accept: 'application/json' };
          if (env.NVD_API_KEY) headers.apiKey = env.NVD_API_KEY;
          const response = await fetchImpl('https://services.nvd.nist.gov/rest/json/cves/2.0?' + params, { headers, signal: AbortSignal.timeout(15000) });
          if (!response.ok) throw fail('NVD unavailable', 502);
          const data = await response.json();
          if (!Array.isArray(data.vulnerabilities)) throw fail('Invalid NVD response', 502);
          successes++;
          for (const item of data.vulnerabilities) if (validID(item?.cve?.id) && item.cve.vulnStatus !== 'Rejected') records.set(item.cve.id, item);
          if ((page + 1) * 2000 >= Number(data.totalResults ?? data.vulnerabilities.length)) break;
          if (page === 3) partial = true;
        } catch { partial = true; break; }
      }
    }
    if (!successes) {
      retryAfter = now() + 60000;
      if (cache) return { ...cache, stale: true };
      throw fail('NVD is unavailable; the app will show its dated bundled snapshot.', 502);
    }
    cache = { fetched: end.toISOString(), windowStart: start.toISOString(), partial, stale: false, vulnerabilities: [...records.values()] };
    cacheUntil = now() + (partial ? 300000 : 3600000); retryAfter = 0;
    return cache;
  }
  async function nvd() {
    if (cache && now() < cacheUntil) return cache;
    if (now() < retryAfter) {
      if (cache) return { ...cache, stale: true };
      throw fail('NVD is temporarily unavailable. Try again shortly.', 502);
    }
    if (!pending) pending = nvdRefresh().finally(() => { pending = null; });
    return pending;
  }

  async function chat(input) {
    const question = clean(input.question, 800);
    if (!question) throw fail('Ask a question first.');
    const events = (Array.isArray(input.events) ? input.events : []).filter(e => e && validID(e.id)).slice(0, 80).map(e => ({
      id: e.id, vendor: clean(e.vendor), product: clean(e.product), title: clean(e.title),
      cvss: Number.isFinite(e.cvss) && e.cvss >= 0 && e.cvss <= 10 ? e.cvss : null,
      exploited: !!e.exploited, kev: clean(e.kev, 10), date: clean(e.date, 10), hq: clean(e.hq), desc: clean(e.desc, 300),
    }));
    const selected = events.find(e => e.id === input.selected?.id)?.id || null;
    const system = PERSONAS.cyber.system + '\nDATA: ' + JSON.stringify({ asOf: clean(input.asOf, 35), source: clean(input.dataSource, 120), selected, events });
    const history = [];
    for (const h of (Array.isArray(input.history) ? input.history : []).slice(-6)) {
      if (!h || !['user', 'assistant'].includes(h.role) || (!history.length && h.role === 'assistant')) continue;
      const content = clean(h.content, 600);
      if (!content) continue;
      if (history.length && history.at(-1).role === h.role) history.at(-1).content += ' ' + content; else history.push({ role: h.role, content });
    }
    if (history.at(-1)?.role === 'user') history.pop();
    const { text, model } = await ai.complete({ system, messages: [...history, { role: 'user', content: question }], maxTokens: 700, json: true });
    let parsed;
    try { parsed = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] ?? text); } catch { throw fail('The assistant returned an unreadable answer. Try again.', 502); }
    if (!parsed || typeof parsed.answer !== 'string' || !parsed.answer.trim()) throw fail('The assistant returned an empty answer.', 502);
    return { answer: parsed.answer.trim().slice(0, 1600), focus: events.some(e => e.id === parsed.focus) ? parsed.focus : null, model };
  }

  return async function handle(req, res, url) {
    try {
      const route = url.pathname.slice('/api/cyber/'.length);
      if (!['status', 'nvd', 'chat', 'stt', 'tts', 'atlas'].includes(route)) return json(res, 404, { error: 'Unknown CyberOS route' });
      // Threat Atlas: GET = can this server run the Python pipeline; POST text/csv = run it. Needs no AI key.
      if (route === 'atlas') {
        if (req.method === 'GET') return json(res, 200, await atlas.status());
        if (req.method !== 'POST') return json(res, 405, { error: 'GET or POST required' });
        ai.sameOrigin(req);
        const csv = await read(req, MAX_CSV_BYTES);
        return json(res, 200, await atlas.analyze(csv, { queueSize: url.searchParams.get('queue') }));
      }
      if (route === 'status' || route === 'nvd') {
        if (req.method !== 'GET') return json(res, 405, { error: 'GET required' });
        const s = ai.status();
        return json(res, 200, route === 'status'
          ? { voice: voiceReady(), passcode: !!passcode, runtime: 'node', app: 'CyberOS', stt: s.stt, tts: s.tts, brain: s.brain?.provider ?? null, speech: s.voice.tts }
          : await nvd());
      }
      if (req.method !== 'POST') return json(res, 405, { error: 'POST required' });
      guard(req);
      if (route === 'chat') { const body = await readJSON(req); ai.spend(req); return json(res, 200, await chat(body)); }
      if (route === 'stt') {
        const type = String(req.headers['content-type'] || '').split(';')[0];
        const buffer = await read(req, 6 * 1024 * 1024);
        ai.spend(req);
        return json(res, 200, await ai.stt(buffer, type));
      }
      const text = clean((await readJSON(req)).text, 1200);
      if (!text) throw fail('Nothing to say');
      return await ai.sendAudio(res, text, 'cyber', req);
    } catch (error) {
      if (res.headersSent) return res.destroy();
      return json(res, error.status || 500, { error: error.status ? error.message : 'CyberOS request failed' });
    }
  };
}

let shared;
export const handle = (req, res, url) => (shared ??= createCyberHandler())(req, res, url);
