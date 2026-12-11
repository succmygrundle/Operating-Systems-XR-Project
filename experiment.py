"""Small queue-capacity experiment, similar to experiment.sh in the C version."""
import csv
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sizes = [2, 4, 8, 16, 32, 64, 128]
trials = 3
results = []
for size in sizes:
    drops = []
    for trial in range(1, trials + 1):
        out = ROOT / "experiment-output" / f"q{size}-trial{trial}"
        cmd = [sys.executable, str(ROOT / "coordinator.py"),
               str(ROOT / "data" / "sample-events.csv"),
               "--queue-size", str(size), "--process-delay-ms", "10", "--out", str(out)]
        subprocess.run(cmd, check=False, capture_output=True, text=True)
        report = (out / "report.txt").read_text(encoding="utf-8")
        dropped = int(next(line.split(": ", 1)[1] for line in report.splitlines()
                           if line.startswith("dropped: ")))
        drops.append(dropped)
    results.append((size, sum(drops) / len(drops), min(drops), max(drops)))

target = ROOT / "experiment-output"
target.mkdir(exist_ok=True)
with (target / "experiment.csv").open("w", newline="", encoding="utf-8") as f:
    writer = csv.writer(f)
    writer.writerow(["queue_size", "mean_dropped", "min_dropped", "max_dropped"])
    writer.writerows(results)
print(f"{'queue_size':<12}{'mean_drop':<12}{'min':<8}{'max':<8}")
for row in results:
    print(f"{row[0]:<12}{row[1]:<12.1f}{row[2]:<8}{row[3]:<8}")
print(f"Saved {target / 'experiment.csv'}")
