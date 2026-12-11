// CVE AR Globe — WebXR (immersive-ar) threat globe with hand gestures + a voice assistant (Claude via Os.edu).
// Works three ways: AR headset/phone (WebXR AR), VR headset (immersive-vr), and a 3D preview in any browser.
import * as THREE from "three";
import { CATS, SNAP, SNAPSHOT_DATE, DAY, SEVC, fmtDate, risk, iconCanvas, ringCanvas, fromSnap, fromNVD, HQ } from "./data.js";
import { Voice } from "./voice.js";
import { loadFeed, inWindow as inFeedWindow } from "./feed.js";

const $ = s => document.querySelector(s);
const R = 0.15;                 // globe radius in metres
const GLOBE_H = 0.27;           // globe centre height above the surface
const PW = 0.26, PH = 0.34;     // panel size in metres
const CW = 780, CH = 1020;      // panel canvas size in px (3 px per mm)
const FONT = { d: '"IBM Plex Sans Condensed","Arial Narrow",sans-serif', b: '"IBM Plex Sans",system-ui,sans-serif', m: '"IBM Plex Mono",ui-monospace,monospace' };
const COL = { bg: "rgba(11,18,26,0.93)", line: "#2A3B4F", text: "#DCE6EF", muted: "#8196AA", faint: "#56697D", accent: "#8FD3FF", crit: "#FF4D5E" };

/* =========================== Data =========================== */
let EVENTS = [], asOf = new Date(SNAPSHOT_DATE + "T23:59:00Z"), live = false;
let tab = "week", selected = null;
let dataSource = "Loading data";
let assistant = { q: "", a: "", status: "" };

const inWindow = (e, d) => inFeedWindow(e, d, asOf);
function filtered() {
  return EVENTS.filter(e => tab === "week" ? inWindow(e, 7) : tab === "month" ? inWindow(e, 30) : e.exploited)
    .sort((a, b) => risk(b) - risk(a) || (b.date > a.date ? 1 : -1));
}
function locate() {
  const groups = {};
  for (const e of EVENTS) {
    const hq = HQ[e.vendorKey];
    if (!hq || hq[1] == null) { e.loc = null; continue; }
    const i = (groups[e.vendorKey] = (groups[e.vendorKey] || 0) + 1) - 1;
    const ang = i * 2.39996, rad = i ? 0.9 * Math.sqrt(i) : 0;          // degrees of spread around HQ
    e.loc = { label: hq[0], lat: hq[1] + rad * Math.sin(ang), lon: hq[2] + rad * Math.cos(ang) };
  }
}
async function loadData() {
  const applyFeed = feed => {
    const selectedID = selected?.id;
    EVENTS = feed.events; asOf = feed.asOf; live = feed.live; dataSource = feed.source;
    selected = selectedID ? EVENTS.find(event => event.id === selectedID) || null : null;
    setPill(feed.live, feed.label);
    locate(); buildMarkers();
    if (!filtered().length) tab = "month";
    if (!filtered().length) tab = "kev";
    refreshMarkers(); drawLeft(); drawRight();
  };
  applyFeed(await loadFeed(applyFeed));
}

function setPill(isLive, text) { $("#pill").className = "pill" + (isLive ? " live" : ""); $("#pillText").textContent = text; }
function summary(e) {
  return { id: e.id, vendor: e.vendor, product: e.product, title: e.title, cvss: e.cvss, exploited: e.exploited, kev: e.kev,
    date: e.date, hq: e.loc?.label || null, desc: (e.desc || "").slice(0, 200) };
}

/* =========================== Three.js setup =========================== */
const canvas = $("#c");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.xr.enabled = true;

const scene = new THREE.Scene();
const BG = new THREE.Color("#070B10");
scene.background = BG;
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.01, 60);

// Stars (preview / VR only)
const stars = (() => {
  const n = 1600, p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(18 + Math.random() * 6);
    p.set([v.x, v.y, v.z], i * 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3));
  return new THREE.Points(g, new THREE.PointsMaterial({ color: 0x8fa9c4, size: 0.035, transparent: true, opacity: 0.7 }));
})();
scene.add(stars);

// Hierarchy: root (on surface) > pivot (faces viewer, holds panels) > tilt (scaled by two-hand pinch) > earth (spins)
const root = new THREE.Group(); scene.add(root);
const pivot = new THREE.Group(); pivot.position.y = GLOBE_H; root.add(pivot);
const tilt = new THREE.Group(); pivot.add(tilt);
const earth = new THREE.Group(); tilt.add(earth);

const earthTex = new THREE.TextureLoader().load("assets/earth.jpg");
earthTex.colorSpace = THREE.SRGBColorSpace; earthTex.anisotropy = 8;
const earthMesh = new THREE.Mesh(new THREE.SphereGeometry(R, 96, 64), new THREE.MeshBasicMaterial({ map: earthTex, color: 0xa9bccf }));
earth.add(earthMesh);

// Graticule every 30°
(() => {
  const pts = [], r = R * 1.002;
  for (let lat = -60; lat <= 60; lat += 30) for (let lon = -180; lon < 180; lon += 4) pts.push(ll2v(lat, lon, r), ll2v(lat, lon + 4, r));
  for (let lon = -180; lon < 180; lon += 30) for (let lat = -90; lat < 90; lat += 4) pts.push(ll2v(lat, lon, r), ll2v(lat + 4, lon, r));
  const g = new THREE.BufferGeometry().setFromPoints(pts);
  earth.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x8fd3ff, transparent: true, opacity: 0.16 })));
})();

// Atmosphere rim glow
const atmo = new THREE.Mesh(new THREE.SphereGeometry(R * 1.06, 64, 48), new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `varying vec3 vN; varying vec3 vV;
    void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
  fragmentShader: `varying vec3 vN; varying vec3 vV;
    void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 2.6); gl_FragColor = vec4(0.42, 0.74, 1.0, f*0.75); }`
}));
tilt.add(atmo);

// Pedestal on the surface
const pedestal = new THREE.Group(); root.add(pedestal);
(() => {
  const ring = new THREE.Mesh(new THREE.RingGeometry(R * 1.02, R * 1.1, 96), new THREE.MeshBasicMaterial({ color: 0x8fd3ff, transparent: true, opacity: 0.55, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.002; pedestal.add(ring);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(R * 1.02, 64), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 }));
  disc.rotation.x = -Math.PI / 2; disc.position.y = 0.001; pedestal.add(disc);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, GLOBE_H - R, 8), new THREE.MeshBasicMaterial({ color: 0x8fd3ff, transparent: true, opacity: 0.35 }));
  beam.position.y = (GLOBE_H - R) / 2; pedestal.add(beam);
})();

function ll2v(lat, lon, r) {
  const phi = (lon + 180) * Math.PI / 180, th = (90 - lat) * Math.PI / 180;
  return new THREE.Vector3(-r * Math.cos(phi) * Math.sin(th), r * Math.cos(th), r * Math.sin(phi) * Math.sin(th));
}

/* =========================== Markers =========================== */
const markerGroup = new THREE.Group(); earth.add(markerGroup);
const texCache = new Map();
const iconCache = new Map();
function iconFor(cat, sev) { const k = cat + sev; if (!iconCache.has(k)) iconCache.set(k, iconCanvas(cat, sev, 128)); return iconCache.get(k); }
function texFor(cat, sev) {
  const k = cat + sev;
  if (!texCache.has(k)) { const t = new THREE.CanvasTexture(iconFor(cat, sev)); t.colorSpace = THREE.SRGBColorSpace; texCache.set(k, t); }
  return texCache.get(k);
}
const ringTex = new THREE.CanvasTexture(ringCanvas()); ringTex.colorSpace = THREE.SRGBColorSpace;
const hitGeo = new THREE.SphereGeometry(0.011, 8, 6);
const hitMat = new THREE.MeshBasicMaterial({ visible: false });
const beamMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 });
let selBeam = null;
const SPR = 0.018;

function buildMarkers() {
  markerGroup.clear();
  for (const e of EVENTS) {
    if (!e.loc) continue;
    const n = ll2v(e.loc.lat, e.loc.lon, 1).normalize();
    const pos = n.clone().multiplyScalar(R * 1.035);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texFor(e.cat, e.sev), transparent: true, depthTest: true }));
    sprite.position.copy(pos); sprite.scale.setScalar(SPR);
    const hit = new THREE.Mesh(hitGeo, hitMat); hit.position.copy(pos); hit.userData.ev = e;
    markerGroup.add(sprite, hit);
    let ring = null;
    if (e.exploited) {
      ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTex, transparent: true, depthTest: true, depthWrite: false }));
      ring.position.copy(pos); ring.userData.phase = Math.random() * 1.8; markerGroup.add(ring);
    }
    e._m = { sprite, hit, ring, n };
  }
}
function refreshMarkers() {
  const vis = new Set(filtered().map(e => e.id));
  for (const e of EVENTS) {
    if (!e._m) continue;
    const v = vis.has(e.id) || e === selected;
    e._m.sprite.visible = v; e._m.hit.visible = v; if (e._m.ring) e._m.ring.visible = v;
    e._m.sprite.scale.setScalar(e === selected ? SPR * 1.6 : SPR);
  }
  if (selBeam) { markerGroup.remove(selBeam); selBeam.geometry.dispose(); selBeam = null; }
  if (selected?._m) {
    const n = selected._m.n;
    selBeam = new THREE.Line(new THREE.BufferGeometry().setFromPoints([n.clone().multiplyScalar(R), n.clone().multiplyScalar(R * 1.45)]),
      new THREE.LineBasicMaterial({ color: new THREE.Color(SEVC[selected.sev]), transparent: true, opacity: 0.95 }));
    markerGroup.add(selBeam);
  }
}
function visibleHits() { return EVENTS.filter(e => e._m && e._m.hit.visible).map(e => e._m.hit); }

/* =========================== Canvas panels =========================== */
class Panel {
  constructor(draw) {
    this.cv = document.createElement("canvas"); this.cv.width = CW; this.cv.height = CH;
    this.ctx = this.cv.getContext("2d");
    this.tex = new THREE.CanvasTexture(this.cv); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(PW, PH), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true }));
    this.mesh.userData.panel = this;
    this.regions = []; this.hover = null; this.drawFn = draw;
  }
  draw() { this.regions = []; const c = this.ctx; c.clearRect(0, 0, CW, CH); this.drawFn(c, this); this.tex.needsUpdate = true; }
  add(id, x, y, w, h, action) { this.regions.push({ id, x, y, w, h, action }); return this.hover === id; }
  regionAtPx(x, y) { return this.regions.find(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) || null; }
  regionAtUV(uv) { return this.regionAtPx(uv.x * CW, (1 - uv.y) * CH); }
  regionAtLocal(p) { return this.regionAtPx((p.x / PW + 0.5) * CW, (0.5 - p.y / PH) * CH); }
}
function rrect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function font(c, w, size, fam) { c.font = `${w} ${size}px ${fam}`; }
function ellip(c, s, maxW) { s = String(s ?? ""); if (c.measureText(s).width <= maxW) return s; while (s.length && c.measureText(s + "…").width > maxW) s = s.slice(0, -1); return s + "…"; }
function wrap(c, text, x, y, maxW, lh, maxLines) {
  const words = String(text || "").split(/\s+/); let line = "", n = 0;
  for (let i = 0; i < words.length; i++) {
    const t = line ? line + " " + words[i] : words[i];
    if (c.measureText(t).width > maxW && line) {
      if (++n === maxLines) { c.fillText(ellip(c, line + " " + words.slice(i).join(" "), maxW), x, y); return y + lh; }
      c.fillText(line, x, y); y += lh; line = words[i];
    } else line = t;
  }
  if (line) { c.fillText(line, x, y); y += lh; }
  return y;
}
function frame(c) {
  rrect(c, 4, 4, CW - 8, CH - 8, 28); c.fillStyle = COL.bg; c.fill();
  c.lineWidth = 3; c.strokeStyle = COL.line; c.stroke();
}
function label(c, s, x, y, color = COL.muted, size = 20) { font(c, 600, size, FONT.d); c.fillStyle = color; c.fillText(s.toUpperCase().split("").join(String.fromCharCode(8202)), x, y); }

const TABS = [["week", "This week"], ["month", "30 days"], ["kev", "Exploited"]];
const left = new Panel((c, p) => {
  frame(c);
  c.textBaseline = "alphabetic";
  label(c, "Highest threats", 36, 58, COL.text, 24);
  font(c, 500, 19, FONT.m); c.fillStyle = live ? "#3EE08F" : "#F2CC4A"; c.textAlign = "right";
  c.fillText(live ? "● LIVE NVD" : dataSource.startsWith("Bundled") ? "● SNAPSHOT" : "● CACHED / PARTIAL", CW - 36, 58); c.textAlign = "left";
  // Tabs
  const tw = (CW - 72 - 20) / 3;
  TABS.forEach(([k, name], i) => {
    const x = 36 + i * (tw + 10), y = 84, on = tab === k;
    const hov = p.add("tab-" + k, x, y, tw, 66, { type: "tab", tab: k });
    rrect(c, x, y, tw, 66, 12); c.fillStyle = on ? COL.accent : hov ? "#1B2C40" : "#142030"; c.fill();
    font(c, 700, 22, FONT.d); c.fillStyle = on ? "#06121C" : COL.text; c.textAlign = "center";
    const count = EVENTS.filter(e => k === "week" ? inWindow(e, 7) : k === "month" ? inWindow(e, 30) : e.exploited).length;
    c.fillText(`${name.toUpperCase()}  ${count}`, x + tw / 2, y + 42); c.textAlign = "left";
  });
  const rows = filtered().slice(0, 7);
  let y = 172;
  if (!rows.length) { font(c, 400, 24, FONT.b); c.fillStyle = COL.muted; c.fillText("No events in this window.", 36, y + 40); }
  for (const e of rows) {
    const h = 106, on = selected === e;
    const hov = p.add("row-" + e.id, 24, y, CW - 48, h, { type: "select", ev: e });
    rrect(c, 24, y, CW - 48, h, 14); c.fillStyle = on ? "#16304A" : hov ? "#172636" : "#0F1A26"; c.fill();
    if (on) { c.lineWidth = 3; c.strokeStyle = COL.accent; c.stroke(); }
    c.fillStyle = SEVC[e.sev]; rrect(c, 24, y, 8, h, 4); c.fill();
    c.drawImage(iconFor(e.cat, e.sev), 44, y + 19, 68, 68);
    font(c, 600, 25, FONT.m); c.fillStyle = COL.text; c.fillText(e.id, 128, y + 36);
    font(c, 500, 23, FONT.b); c.fillText(ellip(c, `${e.vendor} ${e.product || ""}`, CW - 128 - 150), 128, y + 66);
    font(c, 400, 20, FONT.m); c.fillStyle = e.exploited ? COL.crit : COL.muted;
    c.fillText(ellip(c, (e.exploited ? "● EXPLOITED · " : "") + e.title, CW - 128 - 60), 128, y + 93);
    const sc = e.cvss == null ? "—" : e.cvss.toFixed(1);
    rrect(c, CW - 130, y + 14, 88, 48, 10); c.fillStyle = SEVC[e.sev] + "33"; c.fill();
    font(c, 600, 28, FONT.m); c.fillStyle = SEVC[e.sev]; c.textAlign = "center"; c.fillText(sc, CW - 86, y + 48); c.textAlign = "left";
    y += h + 10;
  }
  font(c, 400, 19, FONT.m); c.fillStyle = COL.faint;
  c.fillText(`${filtered().length} events · ${EVENTS.filter(e => e.loc).length}/${EVENTS.length} on map · pinch or poke a row`, 36, CH - 34);
});

const STATUS_TXT = { listening: "LISTENING — release or tap to send", transcribing: "TRANSCRIBING…", thinking: "THINKING…", speaking: "SPEAKING — tap Ask to interrupt", error: "", idle: "" };
const right = new Panel((c, p) => {
  frame(c);
  c.textBaseline = "alphabetic";
  let y;
  if (selected) {
    const e = selected;
    c.drawImage(iconFor(e.cat, e.sev), 36, 36, 104, 104);
    font(c, 600, 30, FONT.m); c.fillStyle = COL.text; c.fillText(e.id, 160, 74);
    font(c, 700, 30, FONT.d); y = wrap(c, e.title, 160, 112, CW - 196, 34, 2);
    y = Math.max(y, 160);
    if (e.exploited) {
      rrect(c, 36, y, CW - 72, 54, 10); c.fillStyle = "rgba(255,77,94,0.14)"; c.fill(); c.strokeStyle = "rgba(255,77,94,0.5)"; c.lineWidth = 2; c.stroke();
      font(c, 600, 21, FONT.b); c.fillStyle = "#FFC5CB";
      c.fillText(e.kev ? `● Exploited in the wild — CISA KEV ${fmtDate(e.kev)}` : "● Exploited in the wild (vendor-confirmed)", 54, y + 35);
      y += 72;
    }
    font(c, 600, 22, FONT.m); c.fillStyle = SEVC[e.sev]; c.fillText(e.sev === "NONE" ? "UNSCORED" : e.sev, 36, y + 24);
    c.fillStyle = COL.text; c.textAlign = "right"; c.fillText(`CVSS ${e.cvss == null ? "—" : e.cvss.toFixed(1)}`, CW - 36, y + 24); c.textAlign = "left";
    rrect(c, 36, y + 38, CW - 72, 12, 6); c.fillStyle = "#1F2C3B"; c.fill();
    if (e.cvss) { rrect(c, 36, y + 38, (CW - 72) * e.cvss / 10, 12, 6); c.fillStyle = SEVC[e.sev]; c.fill(); }
    y += 86;
    const kv = [["Vendor", e.vendor], ["Product", e.product || "—"], ["Type", CATS[e.cat].label + (e.cwe ? " · " + e.cwe : "")], ["Date", fmtDate(e.date)], ["Plotted", e.loc ? e.loc.label + " (HQ)" : "Not on map"]];
    for (const [k, v] of kv) {
      label(c, k, 36, y, COL.muted, 18);
      font(c, 400, 22, FONT.m); c.fillStyle = COL.text; c.fillText(ellip(c, v, CW - 200 - 36), 200, y);
      y += 36;
    }
    y += 8; font(c, 400, 22, FONT.b); c.fillStyle = "#C3D0DC";
    y = wrap(c, e.desc, 36, y, CW - 72, 30, assistant.a ? 4 : 8);
  } else {
    label(c, "How to use", 36, 64, COL.text, 24);
    const tips = [["Pinch", "a marker or a row to inspect it"], ["Pinch + drag", "the globe to spin it"], ["Two hands", "pinch the globe to scale"], ["Poke", "panels with your fingertip"], ["Ask", "hold to talk, or tap once to start and again to send"], ["Try", "“What should I patch first this week?”"]];
    y = 120;
    for (const [k, v] of tips) {
      font(c, 700, 24, FONT.d); c.fillStyle = COL.accent; c.fillText(k.toUpperCase(), 36, y);
      font(c, 400, 23, FONT.b); c.fillStyle = COL.text; y = wrap(c, v, 230, y, CW - 266, 30, 2) + 18;
    }
    y += 10;
    label(c, "Event types", 36, y, COL.muted, 18); y += 20;
    Object.entries(CATS).forEach(([k, v], i) => {
      const x = 36 + (i % 3) * 236, yy = y + Math.floor(i / 3) * 58;
      c.drawImage(iconFor(k, "CRITICAL"), x, yy, 44, 44);
      font(c, 500, 20, FONT.d); c.fillStyle = COL.text; c.fillText(ellip(c, v.label, 180), x + 52, yy + 30);
    });
  }
  // Assistant box
  const by = 740;
  rrect(c, 24, by, CW - 48, 160, 14); c.fillStyle = "#0C1520"; c.fill(); c.strokeStyle = COL.line; c.lineWidth = 2; c.stroke();
  const st = assistant.status || "";
  label(c, st && STATUS_TXT[st] ? STATUS_TXT[st] : "Voice assistant", 44, by + 34, st === "listening" ? COL.crit : COL.muted, 18);
  let ty = by + 66;
  if (assistant.q) { font(c, 500, 20, FONT.m); c.fillStyle = COL.accent; ty = wrap(c, "You: " + assistant.q, 44, ty, CW - 88, 26, 1); }
  font(c, 400, 21, FONT.b); c.fillStyle = COL.text;
  wrap(c, assistant.a || assistant.msg || (voice.enabled ? "Ask about this week's threats, a vendor, or the selected CVE." : "Voice assistant is not configured for this site."), 44, ty, CW - 88, 28, assistant.q ? 3 : 4);
  // Buttons
  const bw = (CW - 48 - 20) / 3, byy = 916;
  const listening = voice.state === "listening";
  [["ask", listening ? "SEND" : "ASK", listening], ["move", inXR ? "MOVE" : "RE-CENTER", false], ["reset", "RESET", false]].forEach(([id, txt, hot], i) => {
    const x = 24 + i * (bw + 10);
    const hov = p.add("btn-" + id, x, byy, bw, 76, { type: id });
    rrect(c, x, byy, bw, 76, 14);
    c.fillStyle = hot ? COL.crit : id === "ask" ? (hov ? "#A8DEFF" : COL.accent) : hov ? "#1B2C40" : "#142030"; c.fill();
    font(c, 700, 26, FONT.d); c.fillStyle = hot ? "#fff" : id === "ask" ? "#06121C" : COL.text; c.textAlign = "center";
    c.fillText(txt, x + bw / 2, byy + 48); c.textAlign = "left";
  });
});
// Phone-portrait preview shows one panel at a time: the list, or the detail/assistant panel when something is selected or being asked.
function syncTall() {
  if (!tallLayout || inXR) { left.mesh.visible = right.mesh.visible = true; return; }
  const showRight = !!selected || !!assistant.a || (!!assistant.status && assistant.status !== "idle");
  right.mesh.visible = showRight; left.mesh.visible = !showRight;
}
const drawLeft = () => { left.draw(); syncTall(); }, drawRight = () => { right.draw(); syncTall(); };
pivot.add(left.mesh, right.mesh);

function layoutPanels(tall) {
  if (tall) {
    left.mesh.position.set(0, -0.4, 0.02); left.mesh.rotation.set(0, 0, 0);
    right.mesh.position.set(0, -0.4, 0.02); right.mesh.rotation.set(0, 0, 0);
  } else {
    left.mesh.position.set(-0.335, -0.03, 0.03); left.mesh.rotation.set(0, 0.38, 0);
    right.mesh.position.set(0.335, -0.03, 0.03); right.mesh.rotation.set(0, -0.38, 0);
  }
}

/* =========================== Globe motion =========================== */
let yaw = 0.6, tiltA = 0.25, yawVel = 0, focus = null, scaleVal = 1;
function shortest(from, to) { let d = (to - from) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return from + d; }
function select(e) {
  selected = e; assistant.a = ""; assistant.q = ""; assistant.msg = "";
  if (e.loc) {
    const n = ll2v(e.loc.lat, e.loc.lon, 1);
    focus = { yaw: shortest(yaw, -Math.atan2(n.x, n.z)), tilt: THREE.MathUtils.clamp(e.loc.lat * Math.PI / 180 * 0.9, -1.1, 1.1) };
  }
  refreshMarkers(); drawLeft(); drawRight();
  try { navigator.vibrate?.(12); } catch {}
}
function reset() {
  selected = null; focus = { yaw: 0.6, tilt: 0.25 }; scaleVal = 1; assistant = { q: "", a: "", status: "" };
  refreshMarkers(); drawLeft(); drawRight();
}

/* =========================== Voice =========================== */
const voice = new Voice((state, detail) => {
  assistant.status = state;
  if (state === "thinking") assistant.q = detail;
  if (state === "error" || (state === "idle" && detail)) { assistant.msg = detail; toast(detail); }
  if (state === "listening") { assistant.q = ""; assistant.a = ""; assistant.msg = ""; }
  const mb = $("#micBtn"), xm = $("#xrMic");
  mb.classList.toggle("rec", state === "listening"); xm.classList.toggle("rec", state === "listening");
  mb.textContent = state === "listening" ? "Send" : ["transcribing", "thinking"].includes(state) ? "Thinking…" : "Ask";
  xm.textContent = state === "listening" ? "Send" : "Hold to ask";
  drawRight();
});
voice.onAutoStop = () => finishVoice();
let micHeld = null;
function micPress() {
  voice.unlockAudio();
  if (voice.state === "listening") { finishVoice(); return; }
  if (voice.state === "transcribing" || voice.state === "thinking") return;
  if (voice.state === "speaking") { voice.stopSpeaking(); voice.set("idle"); }
  if (voice.needsPass && !voice.passcode) { askPass(); return; }
  micHeld = performance.now();
  voice.start();
}
function micRelease() {
  if (micHeld && performance.now() - micHeld > 650 && voice.state === "listening") finishVoice();
  micHeld = null;                    // short tap = toggle mode: keep listening until the next press
}
async function finishVoice() {
  micHeld = null;
  if (voice.state !== "listening") return;
  const res = await voice.finish(() => ({
    asOf: asOf.toISOString(), dataSource,
    selected: selected ? summary(selected) : null,
    events: [...EVENTS].sort((a, b) => risk(b) - risk(a)).slice(0, 80).map(summary)
  }));
  if (!res) return;
  assistant.q = res.question; assistant.a = res.answer;
  const f = res.focus && EVENTS.find(e => e.id === res.focus);
  if (f) { if (!filtered().includes(f)) tab = "month"; const a = res.answer, q = res.question; select(f); assistant.a = a; assistant.q = q; }
  drawRight();
  await voice.speak(res.answer);
}

/* =========================== Pointers (XR controllers/hands + mouse/touch) =========================== */
const raycaster = new THREE.Raycaster();
const tmpM = new THREE.Matrix4(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3();
const pointers = [];
let inXR = false, xrMode = null, placed = true, hitSrc = null, lastHitT = 0, xrStartT = 0;

const rayGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]);
for (let i = 0; i < 2; i++) {
  const ctrl = renderer.xr.getController(i);
  const line = new THREE.Line(rayGeo, new THREE.LineBasicMaterial({ color: 0x8fd3ff, transparent: true, opacity: 0.55 }));
  line.scale.z = 1.2; line.visible = false; ctrl.add(line);
  const p = { kind: "xr", obj: ctrl, line, hover: null, drag: null, source: null };
  ctrl.addEventListener("connected", e => { p.source = e.data; line.visible = e.data.targetRayMode !== "screen"; });
  ctrl.addEventListener("disconnected", () => { p.source = null; line.visible = false; p.drag = null; });
  ctrl.addEventListener("selectstart", () => onDown(p));
  ctrl.addEventListener("selectend", () => onUp(p));
  scene.add(ctrl);
  pointers.push(p);
}
const mouse = { kind: "mouse", ndc: new THREE.Vector2(9, 9), hover: null, drag: null, px: { x: 0, y: 0 } };
pointers.push(mouse);

// Hands: fingertip dots + poke detection
const hands = [0, 1].map(i => {
  const hand = renderer.xr.getHand(i); scene.add(hand);
  const dot = (c) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.0055, 12, 8), new THREE.MeshBasicMaterial({ color: c })); m.visible = false; scene.add(m); return m; };
  return { hand, tip: dot(0x8fd3ff), thumb: dot(0xffffff), poking: false, lastPoke: 0 };
});

function setRay(p) {
  if (p.kind === "xr") {
    // A phone-screen tap in AR exists only while the finger is down, and its pose arrives with the
    // select event, before the next render updates world matrices. Refresh it so the tap lands.
    p.obj.updateMatrixWorld(true);
    tmpM.identity().extractRotation(p.obj.matrixWorld);
    raycaster.ray.origin.setFromMatrixPosition(p.obj.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tmpM);
  } else raycaster.setFromCamera(p.ndc, camera);
}
function pick(p) {
  setRay(p);
  raycaster.camera = camera;
  const hits = raycaster.intersectObjects([...[left.mesh, right.mesh].filter(m => m.visible), ...visibleHits(), earthMesh], false);
  if (!hits.length) return null;
  const h = hits[0];
  if (h.object.userData.panel) return { kind: "panel", panel: h.object.userData.panel, region: h.object.userData.panel.regionAtUV(h.uv), dist: h.distance };
  if (h.object.userData.ev) return { kind: "marker", ev: h.object.userData.ev, dist: h.distance };
  return { kind: "earth", dist: h.distance };
}
function handleRegion(r, phase) {
  if (!r) return;
  const a = r.action;
  if (a.type === "ask") { if (phase === "down") micPress(); else if (phase === "up") micRelease(); else if (phase === "tap") micPress(); return; }
  if (phase === "up") return;
  if (a.type === "tab") { tab = a.tab; refreshMarkers(); drawLeft(); }
  else if (a.type === "select") select(a.ev);
  else if (a.type === "move") { if (inXR && xrMode === "immersive-ar") { placed = false; reticle.visible = true; } else fitView(); }
  else if (a.type === "reset") reset();
}
function ptrPos(p, out) {
  if (p.kind === "xr") return out.setFromMatrixPosition(p.obj.matrixWorld);
  return out.set(p.px.x, p.px.y, 0);
}
function onDown(p) {
  if (inXR && !placed) { place(); return; }
  const h = pick(p);
  p.downHit = h;
  if (!h) return;
  if (h.kind === "panel") handleRegion(h.region, "down");
  else if (h.kind === "marker") select(h.ev);
  else if (h.kind === "earth") {
    p.drag = { start: ptrPos(p, new THREE.Vector3()), yaw0: yaw, tilt0: tiltA, last: ptrPos(p, new THREE.Vector3()), t: performance.now() };
    focus = null; yawVel = 0;
    const other = pointers.find(q => q !== p && q.kind === "xr" && q.drag);
    if (other) twoHand = { d0: v1.setFromMatrixPosition(p.obj.matrixWorld).distanceTo(v2.setFromMatrixPosition(other.obj.matrixWorld)), s0: scaleVal };
  }
}
function onUp(p) {
  if (p.downHit?.kind === "panel" && p.downHit.region?.action.type === "ask") handleRegion(p.downHit.region, "up");
  p.downHit = null;
  if (p.drag) { p.drag = null; twoHand = null; }
}
let twoHand = null;
function updateDrag(dt) {
  const ds = pointers.filter(p => p.drag);
  if (twoHand && ds.length === 2) {
    const d = v1.setFromMatrixPosition(ds[0].obj.matrixWorld).distanceTo(v2.setFromMatrixPosition(ds[1].obj.matrixWorld));
    scaleVal = THREE.MathUtils.clamp(twoHand.s0 * d / Math.max(0.02, twoHand.d0), 0.5, 3);
    return;
  }
  for (const p of ds) {
    const cur = ptrPos(p, new THREE.Vector3());
    let dx, dy;
    if (p.kind === "xr") {
      const a = pivot.worldToLocal(p.drag.start.clone()), b = pivot.worldToLocal(cur.clone());
      dx = (b.x - a.x) * 9 / scaleVal; dy = (b.y - a.y) * 7 / scaleVal;
      const pl = pivot.worldToLocal(p.drag.last.clone()); yawVel = ((b.x - pl.x) * 9 / scaleVal) / Math.max(dt, 1e-3);
    } else {
      dx = (cur.x - p.drag.start.x) * 0.008; dy = -(cur.y - p.drag.start.y) * 0.006;
      yawVel = ((cur.x - p.drag.last.x) * 0.008) / Math.max(dt, 1e-3);
    }
    yaw = p.drag.yaw0 + dx;
    tiltA = THREE.MathUtils.clamp(p.drag.tilt0 - dy, -1.2, 1.2);
    p.drag.last.copy(cur);
  }
}
function updateHover() {
  for (const p of pointers) {
    if (p.kind === "xr" && !p.source) continue;
    if (p.kind === "mouse" && inXR) continue;
    const h = pick(p);
    if (p.line) p.line.scale.z = h ? h.dist : 1.2;
    p.hover = h;
  }
  for (const panel of [left, right]) {
    const hp = pointers.find(p => p.hover?.kind === "panel" && p.hover.panel === panel);
    const id = hp?.hover.region?.id || null;
    if (id !== panel.hover) { panel.hover = id; panel.draw(); }
  }
  const hov = new Set(pointers.filter(p => p.hover?.kind === "marker").map(p => p.hover.ev));
  for (const e of EVENTS) if (e._m && e !== selected) e._m.sprite.scale.setScalar(hov.has(e) ? SPR * 1.35 : SPR);
  canvas.style.cursor = mouse.hover && (mouse.hover.kind === "marker" || mouse.hover.region) ? "pointer" : mouse.hover?.kind === "earth" ? "grab" : "";
}
function updateHands() {
  const now = performance.now();
  for (const H of hands) {
    const j = H.hand.joints?.["index-finger-tip"], t = H.hand.joints?.["thumb-tip"];
    const ok = inXR && j && j.visible;
    H.tip.visible = !!ok; H.thumb.visible = !!(ok && t && t.visible);
    if (!ok) { H.poking = false; continue; }
    j.getWorldPosition(H.tip.position); if (t) t.getWorldPosition(H.thumb.position);
    const wp = H.tip.position;
    let touching = false;
    for (const panel of [left, right]) {
      const lp = panel.mesh.worldToLocal(wp.clone());
      if (Math.abs(lp.x) < PW / 2 && Math.abs(lp.y) < PH / 2 && lp.z < 0.012 && lp.z > -0.03) {
        touching = true;
        if (!H.poking && now - H.lastPoke > 450) { H.lastPoke = now; handleRegion(panel.regionAtLocal(lp), "tap"); }
      }
    }
    if (!touching && now - H.lastPoke > 600) {
      for (const hit of visibleHits()) {
        if (hit.getWorldPosition(v1).distanceTo(wp) < 0.014 * scaleVal) { touching = true; if (!H.poking) { H.lastPoke = now; select(hit.userData.ev); } break; }
      }
    }
    H.poking = touching;
  }
}

/* =========================== XR session =========================== */
const reticle = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.075, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x8fd3ff, transparent: true, opacity: 0.9 }));
reticle.matrixAutoUpdate = false; reticle.visible = false; scene.add(reticle);
const overlay = $("#xrOverlay");
// Only the overlay's own buttons swallow the tap; everywhere else it reaches the globe and panels.
overlay.addEventListener("beforexrselect", e => { if (e.target instanceof Element && e.target.closest("button")) e.preventDefault(); });

function place() {
  root.position.setFromMatrixPosition(reticle.matrix);
  placed = true; reticle.visible = false;
  const cam = renderer.xr.getCamera(); cam.getWorldPosition(v1);
  pivot.rotation.y = Math.atan2(v1.x - root.position.x, v1.z - root.position.z);
  toast("Placed. Pinch a marker, or pinch + drag the globe to spin.");
}
function fallbackReticle() {
  const cam = renderer.xr.getCamera(); cam.getWorldPosition(v1); cam.getWorldDirection(v2);
  v2.y = 0; if (v2.lengthSq() < 1e-4) v2.set(0, 0, -1); v2.normalize();
  const p = v1.clone().addScaledVector(v2, 0.75); p.y = v1.y - 0.55;
  reticle.matrix.makeTranslation(p.x, p.y, p.z);
}
async function enterXR(mode) {
  voice.unlockAudio();
  // Ask for microphone access only when the visitor presses Ask.
  const session = await navigator.xr.requestSession(mode, {
    optionalFeatures: ["local-floor", "hit-test", "hand-tracking", "dom-overlay", "anchors"],
    domOverlay: { root: overlay }
  });
  renderer.xr.setReferenceSpaceType("local-floor");
  try { await renderer.xr.setSession(session); }
  catch { renderer.xr.setReferenceSpaceType("local"); await renderer.xr.setSession(session); }
  inXR = true; xrMode = mode; xrStartT = performance.now();
  overlay.classList.add("on");
  $(".bar").hidden = true; $("#help").hidden = true;
  layoutPanels(false);
  stars.visible = mode === "immersive-vr";
  scene.background = mode === "immersive-vr" ? BG : null;
  pedestal.visible = true;
  if (mode === "immersive-ar") {
    placed = false; reticle.visible = true; hitSrc = null; lastHitT = 0;
    session.requestReferenceSpace("viewer").then(vs => session.requestHitTestSource?.({ space: vs })).then(s => { hitSrc = s || null; }).catch(() => {});
    toast("Look at a table or the floor, then pinch (or tap) to place the globe.");
  } else {
    placed = false; setTimeout(() => { fallbackReticle(); place(); }, 400);
  }
  session.addEventListener("end", () => {
    inXR = false; xrMode = null; hitSrc = null; placed = true; reticle.visible = false;
    overlay.classList.remove("on"); $(".bar").hidden = false; $("#help").hidden = false;
    scene.background = BG; stars.visible = true;
    for (const p of pointers) { p.drag = null; if (p.line) p.line.visible = false; }
    fitView(); drawRight();
  });
  drawRight();
}

/* =========================== Preview layout =========================== */
let tallLayout = false;
function fitView() {
  const w = innerWidth, h = innerHeight, aspect = w / h;
  camera.aspect = aspect; camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  if (inXR) return;
  tallLayout = aspect < 0.9;
  layoutPanels(tallLayout);
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  let dist, yOff;
  if (tallLayout) { dist = Math.max(0.17 / (t * aspect), 0.44 / t); yOff = -0.16; }
  else { dist = Math.max(0.6 / (t * aspect), 0.32 / t); yOff = 0.02; }
  camera.position.set(0, 0, 0); camera.rotation.set(0, 0, 0);
  root.position.set(0, -GLOBE_H - yOff, -dist);
  pivot.rotation.y = 0; pedestal.visible = false;
  syncTall();
}
addEventListener("resize", fitView);

// Mouse / touch in preview
function setNDC(e) {
  const r = canvas.getBoundingClientRect();
  mouse.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  mouse.px.x = e.clientX; mouse.px.y = e.clientY;
}
canvas.addEventListener("pointerdown", e => { if (inXR) return; setNDC(e); canvas.setPointerCapture(e.pointerId); onDown(mouse); });
canvas.addEventListener("pointermove", e => { if (!inXR) setNDC(e); });
canvas.addEventListener("pointerup", e => { if (!inXR) { setNDC(e); onUp(mouse); } });
canvas.addEventListener("pointercancel", () => onUp(mouse));
canvas.addEventListener("pointerleave", () => { if (!mouse.drag) mouse.ndc.set(9, 9); });
canvas.addEventListener("wheel", e => { e.preventDefault(); scaleVal = THREE.MathUtils.clamp(scaleVal * (e.deltaY > 0 ? 0.92 : 1.08), 0.6, 2); }, { passive: false });

/* =========================== Frame loop =========================== */
let lastT = performance.now();
renderer.setAnimationLoop((time, xrFrame) => {
  const now = performance.now(), dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;

  if (inXR && xrMode === "immersive-ar" && !placed) {
    let got = false;
    if (xrFrame && hitSrc) {
      const res = xrFrame.getHitTestResults(hitSrc);
      if (res.length) {
        const pose = res[0].getPose(renderer.xr.getReferenceSpace());
        if (pose) { reticle.matrix.fromArray(pose.transform.matrix); got = true; lastHitT = now; }
      }
    }
    if (!got && now - Math.max(lastHitT, xrStartT) > 2500) fallbackReticle();
    reticle.visible = true;
  }

  updateDrag(dt);
  const dragging = pointers.some(p => p.drag);
  if (focus && !dragging) {
    const k = Math.min(1, dt * 3.2);
    yaw += (focus.yaw - yaw) * k; tiltA += (focus.tilt - tiltA) * k;
    if (Math.abs(focus.yaw - yaw) < 0.002 && Math.abs(focus.tilt - tiltA) < 0.002) focus = null;
  } else if (!dragging) {
    yaw += yawVel * dt; yawVel *= Math.pow(0.04, dt);
    if (!selected && Math.abs(yawVel) < 0.05) yaw += 0.07 * dt;          // idle spin
  }
  earth.rotation.y = yaw; tilt.rotation.x = tiltA;
  tilt.scale.setScalar(THREE.MathUtils.lerp(tilt.scale.x, scaleVal, Math.min(1, dt * 10)));

  // Keep the globe + panels turned toward the viewer in XR
  if (inXR && placed && !dragging) {
    renderer.xr.getCamera().getWorldPosition(v1);
    const target = Math.atan2(v1.x - root.position.x, v1.z - root.position.z);
    pivot.rotation.y += (shortest(pivot.rotation.y, target) - pivot.rotation.y) * Math.min(1, dt * 1.5);
  }

  // Pulse exploited rings
  const s = now / 1000;
  for (const e of EVENTS) {
    const r = e._m?.ring; if (!r || !r.visible) continue;
    const ph = ((s + r.userData.phase) % 1.8) / 1.8;
    r.scale.setScalar(SPR * (1 + ph * 1.4)); r.material.opacity = 1 - ph;
  }

  updateHover();
  updateHands();
  renderer.render(scene, camera);
});

/* =========================== UI wiring =========================== */
let toastT;
function toast(msg) { if (!msg) return; const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 4200); }
function askPass() { $("#passIn").value = voice.passcode; $("#passDlg").showModal(); }
$("#passDlg").addEventListener("close", () => { voice.passcode = $("#passIn").value.trim(); if (voice.passcode) toast("Passcode saved for this tab."); });
$("#passBtn").addEventListener("click", askPass);
for (const id of ["#micBtn", "#xrMic"]) {
  const b = $(id);
  b.addEventListener("pointerdown", e => { e.preventDefault(); micPress(); });
  b.addEventListener("pointerup", micRelease);
  b.addEventListener("pointerleave", micRelease);
  b.addEventListener("pointercancel", micRelease);
  b.addEventListener("click", e => { if (e.detail === 0) micPress(); });
}
$("#xrExit").addEventListener("click", () => renderer.xr.getSession()?.end());

async function setupXRButton() {
  const b = $("#xrBtn");
  if (!window.isSecureContext) { b.textContent = "HTTPS needed for AR"; return; }
  if (!navigator.xr) { b.textContent = "AR not supported here"; b.title = "Open on Meta Quest Browser or Chrome on an ARCore Android phone"; return; }
  let mode = null;
  try { if (await navigator.xr.isSessionSupported("immersive-ar")) mode = "immersive-ar"; } catch {}
  if (!mode) try { if (await navigator.xr.isSessionSupported("immersive-vr")) mode = "immersive-vr"; } catch {}
  if (!mode) { b.textContent = "AR not supported here"; return; }
  b.disabled = false; b.textContent = mode === "immersive-ar" ? "Enter AR" : "Enter VR";
  b.addEventListener("click", () => enterXR(mode).catch(err => toast("Couldn't start XR: " + err.message)));
}

/* =========================== Boot =========================== */
fitView(); layoutPanels(tallLayout);
drawLeft(); drawRight();
setupXRButton();
voice.init().then(ok => { $("#micBtn").disabled = !ok; $("#xrMic").disabled = !ok; $("#passBtn").hidden = !voice.needsPass; if (!ok) $("#micBtn").title = "Voice assistant is not configured for this site"; drawRight(); });
loadData();
if (document.fonts) document.fonts.ready.then(() => { drawLeft(); drawRight(); });

// Return to the campus menu without leaving the microphone running.
$("#campusHome").addEventListener("click", async event => {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const session = renderer.xr.getSession(); voice.dispose();
  if (session) { event.preventDefault(); try { await session.end(); } catch {} location.assign($("#campusHome").href); }
});
addEventListener("pagehide", () => voice.dispose());
