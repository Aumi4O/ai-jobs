#!/usr/bin/env python3
"""
Filter Upwork email exports down to AI-creation opportunities only.

- Requires both an AI signal (tags or keywords) AND no exclusion keywords
  (video editing, image manipulation, raw footage, etc).
- Still scores for Brand/Content/Campaign/Longevity alignment so we can
  prioritize offers (Brand Visual System, Content Automation, Campaign Systems).
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
from pathlib import Path
from typing import Dict, Iterable, List


AI_CREATION_KEYWORDS = [
    " ai", "ai ", "ai-", "(ai", "heygen", "runway", "pika", "sora", "veo",
    "kling", "luma", "nano banana", "arcads", "gen-2", "gen2", "gen 2",
    "midjourney", "diffusion", "stable", "comfyui", "text-to-video",
    "text to video", "text-to-image", "text to image", "ai generator",
    "ai implementation", "ai automation",
]

EXCLUDE_KEYWORDS = [
    "video edit", "video editor", " editor", "editing", "image manipulation",
    "image editor", "graphic designer", "raw footage", "raw files", "raw video",
    "raw clip", "retouch", "retoucher", "resize", "resizing", "photo edit",
    "photo editing", "background scene", "colorist",
]

BRAND_KEYWORDS = [
    "brand", "visual system", "style guide", "styleguide", "identity",
    "logo", "brand-safe",
]

CONTENT_KEYWORDS = [
    "content", "ugc", "calendar", "daily", "shortform", "short-form", "shorts",
    "tiktok", "channel", "automation", "quiz", "retainer", "3 video", "3/day",
]

CAMPAIGN_KEYWORDS = [
    "campaign", "ads", "meta", "launch", "vsl", "funnel", "paid social",
    "reels", "creative system", "performance", "roas", "demand gen",
]

LONGEVITY_KEYWORDS = [
    "long-term", "ongoing", "retainer", "daily", "per day", "full-time",
    "monthly", "contract", "subscription", "60 videos", "weekly",
]


def contains(text: str, keywords: Iterable[str]) -> bool:
    if not text:
        return False
    lowered = text.lower()
    return any(kw in lowered for kw in keywords)


def parse_csv(path: Path) -> List[Dict[str, str]]:
    rows: List[Dict[str, str]] = []
    with path.open(newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            rows.append(row)
    return rows


def parse_date(date_str: str) -> dt.datetime | None:
    try:
        return dt.datetime.strptime(date_str, "%a, %d %b %Y %H:%M:%S %z")
    except Exception:
        return None


def normalize_float(value: str) -> float:
    try:
        return float(value)
    except Exception:
        return 0.0


def should_keep(row: Dict[str, str]) -> bool:
    subject = (row.get("subject") or "").lower()
    if contains(subject, EXCLUDE_KEYWORDS):
        return False
    tags_ai = row.get("tags_ai", "")
    ai_signal = bool(tags_ai.strip()) or contains(subject, AI_CREATION_KEYWORDS)
    if not ai_signal:
        return False
    return True


def score_row(row: Dict[str, str], max_budget: float, max_score: float) -> Dict[str, object]:
    subject = row.get("subject", "") or ""
    subject_lower = subject.lower()
    brand = contains(subject_lower, BRAND_KEYWORDS)
    content = contains(subject_lower, CONTENT_KEYWORDS)
    campaign = contains(subject_lower, CAMPAIGN_KEYWORDS)
    longevity = contains(subject_lower, LONGEVITY_KEYWORDS)
    system_points = sum([brand, content, campaign])
    budget = normalize_float(row.get("tags_budget", "0"))
    legacy = normalize_float(row.get("score", "0"))
    budget_norm = (budget / max_budget) if max_budget else 0.0
    legacy_norm = (legacy / max_score) if max_score else 0.0
    score = (
        0.5 * budget_norm
        + 0.3 * (system_points / 3 if system_points else 0.0)
        + 0.15 * (1.0 if longevity else 0.0)
        + 0.05 * legacy_norm
    )
    parsed_date = parse_date(row.get("date", ""))
    return {
        "date_iso": parsed_date.strftime("%Y-%m-%d %H:%M:%S %z") if parsed_date else "",
        "subject": subject,
        "budget_usd": int(budget),
        "brand_fit": "yes" if brand else "no",
        "content_fit": "yes" if content else "no",
        "campaign_fit": "yes" if campaign else "no",
        "longevity_signal": "yes" if longevity else "no",
        "legacy_score": legacy,
        "new_score": round(score, 3),
        "url": row.get("url", ""),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Filter Upwork CSV to AI-creation opportunities only.")
    parser.add_argument("--input", required=True, type=Path, help="Path to upwork_email_search CSV")
    parser.add_argument("--output", required=True, type=Path, help="Path for filtered CSV output")
    parser.add_argument("--max-hours", type=int, default=24, help="Only keep rows newer than this many hours")
    parser.add_argument("--limit", type=int, default=20, help="Max rows to write (after sorting)")
    args = parser.parse_args()

    rows = parse_csv(args.input)
    if not rows:
        raise SystemExit("Input CSV contained no rows.")

    now = dt.datetime.now(dt.timezone.utc)
    cutoff = now - dt.timedelta(hours=args.max_hours)

    recent_rows = []
    for row in rows:
        parsed_date = parse_date(row.get("date", ""))
        if not parsed_date or parsed_date < cutoff:
            continue
        if should_keep(row):
            row["_parsed_date"] = parsed_date
            recent_rows.append(row)

    if not recent_rows:
        raise SystemExit("No AI creation rows matched filters in the desired time window.")

    max_budget = max((normalize_float(r.get("tags_budget", "0")) for r in recent_rows), default=1.0) or 1.0
    max_score = max((normalize_float(r.get("score", "0")) for r in recent_rows), default=1.0) or 1.0

    scored = [score_row(r, max_budget, max_score) for r in recent_rows]
    scored.sort(key=lambda r: r["new_score"], reverse=True)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(scored[0].keys()))
        writer.writeheader()
        writer.writerows(scored[: args.limit])

    print(f"Wrote {min(len(scored), args.limit)} AI creation leads to {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())


