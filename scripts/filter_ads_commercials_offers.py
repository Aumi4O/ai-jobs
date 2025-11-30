#!/usr/bin/env python3
"""
Filter Upwork email alerts for AI ads/commercials with enterprise reliability.
Outputs:
 - outputs/ai_ads_commercials_reliable_today.csv (latest run only, "New job" subjects)
 - outputs/ai_ads_commercials_reliable_all.csv (aggregated)
Includes a link column extracted via IMAP UID when possible.
"""

import csv
import glob
import os
import re
import imaplib
import email
from email.message import Message
from typing import List, Dict


ADS_COMMERCIAL_KWS = [
    "ad ", " ads", "ads ", "advertis", "facebook ads", "meta ads", "google ads", "ugc ads",
    "commercial", "tvc", "tv spot", "spot", "brand", "campaign", "promo", "marketing video",
    "sizzle", "product video", "creative for ads", "content manager – ads", "video ads"
]

AI_KWS = [
    "ai video", "video generation", "ai image", "image generation", "midjourney", "stable diffusion",
    "runway", "runwayml", "sora", "veo", "luma", "gen ai", "generative ai"
]


def read_env(name: str, default: str = "") -> str:
    v = os.environ.get(name)
    return v if v is not None else default


def normalize_password(p: str) -> str:
    return re.sub(r"\s+", "", p or "")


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


def select_mailbox(mail: imaplib.IMAP4_SSL) -> None:
    for name in ("[Gmail]/All Mail", "All Mail", "INBOX"):
        try:
            status, _ = mail.select(name)
            if status == "OK":
                return
        except Exception:
            continue
    raise RuntimeError("Unable to select mailbox")


def fetch_message_by_uid(mail: imaplib.IMAP4_SSL, uid: str) -> Message:
    status, data = mail.fetch(uid.encode(), '(RFC822)')
    if status != "OK" or not data or not data[0]:
        raise RuntimeError(f"Failed to fetch UID {uid!r}")
    raw = data[0][1]
    return email.message_from_bytes(raw)


def matches_ads_comm(subj: str) -> bool:
    s = subj.lower()
    return any(k in s for k in ADS_COMMERCIAL_KWS)


def matches_ai(subj: str, tags_ai: str) -> bool:
    s = subj.lower()
    t = (tags_ai or "").lower()
    return any(k in s for k in AI_KWS) or bool(t.strip())


def latest_csv_path(outputs_dir: str) -> str:
    csvs = sorted(glob.glob(os.path.join(outputs_dir, "upwork_email_search_*.csv")), reverse=True)
    if not csvs:
        raise FileNotFoundError("No search CSVs found.")
    return csvs[0]


def filter_and_write(rows: List[Dict[str, str]], out_path: str, mail: imaplib.IMAP4_SSL | None) -> None:
    fieldnames = [
        "score", "date", "from", "subject", "tags_ai", "tags_enterprise", "tags_upwork", "tags_budget",
        "tags_role", "tags_hourly", "hourly_max", "uid", "link"
    ]
    with open(out_path, "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for r in rows:
            row = dict(r)
            link = ""
            if mail:
                try:
                    msg = fetch_message_by_uid(mail, (r.get("uid") or "").strip())
                    link = find_first_url(extract_text_from_email(msg))
                except Exception:
                    link = ""
            row["link"] = link
            writer.writerow(row)


def main() -> int:
    outputs = os.path.join(os.getcwd(), "outputs")
    latest_csv = latest_csv_path(outputs)

    # Aggregate all
    all_csvs = sorted(glob.glob(os.path.join(outputs, "upwork_email_search_*.csv")))

    def load_rows(path: str) -> List[Dict[str, str]]:
        with open(path, "r", encoding="utf-8") as f:
            return list(csv.DictReader(f))

    today_rows = load_rows(latest_csv)
    all_rows: List[Dict[str, str]] = []
    seen = set()
    for p in all_csvs:
        for r in load_rows(p):
            key = (r.get("uid") or "").strip() or (r.get("subject", "") + r.get("date", ""))
            if key in seen:
                continue
            seen.add(key)
            all_rows.append(r)

    def reliable_filter(r: Dict[str, str]) -> bool:
        if not matches_ai(r.get("subject", ""), r.get("tags_ai", "")):
            return False
        if not matches_ads_comm(r.get("subject", "")):
            return False
        if not (r.get("tags_enterprise", "").strip()):
            return False
        return True

    today_filtered = [r for r in today_rows if r.get("subject", "").lower().startswith("new job:") and reliable_filter(r)]
    all_filtered = [r for r in all_rows if reliable_filter(r)]

    # IMAP for links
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

    out_today = os.path.join(outputs, "ai_ads_commercials_reliable_today.csv")
    out_all = os.path.join(outputs, "ai_ads_commercials_reliable_all.csv")
    filter_and_write(today_filtered, out_today, mail)
    filter_and_write(all_filtered, out_all, mail)

    if mail:
        try:
            mail.logout()
        except Exception:
            pass

    print(out_today)
    print(out_all)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())


