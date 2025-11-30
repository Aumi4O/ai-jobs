import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import nodemailer from 'nodemailer';
import { request } from 'undici';

function fileExists(p){ try{ fs.accessSync(p); return true; } catch { return false; } }
function hostOf(u){ try{ return new URL(u).hostname.replace(/^www\./,''); } catch { return ''; } }
function rootDomain(h){ const parts=(h||'').toLowerCase().split('.'); if (parts.length<=2) return h||''; return parts.slice(-2).join('.'); }
function sleep(ms){ return new Promise(r=>setTimeout(r, ms)); }

function buildTransport(){
  const passRaw = process.env.SMTP_PASS || '';
  const passTrim = passRaw.replace(/[\s\u00A0]+/g,'');
  const opts = {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT || 465),
    secure: (process.env.SMTP_SECURE || 'true') === 'true',
    auth: { user: process.env.SMTP_USER || '', pass: passTrim || passRaw }
  };
  return nodemailer.createTransport(opts);
}

async function fetchHtml(url){
  try{
    const res = await request(url, { headers: { 'user-agent': 'ai-jobs/1.0' }, maxRedirections: 3, headersTimeout: 15000, bodyTimeout: 15000 });
    if (res.statusCode >= 400) return '';
    return await res.body.text();
  }catch{ return ''; }
}

function extractEmails(html){
  const emails = new Set();
  if (!html) return [];
  const mailtoRe = /mailto:([^"'\s>#?]+)/gi; let mt; while ((mt = mailtoRe.exec(html))) { try { emails.add(decodeURIComponent(mt[1])); } catch { emails.add(mt[1]); } }
  const re = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi; let m; while ((m = re.exec(html))) emails.add(m[0]);
  return Array.from(emails);
}

function extractExternalLinks(html, baseHost){
  if (!html) return [];
  const hrefs = new Set();
  const re = /href=["']([^"']+)["']/gi; let m; while ((m = re.exec(html))) {
    const u = m[1];
    if (!/^https?:/i.test(u)) continue;
    const h = hostOf(u);
    if (!h || h === baseHost) continue;
    hrefs.add(u);
  }
  return Array.from(hrefs);
}

function guessDomainsFromCompany(company){
  const cleaned = (company||'').toLowerCase().replace(/&/g,'and').replace(/[^a-z0-9]/g,'');
  const guesses = [ `${cleaned}.com`, `${cleaned}.ai`, `${cleaned}.io`, `${cleaned}.co` ];
  return guesses;
}

async function resolveCompanyDomain({ companyName, listingUrl, listingHtml }){
  const baseHost = hostOf(listingUrl);
  const platformBlock = new Set(['mediabistro.com','workable.com','greenhouse.io','lever.co','smartrecruiters.com','recruitee.com','myworkdayjobs.com','workday.com','ashbyhq.com','bamboohr.com','jobvite.com','google.com','sentry.io']);
  const candidates = new Set();
  const envGuess = (process.env.COMPANY_DOMAIN||'').toLowerCase().replace(/^https?:\/\//,'').replace(/^www\./,'');
  if (envGuess) candidates.add(envGuess);
  for (const g of guessDomainsFromCompany(companyName||'')) candidates.add(g);
  const links = extractExternalLinks(listingHtml, baseHost);
  for (const link of links){
    const h = hostOf(link);
    const rd = rootDomain(h);
    if (!platformBlock.has(rd)) candidates.add(rd);
  }
  // Try verify candidates by requesting homepage
  for (const rd of candidates){
    const url = `https://${rd}`;
    try{
      const res = await request(url, { headers: { 'user-agent': 'ai-jobs/1.0' }, maxRedirections: 2, headersTimeout: 8000, bodyTimeout: 8000 });
      if (res.statusCode && res.statusCode < 500) return rd;
    }catch{}
  }
  return '';
}

async function findCompanyEmails(companyDomain){
  if (!companyDomain) return [];
  const pages = [`https://${companyDomain}/`, `https://${companyDomain}/contact`, `https://${companyDomain}/careers`, `https://${companyDomain}/about`, `https://${companyDomain}/team`];
  const emails = new Set();
  for (const p of pages){
    const html = await fetchHtml(p);
    for (const e of extractEmails(html)){
      const d = (e.split('@')[1]||'').toLowerCase();
      if (d.endsWith(companyDomain.toLowerCase())) emails.add(e);
    }
    await sleep(300);
  }
  // Prefer talent-related local parts
  const prioritized = Array.from(emails).sort((a,b)=>{
    const score = (x)=>(/(hr|talent|recruit|career|jobs|creative|studio|hello|contact)/i.test(x.split('@')[0])?0:1);
    return score(a)-score(b);
  });
  // Fallback addresses
  const fallbacks = [ `hr@${companyDomain}`, `careers@${companyDomain}`, `jobs@${companyDomain}`, `talent@${companyDomain}`, `hello@${companyDomain}`, `contact@${companyDomain}` ];
  const result = prioritized.concat(fallbacks).filter((v,i,arr)=>arr.indexOf(v)===i);
  return result;
}

function buildShortEmail({ company, title }){
  const portfolio1 = process.env.PROFILE_WEBSITE || 'https://aifashionartists.com';
  const portfolio2 = process.env.PROFILE_WEBSITE_2 || 'https://aumifour.com';
  const name = 'Olga Vasilevsky';
  const email = process.env.PROFILE_EMAIL || process.env.SMTP_FROM || '';
  const phone = process.env.PROFILE_PHONE || '';
  const subject = `Application — ${title} at ${company}`;
  const lines = [
    `Hi ${company} Team,`,
    '',
    `You want creative that stops the scroll and lifts results. I build on‑brand AI image + video for fashion/product ads and socials—fast.`,
    '',
    `Why it works`,
    `• Brand‑true looks guided by references & controls`,
    `• Speed: ideas → deliverables in hours, not weeks`,
    `• Clean handoff: specs, versions, prompt logs, license‑safe`,
    '',
    `I can produce a paid 1–2‑shot test for ${company} within 24 hours. Portfolio and reel below. May I send two ${company}‑styled samples today?`,
    '',
    `${name}`,
    `Portfolio: ${portfolio1}`,
    `Reel/Work: ${portfolio2}`,
    `${email}${phone?` · ${phone}`:''}`
  ];
  return { subject, text: lines.join('\n') };
}

async function main(){
  const listingUrl = process.env.JOB_URL || '';
  const company = process.env.COMPANY_NAME || '';
  const title = process.env.JOB_TITLE || '';
  if (!listingUrl || !company || !title){
    console.error('Missing env: JOB_URL, COMPANY_NAME, JOB_TITLE');
    process.exit(1);
  }
  const from = process.env.SMTP_FROM || process.env.PROFILE_EMAIL || '';
  const resumePath = process.env.PROFILE_RESUME_PATH && fileExists(process.env.PROFILE_RESUME_PATH) ? process.env.PROFILE_RESUME_PATH : '';
  if (!from){ console.error('Missing SMTP_FROM/PROFILE_EMAIL'); process.exit(1); }

  const listingHtml = await fetchHtml(listingUrl);
  const domain = await resolveCompanyDomain({ companyName: company, listingUrl, listingHtml });
  const emails = await findCompanyEmails(domain);
  if (!emails.length){ console.error('No company emails found; aborting to avoid platform addresses. Domain:', domain||'(none)'); process.exit(2); }

  const { subject, text } = buildShortEmail({ company, title });
  const transport = buildTransport();
  const attachments = [];
  if (resumePath) attachments.push({ filename: path.basename(resumePath), path: resumePath });

  let sent = 0;
  for (const to of emails){
    try{
      await transport.sendMail({ from, to, subject, text, replyTo: from, attachments });
      sent++;
      console.log('Sent:', subject, '→', to);
      await sleep(500);
    }catch(e){ console.log('Failed:', to, String(e?.message||e)); }
  }
  console.log(`Done. Sent ${sent}/${emails.length}.`);
}

main().catch(e=>{ console.error(e); process.exit(1); });


