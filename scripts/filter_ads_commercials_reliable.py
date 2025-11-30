#!/usr/bin/env python3
import csv
import glob
import os
import re
import imaplib
import email
from email.message import Message
from typing import Dict, List

KEYWORDS = [
    "ads", "ad ", "advert", "advertis", "commercial", "ugc", "facebook ads", "meta ads", "tiktok ads",
    "campaign", "promo", "marketing video", "commercial video", "spot"
]


def latest_csv(outputs_dir: str) -> str:
    files = sorted(glob.glob(os.path.join(outputs_dir, 'upwork_email_search_*.csv')), reverse=True)
    if not files:
        raise FileNotFoundError('No search CSV files found')
    return files[0]


def all_csvs(outputs_dir: str) -> List[str]:
    return sorted(glob.glob(os.path.join(outputs_dir, 'upwork_email_search_*.csv')))


def contains_keywords(text: str) -> bool:
    t = text.lower()
    return any(k in t for k in KEYWORDS)


def select_rows(paths: List[str]) -> List[Dict[str, str]]:
    rows: List[Dict[str, str]] = []
    seen = set()
    for p in paths:
        with open(p, 'r', encoding='utf-8') as f:
            reader = csv.DictReader(f)
            for r in reader:
                uid = (r.get('uid') or '').strip()
                key = uid or (r.get('subject', '') + r.get('date', ''))
                if key in seen:
                    continue
                seen.add(key)
                subject = (r.get('subject') or '').lower()
                if not contains_keywords(subject):
                    continue
                # reliable offers: enterprise tags present
                if not (r.get('tags_enterprise') or '').strip():
                    continue
                rows.append(r)
    return rows


def read_env(name: str, default: str = '') -> str:
    v = os.environ.get(name)
    return v if v is not None else default


def normalize_password(raw: str) -> str:
    return re.sub(r"\s+", "", raw or "")


def extract_text_from_email(msg: Message) -> str:
    parts: List[str] = []
    if msg.is_multipart():
        for part in msg.walk():
            ctype = part.get_content_type()
            disp = str(part.get('Content-Disposition') or '')
            if ctype in ('text/plain', 'text/html') and 'attachment' not in disp.lower():
                try:
                    payload = part.get_payload(decode=True)
                    charset = part.get_content_charset() or 'utf-8'
                    text = (payload or b'').decode(charset, errors='replace')
                    if ctype == 'text/html':
                        text = re.sub(r'<[^>]+>', ' ', text)
                    parts.append(text)
                except Exception:
                    continue
    else:
        try:
            payload = msg.get_payload(decode=True)
            charset = msg.get_content_charset() or 'utf-8'
            text = (payload or b'').decode(charset, errors='replace')
            if (msg.get_content_type() or '').lower() == 'text/html':
                text = re.sub(r'<[^>]+>', ' ', text)
            parts.append(text)
        except Exception:
            pass
    return re.sub(r"\s+", " ", "\n".join(parts)).strip()


def find_first_url(text: str) -> str:
    m = re.search(r'https?://[^\s)>\"]+', text)
    return m.group(0) if m else ''


def select_mailbox(mail: imaplib.IMAP4_SSL) -> str:
    for name in ('[Gmail]/All Mail', 'All Mail', 'INBOX'):
        try:
            status, _ = mail.select(name)
            if status == 'OK':
                return name
        except Exception:
            continue
    raise RuntimeError('Unable to select mailbox')


def fetch_message_by_uid(mail: imaplib.IMAP4_SSL, uid: str) -> Message:
    status, data = mail.fetch(uid.encode(), '(RFC822)')
    if status != 'OK' or not data or not data[0]:
        raise RuntimeError(f'Failed to fetch UID {uid!r}')
    raw = data[0][1]
    return email.message_from_bytes(raw)


def main() -> int:
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument('--scope', choices=['today', 'all'], default='today')
    args = parser.parse_args()

    outputs = os.path.join(os.getcwd(), 'outputs')
    paths = [latest_csv(outputs)] if args.scope == 'today' else all_csvs(outputs)
    rows = select_rows(paths)

    # Rank by hourly, then budget
    def hourly(r: Dict[str, str]) -> float:
        try:
            return float((r.get('hourly_max') or '0').strip() or 0.0)
        except Exception:
            return 0.0

    def budget_top(r: Dict[str, str]) -> int:
        field = (r.get('tags_budget') or '').strip()
        best = 0
        for token in field.split(';'):
            token = token.strip()
            if not token:
                continue
            try:
                best = max(best, int(re.sub(r'[^0-9]', '', token)))
            except Exception:
                continue
        return best

    rows.sort(key=lambda r: (hourly(r), budget_top(r), r.get('score', 0)), reverse=True)

    # IMAP link enrichment
    imap_host = read_env('IMAP_HOST', 'imap.gmail.com')
    imap_port = int(read_env('IMAP_PORT', '993') or 993)
    imap_secure = read_env('IMAP_SECURE', 'true').lower() in ('1', 'true', 'yes')
    imap_user = read_env('IMAP_USER')
    imap_pass = normalize_password(read_env('IMAP_PASS'))
    mail = None
    if imap_host and imap_user and imap_pass and imap_secure:
        try:
            mail = imaplib.IMAP4_SSL(imap_host, imap_port)
            mail.login(imap_user, imap_pass)
            select_mailbox(mail)
        except Exception:
            mail = None

    def link_for(r: Dict[str, str]) -> str:
        if not mail:
            return ''
        uid = (r.get('uid') or '').strip()
        if not uid:
            return ''
        try:
            msg = fetch_message_by_uid(mail, uid)
            body = extract_text_from_email(msg)
            return find_first_url(body)
        except Exception:
            return ''

    out_name = f"ai_ads_commercials_reliable_{args.scope}.csv"
    out_path = os.path.join(outputs, out_name)
    fieldnames = [
        'score','date','from','subject','tags_ai','tags_enterprise','tags_upwork','tags_budget',
        'tags_role','tags_hourly','hourly_max','uid','link'
    ]
    with open(out_path, 'w', encoding='utf-8', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for r in rows:
            row = dict(r)
            row['link'] = link_for(r)
            writer.writerow(row)

    if mail:
        try:
            mail.logout()
        except Exception:
            pass

    print(out_path)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())


