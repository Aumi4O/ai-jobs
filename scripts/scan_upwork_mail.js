import 'dotenv/config';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import fs from 'fs';
import path from 'path';

let scoreOffer;
try { ({ scoreOffer } = await import('../dist/packages/scorer/src/index.js')); } catch {
  scoreOffer = ({ title = '', text = '', budget = 0 }) => {
    const t = `${title}\n${text}`.toLowerCase();
    let s = 0; const reasons = [];
    if (/fashion|beauty|luxury|lookbook|campaign|editorial/.test(t)) { s += 25; reasons.push('Fashion/beauty'); }
    if (/(midjourney|genai|ai image|ai video|stable diffusion|runway|sora|gen-3|luma|pika|comfyui|kling|veo)/.test(t)) { s += 25; reasons.push('GenAI match'); }
    if (budget >= 300 && budget < 1000) { s += 10; reasons.push('Budget ≥ $300'); }
    if (budget >= 1000 && budget < 3000) { s += 25; reasons.push('Budget ≥ $1k'); }
    if (budget >= 3000) { s += 35; reasons.push('Budget ≥ $3k'); }
    return { total: Math.min(100, Math.max(0, s)), reasons };
  };
}

function extractJobLink(html = '', text = ''){
  // Prefer HTML anchor hrefs
  const links = new Set();
  const htmlStr = String(html || '');
  const textStr = String(text || '');
  const aRe = /<a [^>]*href=["']([^"']+)["'][^>]*>/gi; let a;
  while ((a = aRe.exec(htmlStr))) { links.add(a[1]); }
  const urlRe = /(https?:\/\/[^\s"'><]+)/gi; let m;
  while ((m = urlRe.exec(htmlStr))) { links.add(m[1]); }
  while ((m = urlRe.exec(textStr))) { links.add(m[1]); }
  const upwork = Array.from(links).filter(u => /upwork\.com\//i.test(u)).map(u => u.replace(/[)\].,]$/, ''));
  const prefer = upwork.find(u => /upwork\.com\/(jobs?|ab\/proposals\/job|job)/i.test(u));
  return prefer || upwork[0] || '';
}

async function main(){
  const client = new ImapFlow({
    host: process.env.IMAP_HOST,
    port: Number(process.env.IMAP_PORT || 993),
    secure: (process.env.IMAP_SECURE || 'true') === 'true',
    auth: { user: process.env.IMAP_USER, pass: (process.env.IMAP_PASS || '').replace(/[\s\u00A0]+/g,'') },
  });
  await client.connect();
  await client.mailboxOpen('INBOX');
  // Search recent Upwork mails
  const since = new Date(Date.now() - 1*24*60*60*1000);
  const range = `1:*`;
  const out = [];
  for await (const msg of client.fetch(range, { envelope: true, source: true })){
    const from = (msg.envelope.from || []).map(x=>x.address || '').join(',');
    const subj = msg.envelope.subject || '';
    // Date filter: only keep messages from the last 1 day
    const msgDate = msg.envelope.date ? new Date(msg.envelope.date) : null;
    if (msgDate && msgDate < since) continue;
    if (!/upwork/i.test(from) && !/upwork/i.test(subj)) continue;
    const parsed = await simpleParser(msg.source);
    const text = (parsed.text || '').slice(0, 5000);
    const url = extractJobLink(parsed.html || '', parsed.text || '');
    if (!url) continue;
    const body = `${subj}\n${text}`;
    const score = scoreOffer({ title: subj, text: body, budget: 0 });
    out.push({ date: msg.envelope.date, from, subject: subj, url, score: score.total, reasons: score.reasons });
  }
  await client.logout();
  out.sort((a,b)=> b.score - a.score);
  console.log(out);
  const savePath = path.join(process.cwd(), 'data', 'upwork_mail_scored.json');
  fs.writeFileSync(savePath, JSON.stringify(out, null, 2));
  console.log('Saved to', savePath);
}

main().catch(e=>{ console.error(e); process.exit(1); });
