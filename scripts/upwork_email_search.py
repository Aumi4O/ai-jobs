#!/usr/bin/env python3
"""
Search Gmail via IMAP for Upwork instant message emails, detect AI image/video intent,
score enterprise/high-spend signals, and export results to JSON/CSV.

Environment variables required:
  IMAP_HOST, IMAP_PORT, IMAP_SECURE (true/false), IMAP_USER, IMAP_PASS

Usage example:
  IMAP_HOST=imap.gmail.com IMAP_PORT=993 IMAP_SECURE=true \
  IMAP_USER=you@example.com IMAP_PASS='your app password' \
  python3 scripts/upwork_email_search.py --since-days 365 --limit 2000
"""

import csv
import datetime as dt
import email
from email.message import Message
from email.header import decode_header, make_header
import imaplib
import json
import os
import re
import sys
from typing import Dict, List, Tuple


def read_env_variable(name: str, default: str = "") -> str:
    value = os.environ.get(name, default)
    if value is None:
        return default
    return value


def normalize_password(raw_password: str) -> str:
    # Remove all whitespace (including non-breaking spaces) from app passwords
    return re.sub(r"\s+", "", raw_password or "")


def decode_mime_header(value: str) -> str:
    if not value:
        return ""
    try:
        return str(make_header(decode_header(value)))
    except Exception:
        return value


def extract_text_from_email(msg: Message) -> str:
    parts: List[str] = []
    if msg.is_multipart():
        for part in msg.walk():
            content_type = part.get_content_type()
            content_disposition = str(part.get("Content-Disposition") or "")
            if content_type in ("text/plain", "text/html") and "attachment" not in content_disposition.lower():
                try:
                    payload = part.get_payload(decode=True)
                    charset = part.get_content_charset() or "utf-8"
                    text = (payload or b"").decode(charset, errors="replace")
                    if content_type == "text/html":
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
    joined = "\n".join(parts)
    # Collapse whitespace
    return re.sub(r"\s+", " ", joined).strip()


def extract_upwork_link_from_email(msg: Message) -> str:
    """
    Extract the first best Upwork job/apply link from the email, preferring job/proposal links.
    """
    links: List[str] = []

    def collect_links_from_text(text: str) -> None:
        if not text:
            return
        # Find URLs
        for m in re.finditer(r"https?://[^\s\"'<>]+", text, flags=re.IGNORECASE):
            url = m.group(0)
            # Trim trailing bracket/punctuation artifacts
            url = re.sub(r"[)\].,]+$", "", url)
            if "upwork.com/" in url.lower():
                links.append(url)

    if msg.is_multipart():
        for part in msg.walk():
            try:
                content_type = (part.get_content_type() or "").lower()
                content_disposition = str(part.get("Content-Disposition") or "")
                if "attachment" in content_disposition.lower():
                    continue
                payload = part.get_payload(decode=True)
                if payload is None:
                    continue
                charset = part.get_content_charset() or "utf-8"
                content = payload.decode(charset, errors="replace")
                collect_links_from_text(content)
            except Exception:
                continue
    else:
        try:
            payload = msg.get_payload(decode=True)
            if payload is not None:
                charset = msg.get_content_charset() or "utf-8"
                content = payload.decode(charset, errors="replace")
                collect_links_from_text(content)
        except Exception:
            pass

    # Prefer specific job/apply URL shapes
    def preference_score(u: str) -> int:
        s = u.lower()
        score = 0
        if re.search(r"/jobs?/", s):
            score += 5
        if re.search(r"/ab/proposals/job", s):
            score += 4
        if re.search(r"/job", s):
            score += 2
        if "utm_" in s:
            score += 1
        return score

    if not links:
        return ""
    links_dedup = []
    seen = set()
    for u in links:
        if u not in seen:
            links_dedup.append(u)
            seen.add(u)
    links_dedup.sort(key=preference_score, reverse=True)
    return links_dedup[0]


AI_KEYWORDS = [
    "ai image", "image generation", "stable diffusion", "midjourney", "comfyui", "controlnet",
    "ai video", "video generation", "text to video", "text-to-video", "runway", "runwayml", "pika",
    "generative ai", "diffusion model", "genai"
]

ENTERPRISE_KEYWORDS = [
    "enterprise", "rfp", "sow", "msa", "master services", "purchase order", "po", "procurement",
    "vendor", "budget", "retainer", "license", "sla", "compliance", "soc 2", "gdpr", "hipaa",
    "security review", "legal", "nda"
]

UPWORK_INTENT = [
    "upwork", "invitation", "interview", "offer", "contract", "milestone", "funded", "proposal"
]

# Role targeting for senior/lead/Art Director-level work
ROLE_KEYWORDS = [
    "art director",
    "senior art director",
    "creative director",
    "design director",
    "visual director",
    "art direction",
]


def extract_possible_budget_numbers(text: str) -> List[int]:
    found: List[int] = []
    # $12,345 or $5000
    for m in re.finditer(r"\$(\d[\d,]*(?:\.\d{2})?)", text):
        try:
            val = int(m.group(1).replace(",", "").split(".")[0])
            found.append(val)
        except Exception:
            continue
    # 10k, 25K, 100k
    for m in re.finditer(r"\b(\d{2,3})\s*[kK]\b", text):
        try:
            val = int(m.group(1)) * 1000
            found.append(val)
        except Exception:
            continue
    return found


def extract_hourly_rates(text: str) -> List[float]:
    rates: List[float] = []
    # Patterns like: $40/hr, $40 per hour, 40/hr, 40 per hour, $40-$60/hr
    pattern = re.compile(r"\$?\s*(\d+(?:\.\d{1,2})?)\s*(?:-\s*\$?\s*(\d+(?:\.\d{1,2})?))?\s*(?:/\s*)?(?:hr|hour|per hour)\b", re.IGNORECASE)
    for m in pattern.finditer(text):
        try:
            a = float(m.group(1))
            b = float(m.group(2)) if m.group(2) else a
            rates.append(max(a, b))
        except Exception:
            continue
    # Upwork style: $40.00-$60.00 Hourly
    pattern2 = re.compile(r"\$\s*(\d+(?:\.\d{1,2})?)\s*-\s*\$\s*(\d+(?:\.\d{1,2})?)\s+Hourly", re.IGNORECASE)
    for m in pattern2.finditer(text):
        try:
            a = float(m.group(1))
            b = float(m.group(2))
            rates.append(max(a, b))
        except Exception:
            continue
    return rates


def score_email(subject: str, body: str) -> Tuple[int, Dict[str, List[str]], float, bool]:
    text = f"{subject}\n{body}".lower()
    score = 0
    tags: Dict[str, List[str]] = {"ai": [], "enterprise": [], "upwork": [], "budget": [], "role": [], "hourly": []}

    for kw in AI_KEYWORDS:
        if kw in text:
            score += 2
            tags["ai"].append(kw)

    for kw in ENTERPRISE_KEYWORDS:
        if kw in text:
            score += 5
            tags["enterprise"].append(kw)

    for kw in UPWORK_INTENT:
        if kw in text:
            score += 3
            tags["upwork"].append(kw)

    budgets = extract_possible_budget_numbers(text)
    if budgets:
        top = max(budgets)
        if top >= 50000:
            score += 20
        elif top >= 20000:
            score += 15
        elif top >= 10000:
            score += 12
        elif top >= 5000:
            score += 8
        elif top >= 1000:
            score += 5
        tags["budget"].append(str(top))

    # Retainer/monthly hints
    if "retainer" in text or "per month" in text or "/month" in text or "monthly" in text:
        score += 6

    # Role detection
    role_match = False
    for rk in ROLE_KEYWORDS:
        if rk in text:
            role_match = True
            tags["role"].append(rk)
    if role_match:
        score += 5

    # Hourly rate extraction
    hourly_rates = extract_hourly_rates(text)
    hourly_max = max(hourly_rates) if hourly_rates else 0.0
    if hourly_max:
        tags["hourly"].append(str(hourly_max))
        if hourly_max >= 40:
            score += 6

    return score, tags, hourly_max, role_match


def ensure_outputs_dir(path: str) -> None:
    if not os.path.isdir(path):
        os.makedirs(path, exist_ok=True)


def try_select_mailbox(mail: imaplib.IMAP4_SSL, candidates: List[str]) -> str:
    for name in candidates:
        try:
            status, _ = mail.select(name)
            if status == "OK":
                return name
        except Exception:
            continue
    raise RuntimeError("Unable to select any mailbox from candidates.")


def imap_search_uids(mail: imaplib.IMAP4_SSL, criteria: List[str]) -> List[bytes]:
    status, data = mail.search(None, *criteria)
    if status != "OK" or not data or not data[0]:
        return []
    return data[0].split()


def parse_date_days_ago(days: int) -> str:
    since_date = dt.datetime.utcnow() - dt.timedelta(days=days)
    return since_date.strftime("%d-%b-%Y")


def fetch_message_by_uid(mail: imaplib.IMAP4_SSL, uid: bytes) -> Message:
    status, data = mail.fetch(uid, '(RFC822)')
    if status != "OK" or not data or not data[0]:
        raise RuntimeError(f"Failed to fetch UID {uid!r}")
    raw = data[0][1]
    return email.message_from_bytes(raw)


def main() -> int:
    import argparse

    parser = argparse.ArgumentParser(description="Search and score Upwork emails from Gmail IMAP")
    parser.add_argument("--since-days", type=int, default=365)
    parser.add_argument("--limit", type=int, default=1500, help="Max messages to inspect (after criteria)")
    parser.add_argument("--outputs", type=str, default="outputs", help="Output directory")
    args = parser.parse_args()

    imap_host = read_env_variable("IMAP_HOST", "imap.gmail.com")
    imap_port = int(read_env_variable("IMAP_PORT", "993") or 993)
    imap_secure = read_env_variable("IMAP_SECURE", "true").lower() in ("1", "true", "yes")
    imap_user = read_env_variable("IMAP_USER")
    imap_pass = normalize_password(read_env_variable("IMAP_PASS"))

    if not (imap_host and imap_user and imap_pass):
        print("Missing IMAP credentials. Please set IMAP_HOST, IMAP_USER, IMAP_PASS.", file=sys.stderr)
        return 2

    if not imap_secure:
        print("Refusing to connect without SSL (IMAP_SECURE).", file=sys.stderr)
        return 2

    since_str = parse_date_days_ago(args.since_days)

    try:
        mail = imaplib.IMAP4_SSL(imap_host, imap_port)
        mail.login(imap_user, imap_pass)
    except Exception as e:
        print(f"IMAP connection/login failed: {e}", file=sys.stderr)
        return 1

    try:
        mailbox = try_select_mailbox(mail, ["INBOX", "[Gmail]/All Mail", "All Mail"])
        # Search for Upwork notifications first to narrow down
        uids = set()
        for from_term in ["upwork.com", "do-not-reply@upwork.com", "notifications@upwork.com", "no-reply@upwork.com"]:
            criteria = ["SINCE", since_str, "FROM", f"{from_term}"]
            for uid in imap_search_uids(mail, criteria):
                uids.add(uid)

        # If too few results, broaden by subject containing 'Upwork'
        if len(uids) < 50:
            for subj in ["Upwork", "Invitation", "Interview", "Offer", "Contract", "Message"]:
                criteria = ["SINCE", since_str, "SUBJECT", f"{subj}"]
                for uid in imap_search_uids(mail, criteria):
                    uids.add(uid)

        uid_list = list(uids)
        # Newest last; IMAP uids increase over time typically
        try:
            uid_list.sort(key=lambda x: int(x))
        except Exception:
            pass
        if args.limit and len(uid_list) > args.limit:
            uid_list = uid_list[-args.limit:]

        results: List[Dict[str, object]] = []
        for uid in uid_list:
            try:
                msg = fetch_message_by_uid(mail, uid)
                hdr_from = decode_mime_header(msg.get("From", ""))
                hdr_subj_raw = msg.get("Subject", "")
                hdr_subj = decode_mime_header(hdr_subj_raw)
                hdr_date = decode_mime_header(msg.get("Date", ""))
                body_text = extract_text_from_email(msg)
                upwork_url = extract_upwork_link_from_email(msg)

                score, tags, hourly_max, role_match = score_email(hdr_subj, body_text)

                # Only keep messages that are likely relevant at all
                combined_lower = f"{hdr_subj}\n{body_text}".lower()
                if ("upwork" in combined_lower) or any(kw in combined_lower for kw in AI_KEYWORDS + ENTERPRISE_KEYWORDS):
                    results.append({
                        "uid": uid.decode() if isinstance(uid, (bytes, bytearray)) else str(uid),
                        "from": hdr_from,
                        "subject": hdr_subj,
                        "date": hdr_date,
                        "score": score,
                        "tags": tags,
                        "hourly_max": hourly_max,
                        "role_match": role_match,
                        "url": upwork_url,
                    })
            except Exception:
                continue

        # Sort by score desc
        results.sort(key=lambda r: r.get("score", 0), reverse=True)

        ensure_outputs_dir(args.outputs)
        timestamp = dt.datetime.utcnow().strftime("%Y%m%d_%H%M%S")
        json_path = os.path.join(args.outputs, f"upwork_email_search_{timestamp}.json")
        csv_path = os.path.join(args.outputs, f"upwork_email_search_{timestamp}.csv")

        with open(json_path, "w", encoding="utf-8") as f:
            json.dump({"mailbox": mailbox, "since": since_str, "results": results}, f, ensure_ascii=False, indent=2)

        with open(csv_path, "w", encoding="utf-8", newline="") as f:
            writer = csv.writer(f)
            writer.writerow([
                "score",
                "date",
                "from",
                "subject",
                "url",
                "tags_ai",
                "tags_enterprise",
                "tags_upwork",
                "tags_budget",
                "tags_role",
                "tags_hourly",
                "hourly_max",
                "uid",
            ])
            for r in results:
                tags = r.get("tags", {})
                writer.writerow([
                    r.get("score", 0),
                    r.get("date", ""),
                    r.get("from", ""),
                    r.get("subject", ""),
                    r.get("url", ""),
                    ";".join(tags.get("ai", [])),
                    ";".join(tags.get("enterprise", [])),
                    ";".join(tags.get("upwork", [])),
                    ";".join(tags.get("budget", [])),
                    ";".join(tags.get("role", [])),
                    ";".join(tags.get("hourly", [])),
                    r.get("hourly_max", 0.0),
                    r.get("uid", ""),
                ])

        # Print top 10 summary to stdout
        print(f"Analyzed {len(uid_list)} messages; {len(results)} relevant.")
        print("Top 10 by score:")
        for r in results[:10]:
            print(f"[{r['score']:>3}] {r['date']} | {r['from']} | {r['subject']}")
        print(f"\nJSON: {json_path}\nCSV:  {csv_path}")

    finally:
        try:
            mail.logout()
        except Exception:
            pass

    return 0


if __name__ == "__main__":
    sys.exit(main())


