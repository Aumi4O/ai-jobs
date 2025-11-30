#!/usr/bin/env python3
"""
Rank today's Upwork alert results by pay and quality signals and export curated CSVs.

Inputs: latest outputs/upwork_email_search_*.csv
Outputs:
 - outputs/best_offers_pay_quality_today.csv (top by combined score)
 - outputs/best_offers_art_director_senior_over40_today.csv (role-focused subset)
"""

import csv
import glob
import os
import re
from typing import Dict, List, Tuple
import imaplib
import email
from email.message import Message


ADVANCED_AI = [
    "sora", "veo", "luma", "runway", "runwayml", "controlnet", "comfyui", "text-to-video", "text to video",
    "multi platform", "api", "pipeline", "production", "cinematic", "advanced"
]

SENIOR_ROLE_HINTS = [
    "art director", "senior art director", "creative director", "design director", "visual director",
    "art direction", "senior", "lead", "principal"
]


def latest_csv_path(outputs_dir: str) -> str:
    csvs = sorted(glob.glob(os.path.join(outputs_dir, "upwork_email_search_*.csv")), reverse=True)
    if not csvs:
        raise FileNotFoundError("No search CSVs found in outputs/.")
    return csvs[0]


def parse_hourly_max(row: Dict[str, str]) -> float:
    try:
        return float(row.get("hourly_max", "0") or 0.0)
    except Exception:
        return 0.0


def parse_budget_top(row: Dict[str, str]) -> int:
    # tags_budget is semicolon-separated strings of numbers
    field = row.get("tags_budget", "") or ""
    candidates: List[int] = []
    for token in field.split(";"):
        token = token.strip()
        if not token:
            continue
        try:
            candidates.append(int(re.sub(r"[^0-9]", "", token)))
        except Exception:
            continue
    return max(candidates) if candidates else 0


def contains_any(text: str, keywords: List[str]) -> bool:
    t = text.lower()
    return any(k in t for k in keywords)


def read_env(name: str, default: str = "") -> str:
    val = os.environ.get(name)
    return val if val is not None else default


def normalize_password(raw: str) -> str:
    return re.sub(r"\s+", "", raw or "")


def extract_text_from_email(msg: Message) -> str:
    parts: List[str] = []
    if msg.is_multipart():
        for part in msg.walk():
            ctype = part.get_content_type()
            disp = str(part.get("Content-Disposition") or "")
            if ctype in ("text/plain", "text/html") and "attachment" not in disp.lower():
                try:
                    payload = part.get_payload(decode=True)
                    charset = part.get_content_charset() or "utf-8"
                    text = (payload or b"").decode(charset, errors="replace")
                    if ctype == "text/html":
                        text = re.sub(r"<[^>]+>", " ", text)
                    parts.append(text)
                except Exception:
                    continue
    else:
        try:
            payload = msg.get_payload(decode=True)
            charset = msg.get_content_charset() or "utf-8"
            text = (payload or b"").decode(charset, errors="replace")
            if (msg.get_content_type() or "").lower() == "text/html":
                text = re.sub(r"<[^>]+>", " ", text)
            parts.append(text)
        except Exception:
            pass
    return re.sub(r"\s+", " ", "\n".join(parts)).strip()


def find_first_url(text: str) -> str:
    m = re.search(r'https?://[^\s)>\"]+', text)
    return m.group(0) if m else ""


def select_mailbox(mail: imaplib.IMAP4_SSL) -> str:
    for name in ("[Gmail]/All Mail", "All Mail", "INBOX"):
        try:
            status, _ = mail.select(name)
            if status == "OK":
                return name
        except Exception:
            continue
    raise RuntimeError("Unable to select mailbox.")


def fetch_message_by_uid(mail: imaplib.IMAP4_SSL, uid: str) -> Message:
    status, data = mail.fetch(uid.encode(), '(RFC822)')
    if status != "OK" or not data or not data[0]:
        raise RuntimeError(f"Failed to fetch UID {uid!r}")
    raw = data[0][1]
    return email.message_from_bytes(raw)


def compute_combined_score(row: Dict[str, str]) -> Tuple[float, Dict[str, float]]:
    subj = (row.get("subject") or "").lower()
    body_tags_ai = (row.get("tags_ai") or "").lower()
    tags_enterprise = (row.get("tags_enterprise") or "").lower()
    tags_role = (row.get("tags_role") or "").lower()

    hourly = parse_hourly_max(row)
    budget = parse_budget_top(row)

    # Pay score: scale hourly up to 200 => 50 points; budget up to 100k => 50 points
    pay_hourly = min(hourly, 200.0) / 200.0 * 50.0 if hourly > 0 else 0.0
    pay_budget = min(float(budget), 100000.0) / 100000.0 * 50.0 if budget > 0 else 0.0
    pay_score = max(pay_hourly, pay_budget)

    # Complexity score: advanced AI keywords in subject or tags
    complexity_hits = 0
    for k in ADVANCED_AI:
        if k in subj or k in body_tags_ai:
            complexity_hits += 1
    complexity_score = min(complexity_hits * 3.0, 18.0)  # cap

    # Role score
    role_score = 0.0
    for k in SENIOR_ROLE_HINTS:
        if k in subj or k in tags_role:
            role_score = 8.0
            break

    # Enterprise hint
    enterprise_score = 8.0 if (tags_enterprise.strip() != "") else 0.0

    # Longevity score
    text = subj
    longevity_score = 0.0
    if any(p in text for p in ["long term", "ongoing", "retainer", "monthly"]):
        longevity_score = 6.0

    combined = pay_score + complexity_score + role_score + enterprise_score + longevity_score
    breakdown = {
        "pay": pay_score,
        "complexity": complexity_score,
        "role": role_score,
        "enterprise": enterprise_score,
        "longevity": longevity_score,
    }
    return combined, breakdown


def main() -> int:
    outputs = os.path.join(os.getcwd(), "outputs")
    in_csv = latest_csv_path(outputs)

    rows: List[Dict[str, str]] = []
    with open(in_csv, "r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for r in reader:
            rows.append(r)

    # Keep candidates with real pay signal
    candidates: List[Tuple[float, Dict[str, float], Dict[str, str]]] = []
    for r in rows:
        hourly = parse_hourly_max(r)
        budget = parse_budget_top(r)
        if not (hourly >= 40.0 or budget >= 5000):
            continue
        combined, breakdown = compute_combined_score(r)
        candidates.append((combined, breakdown, r))

    candidates.sort(key=lambda x: x[0], reverse=True)

    # Connect to IMAP to extract first link via UID
    imap_host = read_env("IMAP_HOST", "imap.gmail.com")
    imap_port = int(read_env("IMAP_PORT", "993") or 993)
    imap_secure = read_env("IMAP_SECURE", "true").lower() in ("1", "true", "yes")
    imap_user = read_env("IMAP_USER")
    imap_pass = normalize_password(read_env("IMAP_PASS"))

    mail = None
    if imap_host and imap_user and imap_pass and imap_secure:
        try:
            mail = imaplib.IMAP4_SSL(imap_host, imap_port)
            mail.login(imap_user, imap_pass)
            select_mailbox(mail)
        except Exception:
            mail = None

    def url_for_row(r: Dict[str, str]) -> str:
        if not mail:
            return ""
        uid = (r.get("uid") or "").strip()
        if not uid:
            return ""
        try:
            msg = fetch_message_by_uid(mail, uid)
            body = extract_text_from_email(msg)
            return find_first_url(body)
        except Exception:
            return ""

    # Write overall best by pay+quality
    out_all = os.path.join(outputs, "best_offers_pay_quality_today.csv")
    fieldnames = None
    if candidates:
        fieldnames = list(candidates[0][2].keys()) + [
            "combined_score", "score_pay", "score_complexity", "score_role", "score_enterprise", "score_longevity", "link"
        ]
    else:
        # Fallback to common field set
        fieldnames = [
            "score", "date", "from", "subject", "tags_ai", "tags_enterprise", "tags_upwork", "tags_budget",
            "tags_role", "tags_hourly", "hourly_max", "uid",
            "combined_score", "score_pay", "score_complexity", "score_role", "score_enterprise", "score_longevity", "link"
        ]

    with open(out_all, "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for combined, breakdown, r in candidates[:50]:
            row = dict(r)
            row.update({
                "combined_score": f"{combined:.2f}",
                "score_pay": f"{breakdown['pay']:.2f}",
                "score_complexity": f"{breakdown['complexity']:.2f}",
                "score_role": f"{breakdown['role']:.2f}",
                "score_enterprise": f"{breakdown['enterprise']:.2f}",
                "score_longevity": f"{breakdown['longevity']:.2f}",
                "link": url_for_row(r),
            })
            writer.writerow(row)

    # Role-focused subset
    role_subset: List[Tuple[float, Dict[str, float], Dict[str, str]]] = []
    for item in candidates:
        _, _, r = item
        subj = (r.get("subject") or "").lower()
        tags_role = (r.get("tags_role") or "").lower()
        if contains_any(subj, SENIOR_ROLE_HINTS) or contains_any(tags_role, SENIOR_ROLE_HINTS):
            role_subset.append(item)

    out_role = os.path.join(outputs, "best_offers_art_director_senior_over40_today.csv")
    with open(out_role, "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for combined, breakdown, r in role_subset[:50]:
            row = dict(r)
            row.update({
                "combined_score": f"{combined:.2f}",
                "score_pay": f"{breakdown['pay']:.2f}",
                "score_complexity": f"{breakdown['complexity']:.2f}",
                "score_role": f"{breakdown['role']:.2f}",
                "score_enterprise": f"{breakdown['enterprise']:.2f}",
                "score_longevity": f"{breakdown['longevity']:.2f}",
                "link": url_for_row(r),
            })
            writer.writerow(row)

    if mail:
        try:
            mail.logout()
        except Exception:
            pass

    print(out_all)
    print(out_role)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())


