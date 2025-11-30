import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import nodemailer from 'nodemailer';
import { request } from 'undici';

function fileExists(p){ try{ fs.accessSync(p); return true; } catch { return false; } }
function readJson(p){ return JSON.parse(fs.readFileSync(p,'utf8')); }
function hostOf(u){ try{ return new URL(u).hostname.replace(/^www\./,''); } catch { return ''; } }
function sleep(ms){ return new Promise(r=>setTimeout(r, ms)); }

function buildTransport(){
  const passRaw = process.env.SMTP_PASS || '';
  const passTrim = passRaw.replace(/\s+/g,'');
  const opts = {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT || 465),
    secure: (process.env.SMTP_SECURE || 'true') === 'true',
    auth: { user: process.env.SMTP_USER || '', pass: passTrim || passRaw }
  };
  return nodemailer.createTransport(opts);
}

async function findEmails(url){
  try{
    const res = await request(url, { headers: { 'user-agent': 'ai-jobs-mailer/1.0' }, timeout: 10000 });
    if (res.statusCode >= 400) return [];
    const html = await res.body.text();
    const emails = new Set();
    // capture mailto links first
    const mailtoRe = /mailto:([^"'\s>#?]+)/gi;
    let mt; while ((mt = mailtoRe.exec(html))) {
      try { emails.add(decodeURIComponent(mt[1])); } catch { emails.add(mt[1]); }
    }
    // capture plain emails
    const re = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
    let m; while ((m = re.exec(html))) emails.add(m[0]);
    // heuristics: prefer non-noreply, non-generic local parts, and NOT the platform domain
    const host = hostOf(url);
    const platformRoot = (host || '').split('.').slice(-2).join('.');
    const list = Array.from(emails)
      .map(e=>e.trim())
      .filter(Boolean)
      .filter(e=>!/(noreply|no-reply|donotreply|hello|support|admin)/i.test(e.split('@')[0]||''));
    const notPlatform = list.filter(e => !((e.split('@')[1]||'').toLowerCase().endsWith(platformRoot.toLowerCase())));
    const cleaned = (notPlatform.length ? notPlatform : list)
      .filter(e => !/your@email\.com/i.test(e))
      .filter(e => { const d=(e.split('@')[1]||'').toLowerCase(); return !/(example\.com|email\.com)$/.test(d); });
    return cleaned.slice(0,3);
  }catch{ return []; }
}

async function main(){
  const formsPath = process.env.FORMS_PATH || 'data/applications/forms.json';
  if (!fileExists(formsPath)) { console.error('No forms.json found at', formsPath); process.exit(1); }
  let items = readJson(formsPath);
  const hostFilter = process.env.LETTER_HOST || '';
  if (hostFilter) items = items.filter(it => hostOf(it.url) === hostFilter);

  const from = process.env.SMTP_FROM || process.env.PROFILE_EMAIL || '';
  const fallbackTo = process.env.SMTP_TO || process.env.PROFILE_EMAIL || '';
  const resumePath = process.env.PROFILE_RESUME_PATH && fileExists(process.env.PROFILE_RESUME_PATH) ? process.env.PROFILE_RESUME_PATH : '';
  const headshotPath = '';
  const transport = buildTransport();

  let sent = 0;
  for (const it of items){
    const toList = await findEmails(it.url);
    const to = (toList.length ? toList : [fallbackTo]).filter(Boolean).join(',');
    if (!to) { console.log('Skip (no recipient):', it.title || it.url); continue; }
    const subject = it.email_subject || `Application — ${it.title || hostOf(it.url)}`;
    const text = `${it.email_body || ''}\n\nLink: ${it.url}`.trim();
    const attachments = [];
    if (resumePath) attachments.push({ filename: path.basename(resumePath), path: resumePath });
    // headshot intentionally omitted per user request
    try{
      await transport.sendMail({ from, to, subject, text, replyTo: from, attachments });
      sent++;
      console.log('Sent:', subject, '→', to);
    }catch(e){
      console.log('Failed to send:', subject, String(e?.message||e));
    }
    await sleep(800);
  }
  console.log(`Done. Sent ${sent}/${items.length}.`);
}

main().catch(e=>{ console.error(e); process.exit(1); });


