import { request } from 'undici';
import OpenAI from 'openai';

export interface WebScanOptions {
  queries: string[];
  maxPerQuery: number;
  minBudget: number;
  serperApiKey: string;
  openaiApiKey?: string;
}

export interface WebOpportunity {
  id: string;
  title: string;
  url: string;
  summary: string;
  budget?: number;
  source: string;
}

async function serperSearch(apiKey: string, query: string, num: number) {
  const res = await request('https://google.serper.dev/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiKey },
    body: JSON.stringify({ q: query, num }),
  });
  if (res.statusCode >= 400) throw new Error(`Serper error ${res.statusCode}`);
  const text = await res.body.text();
  const json: any = JSON.parse(text);
  return (json.organic || []) as Array<{ title: string; link: string; snippet?: string }>;
}

function stripHtml(html: string, maxLen: number = 12000): string {
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');
  return cleaned.slice(0, maxLen);
}

async function summarize(openai: OpenAI | null, title: string, url: string, text: string) {
  // Fallback: regex budget, simple summary
  const budgetMatch = text.match(/\$\s?(\d{3,6})|\b(\d{3,6})\s?(USD|usd|dollars?)\b/);
  const budget = budgetMatch ? Number(budgetMatch[1] || budgetMatch[2]) : undefined;
  if (!openai) {
    return { title, summary: text.slice(0, 180), budget };
  }
  const sys = 'You are a research assistant. Extract concise info for AI image/video freelance opportunities.';
  const usr = `URL: ${url}\nTITLE: ${title}\nTEXT: ${text}\n\nReturn STRICT JSON with keys: title, summary (<=40 words), budget. Budget is a number in USD or 0 if not stated.`;
  try {
    const maxTokens = Number(process.env.OPENAI_MAX_COMPLETIONS || process.env.OPENAI_MAX_OUTPUT_TOKENS || '400');
    const res: any = await (openai as any).responses.create({
      model: process.env.OPENAI_MODEL || 'gpt-5.1',
      temperature: 0,
      max_completion_tokens: maxTokens,
      response_format: { type: 'json_object' },
      input: `System: ${sys}\nUser: ${usr}`,
    });
    const raw = (res.output_text as string) || '{}';
    const parsed = JSON.parse(raw);
    return { title: String(parsed.title || title), summary: String(parsed.summary || '').slice(0, 200), budget: parsed.budget != null ? Number(parsed.budget) : budget };
  } catch {
    return { title, summary: text.slice(0, 180), budget };
  }
}

export async function scanWeb(opts: WebScanOptions): Promise<WebOpportunity[]> {
  const openai = opts.openaiApiKey ? new OpenAI({ apiKey: opts.openaiApiKey }) : null;
  const all: WebOpportunity[] = [];
  const seen = new Set<string>();
  for (const q of opts.queries) {
    const results = await serperSearch(opts.serperApiKey, q, Math.max(1, Math.min(opts.maxPerQuery, 20)));
    for (const r of results) {
      const key = r.link.split('#')[0];
      if (seen.has(key)) continue; seen.add(key);
      try {
        const res = await request(r.link, { method: 'GET', headers: { 'user-agent': 'Mozilla/5.0 (compatible; ai-scout/1.0)' } });
        if (res.statusCode >= 400) continue;
        const html = await res.body.text();
        const text = stripHtml(html);
        const sum = await summarize(openai, r.title, r.link, text);
        const budget = sum.budget;
        if (opts.minBudget && (budget || 0) < opts.minBudget) continue;
        all.push({ id: key, title: sum.title, url: r.link, summary: sum.summary, budget, source: 'web' });
      } catch {
        // ignore
      }
    }
  }
  return all;
}


