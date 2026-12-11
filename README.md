# CyberOS

A cybersecurity operating-system demo for the browser and Meta Quest (WebXR), from Alvernia University's CS 310
projects. Two views share one server:

| View | URL | What it shows |
|---|---|---|
| **CVE globe** | `/` | Recent critical CVEs and CISA Known Exploited Vulnerabilities from the NVD API 2.0, placed at the vendor's headquarters on a Three.js globe. AR/VR with hands or controllers, a searchable list view, and "the Analyst" voice. |
| **Threat Atlas + SentinelOS** | `/atlas/` | Nicholas Koch's Python event pipeline (reader process → bounded queue → processor → GeoJSON exporter) on a CesiumJS 3D globe. Drag a CSV onto the page to run the pipeline on the server. "Sentinel" voice. |

## Run

Requires Node.js 20.19+ (no npm packages needed) and, for CSV uploads, Python 3.9+.

```bash
npm start            # http://localhost:8080
npm test             # server, Threat Atlas pipeline and AI/voice layer tests (no keys, no network)
```

WebXR on a headset needs HTTPS. Deploy to any Node host (Render, Railway, a VM behind Caddy) with start command
`npm start`; the server listens on `PORT` (default 8080).

## Deploy to Hostinger

CyberOS is a **Node.js app**, not a PHP/HTML site (the PHP/HTML upload rejects it because of the Python pipeline,
and a static site can't run the NVD feed or the voice).

1. hPanel → **Websites** → **Add website** → **Node.js Web App** → **Upload your files** → `CyberOS.zip`
   (`package.json` is at the top level of the zip).
2. Build settings:

   | Setting | Value |
   |---|---|
   | Framework preset | Other (Express is fine too) |
   | Node.js version | 22.x or 24.x |
   | Package manager | npm |
   | Build command | `npm run build` |
   | Output directory | leave as is (ignored when an entry file is set) |
   | Entry file | `server.js` |

3. Environment variables (all optional): `ANTHROPIC_API_KEY` (Analyst and Sentinel answers), `NVD_API_KEY`,
   `CYBER_VOICE_PASSCODE`, and `SKIP_VOICE_MODELS=1` if the build is too slow.
4. **Deploy**, then open `/healthz` (should say `"app":"CyberOS"`), `/` and `/atlas/`.

Hostinger's web and cloud plans don't run Python, so Threat Atlas CSV uploads there use the same scoring rules in the
browser (no process queue); run it on a computer with Python 3.9+ to see `coordinator.py` process them.

### Optional settings (environment variables)

| Variable | Effect |
|---|---|
| `ANTHROPIC_API_KEY` | The Analyst and Sentinel answer free-form questions with Claude. Without it, the short voice commands and every visual feature still work. |
| `npm run voice:download` | Once: downloads the free local voice (Kokoro speaks, Moonshine listens; ~280 MB, Apache-2.0/MIT, no key, no per-use cost). |
| `NVD_API_KEY` | Faster NVD refreshes. Without it the server spaces requests as NVD requires and shows the bundled snapshot first. |
| `ATLAS_PYTHON` | Python interpreter for Threat Atlas uploads (default `python3`, then `python`). |
| `CYBER_VOICE_PASSCODE` | Require a passcode before the AI answers (keeps a public demo from spending your API credit). |
| `LOCAL_VOICE=off` | Disable the local voice. |

Keys are read only on the server and never reach the browser.

## Using it

**CVE globe.** Drag to spin, pinch or click a marker for the record, filter by severity, category and time window,
or open the list view (it also opens automatically if WebGL is unavailable). On a Quest choose AR or VR: pinch to
select, drag to rotate, two hands to scale. Voice: "What matters most this week?", "Show me the Cisco one",
"Is this one being exploited?" (`/guide/` lists the commands).

**Threat Atlas.** The page first shows the bundled sample run (`public/atlas/out/`). To analyse your own events, drag
a CSV onto the page (or choose a file). The server runs `cyber-atlas/coordinator.py` with your queue size and returns
the GeoJSON plus the pipeline report (accepted, duplicates, rejected, dropped by the bounded queue). Files up to
512 KB are processed on the server; larger files are parsed in the browser. Voice: "Critical only", "Next event",
"Event 3", "Enter VR", "Why were events dropped?".

CSV columns:

```csv
id,timestamp,source_ip,destination_ip,latitude,longitude,event_type,description
EVT-001,2026-11-18T09:00:00Z,192.0.2.10,198.51.100.20,40.7128,-74.0060,failed_login,Repeated failed login attempts
```

Run the pipeline by hand: `npm run atlas:sample` (writes `cyber-atlas/out/`). See `cyber-atlas/README.md`.

**The globe always shows.** CesiumJS 1.147 is bundled in `public/vendor/cesium/` (no Cesium ion token needed). Offline
it uses the bundled Natural Earth II imagery; online it adds OpenStreetMap tiles. If WebGL or CesiumJS fails, the
Atlas falls back to a Three.js globe, and in VR it always uses the Three.js globe.

## Layout

```
server.js               entry file for hosts (CommonJS; starts server.mjs)
server.mjs              static files + /api/cyber/* + optional /api/ai/* voice layer
scripts/build.cjs       optional host build: checks files, reports Python, downloads voice models
public/                 CVE globe (index.html, js/), Threat Atlas (atlas/), guide/, vendor/ (three.js, CesiumJS)
runtime/cyber.mjs       NVD feed (cached, paced, deduplicated), Analyst chat, Atlas upload route
runtime/atlas.mjs       runs the Python pipeline in a temp folder with a timeout and size limit
runtime/ai.mjs          shared AI/voice layer: Claude Haiku, local Kokoro/Moonshine, optional paid voices
voice/                  browser voice SDK served at /shared/alvernia-voice.js
cyber-atlas/            Threat Atlas + SentinelOS Python pipeline (Nicholas Koch)
tests/                  node --test suites
```

## What the data means

- CVE markers sit at the **vendor's headquarters** (approximate). They are not attacker origins, incident locations
  or where vulnerable systems are.
- The feed covers recent critical CVSS v3 publications plus recent KEV additions, not all global threats. A dated
  snapshot appears immediately; stale or partial refreshes are labelled.
- All Threat Atlas sample events and IP addresses are synthetic (documentation ranges 192.0.2.0/24 and
  198.51.100.0/24).

## Credits

| Component | License / terms |
|---|---|
| Threat Atlas + SentinelOS pipeline and viewer design: Nicholas Koch (Alvernia CS 310) | Student work |
| CVE globe: adapted from the course's `cve-ar-globe` project, Earth texture and snapshot as supplied | As supplied |
| Three.js (`public/vendor/three*.js`) | MIT (`public/vendor/three-LICENSE`) |
| CesiumJS 1.147 (`public/vendor/cesium/`) | Apache-2.0 (`LICENSE.md`, third-party notices in `ThirdParty.json`) |
| Natural Earth II imagery (bundled with CesiumJS) | Public domain |
| OpenStreetMap tiles (online only) | © OpenStreetMap contributors, ODbL |
| NVD CVE API 2.0 and CISA KEV data | U.S. government works. This product uses data from the NVD API but is not endorsed or certified by the NVD. |
| IBM Plex fonts (Google Fonts, loaded online) | SIL Open Font License |
| Kokoro-82M, Moonshine tiny, sherpa-onnx (optional voice, downloaded on demand) | Apache-2.0, MIT, Apache-2.0 |
| Claude (optional, Anthropic API) | API terms |
