#!/usr/bin/env python3
import csv
import glob
import os
import re
import imaplib
import email
from email.message import Message
from typing import Dict, List, Tuple


ADS_KEYWORDS = [
    "ads", "ad ", "advert", "advertising", "commercial", "commercials", "campaign", "ugc",
    "facebook ads", "tiktok ads", "meta ads", "paid social", "performance video", "promo"
]


def read_env(name: str, default: str = "") -> str:
    v = os.environ.get(name)
    return v if v is not None else default


def normalize_password(pw: str) -> str:
    return re.sub(r"\s+", "", pw or "")


def latest_csv(outputs_dir: str) -> str:
    csvs = sorted(glob.glob(os.path.join(outputs_dir, "upwork_email_search_*.csv")), reverse=True)
    if not csvs:
        raise FileNotFoundError("No search CSVs found.")
    return csvs[0]


def all_csvs(outputs_dir: str) -> List[str]:
    return sorted(glob.glob(os.path.join(outputs_dir, "upwork_email_search_*.csv")))


def parse_budget_top(field: str) -> int:
    candidates: List[int] = []
    for token in (field or "").split(";"):
        token = token.strip()
        if not token:
            continue
        try:
            candidates.append(int(re.sub(r"[^0-9]", "", token)))
        except Exception:
            continue
    return max(candidates) if candidates else 0


def is_ai_ads_commercials(row: Dict[str, str]) -> bool:
    subj = (row.get("subject") or "").lower()
    tags_ai = (row.get("tags_ai") or "").lower()
    has_ads = any(k in subj for k in ADS_KEYWORDS)
    has_ai = ("ai" in subj) or bool(tags_ai.strip())
    return has_ads and has_ai


def is_reliable(row: Dict[str, str]) -> bool:
    tags_enterprise = (row.get("tags_enterprise") or "").strip()
    budget_top = parse_budget_top(row.get("tags_budget", "") or "")
    subj = (row.get("subject") or "").lower()
    enterprise_terms = any(k in subj for k in ["po", "legal", "contract", "rfp", "sow", "msa", "brand"])
    return bool(tags_enterprise) or budget_top >= 20000 or enterprise_terms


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
            st, _ = mail.select(name)
            if st == "OK":
                return
        except Exception:
            continue
    raise RuntimeError("Unable to select mailbox.")


def fetch_message_by_uid(mail: imaplib.IMAP4_SSL, uid: str) -> Message:
    st, data = mail.fetch(uid.encode(), '(RFC822)')
    if st != "OK" or not data or not data[0]:
        raise RuntimeError("IMAP fetch failed")
    return email.message_from_bytes(data[0][1])


def url_for_row(mail: imaplib.IMAP4_SSL, row: Dict[str, str]) -> str:
    uid = (row.get("uid") or "").strip()
    if not uid:
        return ""
    try:
        msg = fetch_message_by_uid(mail, uid)
        body = extract_text_from_email(msg)
        return find_first_url(body)
    except Exception:
        return ""


def filter_and_write(rows: List[Dict[str, str]], out_path: str, with_links: bool = True) -> None:
    imap_host = read_env("IMAP_HOST", "imap.gmail.com")
    imap_port = int(read_env("IMAP_PORT", "993") or 993)
    imap_secure = read_env("IMAP_SECURE", "true").lower() in ("1", "true", "yes")
    imap_user = read_env("IMAP_USER")
    imap_pass = normalize_password(read_env("IMAP_PASS"))

    mail = None
    if with_links and imap_host and imap_user and imap_pass and imap_secure:
        try:
            mail = imaplib.IMAP4_SSL(imap_host, imap_port)
            mail.login(imap_user, imap_pass)
            select_mailbox(mail)
        except Exception:
            mail = None

    fieldnames = [
        "score", "date", "from", "subject", "tags_ai", "tags_enterprise", "tags_upwork", "tags_budget",
        "tags_role", "tags_hourly", "hourly_max", "uid", "link"
    ]
    with open(out_path, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames)
        w.writeheader()
        for r in rows:
            row = dict(r)
            if with_links and mail:
                row["link"] = url_for_row(mail, r)
            else:
                row.setdefault("link", "")
            w.writerow(row)

    if mail:
        try:
            mail.logout()
        except Exception:
            pass


def main() -> int:
    outputs = os.path.join(os.getcwd(), "outputs")

    # TODAY: latest CSV
    latest = latest_csv(outputs)
    today_rows: List[Dict[str, str]] = []
    with open(latest, "r", encoding="utf-8") as f:
        r = csv.DictReader(f)
        for row in r:
            if is_ai_ads_commercials(row) and is_reliable(row):
                today_rows.append(row)
    filter_and_write(today_rows, os.path.join(outputs, "ai_ads_commercials_reliable_today.csv"))

    # ALL: aggregate all CSVs
    agg: List[Dict[str, str]] = []
    seen = set()
    for path in all_csvs(outputs):
        with open(path, "r", encoding="utf-8") as f:
            r = csv.DictReader(f)
            for row in r:
                key = (row.get("uid") or "").strip() or (row.get("subject", "") + row.get("date", ""))
                if key in seen:
                    continue
                seen.add(key)
                if is_ai_ads_commercials(row) and is_reliable(row):
                    agg.append(row)
    filter_and_write(agg, os.path.join(outputs, "ai_ads_commercials_reliable_all.csv"))

    print("done")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())








