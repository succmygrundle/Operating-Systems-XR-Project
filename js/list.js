import { HQ, risk, fmtDate } from './data.js';
import { loadFeed, inWindow } from './feed.js';
import { Voice } from './voice.js';

const el = (tag, text, className) => {
  const node = document.createElement(tag); if (text) node.textContent = text;
  if (className) node.className = className; return node;
};

export async function startList(reason = '') {
  document.body.classList.add('list-mode');
  const view = document.getElementById('listView'); view.hidden = false; view.replaceChildren();
  const switchView = document.getElementById('listLink'); switchView.textContent = '3D view'; switchView.href = './';
  const xr = document.getElementById('xrBtn'); xr.disabled = true; xr.textContent = 'Open 3D for XR';
  view.append(el('h1', 'Explore vulnerabilities'));
  view.append(el('p', reason || 'Search the CVE feed and inspect a record. Open 3D view to explore the globe in AR or VR.', 'muted'));
  view.append(el('p', 'Map markers use approximate vendor headquarters. They do not represent attack origins or affected devices.', 'muted'));
  const filters = el('div', '', 'filters');
  const searchLabel = el('label', 'Search CVEs, vendors, or products');
  const search = el('input'); search.type = 'search'; search.placeholder = 'Try Cisco, Microsoft, or a CVE ID'; searchLabel.append(search);
  const windowLabel = el('label', 'Time window');
  const range = el('select');
  for (const [value, text] of [['all','All loaded records'],['week','Last 7 days in this feed'],['month','Last 30 days in this feed'],['kev','Known exploited in this feed']]) {
    const option = el('option', text); option.value = value; range.append(option);
  }
  windowLabel.append(range); filters.append(searchLabel, windowLabel); view.append(filters);
  const count = el('p', 'Loading data…', 'muted'); count.setAttribute('role', 'status'); view.append(count);
  const columns = el('div', '', 'list-columns'), list = el('div', '', 'event-list'), detail = el('section', '', 'event-detail');
  list.setAttribute('aria-label', 'Vulnerability records'); detail.setAttribute('aria-label', 'Selected vulnerability');
  detail.append(el('h2', 'Select a CVE'), el('p', 'Its description, severity, and source will appear here.'));
  columns.append(list, detail); view.append(columns);
  const voiceStatus = el('p', '', 'voice-note'); voiceStatus.setAttribute('role','status');
  const answer = el('div', '', 'answer'); answer.hidden = true; answer.setAttribute('aria-live','polite');
  view.append(voiceStatus, answer, el('p', 'Ask records up to 15 seconds and sends the recording and displayed CVE context to OpenAI. Replies use AI-generated or browser-synthesized speech.', 'voice-note'));
  let feed = null, selected = null;
  const mic = document.getElementById('micBtn'); mic.disabled = true;
  const voice = new Voice((state, message) => {
    mic.classList.toggle('rec', state === 'listening');
    mic.textContent = state === 'listening' ? 'Send' : 'Ask';
    mic.disabled = !voice.enabled || ['transcribing','thinking'].includes(state);
    voiceStatus.textContent = message || ({listening:'Listening — tap Send to finish.',transcribing:'Transcribing…',thinking:'Preparing an answer…',speaking:'Speaking…',idle:''}[state] || '');
  });
  function show(event) {
    selected = event; detail.replaceChildren();
    detail.append(el('h2', event.id), el('p', `${event.vendor} · ${event.product || 'Product unspecified'}`));
    detail.append(el('p', `${event.sev} · CVSS ${event.cvss ?? 'unscored'}`));
    detail.append(el('p', event.exploited ? `Known exploited in this feed${event.kev ? ' · KEV date ' + fmtDate(event.kev) : ''}` : 'Not marked as known exploited in this feed.'));
    detail.append(el('p', event.desc || event.title), el('p', `Record date: ${fmtDate(event.date)}. Location: ${HQ[event.vendorKey]?.[0] || 'No mapped headquarters'}.`));
    if (event.action) detail.append(el('p', 'CISA action: ' + event.action));
    const source = el('a', 'View this CVE on NVD ↗'); source.href = 'https://nvd.nist.gov/vuln/detail/' + encodeURIComponent(event.id); source.target = '_blank'; source.rel = 'noopener noreferrer'; detail.append(source);
    for (const button of list.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.dataset.cve === event.id));
  }
  function render() {
    if (!feed) return;
    const query = search.value.toLowerCase().trim();
    const rows = feed.events.filter(e => (!query || [e.id,e.vendor,e.product,e.title].join(' ').toLowerCase().includes(query)) &&
      (range.value === 'all' || range.value === 'kev' && e.exploited || range.value === 'week' && inWindow(e,7,feed.asOf) || range.value === 'month' && inWindow(e,30,feed.asOf)))
      .sort((a,b) => risk(b) - risk(a));
    list.replaceChildren(); count.textContent = `${rows.length} records · ${feed.label}`;
    for (const event of rows) {
      const button = el('button', '', 'event-row'); button.type = 'button'; button.dataset.cve = event.id;
      button.setAttribute('aria-pressed', String(event === selected));
      button.append(el('strong', event.id), el('span', `${event.vendor} · ${event.product}`), el('span', `${event.sev} · CVSS ${event.cvss ?? '—'}${event.exploited ? ' · Known exploited' : ''}`, 'muted'));
      button.addEventListener('click', () => show(event)); list.append(button);
    }
    if (!rows.length) list.append(el('p', 'No matching records. Try a different search or time window.'));
  }
  search.addEventListener('input', render); range.addEventListener('change', render);
  async function finish() {
    const result = await voice.finish(() => ({ dataSource: feed?.source, asOf: feed?.asOf.toISOString(), selected,
      events: [...(feed?.events || [])].sort((a,b) => risk(b)-risk(a)).slice(0,80).map(e => ({...e,hq:HQ[e.vendorKey]?.[0]})) }));
    if (!result) return;
    answer.hidden = false; answer.textContent = 'You: ' + result.question + '\n\n' + result.answer;
    const focused = feed.events.find(e => e.id === result.focus); if (focused) show(focused);
    await voice.speak(result.answer);
  }
  const dialog = document.getElementById('passDlg'), passInput = document.getElementById('passIn');
  const askPass = () => { passInput.value = voice.passcode; dialog.showModal(); };
  document.getElementById('passBtn').addEventListener('click', askPass);
  dialog.addEventListener('close', () => { voice.passcode = passInput.value.trim(); });
  let starting = false;
  mic.addEventListener('click', async () => {
    if (starting || ['transcribing','thinking'].includes(voice.state)) return;
    if (voice.state === 'listening') return finish();
    if (voice.needsPass && !voice.passcode) return askPass();
    voice.unlockAudio(); starting = true;
    try { await voice.start(); } finally { starting = false; }
  });
  voice.onAutoStop = finish;
  addEventListener('pagehide', () => voice.dispose());
  voice.init().then(enabled => { mic.disabled = !enabled; document.getElementById('passBtn').hidden = !voice.needsPass; voiceStatus.textContent = enabled ? 'Voice ready. Tap Ask to speak.' : 'Voice assistant is not configured. The CVE explorer works without it.'; });
  function applyFeed(next) {
    feed = next;
    document.getElementById('pillText').textContent = feed.label;
    document.getElementById('pill').classList.toggle('live', feed.live);
    if (selected) {
      const current = feed.events.find(e => e.id === selected.id);
      if (current) show(current);
      else { selected = null; detail.replaceChildren(el('h2','Feed updated'), el('p','Select a record from the updated feed.')); }
    }
    render();
  }
  applyFeed(await loadFeed(applyFeed));
}
