#!/usr/bin/env python3
import sys
import csv
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

def main() -> int:
    if len(sys.argv) < 4:
        print("Usage: python3 scripts/filter_upwork_by_date.py <input_csv> <YYYY-MM-DD> <output_csv>", file=sys.stderr)
        return 2
    input_csv = sys.argv[1]
    date_str = sys.argv[2]
    output_csv = sys.argv[3]
    try:
        target = datetime.strptime(date_str, "%Y-%m-%d").date()
    except Exception:
        print("Invalid date format, expected YYYY-MM-DD", file=sys.stderr)
        return 2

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
            if dt_val.date() == target:
                rows.append(row)

    with open(output_csv, "w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        for r in rows:
            writer.writerow(r)

    print(f"Wrote {len(rows)-1} rows to {output_csv}")
    return 0

if __name__ == "__main__":
    sys.exit(main())




