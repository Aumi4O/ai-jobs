#!/usr/bin/env python3
"""
Query Serper.dev to find new, high-paid AI jobs/projects across multiple sites.
Filters: hourly >= $40 or budget >= $2k. Outputs ranked CSVs for today and week.

Env: SERPER_API_KEY
Outputs:
  outputs/serper_ai_jobs_high_pay_today.csv
  outputs/serper_ai_jobs_high_pay_week.csv
"""

import csv
import json
import os
import re
import time
import urllib.request
from typing import Dict, List, Tuple


SEARCH_ENDPOINT = "https://google.serper.dev/search"


QUERIES: List[str] = [
    # Freelance platforms / budgets
    'site:upwork.com/jobs ("AI video" OR "AI image" OR "generative AI") (budget OR hourly OR $) -talent -contractor',
    'site:freelancer.com ("AI video" OR "AI image" OR "generative AI") (budget OR $)',
    'site:peopleperhour.com ("AI video" OR "AI image") (budget OR $)',

    # Senior/Director roles
    'site:linkedin.com/jobs ("AI video" OR "AI image") ("Art Director" OR "Creative Director" OR Director)',
    'site:indeed.com ("AI video" OR "AI image" OR "generative AI") (Director OR Specialist)',
    'site:wellfound.com/jobs ("AI video" OR "generative AI")',
    'site:remoteok.com ("AI video" OR "AI image")',
    'site:weworkremotely.com (AI video OR AI image)',
]

CLOSED_MARKERS = [
    "job closed", "no longer available", "no longer accepting", "position filled",
    "this job is closed", "expired", "archived", "this listing has ended",
]

FRESH_HINTS = [
    "posted today", "hours ago", "hour ago", "minutes ago", "just posted",
]


def read_api_key() -> str:
    key = os.environ.get("SERPER_API_KEY", "").strip()
    return key


def serper_search(api_key: str, query: str, time_range: str, num: int = 20) -> Dict:
    payload = {
        "q": query,
        "num": num,
        "gl": "us",
        "hl": "en",
        "timeRange": time_range,  # 'pastDay' | 'pastWeek' | 'pastMonth' | 'anyTime'
    }
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        SEARCH_ENDPOINT,
        data=data,
        headers={
            "Content-Type": "application/json",
            "X-API-KEY": api_key,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8", errors="ignore"))


def http_get(url: str, timeout: int = 12) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; AIJobsBot/1.0)"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read()
    try:
        return raw.decode("utf-8", errors="ignore")
    except Exception:
        return raw.decode(errors="ignore")


def link_is_open_and_fresh(url: str) -> bool:
    try:
        html = http_get(url, timeout=10)
    except Exception:
        # If we cannot fetch, don't exclude outright
        return True
    text = re.sub(r"<[^>]+>", " ", html)
    low = text.lower()
    if any(m in low for m in CLOSED_MARKERS):
        return False
    # Prefer freshness hints if present; otherwise accept (we already limit to pastDay/week)
    return True


def extract_pay_signals(text: str) -> Tuple[float, int]:
    hourly_max = 0.0
    budget_max = 0
    # $50/hr, $40 per hour, 40/hour
    for m in re.finditer(r"\$?\s*(\d+(?:\.\d{1,2})?)\s*(?:-\s*\$?\s*(\d+(?:\.\d{1,2})?))?\s*(?:/\s*)?(?:hr|hour|per hour)\b", text, flags=re.I):
        try:
            a = float(m.group(1))
            b = float(m.group(2)) if m.group(2) else a
            hourly_max = max(hourly_max, a, b)
        except Exception:
            pass
    # $50,000 style
    for m in re.finditer(r"\$(\d[\d,]*(?:\.\d{2})?)", text):
        try:
            val = int(m.group(1).replace(",", "").split(".")[0])
            budget_max = max(budget_max, val)
        except Exception:
            pass
    # 50k style
    for m in re.finditer(r"\b(\d{2,3})\s*[kK]\b", text):
        try:
            val = int(m.group(1)) * 1000
            budget_max = max(budget_max, val)
        except Exception:
            pass
    return hourly_max, budget_max


def score_item(hourly: float, budget: int, title: str) -> float:
    # Pay-only score, normalized
    pay_hourly = min(hourly, 200.0) / 200.0 * 60.0 if hourly > 0 else 0.0
    pay_budget = min(float(budget), 100000.0) / 100000.0 * 60.0 if budget > 0 else 0.0
    senior_bonus = 10.0 if re.search(r"(art director|creative director|director)", title, flags=re.I) else 0.0
    return max(pay_hourly, pay_budget) + senior_bonus


def collect(time_range: str) -> List[Dict[str, str]]:
    api_key = read_api_key()
    if not api_key:
        raise RuntimeError("SERPER_API_KEY not set")
    results: List[Dict[str, str]] = []
    seen_links = set()
    for q in QUERIES:
        try:
            data = serper_search(api_key, q, time_range=time_range, num=20)
        except Exception:
            continue
        org = data.get("organic", []) or []
        for item in org:
            link = (item.get("link") or "").strip()
            if not link or link in seen_links:
                continue
            seen_links.add(link)
            title = (item.get("title") or "").strip()
            snippet = (item.get("snippet") or "").strip()
            text = f"{title}\n{snippet}"
            hourly, budget = extract_pay_signals(text)
            if not (hourly >= 40.0 or budget >= 2000):
                continue
            # Exclude obvious closed/expired listings by fetching page quickly
            if not link_is_open_and_fresh(link):
                continue
            score = score_item(hourly, budget, title)
            results.append({
                "score": f"{score:.2f}",
                "title": title,
                "link": link,
                "snippet": snippet,
                "hourly_max": f"{hourly:.2f}" if hourly else "",
                "budget_max": str(budget) if budget else "",
                "query": q,
            })
        time.sleep(0.8)  # be polite
    results.sort(key=lambda r: float(r.get("score", "0") or 0.0), reverse=True)
    return results


def write_csv(rows: List[Dict[str, str]], out_path: str) -> None:
    os.makedirs(os.path.join(os.getcwd(), "outputs"), exist_ok=True)
    fields = ["score", "title", "link", "hourly_max", "budget_max", "query", "snippet"]
    with open(out_path, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        for r in rows:
            w.writerow({k: r.get(k, "") for k in fields})


def main() -> int:
    today = collect("pastDay")
    write_csv(today, os.path.join(os.getcwd(), "outputs", "serper_ai_jobs_high_pay_today.csv"))
    week = collect("pastWeek")
    write_csv(week, os.path.join(os.getcwd(), "outputs", "serper_ai_jobs_high_pay_week.csv"))
    print("outputs/serper_ai_jobs_high_pay_today.csv")
    print("outputs/serper_ai_jobs_high_pay_week.csv")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())





