import { scanWeb } from '../../packages/web-scout/src/index.js';
import { NICHE_PLATFORMS } from './niche.js';
import { JOB_PLATFORMS } from './jobs.js';
import { readStore, writeStore, openUrl, copyText } from '../../shared/utils.js';
import { generateCoverLetter } from '../llm/coverletter.js';
import { loadProfile } from '../profile/index.js';

export async function altScan(opts: { queries: string[]; min: number; num: number }): Promise<any[]> {
  const items = await scanWeb({
    queries: opts.queries,
    maxPerQuery: opts.num,
    minBudget: opts.min,
    serperApiKey: process.env.SERPER_API_KEY || '',
    openaiApiKey: process.env.OPENAI_API_KEY || undefined,
  });
  const store = readStore();
  store.offers = store.offers || {};
  const saved: any[] = [];
  for (const it of items) {
    const id = `offer:alt:${it.id}`;
    if (!store.offers[id]) {
      (store.offers as any)[id] = {
        id,
        title: it.title,
        mode: 'portal',
        tags: ['web','alt'],
        url: it.url,
        budget: it.budget,
        createdAt: new Date().toISOString(),
        summary: it.summary,
      };
      saved.push((store.offers as any)[id]);
    }
  }
  writeStore(store);
  return saved;
}

export async function altScanPlatforms(opts: { terms: string[]; min: number; num: number }): Promise<any[]> {
  const siteQueries = [] as string[];
  for (const p of NICHE_PLATFORMS) {
    const host = new URL(p.url).hostname.replace(/^www\./, '');
    for (const t of opts.terms) {
      siteQueries.push(`site:${host} ${t}`);
    }
  }
  const items = await scanWeb({
    queries: siteQueries,
    maxPerQuery: Math.max(1, Math.min(opts.num, 10)),
    minBudget: Math.max(0, opts.min || 0),
    serperApiKey: process.env.SERPER_API_KEY || '',
    openaiApiKey: process.env.OPENAI_API_KEY || undefined,
  });
  const store = readStore();
  store.offers = store.offers || {};
  const saved: any[] = [];
  for (const it of items) {
    const id = `offer:alt:${it.id}`;
    if (!store.offers[id]) {
      (store.offers as any)[id] = {
        id,
        title: it.title,
        mode: 'portal',
        tags: ['web','alt','platform'],
        url: it.url,
        budget: it.budget,
        createdAt: new Date().toISOString(),
        summary: it.summary,
      };
      saved.push((store.offers as any)[id]);
    }
  }
  writeStore(store);
  return saved;
}

export async function altScanJobBoards(opts: { terms: string[]; min: number; num: number }): Promise<any[]> {
  const siteQueries = [] as string[];
  for (const p of JOB_PLATFORMS) {
    const host = new URL(p.url).hostname.replace(/^www\./, '');
    for (const t of opts.terms) siteQueries.push(`site:${host} ${t}`);
  }
  const items = await scanWeb({
    queries: siteQueries,
    maxPerQuery: Math.max(1, Math.min(opts.num, 10)),
    minBudget: Math.max(0, opts.min || 0),
    serperApiKey: process.env.SERPER_API_KEY || '',
    openaiApiKey: process.env.OPENAI_API_KEY || undefined,
  });
  const store = readStore();
  store.offers = store.offers || {};
  const saved: any[] = [];
  for (const it of items) {
    const id = `offer:alt:${it.id}`;
    if (!store.offers[id]) {
      (store.offers as any)[id] = {
        id,
        title: it.title,
        mode: 'portal',
        tags: ['web','alt','platform','jobs'],
        url: it.url,
        budget: it.budget,
        createdAt: new Date().toISOString(),
        summary: it.summary,
      };
      saved.push((store.offers as any)[id]);
    }
  }
  writeStore(store);
  return saved;
}

export async function altApply(id: string): Promise<{ link?: string; body: string }> {
  const store = readStore();
  const offer = (store.offers || ({} as any))[id];
  if (!offer) throw new Error('Offer not found');
  const profile = loadProfile();
  const outlet = `${offer.title} — ${new URL(offer.url || 'https://').hostname}`;
  const tags = ['ai','image','video','fashion','ads'];
  const body = process.env.OPENAI_API_KEY
    ? await generateCoverLetter(process.env.OPENAI_API_KEY, outlet, tags)
    : `Hello,\n\nI’m ${profile.name}. I create AI-driven fashion imagery and video. Portfolio: ${profile.website}.\n\nBest,\n${profile.name}\n${profile.email}${profile.phone?`\n${profile.phone}`:''}`;
  await copyText(body);
  if (offer.url) await openUrl(offer.url);
  return { link: offer.url, body };
}



