#!/usr/bin/env python3
import sys
import re
import csv
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

def parse_cutoff(ts: str) -> datetime:
    m = re.fullmatch(r"(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})", ts)
    if not m:
        raise SystemExit(f"Invalid cutoff token: {ts}")
    y, mo, d, hh, mm, ss = map(int, m.groups())
    return datetime(y, mo, d, hh, mm, ss, tzinfo=timezone.utc)

def main() -> int:
    if len(sys.argv) < 4:
        print("Usage: python3 scripts/filter_upwork_since.py <input_csv> <YYYYMMDD_HHMMSS> <output_csv>", file=sys.stderr)
        return 2
    input_csv = sys.argv[1]
    cutoff_token = sys.argv[2]
    output_csv = sys.argv[3]
    cutoff_dt = parse_cutoff(cutoff_token)

    rows = []
    with open(input_csv, "r", encoding="utf-8", newline="") as f:
        reader = csv.reader(f)
        header = next(reader, None)
        if not header:
            print("Empty input CSV", file=sys.stderr)
            return 1
        # Expect 'date' column
        try:
            date_idx = header.index("date")
        except ValueError:
            print("No 'date' column found", file=sys.stderr)
            return 1
        rows.append(header)
        for row in reader:
            if len(row) <= date_idx:
                continue
            date_str = row[date_idx]
            try:
                dt_val = parsedate_to_datetime(date_str)
                if dt_val.tzinfo is None:
                    dt_val = dt_val.replace(tzinfo=timezone.utc)
                dt_val = dt_val.astimezone(timezone.utc)
            except Exception:
                continue
            if dt_val > cutoff_dt:
                rows.append(row)

    with open(output_csv, "w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        for r in rows:
            writer.writerow(r)

    print(f"Wrote {len(rows)-1} rows to {output_csv}")
    return 0

if __name__ == "__main__":
    sys.exit(main())


