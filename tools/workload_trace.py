#!/usr/bin/env python3
"""Aggregate job intervals from a HeliosData-style CSV without exporting identifiers.

Usage: python3 tools/workload_trace.py --date 2020-05-18 --gpus 16 < cluster_log.csv > day.csv
The timestamps are wall-clock seconds in the input, with no timezone conversion.
"""
import argparse
import csv
import datetime as dt
import sys

FIELDS = ("hour", "gpus_per_job", "jobs_at_start", "peak_jobs")
MAX_INPUT = 100_000
HOUR = 3600
DAY = 24 * HOUR


def aggregate(source, day, gpus):
    """For one job size, count concurrent intervals [start, end) at each second."""
    if not 1 <= gpus <= MAX_INPUT:
        raise ValueError("GPUs per job must be between 1 and 100000")
    reader = csv.DictReader(source, strict=True)
    fields = reader.fieldnames or []
    if any(fields.count(name) != 1 for name in ("start_time", "end_time", "gpu_num")):
        raise ValueError("Expected start_time, end_time and gpu_num columns")
    start = dt.datetime.combine(day, dt.time.min)
    # Bound memory by a single day. Combining deltas at each timestamp prevents
    # a finishing job and its replacement from appearing to overlap.
    events = [0] * (DAY + 1)
    for row in reader:
        try:
            size = int(row["gpu_num"])
            if size < 0:
                raise ValueError
        except (ValueError, TypeError):
            raise ValueError(f"Invalid gpu_num on line {reader.line_num}") from None
        if size != gpus:
            continue
        try:
            begin, end = (dt.datetime.strptime(row[key], "%Y-%m-%d %H:%M:%S")
                          for key in ("start_time", "end_time"))
        except (TypeError, ValueError):
            raise ValueError(f"Expected start and end times to the second on line {reader.line_num}") from None
        if end < begin:
            raise ValueError(f"End precedes start on line {reader.line_num}")
        a = max(0, int((begin - start).total_seconds()))
        b = min(DAY, int((end - start).total_seconds()))
        if b > a:
            events[a] += 1
            events[b] -= 1

    counts = []
    active = 0
    for hour in range(24):
        offset = hour * HOUR
        active += events[offset]
        first = peak = active
        for delta in events[offset + 1:offset + HOUR]:
            active += delta
            peak = max(peak, active)
        if peak > MAX_INPUT:
            raise ValueError("Hourly peak exceeds 100000 jobs")
        counts.append((f"{hour:02}:00", gpus, first, peak))
    return counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--date", required=True, type=dt.date.fromisoformat, help="YYYY-MM-DD")
    parser.add_argument("--gpus", required=True, type=int, help="Only count jobs requesting this many GPUs")
    args = parser.parse_args()
    try:
        counts = aggregate(sys.stdin, args.date, args.gpus)
    except (ValueError, csv.Error) as error:
        parser.error(str(error))
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow(FIELDS)
    writer.writerows(counts)


if __name__ == "__main__":
    main()
