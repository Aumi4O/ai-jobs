#!/usr/bin/env python3
import csv
import glob
import os
import re
import imaplib
import email
from email.message import Message
from typing import Dict, List, Tuple

AI_KEYWORDS = [
    "ai image", "image generation", "stable diffusion", "midjourney", "comfyui", "controlnet",
    "ai video", "video generation", "text to video", "text-to-video", "runway", "runwayml", "pika",
    "generative ai", "diffusion model", "genai", "sora", "veo", "luma"
]

OPEN_HINTS = ["new job", "invitation", "interview", "open role", "looking for", "hiring"]
CLOSED_HINTS = ["filled", "closed", "no longer", "hired", "offer accepted", "concluded"]


deF = lambda x: x if x is not None else ""

def read_env(name: str, default: str = "") -> str:
    val = os.environ.get(name)
    return val if val is not None else default


def normalize_password(raw: str) -> str:
    return re.sub(r"\s+", "", raw or "")


def parse_hourly_max(row: Dict[str, str]) -> float:
    try:
        return float(deF(row.get("hourly_max", "0")).strip() or 0.0)
    except Exception:
        return 0.0


def parse_budget_top(row: Dict[str, str]) -> int:
    field = deF(row.get("tags_budget", ""))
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


def is_ai_related(row: Dict[str, str]) -> bool:
    subj = deF(row.get("subject", "")).lower()
    tags_ai = deF(row.get("tags_ai", "")).lower()
    return any(k in subj for k in AI_KEYWORDS) or bool(tags_ai.strip())


def is_likely_open(row: Dict[str, str]) -> bool:
    subj = deF(row.get("subject", "")).lower()
    if any(k in subj for k in CLOSED_HINTS):
        return False
    if any(k in subj for k in OPEN_HINTS):
        return True
    # default to true for notifications without explicit closed signals
    return True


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


def normalized_pay_value(hourly: float, budget: int) -> float:
    # Compare hourly vs budget by normalizing budget to thousands
    # e.g., $50/hr => 50 ; $50,000 budget => 50,000/1000 => 50
    return max(hourly, (budget / 1000.0) if budget > 0 else 0.0)


def main() -> int:
    outputs_dir = os.path.join(os.getcwd(), "outputs")
    all_csvs = sorted(glob.glob(os.path.join(outputs_dir, "upwork_email_search_*.csv")))
    if not all_csvs:
        print("No outputs found.")
        return 0

    rows: List[Dict[str, str]] = []
    seen: set = set()
    for path in all_csvs:
        with open(path, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for r in reader:
                uid = deF(r.get("uid", "")).strip()
                key = uid or (deF(r.get("subject", "")) + deF(r.get("date", "")))
                if key in seen:
                    continue
                seen.add(key)
                if not is_ai_related(r):
                    continue
                if not is_likely_open(r):
                    continue
                rows.append(r)

    # Rank by normalized pay
    ranked: List[Tuple[float, Dict[str, str]]] = []
    for r in rows:
        hourly = parse_hourly_max(r)
        budget = parse_budget_top(r)
        score = normalized_pay_value(hourly, budget)
        ranked.append((score, r))

    ranked.sort(key=lambda x: x[0], reverse=True)
    top2 = [r for _, r in ranked[:2]]

    # IMAP link extraction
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

    def link_for(r: Dict[str, str]) -> str:
        if not mail:
            return ""
        uid = deF(r.get("uid", "")).strip()
        if not uid:
            return ""
        try:
            msg = fetch_message_by_uid(mail, uid)
            body = extract_text_from_email(msg)
            return find_first_url(body)
        except Exception:
            return ""

    out_path = os.path.join(outputs_dir, "top2_highest_pay_ai_all.csv")
    fieldnames = [
        "score", "date", "from", "subject", "tags_ai", "tags_enterprise", "tags_upwork", "tags_budget",
        "tags_role", "tags_hourly", "hourly_max", "uid", "link"
    ]
    with open(out_path, "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for r in top2:
            row = dict(r)
            row["link"] = link_for(r)
            writer.writerow(row)

    if mail:
        try:
            mail.logout()
        except Exception:
            pass

    print(out_path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())






