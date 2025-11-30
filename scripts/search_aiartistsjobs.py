#!/usr/bin/env python3
"""
Scrape aiartistsjobs.com for job listings, score AI ads/commercials + reliability, and export ranked CSV.

Outputs:
  outputs/aiartistsjobs_best.csv
"""

import csv
import html
import os
import re
import sys
import urllib.parse
import urllib.request
from typing import Dict, List, Set, Tuple


DOMAINS = {
    "aiartistsjobs.com",      # as requested
    "aiartistjobs.com",       # common variant
    "aiartistjobs.co",        # active site variant
}
SEEDS = [
    "https://aiartistsjobs.com/",
    "https://www.aiartistsjobs.com/",
    "https://aiartistsjobs.com/jobs",
    "https://aiartistjobs.com/",
    "https://www.aiartistjobs.com/",
    "https://aiartistjobs.com/jobs",
    "https://aiartistjobs.co/",
    "https://www.aiartistjobs.co/",
    "https://aiartistjobs.co/jobs",
]

AI_KEYWORDS = [
    "ai ", " ai", "stable diffusion", "midjourney", "runway", "sora", "veo", "luma",
    "text-to-video", "text to video", "controlnet", "comfyui", "genai", "diffusion"
]

ADS_KEYWORDS = [
    "ads", "advert", "advertising", "commercial", "commercials", "ugc", "paid social",
    "facebook ads", "tiktok ads", "meta ads", "campaign", "promo"
]

ENTERPRISE_TERMS = [
    "enterprise", "rfp", "sow", "msa", "purchase order", "po", "procurement", "vendor", "legal", "brand"
]


def fetch(url: str, timeout: int = 15) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; AIJobsBot/1.0)"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = resp.read()
    try:
        return data.decode("utf-8", errors="ignore")
    except Exception:
        return data.decode(errors="ignore")


def absolutize(base: str, href: str) -> str:
    return urllib.parse.urljoin(base, href)


def extract_links(base_url: str, html_text: str) -> Set[str]:
    links: Set[str] = set()
    for m in re.finditer(r"href=\"([^\"]+)\"|href='([^']+)'", html_text, flags=re.IGNORECASE):
        href = m.group(1) or m.group(2) or ""
        if not href:
            continue
        url = absolutize(base_url, href)
        parsed = urllib.parse.urlparse(url)
        if any(parsed.netloc.endswith(d) for d in DOMAINS):
            links.add(url.split("#")[0])
    return links


def looks_like_job_url(url: str) -> bool:
    path = urllib.parse.urlparse(url).path.lower()
    return any(seg in path for seg in ["/job", "/jobs", "/listing", "/career", "/position", "/apply"]) and not path.endswith(".xml")


def extract_title(html_text: str) -> str:
    m = re.search(r"<title[^>]*>(.*?)</title>", html_text, flags=re.IGNORECASE | re.DOTALL)
    if m:
        t = html.unescape(m.group(1)).strip()
        return re.sub(r"\s+", " ", t)
    # fallback to h1
    m = re.search(r"<h1[^>]*>(.*?)</h1>", html_text, flags=re.IGNORECASE | re.DOTALL)
    if m:
        t = html.unescape(re.sub(r"<[^>]+>", " ", m.group(1))).strip()
        return re.sub(r"\s+", " ", t)
    return ""


def extract_text(html_text: str) -> str:
    text = re.sub(r"<script[\s\S]*?</script>", " ", html_text, flags=re.IGNORECASE)
    text = re.sub(r"<style[\s\S]*?</style>", " ", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", html.unescape(text)).strip()


def extract_budgets(text: str) -> List[int]:
    vals: List[int] = []
    for m in re.finditer(r"\$(\d[\d,]*(?:\.\d{2})?)", text):
        try:
            vals.append(int(m.group(1).replace(",", "").split(".")[0]))
        except Exception:
            continue
    for m in re.finditer(r"\b(\d{2,3})\s*[kK]\b", text):
        try:
            vals.append(int(m.group(1)) * 1000)
        except Exception:
            continue
    return vals


def extract_hourly_rates(text: str) -> List[float]:
    rates: List[float] = []
    pat = re.compile(r"\$?\s*(\d+(?:\.\d{1,2})?)\s*(?:-\s*\$?\s*(\d+(?:\.\d{1,2})?))?\s*(?:/\s*)?(?:hr|hour|per hour)\b", re.IGNORECASE)
    for m in pat.finditer(text):
        try:
            a = float(m.group(1))
            b = float(m.group(2)) if m.group(2) else a
            rates.append(max(a, b))
        except Exception:
            continue
    return rates


def score_item(title: str, text: str) -> Tuple[int, Dict[str, List[str]], float, int]:
    t = f"{title}\n{text}".lower()
    score = 0
    tags: Dict[str, List[str]] = {"ai": [], "ads": [], "enterprise": []}

    for kw in AI_KEYWORDS:
        if kw in t:
            score += 2
            tags["ai"].append(kw)
    for kw in ADS_KEYWORDS:
        if kw in t:
            score += 3
            tags["ads"].append(kw)
    for kw in ENTERPRISE_TERMS:
        if kw in t:
            score += 4
            tags["enterprise"].append(kw)

    budgets = extract_budgets(t)
    hourly = extract_hourly_rates(t)
    top_budget = max(budgets) if budgets else 0
    top_hourly = max(hourly) if hourly else 0.0
    if top_budget >= 50000:
        score += 12
    elif top_budget >= 20000:
        score += 9
    elif top_budget >= 10000:
        score += 7
    elif top_budget >= 5000:
        score += 5

    if top_hourly >= 40:
        score += 6
    elif top_hourly >= 25:
        score += 3

    if "retainer" in t or "ongoing" in t or "monthly" in t:
        score += 4

    return score, tags, top_hourly, top_budget


def crawl() -> List[Tuple[int, Dict[str, List[str]], float, int, str, str]]:
    to_visit: List[str] = list(SEEDS)
    seen: Set[str] = set()
    job_urls: List[str] = []
    max_pages = 120
    while to_visit and len(seen) < max_pages:
        url = to_visit.pop(0)
        if url in seen:
            continue
        seen.add(url)
        try:
            html_text = fetch(url)
        except Exception:
            continue
        links = extract_links(url, html_text)
        for lk in links:
            if lk not in seen and len(seen) + len(to_visit) < max_pages:
                if looks_like_job_url(lk):
                    job_urls.append(lk)
                else:
                    to_visit.append(lk)

    results: List[Tuple[int, Dict[str, List[str]], float, int, str, str]] = []
    unique_jobs: Set[str] = set()
    for ju in job_urls[:150]:  # cap
        if ju in unique_jobs:
            continue
        unique_jobs.add(ju)
        try:
            page = fetch(ju)
        except Exception:
            continue
        title = extract_title(page)
        text = extract_text(page)
        score, tags, top_hourly, top_budget = score_item(title, text)
        if tags["ai"] or tags["ads"]:  # keep AI-related and/or ads
            results.append((score, tags, top_hourly, top_budget, title, ju))
    results.sort(key=lambda x: x[0], reverse=True)
    return results


def write_csv(items: List[Tuple[int, Dict[str, List[str]], float, int, str, str]], out_path: str) -> None:
    os.makedirs(os.path.join(os.getcwd(), "outputs"), exist_ok=True)
    with open(out_path, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["score", "title", "url", "hourly_max", "budget_max", "tags_ai", "tags_ads", "tags_enterprise"])
        for score, tags, top_hourly, top_budget, title, url in items:
            w.writerow([
                score,
                title,
                url,
                f"{top_hourly:.2f}" if top_hourly else "",
                top_budget if top_budget else "",
                ";".join(tags.get("ai", [])),
                ";".join(tags.get("ads", [])),
                ";".join(tags.get("enterprise", [])),
            ])


def main() -> int:
    results = crawl()
    out_csv = os.path.join(os.getcwd(), "outputs", "aiartistsjobs_best.csv")
    write_csv(results, out_csv)
    print(out_csv)
    return 0


if __name__ == "__main__":
    sys.exit(main())


