#!/usr/bin/env python3
import csv
import os
import smtplib
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.mime.base import MIMEBase
from email import encoders
from typing import List


def read_env(name: str, default: str = "") -> str:
    v = os.environ.get(name)
    return v if v is not None else default


def normalize_password(pw: str) -> str:
    return (pw or "").replace("\u00a0", " ").replace("\xa0", " ").replace(" ", "")


def summarize_top(csv_path: str, max_rows: int = 10) -> List[str]:
    lines: List[str] = []
    if not os.path.exists(csv_path):
        return lines
    with open(csv_path, "r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for i, r in enumerate(reader):
            if i >= max_rows:
                break
            subject = (r.get("subject") or "").replace("\n", " ").strip()
            link = (r.get("link") or "").strip()
            hourly = r.get("hourly_max", "")
            budget = r.get("tags_budget", "")
            lines.append(f"- {subject}{' — ' + link if link else ''}{' — $' + hourly + '/hr' if hourly else ''}{' — budget ' + budget if budget else ''}")
    return lines


def attach_file(msg: MIMEMultipart, path: str) -> None:
    if not os.path.exists(path):
        return
    part = MIMEBase('application', 'octet-stream')
    with open(path, 'rb') as f:
        part.set_payload(f.read())
    encoders.encode_base64(part)
    part.add_header('Content-Disposition', f'attachment; filename="{os.path.basename(path)}"')
    msg.attach(part)


def main() -> int:
    smtp_host = read_env('SMTP_HOST', 'smtp.gmail.com')
    smtp_port = int(read_env('SMTP_PORT', '465') or 465)
    smtp_secure = read_env('SMTP_SECURE', 'true').lower() in ('1', 'true', 'yes')
    smtp_user = read_env('SMTP_USER')
    smtp_pass = normalize_password(read_env('SMTP_PASS'))
    smtp_from = read_env('SMTP_FROM', smtp_user)
    smtp_to = read_env('SMTP_TO')

    if not (smtp_host and smtp_user and smtp_pass and smtp_from and smtp_to):
        print('Missing SMTP configuration environment variables.')
        return 2

    outputs = os.path.join(os.getcwd(), 'outputs')
    best_today = os.path.join(outputs, 'best_offers_pay_quality_today.csv')
    top2_highpay = os.path.join(outputs, 'top2_highest_pay_ai_all.csv')
    top2_highest_hourly = os.path.join(outputs, 'top2_highest_earnings_hourly_ai_all.csv')

    summary_lines: List[str] = []
    summary_lines.append('Top offers (pay + quality today):')
    summary_lines += summarize_top(best_today, max_rows=10)
    summary_lines.append('')
    summary_lines.append('Top 2 highest-pay AI (budget-weighted):')
    summary_lines += summarize_top(top2_highpay, max_rows=2)
    summary_lines.append('')
    summary_lines.append('Top 2 highest-earnings (hourly):')
    summary_lines += summarize_top(top2_highest_hourly, max_rows=2)

    subject = 'AI Alerts – Best Offers & Highest Earnings'
    body_text = 'Here are the latest AI job opportunities from email alerts:\n\n' + '\n'.join(summary_lines) + '\n\n— Automated report'

    msg = MIMEMultipart()
    msg['From'] = smtp_from
    msg['To'] = smtp_to
    msg['Subject'] = subject
    msg.attach(MIMEText(body_text, 'plain', 'utf-8'))

    attach_file(msg, best_today)
    attach_file(msg, top2_highpay)
    attach_file(msg, top2_highest_hourly)

    if smtp_secure and smtp_port == 465:
        server = smtplib.SMTP_SSL(smtp_host, smtp_port)
    else:
        server = smtplib.SMTP(smtp_host, smtp_port)
        if smtp_secure:
            server.starttls()
    try:
        server.login(smtp_user, smtp_pass)
        server.sendmail(smtp_from, [smtp_to], msg.as_string())
    finally:
        try:
            server.quit()
        except Exception:
            pass

    print(f"Sent to {smtp_to}")
    return 0


if __name__ == '__main__':
    raise SystemExit(main())








