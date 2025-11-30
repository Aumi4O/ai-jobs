import 'dotenv/config';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import OpenAI from 'openai';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

const STATE_PATH = path.join(process.cwd(), 'data', 'upwork_imap_state.json');

function readState() {
  try { return JSON.parse(fs.readFileSync(STATE_PATH, 'utf8')); } catch { return { lastUid: 0 }; }
}
function writeState(s) {
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(s, null, 2));
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function extractJobLink(html = '', text = '') {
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

function scoreOffer(subj = '', body = '') {
  const t = `${subj}\n${body}`.toLowerCase();
  let s = 0; const reasons = [];
  if (/fashion|beauty|luxury|lookbook|campaign|editorial/.test(t)) { s += 20; reasons.push('Fashion/beauty'); }
  if (/(midjourney|genai|ai image|ai video|stable diffusion|runway|sora|gen-3|luma|pika|comfyui|kling|veo)/.test(t)) { s += 25; reasons.push('GenAI match'); }
  if (/(retainer|ongoing|monthly)/.test(t)) { s += 10; reasons.push('Retainer'); }
  return { total: Math.min(100, Math.max(0, s)), reasons };
}

function spawnApply({ url, coverLetter, bid }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, JOB_URL: url, COVER_LETTER: coverLetter || '', BID: String(bid || 0) };
    const child = spawn('node', ['scripts/upwork_apply.js'], { env });
    let out = '', err = '';
    child.stdout.on('data', d => { out += d.toString(); });
    child.stderr.on('data', d => { err += d.toString(); });
    child.on('exit', code => {
      if (code === 0) resolve(out || 'ok'); else reject(new Error(err || `exit ${code}`));
    });
  });
}

function buildCoverLetter(subject = '') {
  const site1 = process.env.PROFILE_WEBSITE || 'https://aifashionartists.com';
  const site2 = process.env.PROFILE_WEBSITE_2 || 'https://aumifour.com';
  const email = process.env.PROFILE_EMAIL || '';
  const phone = process.env.PROFILE_PHONE || '';
  const body = [
    `Hi there,`,
    '',
    `I create on-brand AI image and video for ads, socials, and lookbooks—fast.`,
    '',
    `Why it works`,
    `• Brand‑true looks guided by references & controls`,
    `• Speed: ideas → deliverables in hours, not weeks`,
    `• Clean handoff: specs, versions, prompt logs, license‑safe`,
    '',
    `Happy to do a paid 1–2‑shot test for this brief. Portfolio and reel below.`,
    '',
    `Olga Vasilevsky`,
    `Portfolio: ${site1}`,
    `Reel/Work: ${site2}`,
    `${email}${phone ? ` · ${phone}` : ''}`
  ].join('\n');
  return body;
}

async function processNewEmails(client, lastUid) {
  await client.mailboxOpen(process.env.IMAP_MAILBOX || 'INBOX');
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const uids = await client.search({ since });
  const newUids = uids.filter(uid => uid > lastUid).slice(-100);
  const results = [];
  for (const uid of newUids) {
    try {
      const dl = await client.download(uid);
      const parsed = await simpleParser(dl.content);
      const subj = parsed.subject || '';
      const from = parsed.from?.text || '';
      if (!/upwork/i.test(subj) && !/upwork/i.test(from)) continue;
      const url = extractJobLink(parsed.html || '', parsed.text || '');
      const textOnly = (parsed.text || '').replace(/\s+/g, ' ').trim();
      const body = `${subj}\n${textOnly.slice(0, 4000)}`;
      const sc = scoreOffer(subj, body);
      results.push({ uid, subj, url, score: sc.total, snippet: textOnly.slice(0, 1200) });
    } catch {}
  }
  return results.sort((a, b) => a.uid - b.uid);
}

async function main() {
  const state = readState();
  const client = new ImapFlow({
    host: process.env.IMAP_HOST,
    port: Number(process.env.IMAP_PORT || 993),
    secure: (process.env.IMAP_SECURE || 'true') === 'true',
    auth: { user: process.env.IMAP_USER, pass: (process.env.IMAP_PASS || '').replace(/[\s\u00A0]+/g, '') },
  });
  await client.connect();
  console.log('Upwork IMAP listener: connected');
  try {
    let lastUid = Number(state.lastUid || 0) || 0;
    while (true) {
      const list = await processNewEmails(client, lastUid);
      for (const item of list) {
        if (!item.url) { lastUid = item.uid; continue; }
        // Heuristic threshold
        if (item.score < Number(process.env.APPLY_MIN_SCORE || '40')) { lastUid = item.uid; continue; }
        const bid = Number(process.env.DEFAULT_BID || '0') || 0;
        let letter = buildCoverLetter(item.subj);
        if (process.env.OPENAI_API_KEY) {
          try {
            letter = await generateCoverLetterLLM({ subject: item.subj, snippet: item.snippet || '' });
          } catch {}
        }
        console.log('Applying to:', item.subj, item.url);
        try {
          await spawnApply({ url: item.url, coverLetter: letter, bid });
          console.log('Applied:', item.url);
        } catch (e) {
          console.log('Apply failed:', item.url, String(e?.message || e));
        }
        lastUid = item.uid;
        writeState({ lastUid });
        await sleep(2500);
      }
      await sleep(Number(process.env.IMAP_POLL_MS || '60000'));
    }
  } finally {
    await client.logout().catch(() => {});
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const required = ['IMAP_HOST', 'IMAP_USER', 'IMAP_PASS'];
  const missing = required.filter(k => !process.env[k]);
  if (missing.length) {
    console.error('Missing env:', missing.join(','));
    process.exit(1);
  }
  // Chrome profile recommended for logged-in Upwork session
  if (!process.env.CHROME_USER_DATA) {
    console.log('Tip: set CHROME_USER_DATA to your Chrome profile to reuse your Upwork session.');
  }
  main().catch(e => { console.error(e); process.exit(1); });
}

// LLM cover letter generation (OpenAI Operator-friendly):
export async function generateCoverLetterLLM({ subject, snippet }) {
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY || '' });
  const model = process.env.OPENAI_MODEL || process.env.OPENAI_OPERATOR_MODEL || 'gpt-5-chat-latest';
  const portfolio1 = process.env.PROFILE_WEBSITE || 'https://aifashionartists.com';
  const portfolio2 = process.env.PROFILE_WEBSITE_2 || 'https://aumifour.com';
  const email = process.env.PROFILE_EMAIL || '';
  const phone = process.env.PROFILE_PHONE || '';
  const sys = 'You write concise, high-impact Upwork cover letters for AI image/video creative work. Always be specific, value-led, 120–180 words, no fluff.';
  const user = [
    `Job: ${subject}`,
    snippet ? `Details: ${snippet.slice(0, 800)}` : '',
    'Constraints: 120–180 words; first 2 lines must state value and outcome; 3 crisp bullets; 1 paid test offer; end with portfolio lines.',
    `Signature lines to include at the end: Portfolio: ${portfolio1}; Reel/Work: ${portfolio2}; ${email}${phone ? ' · ' + phone : ''}`,
  ].filter(Boolean).join('\n');
  try {
    const resp = await client.responses.create({
      model,
      input: [
        { role: 'system', content: sys },
        { role: 'user', content: user },
      ],
    });
    let txt = '';
    try { // new Responses API surface
      // @ts-ignore
      txt = resp.output_text || '';
    } catch {}
    if (txt) return txt.trim();
  } catch {}
  // Fallback to template
  return buildCoverLetter(subject);
}


