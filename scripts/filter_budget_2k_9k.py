#!/usr/bin/env python3
import csv
import glob
import os
import re
import imaplib
import email
from email.message import Message
from typing import Dict, List


def parse_budget_tokens(field: str) -> List[int]:
    vals: List[int] = []
    for tok in (field or "").split(";"):
        tok = tok.strip()
        if not tok:
            continue
        try:
            vals.append(int(re.sub(r"[^0-9]", "", tok)))
        except Exception:
            continue
    return vals


def is_ai(row: Dict[str, str]) -> bool:
    subj = (row.get("subject") or "").lower()
    return "ai" in subj or bool((row.get("tags_ai") or "").strip())


def latest_csv(outputs_dir: str) -> str:
    lst = sorted(glob.glob(os.path.join(outputs_dir, "upwork_email_search_*.csv")), reverse=True)
    if not lst:
        raise FileNotFoundError("No search CSVs found.")
    return lst[0]


def all_csvs(outputs_dir: str) -> List[str]:
    return sorted(glob.glob(os.path.join(outputs_dir, "upwork_email_search_*.csv")))


def read_env(name: str, default: str = "") -> str:
    v = os.environ.get(name)
    return v if v is not None else default


def normalize_password(pw: str) -> str:
    return re.sub(r"\s+", "", pw or "")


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


def url_for_row(mail: imaplib.IMAP4_SSL, row: Dict[str, str]) -> str:
    uid = (row.get("uid") or "").strip()
    if not uid:
        return ""
    try:
        status, data = mail.fetch(uid.encode(), '(RFC822)')
        if status != 'OK' or not data or not data[0]:
            return ""
        msg = email.message_from_bytes(data[0][1])
        body = extract_text_from_email(msg)
        return find_first_url(body)
    except Exception:
        return ""


def write_filtered(rows: List[Dict[str, str]], out_path: str, with_links: bool = True) -> None:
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
            # Try selecting a common mailbox
            for name in ("[Gmail]/All Mail", "All Mail", "INBOX"):
                try:
                    st, _ = mail.select(name)
                    if st == 'OK':
                        break
                except Exception:
                    continue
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
            row["link"] = url_for_row(mail, r) if mail else ""
            w.writerow(row)

    if mail:
        try:
            mail.logout()
        except Exception:
            pass


def main() -> int:
    outputs = os.path.join(os.getcwd(), "outputs")
    min_budget = 2000
    max_budget = 9999

    # Today
    latest = latest_csv(outputs)
    today_rows: List[Dict[str, str]] = []
    with open(latest, "r", encoding="utf-8") as f:
        r = csv.DictReader(f)
        for row in r:
            if not is_ai(row):
                continue
            budgets = parse_budget_tokens(row.get("tags_budget", "") or "")
            if any(min_budget <= b <= max_budget for b in budgets):
                today_rows.append(row)
    write_filtered(today_rows, os.path.join(outputs, "upwork_ai_budget_2k_9k_today.csv"))

    # All
    agg_rows: List[Dict[str, str]] = []
    seen = set()
    for path in all_csvs(outputs):
        with open(path, "r", encoding="utf-8") as f:
            r = csv.DictReader(f)
            for row in r:
                key = (row.get("uid") or "").strip() or (row.get("subject", "") + row.get("date", ""))
                if key in seen:
                    continue
                seen.add(key)
                if not is_ai(row):
                    continue
                budgets = parse_budget_tokens(row.get("tags_budget", "") or "")
                if any(min_budget <= b <= max_budget for b in budgets):
                    agg_rows.append(row)
    write_filtered(agg_rows, os.path.join(outputs, "upwork_ai_budget_2k_9k_all.csv"))

    print("done")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())








