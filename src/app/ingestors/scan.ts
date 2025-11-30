import { loadSources } from '../sources/index.js';
import { scoreTags } from '../matcher/score.js';
import fs from 'fs';
import path from 'path';

export interface ExtBrief {
  id: string;
  name: string;
  mode: 'email' | 'portal' | 'platform';
  tags: string[];
  url?: string;
  to?: string[];
}

export function scanExternal(): ExtBrief[] {
  const s = loadSources();
  const res: ExtBrief[] = [];
  for (const e of s.email_targets || []) {
    if (scoreTags(e.tags) >= 40) res.push({ id: `email:${e.name}`, name: e.name, mode: 'email', tags: e.tags, to: e.submit.to });
  }
  for (const p of s.portals || []) {
    if (scoreTags(p.tags) >= 40) res.push({ id: `portal:${p.name}`, name: p.name, mode: 'portal', tags: p.tags, url: p.submit.url });
  }
  return res;
}

export interface SimpleOffer {
  id: string;
  title: string;
  mode: 'email' | 'portal';
  tags: string[];
  to?: string[];
  url?: string;
  budget?: number;
}

export function loadLocalOffers(): SimpleOffer[] {
  const file = path.join(process.cwd(), 'data', 'offers.json');
  if (!fs.existsSync(file)) return [];
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.filter(Boolean) as SimpleOffer[];
  } catch {
    return [];
  }
}

