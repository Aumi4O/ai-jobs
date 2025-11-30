import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { request } from 'undici';

// Optional scorer import (fallback to local logic if unavailable)
let scoreOffer;
try {
  ({ scoreOffer } = await import('../dist/packages/scorer/src/index.js'));
} catch {
  scoreOffer = ({ title = '', text = '', budget = 0, createdAt }) => {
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

// --- Utils ---
const DATA_DIR = path.join(process.cwd(), 'data');
const STORE_FILE = path.join(DATA_DIR, 'store.json');
function ensureStore(){ if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR,{recursive:true}); if (!fs.existsSync(STORE_FILE)) fs.writeFileSync(STORE_FILE, JSON.stringify({ jobs:{}, external:{}, offers:{}, proposals:{}, accounts:{} }, null, 2)); }
function readStore(){ ensureStore(); return JSON.parse(fs.readFileSync(STORE_FILE,'utf8')); }
function writeStore(data){ ensureStore(); fs.writeFileSync(STORE_FILE, JSON.stringify(data,null,2)); }
function hostOf(u){ try{ return new URL(u).hostname.replace(/^www\./,''); } catch { return ''; } }
function sleep(ms){ return new Promise(r=>setTimeout(r, ms)); }

// --- Web Scout via Serper ---
async function serperSearchMany(queries, { num = 10 }){
  const key = process.env.SERPER_API_KEY || '';
  if (!key) throw new Error('Missing SERPER_API_KEY');
  const results = [];
  for (const q of queries){
    try{
      const res = await request('https://google.serper.dev/search', {
        method: 'POST',
        headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ q, num, autocorrect: true })
      });
      if (res.statusCode >= 400) continue;
      const json = await res.body.json();
      for (const it of json.organic || []){
        results.push({
          id: it.link,
          title: it.title,
          url: it.link,
          summary: it.snippet || it.title || '',
        });
      }
    } catch {}
    await sleep(150);
  }
  return dedupeBy(results, x=>x.id).slice(0, 500);
}

function dedupeBy(arr, keyFn){ const seen=new Set(); const out=[]; for (const x of arr){ const k=keyFn(x); if (seen.has(k)) continue; seen.add(k); out.push(x);} return out; }

// --- Scoring ---
const ATS_HINTS = [ 'greenhouse.io', 'boards.greenhouse.io', 'lever.co', 'jobs.lever.co', 'workable.com', 'jobs.workable.com', 'myworkdayjobs.com', 'workday.com', 'ashbyhq.com', 'smartrecruiters.com', 'recruitee.com', 'bamboohr.com', 'jobvite.com', 'icims.com' ];
const PRESTIGE_HINTS = [
  'nike','adidas','puma','lululemon','under armour','north face','patagonia','columbia','ralph lauren','burberry','gucci','prada','versace','balenciaga','ysl','saint laurent','dior','lv','louis vuitton','hermes','cartier','tiffany','chanel','moncler','zara','h&m','sephora','loreal','estee lauder','fenty','nars','mac cosmetics','lvmh','kering','capri','richemont','tapestry','uniqlo','apple','samsung','sony','microsoft','google','meta','amazon','netflix','spotify'
];
const SENIORITY_HINTS = [ 'senior','director','lead','head','principal','manager' ];

function extractSalaryPoints(text){
  const t = (text||'').toLowerCase();
  // $130k, 130,000, 85-120k, 85k–120k
  const nums = [];
  const reK = /\$?\s*(\d{2,3})\s*[kK]/g; let m; while ((m = reK.exec(t))) nums.push(Number(m[1]) * 1000);
  const reNum = /\$?\s*(\d{2,3}[,\.]?\d{3})/g; let n; while ((n = reNum.exec(t))) nums.push(Number(n[1].replace(/[,\.]/g,'')));
  const max = nums.length ? Math.max(...nums) : 0;
  if (max >= 150000) return { pts: 35, note: `Salary ~${Math.round(max/1000)}k` };
  if (max >= 120000) return { pts: 28, note: `Salary ~${Math.round(max/1000)}k` };
  if (max >= 90000) return { pts: 20, note: `Salary ~${Math.round(max/1000)}k` };
  if (max >= 70000) return { pts: 12, note: `Salary ~${Math.round(max/1000)}k` };
  return { pts: 0, note: '' };
}

function prestigePoints(title, url){
  const t = (title||'').toLowerCase();
  const h = hostOf(url);
  let pts = 0; const reasons = [];
  if (ATS_HINTS.some(d => h.includes(d))) { pts += 10; reasons.push('Uses enterprise ATS'); }
  if (PRESTIGE_HINTS.some(k => t.includes(k))) { pts += 18; reasons.push('Brand prestige'); }
  if (SENIORITY_HINTS.some(k => t.includes(k))) { pts += 10; reasons.push('Senior/lead role'); }
  return { pts, reasons };
}

function scoreBrandOffer(it){
  const base = scoreOffer({ title: it.title, text: it.summary || '', budget: it.budget, createdAt: it.createdAt });
  const sal = extractSalaryPoints(`${it.title} ${it.summary}`);
  const pr = prestigePoints(it.title, it.url);
  const total = Math.min(100, base.total + sal.pts + pr.pts);
  const reasons = [...base.reasons];
  if (sal.note) reasons.push(sal.note);
  reasons.push(...pr.reasons);
  return { total, reasons };
}

// --- Main ---
async function main(){
  const termsRaw = process.env.TERMS || 'ai creative director,ai art director,ai creative,ai video creator,generative video,ai image designer,ai fashion creative,ai content designer,midjourney runway sora veo creative';
  const maxPerQuery = Math.max(1, Math.min(Number(process.env.NUM || '10')||10, 20));
  const topN = Math.max(1, Number(process.env.TOP || '40')||40);
  const outPath = process.env.OUT_PATH || 'data/best_offers.json';

  const terms = termsRaw.split(',').map(s=>s.trim()).filter(Boolean);
  const hosts = ATS_HINTS;
  const queries = [];
  for (const h of hosts){ for (const t of terms){ queries.push(`site:${h} ${t}`); } }
  // Add generic queries
  for (const t of terms){ queries.push(t); }

  const items = await serperSearchMany(queries, { num: maxPerQuery });
  // Score and sort
  const scored = items.map(it => ({ ...it, _score: scoreBrandOffer(it).total, _reasons: scoreBrandOffer(it).reasons }));
  scored.sort((a,b)=> b._score - a._score);
  const top = scored.slice(0, topN);

  // Save best list
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(top, null, 2));

  // Update store
  const store = readStore();
  store.offers = store.offers || {};
  let imported = 0;
  for (const it of top){
    const id = `offer:brand:${it.id}`;
    if (!store.offers[id]){
      store.offers[id] = {
        id,
        title: it.title,
        mode: 'portal',
        tags: ['web','alt','brand','prestige'],
        url: it.url,
        budget: it.budget,
        createdAt: new Date().toISOString(),
        summary: it.summary,
        score: it._score,
        reasons: it._reasons,
      };
      imported++;
    }
  }
  writeStore(store);
  console.log(`Scanned ${items.length}, saved top ${top.length} to ${outPath}, imported ${imported} new offers.`);
}

main().catch(e=>{ console.error(e); process.exit(1); });



