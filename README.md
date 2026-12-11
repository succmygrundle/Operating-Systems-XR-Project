# Threat Atlas + SentinelOS — Python 3D Globe Prototype

This version is based on the structure and viewer in the uploaded C project. It is a Python
implementation of the event pipeline, with a CesiumJS **3D globe** for visualization.

## What it does

```text
events.csv
   |
   v
reader process -- validates rows and pushes events
   |
   v
bounded multiprocessing queue (configurable capacity)
   |
   v
processor process -- deduplicates, scores, classifies, writes events.log
   |
   v
exporter -- creates events.geojson and events.js
   |
   v
viewer.html -- CesiumJS 3D globe with severity-colored markers
```

The pipeline uses separate Python processes for the reader and processor. The queue is bounded,
so events can be dropped if the reader produces them faster than the processor consumes them.
The exporter converts processed records to GeoJSON, which the globe reads.

## Requirements

- Python 3.9 or newer
- Internet access when opening the globe (CesiumJS is loaded from jsDelivr)
- A modern browser such as Chrome or Edge
- No Python packages need to be installed

## Run it in VS Code (Windows)

1. Extract the ZIP file.
2. In VS Code, choose **File → Open Folder** and open the extracted
   `ThreatAtlasSentinelOS_Python_3D` folder.
3. Open **Terminal → New Terminal**.
4. Run the pipeline:

   ```powershell
   python coordinator.py
   ```

   If `python` is not recognized, try:

   ```powershell
   py coordinator.py
   ```

5. The terminal should show `RUN SUCCESS` and the event counts. The generated globe data is in
   the `out` folder.
6. Start a local web server from the same terminal:

   ```powershell
   python -m http.server 8000
   ```

7. Open this address in Chrome or Edge:

   `http://localhost:8000/viewer.html`

   Keep the terminal/server running while using the globe. Press **Ctrl+C** in the terminal to stop it.

## Run a different CSV

```powershell
python coordinator.py data/sample-events.csv --queue-size 32
```

The CSV must contain these columns:

`id,timestamp,source_ip,destination_ip,latitude,longitude,event_type,description`

The globe's **Load another GeoJSON file** control accepts a `.geojson` or `.json` file.

## Pipeline options

```text
python coordinator.py [csv_file] [--queue-size N]
                      [--process-delay-ms D] [--reader-delay-ms D]
                      [--out DIR]
```

- `--queue-size N`: maximum number of events waiting in the queue (default 32).
- `--process-delay-ms D`: artificial processor delay per event, useful for demonstrating queue pressure.
- `--reader-delay-ms D`: artificial reader delay per event, useful for pacing input.
- `--out DIR`: output directory (default `out`).

Example that makes queue drops easier to demonstrate:

```powershell
python coordinator.py data/sample-events.csv --queue-size 2 --process-delay-ms 25
```

## Output files

- `out/events.log` — one JSON record per processed event.
- `out/drops.log` — IDs dropped because the bounded queue was full.
- `out/rejects.log` — invalid CSV lines and reasons.
- `out/events.geojson` — standard GeoJSON for map applications.
- `out/events.js` — browser data loaded by `viewer.html`.
- `out/report.txt` — run summary and accounting check.
- `out/session-report.json` — machine-readable run summary.

The report checks:

`submitted = rejected + dropped + duplicates + written`

## Globe controls

- Drag to rotate the globe.
- Scroll to zoom.
- Click a colored marker to inspect its event.
- Use the severity dropdown to show only events at or above a selected level.
- The legend shows visible/total event counts by severity.

Severity colors: LOW (teal), MEDIUM (yellow), HIGH (orange), CRITICAL (red).

## Important notes

- The sample events and IP addresses are synthetic documentation-range examples.
- The globe is a browser-based 3D visualization, not a native Unity/Meta Quest XR application.
- CesiumJS is loaded from a CDN, so the 3D globe requires internet access. Unlike the uploaded
  viewer's optional fallback, this version reports an error rather than switching to a flat map
  when CesiumJS cannot load. This keeps the display explicitly 3D.
- The Python pipeline is a prototype that mirrors the main reader/queue/processor/exporter flow.
  It is not a line-for-line translation of the C implementation or a replacement for testing the
  original C process and shared-memory synchronization behavior.
