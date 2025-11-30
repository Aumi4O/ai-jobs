import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { request } from 'undici';

// ---------- Utils ----------
function readJson(p){ return JSON.parse(fs.readFileSync(p,'utf8')); }
function writeJson(p, data){ fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(data, null, 2)); }
function hostOf(u){ try{ return new URL(u).hostname.replace(/^www\./,''); } catch { return ''; } }
function rootDomain(h){ const parts=(h||'').toLowerCase().split('.'); return parts.length<=2 ? (h||'') : parts.slice(-2).join('.'); }
function sleep(ms){ return new Promise(r=>setTimeout(r, ms)); }

const PLATFORM_DOMAINS = new Set([
  'mediabistro.com','workable.com','greenhouse.io','lever.co','smartrecruiters.com','recruitee.com','myworkdayjobs.com','workday.com','ashbyhq.com','bamboohr.com','jobvite.com','aiartistjobs.co','google.com','sentry.io'
]);
const SOCIAL_DOMAINS = new Set(['linkedin.com','twitter.com','x.com','facebook.com','instagram.com','youtube.com','tiktok.com']);

function sanitizeCompanyName(name){ return (name||'').toLowerCase().replace(/&/g,'and').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim(); }

// ---------- Serper ----------
async function serperSearch(query){
  const key = process.env.SERPER_API_KEY || '';
  if (!key) throw new Error('Missing SERPER_API_KEY');
  const res = await request('https://google.serper.dev/search', {
    method: 'POST',
    headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: query, num: 10, autocorrect: true })
  });
  if (res.statusCode >= 400) throw new Error(`Serper ${res.statusCode}`);
  const json = await res.body.json();
  return json;
}

function pickOfficialDomain(companyName, serperResult){
  const target = sanitizeCompanyName(companyName).replace(/\s+/g,'');
  const items = (serperResult.organic || []).concat(serperResult.knowledgeGraph ? [{ link: serperResult.knowledgeGraph.website }] : []).filter(Boolean);
  for (const it of items){
    const link = it.link || it;
    if (!link) continue;
    const h = hostOf(link);
    const rd = rootDomain(h);
    if (!rd || PLATFORM_DOMAINS.has(rd) || SOCIAL_DOMAINS.has(rd)) continue;
    if (rd.includes(target)) return rd;
  }
  for (const it of items){
    const link = it.link || it;
    if (!link) continue;
    const rd = rootDomain(hostOf(link));
    if (rd && !PLATFORM_DOMAINS.has(rd) && !SOCIAL_DOMAINS.has(rd)) return rd;
  }
  return '';
}

async function fetchHtml(url){
  try{
    const res = await request(url, { headers: { 'user-agent': 'ai-jobs/1.0' }, maxRedirections: 3, headersTimeout: 10000, bodyTimeout: 10000 });
    if (res.statusCode >= 400) return '';
    return await res.body.text();
  }catch{ return ''; }
}

function extractEmailsFromHtml(html){
  const emails = new Set();
  if (!html) return [];
  const mailtoRe = /mailto:([^"'\s>#?]+)/gi; let mt; while ((mt = mailtoRe.exec(html))) { try { emails.add(decodeURIComponent(mt[1])); } catch { emails.add(mt[1]); } }
  const re = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi; let m; while ((m = re.exec(html))) emails.add(m[0]);
  return Array.from(emails);
}

function scoreDepartment(localPart){
  const lp = (localPart||'').toLowerCase();
  if (/recruit|talent|acquire|hr|people|careers|jobs/.test(lp)) return { dept: 'talent', score: 1 };
  if (/creative|design|art|studio|content|marketing|brand/.test(lp)) return { dept: 'creative', score: 2 };
  if (/hello|info|contact|team|office|admin|support/.test(lp)) return { dept: 'general', score: 3 };
  return { dept: 'unknown', score: 4 };
}

async function findCompanyEmails(companyName){
  const search = await serperSearch(companyName);
  const domain = pickOfficialDomain(companyName, search);
  const pages = [
    `https://${domain}/`,
    `https://${domain}/contact`,
    `https://${domain}/careers`,
    `https://${domain}/jobs`,
    `https://${domain}/about`,
    `https://${domain}/team`
  ];
  const emails = new Map();
  for (const p of pages){
    const html = await fetchHtml(p);
    const found = extractEmailsFromHtml(html).filter(e => (e.split('@')[1]||'').toLowerCase().endsWith(domain));
    for (const e of found){
      const lp = (e.split('@')[0]||'');
      const meta = scoreDepartment(lp);
      const prev = emails.get(e);
      if (!prev || meta.score < prev.score){ emails.set(e, { ...meta, source: p }); }
    }
    await sleep(250);
  }
  // If none found, construct fallbacks
  const results = Array.from(emails.entries()).map(([email, meta]) => ({ email, dept: meta.dept, source: meta.source }));
  const fallbacks = [ 'hr', 'careers', 'jobs', 'talent', 'hello', 'contact' ].map(lp => `${lp}@${domain}`);
  for (const e of fallbacks){ if (!results.find(r => r.email.toLowerCase() === e)) results.push({ email: e, dept: scoreDepartment(e.split('@')[0]).dept, source: 'fallback' }); }
  return { domain, emails: results.slice(0,5) };
}

function inferCompanyFromOffer(offer){
  const t = offer.title || '';
  const m = t.match(/\bat\s+([A-Za-z0-9&.\- ]{2,})/i);
  if (m) return m[1].replace(/\s+Job.*$/i,'').trim();
  const h = hostOf(offer.url||'');
  const base = (h||'').replace(/^www\./,'').split('.')[0];
  return base.charAt(0).toUpperCase()+base.slice(1);
}

async function main(){
  const src = process.env.OFFERS_SOURCE || 'store';
  const q = (process.env.Q || '').toLowerCase();
  const hostFilter = (process.env.HOST_FILTER || '').toLowerCase();
  const limit = Math.max(1, Number(process.env.LIMIT || '10')||10);
  const outPath = process.env.OUT_PATH || 'data/applications/company_emails.json';

  let offers = [];
  if (src === 'store'){
    const store = readJson('data/store.json');
    offers = Object.values(store.offers||{});
  } else {
    const forms = readJson('data/applications/forms.json');
    offers = forms;
  }
  offers = offers.filter(o => (o && (o.url || o.id))).map(o => ({
    id: o.id || o.url,
    url: o.url || (o.id || ''),
    title: o.title || o.position || '',
  }));
  if (q) offers = offers.filter(o => ((o.title||'').toLowerCase().includes(q) || (o.url||'').toLowerCase().includes(q)));
  if (hostFilter) offers = offers.filter(o => hostOf(o.url).includes(hostFilter));

  const selected = offers.slice(0, limit);
  const results = [];
  for (const o of selected){
    const company = inferCompanyFromOffer(o);
    try{
      const { domain, emails } = await findCompanyEmails(company);
      results.push({ id: o.id, title: o.title, url: o.url, company, domain, emails });
      console.log('Found:', company, '→', domain, emails.map(e=>e.email).join(', '));
    }catch(e){
      results.push({ id: o.id, title: o.title, url: o.url, company, domain: '', emails: [], error: String(e?.message||e) });
      console.log('Failed:', company, String(e?.message||e));
    }
    await sleep(400);
  }
  writeJson(outPath, results);
  console.log('Saved', results.length, 'items to', outPath);
}

main().catch(e=>{ console.error(e); process.exit(1); });



