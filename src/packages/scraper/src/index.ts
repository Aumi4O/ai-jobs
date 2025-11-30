import { request } from 'undici';

export interface ScrapeOptions {
  queries: string[];
  minBudget: number;
  pages?: number;
  delayMs?: number;
  cookie?: string;
}

export interface ScrapedJob {
  id: string;
  title: string;
  url: string;
  description?: string;
  budget?: number;
}

function sleep(ms: number): Promise<void> { return new Promise(r => setTimeout(r, ms)); }

function extractNextData(html: string): any | null {
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch { return null; }
}

function deepFindJobs(obj: any): any[] {
  const results: any[] = [];
  const stack = [obj];
  while (stack.length) {
    const cur = stack.pop();
    if (!cur) continue;
    if (Array.isArray(cur)) {
      for (const it of cur) stack.push(it);
      continue;
    }
    if (typeof cur === 'object') {
      const keys = Object.keys(cur);
      // Heuristic: arrays under keys like items, results, jobs
      for (const k of keys) {
        const v = cur[k];
        if (Array.isArray(v)) {
          const looksLikeJobs = v.some((x: any) => x && (x.title || x.jobTitle) && (x.url || x.jobUrl));
          if (looksLikeJobs) results.push(...v);
        } else if (v && typeof v === 'object') {
          stack.push(v);
        }
      }
    }
  }
  return results;
}

function normalizeJob(raw: any): ScrapedJob | null {
  const title = String(raw.title || raw.jobTitle || '').trim();
  const url = String(raw.url || raw.jobUrl || '').trim();
  const id = String(raw.id || raw.jobId || url || '')
    .replace(/\/$/, '')
    .split('/')
    .pop() || '';
  if (!title || !url) return null;
  const desc = raw.description || raw.jobDescription || undefined;
  const budget = [raw.budget, raw.initialBudget, raw.price, raw.amount]
    .map((v: any) => (v == null ? undefined : Number(v)))
    .find((n: number | undefined) => typeof n === 'number' && !Number.isNaN(n));
  return { id, title, url, description: desc, budget };
}

export async function scrapeUpworkSearch(opts: ScrapeOptions): Promise<ScrapedJob[]> {
  const pages = Math.max(1, Math.min(opts.pages || 1, 10));
  const delay = Math.max(200, Math.min(opts.delayMs || 1200, 5000));
  const all: ScrapedJob[] = [];
  for (const q of opts.queries) {
    for (let p = 1; p <= pages; p++) {
      const url = `https://www.upwork.com/nx/search/jobs/?q=${encodeURIComponent(q)}&sort=recency&page=${p}`;
      const res = await request(url, {
        method: 'GET',
        headers: {
          'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X) AppleWebKit/537.36 Chrome/124 Safari/537.36',
          'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'accept-language': 'en-US,en;q=0.9',
          ...(opts.cookie ? { cookie: opts.cookie } : {}),
        },
      });
      const html = await res.body.text();
      const next = extractNextData(html);
      if (!next) { await sleep(delay); continue; }
      const jobsRaw = deepFindJobs(next);
      for (const jr of jobsRaw) {
        const j = normalizeJob(jr);
        if (!j) continue;
        if (opts.minBudget && (j.budget || 0) < opts.minBudget) continue;
        all.push(j);
      }
      await sleep(delay);
    }
  }
  // Deduplicate by url
  const seen = new Set<string>();
  const unique: ScrapedJob[] = [];
  for (const j of all) {
    if (seen.has(j.url)) continue;
    seen.add(j.url);
    unique.push(j);
  }
  return unique;
}

export async function scrapeUpworkUrl(url: string, cookie?: string): Promise<ScrapedJob[]> {
  const res = await request(url, {
    method: 'GET',
    headers: {
      'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X) AppleWebKit/537.36 Chrome/124 Safari/537.36',
      'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'accept-language': 'en-US,en;q=0.9',
      ...(cookie ? { cookie } : {}),
    },
  });
  const html = await res.body.text();
  const next = extractNextData(html);
  if (!next) return [];
  const jobsRaw = deepFindJobs(next);
  const out: ScrapedJob[] = [];
  for (const jr of jobsRaw) {
    const j = normalizeJob(jr);
    if (j) out.push(j);
  }
  // Deduplicate by url
  const seen = new Set<string>();
  const unique: ScrapedJob[] = [];
  for (const j of out) { if (!seen.has(j.url)) { seen.add(j.url); unique.push(j); } }
  return unique;
}


