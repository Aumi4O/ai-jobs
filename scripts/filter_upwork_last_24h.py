#!/usr/bin/env python3
import sys
import csv
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime

def main() -> int:
    if len(sys.argv) < 3:
        print("Usage: python3 scripts/filter_upwork_last_24h.py <input_csv> <output_csv>", file=sys.stderr)
        return 2
    input_csv = sys.argv[1]
    output_csv = sys.argv[2]
    cutoff = datetime.now(timezone.utc) - timedelta(hours=24)

    with open(input_csv, "r", encoding="utf-8", newline="") as f:
        reader = csv.reader(f)
        header = next(reader, None)
        if not header:
            print("Empty input CSV", file=sys.stderr)
            return 1
        try:
            date_idx = header.index("date")
        except ValueError:
            print("No 'date' column found", file=sys.stderr)
            return 1
        rows = [header]
        for row in reader:
            if len(row) <= date_idx:
                continue
            try:
                dt_val = parsedate_to_datetime(row[date_idx])
                if dt_val.tzinfo is None:
                    dt_val = dt_val.replace(tzinfo=timezone.utc)
                dt_val = dt_val.astimezone(timezone.utc)
            except Exception:
                continue
            if dt_val > cutoff:
                rows.append(row)

    with open(output_csv, "w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        for r in rows:
            writer.writerow(r)

    print(f"Wrote {len(rows)-1} rows to {output_csv}")
    return 0

if __name__ == "__main__":
    sys.exit(main())




