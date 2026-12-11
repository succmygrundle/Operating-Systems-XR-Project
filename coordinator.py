#!/usr/bin/env python3
"""Threat Atlas + SentinelOS: multiprocessing event pipeline and Cesium exporter."""
import argparse
import csv
import json
import multiprocessing as mp
import os
import queue
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REQUIRED = {"id", "timestamp", "source_ip", "destination_ip", "latitude",
            "longitude", "event_type", "description"}

def parse_event(row):
    if any(not (row.get(k) or "").strip() for k in REQUIRED):
        raise ValueError("missing required field")
    lat, lon = float(row["latitude"]), float(row["longitude"])
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        raise ValueError("latitude/longitude outside valid range")
    return {
        "id": row["id"].strip(),
        "timestamp": row["timestamp"].strip(),
        "source_ip": row["source_ip"].strip(),
        "destination_ip": row["destination_ip"].strip(),
        "latitude": lat,
        "longitude": lon,
        "event_type": row["event_type"].strip(),
        "description": row["description"].strip(),
    }

def score_event(event):
    kind = event["event_type"].lower()
    rules = [
        ("malware", 96, "Synthetic malware-signature match"),
        ("unusual_transfer", 84, "Unusual synthetic data-transfer pattern"),
        ("port_scan", 78, "Reconnaissance-like connection pattern"),
        ("failed_login", 55, "Authentication-failure pattern"),
        ("normal", 5, "Expected synthetic activity"),
    ]
    score, analysis = 12, "No predefined suspicious pattern matched"
    for token, value, explanation in rules:
        if token in kind:
            score, analysis = value, explanation
            break
    severity = ("CRITICAL" if score >= 90 else
                "HIGH" if score >= 75 else
                "MEDIUM" if score >= 40 else "LOW")
    event.update(threat_score=score, severity=severity,
                 flagged=(score >= 55), analysis=analysis)
    return event

def reader_worker(csv_path, event_queue, counts, counter_lock, out_dir, reader_delay):
    """Reader process: validates CSV rows and pushes accepted rows into bounded queue."""
    rejects_path = Path(out_dir) / "rejects.log"
    drops_path = Path(out_dir) / "drops.log"
    try:
        with open(csv_path, newline="", encoding="utf-8-sig") as source, \
             rejects_path.open("w", encoding="utf-8") as rejects, \
             drops_path.open("w", encoding="utf-8") as drops:
            reader = csv.DictReader(source)
            if not reader.fieldnames or not REQUIRED.issubset(set(reader.fieldnames)):
                raise ValueError("CSV is missing one or more required column headers")
            for line_number, row in enumerate(reader, start=2):
                with counter_lock:
                    counts["submitted"] += 1
                try:
                    event = parse_event(row)
                except (ValueError, TypeError) as exc:
                    rejects.write(f"line={line_number} id={row.get('id', '')!r} reason={exc}\n")
                    rejects.flush()
                    with counter_lock:
                        counts["rejected"] += 1
                    continue
                try:
                    event_queue.put_nowait(event)
                    with counter_lock:
                        counts["enqueued"] += 1
                except queue.Full:
                    drops.write(f"{event['id']}\n")
                    drops.flush()
                    with counter_lock:
                        counts["dropped"] += 1
                if reader_delay > 0:
                    time.sleep(reader_delay)
    except Exception as exc:
        with counter_lock:
            counts["reader_error"] = str(exc)
    finally:
        # Blocking sentinel insertion is intentional: the processor drains the queue first.
        event_queue.put(None)

def processor_worker(event_queue, counts, counter_lock, out_dir, process_delay):
    """Processor process: consumes FIFO events, deduplicates, scores, and writes JSONL."""
    seen = set()
    events_path = Path(out_dir) / "events.log"
    with events_path.open("w", encoding="utf-8") as log:
        while True:
            event = event_queue.get()
            if event is None:
                break
            if process_delay > 0:
                time.sleep(process_delay)
            if event["id"] in seen:
                with counter_lock:
                    counts["duplicates"] += 1
                continue
            seen.add(event["id"])
            result = score_event(event)
            log.write(json.dumps(result, ensure_ascii=False) + "\n")
            log.flush()
            with counter_lock:
                counts["written"] += 1
                if result["flagged"]:
                    counts["flagged"] += 1

def export_results(out_dir):
    """Exporter: converts processor JSONL output into GeoJSON and a browser data file."""
    out = Path(out_dir)
    events = []
    log_path = out / "events.log"
    if log_path.exists():
        for line in log_path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                events.append(json.loads(line))
    features = []
    for e in events:
        features.append({
            "type": "Feature",
            "geometry": {
                "type": "Point",
                "coordinates": [e["longitude"], e["latitude"]]
            },
            "properties": {
                "id": e["id"], "timestamp": e["timestamp"],
                "src_ip": e["source_ip"], "dst_ip": e["destination_ip"],
                "severity": e["severity"], "place": e.get("place", "Synthetic location"),
                "event_type": e["event_type"], "description": e["description"],
                "threat_score": e["threat_score"], "flagged": e["flagged"],
                "analysis": e["analysis"]
            }
        })
    geojson = {"type": "FeatureCollection", "features": features}
    (out / "events.geojson").write_text(json.dumps(geojson, indent=2), encoding="utf-8")
    (out / "events.js").write_text(
        "window.THREAT_ATLAS_DATA = " + json.dumps(geojson, separators=(",", ":")) + ";\n",
        encoding="utf-8"
    )
    return len(events)

def main():
    parser = argparse.ArgumentParser(description="Run the Threat Atlas + SentinelOS event pipeline.")
    parser.add_argument("csv_file", nargs="?", default=str(ROOT / "data" / "sample-events.csv"))
    parser.add_argument("--queue-size", type=int, default=32)
    parser.add_argument("--process-delay-ms", type=float, default=1.0)
    parser.add_argument("--reader-delay-ms", type=float, default=0.0)
    parser.add_argument("--out", default=str(ROOT / "out"))
    args = parser.parse_args()

    if args.queue_size < 1:
        parser.error("--queue-size must be at least 1")
    csv_path = Path(args.csv_file).expanduser().resolve()
    out_dir = Path(args.out).expanduser().resolve()
    if not csv_path.is_file():
        print(f"RUN FAILED: input file not found: {csv_path}")
        return 2
    out_dir.mkdir(parents=True, exist_ok=True)

    manager = mp.Manager()
    counts = manager.dict(submitted=0, enqueued=0, rejected=0, dropped=0,
                          duplicates=0, written=0, flagged=0, reader_error="")
    counter_lock = manager.Lock()
    event_queue = mp.Queue(maxsize=args.queue_size)

    processor = mp.Process(
        name="processor", target=processor_worker,
        args=(event_queue, counts, counter_lock, str(out_dir), args.process_delay_ms / 1000.0)
    )
    reader = mp.Process(
        name="reader", target=reader_worker,
        args=(str(csv_path), event_queue, counts, counter_lock, str(out_dir),
              args.reader_delay_ms / 1000.0)
    )

    started = time.perf_counter()
    processor.start()
    reader.start()
    reader.join()
    processor.join()
    elapsed = time.perf_counter() - started

    snapshot = dict(counts)
    snapshot["queue_capacity"] = args.queue_size
    snapshot["elapsed_seconds"] = round(elapsed, 4)
    exported = export_results(out_dir)

    # submitted rows = rejected + dropped + duplicates + written
    accounting_ok = snapshot["submitted"] == (
        snapshot["rejected"] + snapshot["dropped"] +
        snapshot["duplicates"] + snapshot["written"]
    )
    success = (reader.exitcode == 0 and processor.exitcode == 0
               and not snapshot["reader_error"] and accounting_ok)

    report_lines = [
        "RUN SUCCESS" if success else "RUN FAILED",
        f"submitted: {snapshot['submitted']}",
        f"enqueued: {snapshot['enqueued']}",
        f"written: {snapshot['written']}",
        f"rejected: {snapshot['rejected']}",
        f"dropped: {snapshot['dropped']}",
        f"duplicates: {snapshot['duplicates']}",
        f"flagged: {snapshot['flagged']}",
        f"queue_size: {snapshot['queue_capacity']}",
        f"elapsed_seconds: {snapshot['elapsed_seconds']}",
        f"accounting_ok: {accounting_ok}",
    ]
    if snapshot["reader_error"]:
        report_lines.append(f"reader_error: {snapshot['reader_error']}")
    (out_dir / "report.txt").write_text("\n".join(report_lines) + "\n", encoding="utf-8")
    (out_dir / "session-report.json").write_text(
        json.dumps({"counts": snapshot, "accounting_ok": accounting_ok,
                    "exported_features": exported}, indent=2), encoding="utf-8"
    )

    print("\n".join(report_lines))
    print(f"Globe data exported: {out_dir / 'events.geojson'}")
    manager.shutdown()
    event_queue.close()
    return 0 if success else 1

if __name__ == "__main__":
    mp.freeze_support()
    raise SystemExit(main())
