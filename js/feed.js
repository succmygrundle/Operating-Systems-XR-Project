import { SNAP, SNAPSHOT_DATE, fromSnap, fromNVD, DAY } from './data.js';

export function snapshotFeed(checking = false) {
  return { events: SNAP.map(fromSnap), asOf: new Date(SNAPSHOT_DATE + 'T23:59:00Z'), live: false,
    source: 'Bundled snapshot (not live)', label: `Bundled snapshot · ${SNAPSHOT_DATE}${checking ? ' · checking NVD…' : ''}` };
}

export async function loadFeed(onPreview) {
  onPreview?.(snapshotFeed(true));
  try {
    const response = await fetch('/api/cyber/nvd', { cache: 'no-store', signal: AbortSignal.timeout(45000) });
    if (!response.ok) throw new Error('NVD unavailable');
    const data = await response.json();
    if (!Array.isArray(data.vulnerabilities) || !Number.isFinite(Date.parse(data.fetched))) throw new Error('Invalid feed');
    const events = data.vulnerabilities.filter(v => /^CVE-\d{4}-\d{4,}$/.test(v?.cve?.id || '') && v.cve.vulnStatus !== 'Rejected').map(fromNVD);
    const label = data.stale ? 'Cached NVD · refresh unavailable' : data.partial ? 'NVD · partial coverage' : 'Live NVD';
    return { events, asOf: new Date(data.fetched), live: !data.stale && !data.partial, source: label,
      label: `${label} · ${new Date(data.fetched).toLocaleDateString()}` };
  } catch {
    return snapshotFeed();
  }
}

export function inWindow(event, days, asOf) {
  const time = Date.parse(event.date + 'T00:00:00Z');
  return Number.isFinite(time) && time <= +asOf && +asOf - time <= days * DAY;
}
