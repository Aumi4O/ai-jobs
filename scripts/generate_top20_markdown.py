#!/usr/bin/env python3
"""
Read the latest outputs CSV from upwork_email_search, fetch message bodies by UID via IMAP,
extract first URL (if present), and write a top-20 markdown summary to outputs/best_jobs_top20.md.

Env vars: IMAP_HOST, IMAP_PORT, IMAP_SECURE, IMAP_USER, IMAP_PASS
"""

import csv
import glob
import json
import os
import re
import sys
import imaplib
import email
from email.message import Message
from email.header import decode_header, make_header
from typing import List, Dict, Tuple


def read_env(name: str, default: str = "") -> str:
    value = os.environ.get(name)
    return value if value is not None else default


def normalize_password(raw_password: str) -> str:
    return re.sub(r"\s+", "", raw_password or "")


def decode_mime_header_value(value: str) -> str:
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
    return re.sub(r"\s+", " ", joined).strip()


def find_first_url(text: str) -> str:
    # Return the first URL-like token in the text
    m = re.search(r'https?://[^\s)>\"]+', text)
    return m.group(0) if m else ""


def select_mailbox(mail: imaplib.IMAP4_SSL, preferred: str) -> str:
    for name in [preferred, "[Gmail]/All Mail", "All Mail", "INBOX"]:
        if not name:
            continue
        try:
            status, _ = mail.select(name)
            if status == "OK":
                return name
        except Exception:
            continue
    raise RuntimeError("Unable to select any mailbox.")


def fetch_message_by_uid(mail: imaplib.IMAP4_SSL, uid: str) -> Message:
    status, data = mail.fetch(uid.encode(), '(RFC822)')
    if status != "OK" or not data or not data[0]:
        raise RuntimeError(f"Failed to fetch UID {uid!r}")
    raw = data[0][1]
    return email.message_from_bytes(raw)


def find_latest_paths(outputs_dir: str) -> Tuple[str, str]:
    csvs = sorted(glob.glob(os.path.join(outputs_dir, "upwork_email_search_*.csv")), reverse=True)
    if not csvs:
        raise FileNotFoundError("No CSV outputs found.")
    latest_csv = csvs[0]
    m = re.search(r"upwork_email_search_(\d{8}_\d{6})\.csv$", latest_csv)
    json_path = ""
    if m:
        candidate = os.path.join(outputs_dir, f"upwork_email_search_{m.group(1)}.json")
        if os.path.exists(candidate):
            json_path = candidate
    if not json_path:
        jsons = sorted(glob.glob(os.path.join(outputs_dir, "upwork_email_search_*.json")), reverse=True)
        json_path = jsons[0] if jsons else ""
    return latest_csv, json_path


def main() -> int:
    outputs_dir = os.path.join(os.getcwd(), "outputs")
    latest_csv, latest_json = find_latest_paths(outputs_dir)

    mailbox_from_json = ""
    if latest_json:
        try:
            with open(latest_json, "r", encoding="utf-8") as f:
                j = json.load(f)
                mailbox_from_json = j.get("mailbox", "")
        except Exception:
            pass

    rows: List[Dict[str, str]] = []
    with open(latest_csv, "r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for r in reader:
            rows.append(r)

    def score_key(r: Dict[str, str]) -> int:
        try:
            return int(r.get("score", "0") or 0)
        except Exception:
            return 0

    rows.sort(key=score_key, reverse=True)
    top = rows[:20]

    imap_host = read_env("IMAP_HOST", "imap.gmail.com")
    imap_port = int(read_env("IMAP_PORT", "993") or 993)
    imap_secure = read_env("IMAP_SECURE", "true").lower() in ("1", "true", "yes")
    imap_user = read_env("IMAP_USER")
    imap_pass = normalize_password(read_env("IMAP_PASS"))

    if not (imap_host and imap_user and imap_pass and imap_secure):
        print("Missing IMAP credentials or insecure settings.", file=sys.stderr)
        return 2

    try:
        mail = imaplib.IMAP4_SSL(imap_host, imap_port)
        mail.login(imap_user, imap_pass)
    except Exception as e:
        print(f"IMAP connection/login failed: {e}", file=sys.stderr)
        return 1

    try:
        mailbox = select_mailbox(mail, mailbox_from_json)
        items: List[Tuple[str, str, str, str, str]] = []  # (subject, url, score, date, sender)
        for r in top:
            uid = (r.get("uid") or "").strip()
            subject = (r.get("subject") or "").strip()
            date = (r.get("date") or "").strip()
            sender = (r.get("from") or "").strip()
            score = (r.get("score") or "0").strip()
            url = ""
            if uid:
                try:
                    msg = fetch_message_by_uid(mail, uid)
                    body = extract_text_from_email(msg)
                    url = find_first_url(body)
                except Exception:
                    url = ""
            items.append((subject, url, score, date, sender))

        md_path = os.path.join(outputs_dir, "best_jobs_top20.md")
        with open(md_path, "w", encoding="utf-8") as f:
            f.write("### Top 20 Upwork job opportunities (email alerts)\n\n")
            for (subject, url, score, date, sender) in items:
                safe_subject = subject.replace("\n", " ").strip()
                if url:
                    f.write(f"- [{safe_subject}]({url}) — score {score}, {date}, {sender}\n")
                else:
                    f.write(f"- {safe_subject} — score {score}, {date}, {sender}\n")

        print(md_path)
    finally:
        try:
            mail.logout()
        except Exception:
            pass

    return 0


if __name__ == "__main__":
    sys.exit(main())


