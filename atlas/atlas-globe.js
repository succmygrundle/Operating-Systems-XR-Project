// Threat Atlas 3D globe for CyberOS: the in-page fallback when CesiumJS cannot load, and the
// hands-first VR / phone AR view. Seated: the globe floats ~55 cm ahead, just below eye level.
//
// Headset, hands: point at a marker and pinch to inspect it; pinch the globe and move your hand to spin it;
//   pinch the globe with both hands and pull apart or together to resize it; pinch the panel buttons.
// Headset, controllers: the same with the trigger, plus the thumbstick spins and tilts the globe and the grip
//   button brings the globe back in front of you.
// Phone AR: tap a marker, or drag on the globe to spin it.
// In the page (only when CesiumJS is unavailable): drag to spin, scroll or pinch to zoom, keyboard via nudge()/zoom().
import * as THREE from '../vendor/three.module.js';

const R = 0.2;                       // globe radius in metres (fits a seated 2 ft reach)
const PANEL_W = 0.34, PANEL_H = 0.255, CW = 1024, CH = 768;
const BUTTONS = [                    // panel buttons, canvas pixels
  { id: 'filter', label: 'Filter', x: 28, y: 652, w: 230, h: 84 },
  { id: 'next', label: 'Next event', x: 274, y: 652, w: 230, h: 84 },
  { id: 'recenter', label: 'Recenter', x: 520, y: 652, w: 230, h: 84 },
  { id: 'exit', label: 'Exit', x: 766, y: 652, w: 230, h: 84 },
];
const TILT = 1.2;                    // how far the globe may tilt toward or away from you (radians)
const DEAD = 0.18;                   // thumbstick dead zone

const toVec = (lat, lon, r) => {
  const phi = THREE.MathUtils.degToRad(90 - lat), theta = THREE.MathUtils.degToRad(lon + 180);
  return new THREE.Vector3(-r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta));
};

export function createAtlasGlobe({ host, colors, onSelect, onFilter, onNext, onSession }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.xr.enabled = true;
  const el = renderer.domElement;
  el.className = 'atlas-three';
  // three.js gives its canvas an inline display:block, which beats the stylesheet. Hide it explicitly: otherwise
  // this transparent canvas sits on top of the CesiumJS globe and swallows every click, drag, scroll and touch.
  el.style.display = 'none';
  el.tabIndex = 0;
  el.setAttribute('aria-label', 'Threat Atlas globe. Drag to spin, scroll or pinch to zoom, arrow keys to turn.');
  host.appendChild(el);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 50);
  camera.position.set(0, 0, 0.75);
  scene.add(new THREE.HemisphereLight(0xdfefff, 0x0b1626, 1.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(1, 0.6, 1); scene.add(sun);

  const rig = new THREE.Group(); scene.add(rig);            // globe + panel, placed in front of the user
  const globe = new THREE.Group(); rig.add(globe);
  const earth = new THREE.Mesh(new THREE.SphereGeometry(R, 64, 48), new THREE.MeshStandardMaterial({ color: 0x2a5d8f, roughness: 0.9 }));
  earth.name = 'earth'; globe.add(earth);
  new THREE.TextureLoader().load(new URL('../assets/earth.jpg', import.meta.url).href, tex => {
    tex.colorSpace = THREE.SRGBColorSpace; earth.material.map = tex; earth.material.color.set(0xffffff); earth.material.needsUpdate = true;
  });
  const halo = new THREE.Mesh(new THREE.SphereGeometry(R * 1.04, 48, 32), new THREE.MeshBasicMaterial({ color: 0x3dd6c5, transparent: true, opacity: 0.08, side: THREE.BackSide }));
  globe.add(halo);
  const markers = new THREE.Group(); globe.add(markers);

  // Info panel with pinchable buttons.
  const canvas = Object.assign(document.createElement('canvas'), { width: CW, height: CH });
  const panelTex = new THREE.CanvasTexture(canvas); panelTex.colorSpace = THREE.SRGBColorSpace;
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(PANEL_W, PANEL_H), new THREE.MeshBasicMaterial({ map: panelTex, transparent: true }));
  panel.name = 'panel'; panel.visible = false; rig.add(panel);

  const raycaster = new THREE.Raycaster();
  let events = [], visible = () => true, selected = null, filterLabel = 'All', hoverPanel = null;
  const meshes = [];

  const spin = (dy, dx) => {
    globe.rotation.y += dy;
    globe.rotation.x = THREE.MathUtils.clamp(globe.rotation.x + dx, -TILT, TILT);
  };

  function setEvents(list, isVisible) {
    events = list; visible = isVisible || visible;
    for (const m of meshes) { markers.remove(m); m.geometry.dispose(); m.material.dispose(); }
    meshes.length = 0;
    for (const e of events) {
      const crit = e.sev === 'CRITICAL';
      const m = new THREE.Mesh(new THREE.SphereGeometry(crit ? 0.0105 : 0.008, 16, 12), new THREE.MeshBasicMaterial({ color: colors[e.sev] || colors.LOW }));
      m.position.copy(toVec(e.lat, e.lon, R * 1.012)); m.userData.event = e; m.name = 'marker';
      markers.add(m); meshes.push(m);
    }
    refresh();
  }
  function refresh(label) {
    if (label) filterLabel = label;
    for (const m of meshes) m.visible = visible(m.userData.event);
    drawPanel();
  }
  function select(e, { spin: turn = false } = {}) {
    selected = e || null;
    for (const m of meshes) m.scale.setScalar(m.userData.event === selected ? 1.9 : 1);
    if ((turn || renderer.xr.isPresenting) && selected) faceEvent(selected);
    drawPanel();
  }
  // Turns the globe so an event faces the user.
  function faceEvent(e) {
    globe.rotation.set(0, 0, 0);
    globe.rotation.y = -THREE.MathUtils.degToRad(e.lon + 90);
    globe.rotation.x = THREE.MathUtils.degToRad(e.lat) * 0.8;
  }

  function wrap(c, text, x, y, max, lh, lines = 3) {
    const words = String(text || '').split(/\s+/); let line = '', n = 0;
    for (const w of words) {
      const t = line ? line + ' ' + w : w;
      if (c.measureText(t).width > max && line) { c.fillText(line, x, y + n * lh); line = w; if (++n >= lines) return; } else line = t;
    }
    if (line) c.fillText(line, x, y + n * lh);
  }
  function drawPanel() {
    const c = canvas.getContext('2d');
    c.clearRect(0, 0, CW, CH);
    c.fillStyle = 'rgba(15,27,45,0.94)'; c.strokeStyle = '#2A4068'; c.lineWidth = 6;
    c.beginPath(); c.roundRect(3, 3, CW - 6, CH - 6, 36); c.fill(); c.stroke();
    c.fillStyle = '#3DD6C5'; c.font = '700 44px system-ui, sans-serif'; c.fillText('THREAT ATLAS', 40, 70);
    const shown = events.filter(visible);
    c.fillStyle = '#B9C6D6'; c.font = '30px system-ui, sans-serif';
    c.fillText(`${shown.length} of ${events.length} events · filter: ${filterLabel}`, 40, 116);
    if (selected) {
      c.fillStyle = colors[selected.sev] || '#fff'; c.beginPath(); c.arc(56, 176, 16, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#F4F2EC'; c.font = '700 42px system-ui, sans-serif'; c.fillText(`${selected.id} · ${selected.sev} ${selected.score}/100`, 86, 190);
      c.font = '32px system-ui, sans-serif'; c.fillStyle = '#F4F2EC';
      c.fillText(`${selected.type}${selected.flagged ? ' · flagged' : ''}`, 40, 250);
      c.fillStyle = '#B9C6D6';
      c.fillText(`${selected.ip} → ${selected.dst}`, 40, 296);
      c.fillText(`${String(selected.ts).replace('T', ' ').replace('Z', ' UTC')}`, 40, 342);
      c.fillStyle = '#F4F2EC'; wrap(c, selected.analysis, 40, 404, CW - 80, 42, 2);
      c.fillStyle = '#B9C6D6'; wrap(c, selected.description, 40, 500, CW - 80, 40, 3);
    } else {
      c.fillStyle = '#F4F2EC'; c.font = '34px system-ui, sans-serif';
      wrap(c, 'Point at a coloured marker and pinch to inspect it. Pinch the globe and move your hand to spin it; pinch with both hands to resize. Controllers: thumbstick spins, grip recenters.', 40, 186, CW - 80, 46, 5);
      let y = 452;
      for (const s of ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']) {
        c.fillStyle = colors[s]; c.beginPath(); c.arc(56, y - 12, 14, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#F4F2EC'; c.font = '32px system-ui, sans-serif';
        c.fillText(`${s}  ${shown.filter(e => e.sev === s).length} / ${events.filter(e => e.sev === s).length}`, 86, y);
        y += 46;
      }
    }
    for (const b of BUTTONS) {
      c.fillStyle = hoverPanel === b.id ? '#3DD6C5' : '#16294A'; c.strokeStyle = '#3DD6C5'; c.lineWidth = 4;
      c.beginPath(); c.roundRect(b.x, b.y, b.w, b.h, 22); c.fill(); c.stroke();
      c.fillStyle = hoverPanel === b.id ? '#0F1B2D' : '#F4F2EC'; c.font = '700 32px system-ui, sans-serif'; c.textAlign = 'center';
      c.fillText(b.label, b.x + b.w / 2, b.y + 54);
      c.textAlign = 'left';
    }
    panelTex.needsUpdate = true;
  }
  const buttonAt = uv => { if (!uv) return null; const x = uv.x * CW, y = (1 - uv.y) * CH; return BUTTONS.find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)?.id ?? null; };
  function press(id) {
    if (id === 'filter') onFilter?.();
    else if (id === 'next') onNext?.();
    else if (id === 'recenter') placePending = true;
    else if (id === 'exit') renderer.xr.getSession()?.end();
  }

  // ---------- Pointing: hands, controllers, phone taps ----------
  function hit() {
    const targets = [...meshes.filter(m => m.visible), earth];
    if (panel.visible) targets.push(panel);
    return raycaster.intersectObjects(targets, false)[0] || null;
  }
  const pointers = [];
  let twoHand = null;                // { d0, s0 } while both hands pinch the globe
  const handDistance = () => pointers[0].ctrl.getWorldPosition(new THREE.Vector3()).distanceTo(pointers[1].ctrl.getWorldPosition(new THREE.Vector3()));
  for (let i = 0; i < 2; i++) {
    const ctrl = renderer.xr.getController(i);
    const ray = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: 0x3dd6c5, transparent: true, opacity: 0.8 }));
    ray.visible = false; ctrl.add(ray);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.004, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    dot.visible = false; scene.add(dot);
    const p = { ctrl, ray, dot, mode: null, source: null, drag: null };
    ctrl.addEventListener('connected', ev => { p.mode = ev.data?.targetRayMode; p.source = ev.data || null; ray.visible = p.mode !== 'screen'; });
    ctrl.addEventListener('disconnected', () => { p.mode = null; p.source = null; ray.visible = false; dot.visible = false; p.drag = null; twoHand = null; });
    ctrl.addEventListener('selectstart', () => {
      ctrl.updateMatrixWorld(true); raycaster.setFromXRController(ctrl);
      const h = hit();
      if (!h) return;
      if (h.object.name === 'marker') { onSelect?.(h.object.userData.event); return; }
      if (h.object.name === 'panel') { press(buttonAt(h.uv)); return; }
      // Pinch on the globe: remember the hand's pointing direction to spin from.
      const dir = raycaster.ray.direction.clone();
      p.drag = { yaw: Math.atan2(dir.x, -dir.z), pitch: Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1)), ry: globe.rotation.y, rx: globe.rotation.x };
      if (pointers.every(q => q.drag)) twoHand = { d0: Math.max(0.02, handDistance()), s0: globe.scale.x };
    });
    ctrl.addEventListener('selectend', () => {
      p.drag = null;
      if (twoHand) {
        twoHand = null;
        // The other hand keeps spinning from where it is now, not from where it started.
        for (const q of pointers) if (q.drag) {
          q.ctrl.updateMatrixWorld(true); raycaster.setFromXRController(q.ctrl);
          const d = raycaster.ray.direction;
          Object.assign(q.drag, { yaw: Math.atan2(d.x, -d.z), pitch: Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)), ry: globe.rotation.y, rx: globe.rotation.x });
        }
      }
    });
    ctrl.addEventListener('squeezestart', () => { placePending = true; });   // controller grip: globe back in front
    scene.add(ctrl); pointers.push(p);
  }

  let last = performance.now();
  function frame(time) {
    const now = time || performance.now();
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (renderer.xr.isPresenting) {
      let hover = null;
      if (twoHand) {
        globe.scale.setScalar(THREE.MathUtils.clamp(twoHand.s0 * handDistance() / twoHand.d0, 0.5, 2.5));
      }
      for (const p of pointers) {
        if (!p.mode) continue;
        p.ctrl.updateMatrixWorld(true); raycaster.setFromXRController(p.ctrl);
        if (p.drag && !twoHand) {
          const d = raycaster.ray.direction;
          const yaw = Math.atan2(d.x, -d.z), pitch = Math.asin(THREE.MathUtils.clamp(d.y, -1, 1));
          globe.rotation.y = p.drag.ry + (yaw - p.drag.yaw) * 4;
          globe.rotation.x = THREE.MathUtils.clamp(p.drag.rx - (pitch - p.drag.pitch) * 4, -TILT, TILT);
        }
        // Controller thumbstick (xr-standard: axes 2 and 3) spins and tilts the globe.
        const axes = p.source?.gamepad?.axes;
        if (axes && axes.length >= 4 && !p.drag) {
          const x = Math.abs(axes[2]) > DEAD ? axes[2] : 0, y = Math.abs(axes[3]) > DEAD ? axes[3] : 0;
          if (x || y) spin(x * 1.8 * dt, y * 1.2 * dt);
        }
        if (p.mode === 'screen') { p.dot.visible = false; continue; }
        const h = hit();
        p.ray.scale.z = h ? h.distance : 0.6;
        p.dot.visible = !!h; if (h) p.dot.position.copy(h.point);
        if (h?.object.name === 'panel') hover = buttonAt(h.uv);
        for (const m of meshes) if (m.userData.event !== selected) m.scale.setScalar(h?.object === m ? 1.5 : 1);
      }
      if (hover !== hoverPanel) { hoverPanel = hover; drawPanel(); }
      if (placePending) place();
    } else if (!drag && !selected && pinch.size < 2) {
      globe.rotation.y += 0.07 * dt;
    }
    renderer.render(scene, camera);
  }

  // ---------- Placement ----------
  let placePending = false;
  function place() {
    const xrCam = renderer.xr.getCamera();
    const head = new THREE.Vector3().setFromMatrixPosition(xrCam.matrixWorld);
    if (!head.lengthSq()) return;                         // pose not ready yet
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(xrCam.quaternion); fwd.y = 0;
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
    fwd.normalize();
    // ~55 cm ahead and a little below the eyes; further away when the globe has been made bigger.
    rig.position.copy(head).addScaledVector(fwd, Math.max(0.55, R * globe.scale.x + 0.3)); rig.position.y -= 0.18;
    rig.lookAt(head.x, rig.position.y, head.z);
    placePending = false;
  }

  // ---------- In-page view (only when CesiumJS is unavailable): mouse, touch, pen, keyboard ----------
  let drag = null, pageActive = false;
  const pinch = new Map();           // pointerId -> {x, y} for two-finger zoom
  let pinchStart = null;
  const setZoom = z => { camera.position.z = THREE.MathUtils.clamp(z, 0.32, 1.6); };
  const spread = () => { const [a, b] = [...pinch.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  el.addEventListener('pointerdown', e => {
    if (!pageActive) return;
    el.focus({ preventScroll: true });
    pinch.set(e.pointerId, { x: e.clientX, y: e.clientY });
    el.setPointerCapture(e.pointerId);
    if (pinch.size === 2) { drag = null; pinchStart = { d: Math.max(1, spread()), z: camera.position.z }; return; }
    drag = { x: e.clientX, y: e.clientY, ry: globe.rotation.y, rx: globe.rotation.x, moved: false };
  });
  el.addEventListener('pointermove', e => {
    if (pinch.has(e.pointerId)) pinch.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.size === 2 && pinchStart) { setZoom(pinchStart.z * pinchStart.d / Math.max(1, spread())); return; }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 5) drag.moved = true;
    globe.rotation.y = drag.ry + dx * 0.008; globe.rotation.x = THREE.MathUtils.clamp(drag.rx + dy * 0.008, -TILT, TILT);
  });
  const release = e => {
    pinch.delete(e.pointerId);
    if (pinch.size < 2) pinchStart = null;
    if (!drag) return;
    const moved = drag.moved; drag = null;
    if (moved || e.type === 'pointercancel') return;
    const r = el.getBoundingClientRect();
    raycaster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const h = raycaster.intersectObjects(meshes.filter(m => m.visible), false)[0];
    onSelect?.(h ? h.object.userData.event : null);
  };
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('wheel', e => { if (!pageActive) return; e.preventDefault(); setZoom(camera.position.z + e.deltaY * 0.0006); }, { passive: false });

  /** Keyboard and voice helpers for the in-page globe: turn by (dLon, dLat) radians, zoom in (<1) or out (>1). */
  const nudge = (dy, dx) => spin(dy, dx);
  const zoom = factor => setZoom(camera.position.z * factor);
  const reset = () => { globe.rotation.set(0, 0, 0); globe.scale.setScalar(1); setZoom(0.75); };

  function resize() {
    const w = host.clientWidth || 1, h = host.clientHeight || 1;
    if (!renderer.xr.isPresenting) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  }
  new ResizeObserver(resize).observe(host);
  resize();

  function showPage(on) {
    pageActive = on; el.style.display = on ? 'block' : 'none';
    if (on) { rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0); globe.scale.setScalar(1); panel.visible = false; renderer.setAnimationLoop(frame); }
    else if (!renderer.xr.isPresenting) renderer.setAnimationLoop(null);
  }

  // ---------- Immersive sessions ----------
  async function support() {
    const xr = globalThis.isSecureContext && navigator.xr;
    if (!xr) return { vr: false, ar: false, xr: false };
    const [vr, ar] = await Promise.all(['immersive-vr', 'immersive-ar'].map(m => xr.isSessionSupported(m).catch(() => false)));
    return { vr, ar, xr: true };
  }
  async function enter(mode = 'immersive-vr') {
    const session = await navigator.xr.requestSession(mode, { optionalFeatures: ['local-floor', 'hand-tracking'] });
    renderer.xr.setReferenceSpaceType('local-floor');
    await renderer.xr.setSession(session);
    scene.background = mode === 'immersive-ar' ? null : new THREE.Color(0x07111f);
    globe.scale.setScalar(1);
    panel.visible = true; panel.position.set(R + PANEL_W / 2 + 0.04, 0.02, 0.03); panel.rotation.set(0, -0.35, 0);
    if (selected) faceEvent(selected);
    placePending = true; el.style.display = 'block';
    drawPanel(); renderer.setAnimationLoop(frame); onSession?.(true, mode);
    session.addEventListener('end', () => {
      scene.background = null; panel.visible = false; twoHand = null;
      for (const p of pointers) { p.drag = null; p.dot.visible = false; }
      showPage(pageActive); resize(); onSession?.(false, mode);
    });
    return session;
  }

  drawPanel();
  return {
    setEvents, refresh, select, showPage, support, enter, faceEvent, nudge, zoom, reset,
    get presenting() { return renderer.xr.isPresenting; },
    get pageActive() { return pageActive; },
    /** For tests and debugging: the globe's current turn, tilt and size. */
    get pose() { return { ry: globe.rotation.y, rx: globe.rotation.x, scale: globe.scale.x, zoom: camera.position.z, rig: rig.position.toArray() }; },
  };
}
