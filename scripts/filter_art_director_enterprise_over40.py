#!/usr/bin/env python3
"""
Filter the latest upwork_email_search_*.csv for:
 - role contains Art Director-level (art director, creative director, design director, visual director)
 - enterprise tags present
 - hourly_max >= 40

Writes outputs/today_art_director_enterprise_over40.csv
"""

import csv
import glob
import os
from typing import Dict, List


ROLE_TOKENS = {"art director", "senior art director", "creative director", "design director", "visual director", "art direction"}


def latest_csv(outputs_dir: str) -> str:
    paths = sorted(glob.glob(os.path.join(outputs_dir, "upwork_email_search_*.csv")), reverse=True)
    if not paths:
        raise FileNotFoundError("No search CSV found.")
    return paths[0]


def matches_role(tags_role_field: str) -> bool:
    if not tags_role_field:
        return False
    vals = [v.strip().lower() for v in tags_role_field.split(";") if v.strip()]
    return any(v in ROLE_TOKENS for v in vals)


def has_enterprise(tags_enterprise_field: str) -> bool:
    if not tags_enterprise_field:
        return False
    return any(s.strip() for s in tags_enterprise_field.split(";"))


def main() -> int:
    outputs_dir = os.path.join(os.getcwd(), "outputs")
    in_csv = latest_csv(outputs_dir)
    out_csv = os.path.join(outputs_dir, "today_art_director_enterprise_over40.csv")

    with open(in_csv, "r", encoding="utf-8") as f_in, open(out_csv, "w", encoding="utf-8", newline="") as f_out:
        reader = csv.DictReader(f_in)
        fieldnames: List[str] = reader.fieldnames or []
        writer = csv.DictWriter(f_out, fieldnames=fieldnames)
        writer.writeheader()

        for row in reader:
            try:
                hourly_max = float(row.get("hourly_max", "0") or 0)
            except Exception:
                hourly_max = 0.0
            if hourly_max < 40:
                continue
            if not has_enterprise(row.get("tags_enterprise", "")):
                continue
            if not matches_role(row.get("tags_role", "")):
                continue
            writer.writerow(row)

    print(out_csv)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())








