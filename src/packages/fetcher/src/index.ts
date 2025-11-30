import { UpworkGraphQLClient } from '../../upwork-graphql/src/index.js';
import { Cache } from '../../../shared/cache.js';

export interface SearchPreset {
  name: string;
  keywords: string[];
}

export interface FetchFilters {
  budgetMin?: number;
  experienceLevel?: ('ENTRY'|'INTERMEDIATE'|'EXPERT')[];
  languages?: string[];
}

export interface JobPosting {
  id: string;
  title: string;
  description: string;
  budget?: number;
  url: string;
  createdAt?: string;
}

export class UpworkFetcher {
  private gql: UpworkGraphQLClient;
  private cache: Cache = new Cache({ ttlMs: 24 * 60 * 60 * 1000 });

  constructor(gql: UpworkGraphQLClient) {
    this.gql = gql;
  }

  presets(): SearchPreset[] {
    return [
      { name: 'fashion-ai', keywords: ['AI artist','fashion AI','lookbook','campaign','virtual try-on','Midjourney','Kling','Veo'] },
    ];
  }

  async searchRecent(preset: SearchPreset, page: number = 1): Promise<JobPosting[]> {
    const variables = { query: preset.keywords.join(' OR '), page };
    const key = `search:${JSON.stringify(variables)}`;
    const cached = this.cache.get<JobPosting[]>(key);
    if (cached) return cached;
    const data = await this.gql.request<any>({
      operationName: 'marketplaceJobPostingsSearch',
      query: `query marketplaceJobPostingsSearch($query:String,$page:Int){ marketplaceJobPostingsSearch(query:$query,page:$page){ items { id title description url budget createdAt } } }`,
      variables,
    }, true);
    const items = data?.marketplaceJobPostingsSearch?.items ?? [];
    const normalized: JobPosting[] = items.map((it: any) => ({
      id: String(it.id),
      title: String(it.title || ''),
      description: String(it.description || ''),
      budget: it.budget != null ? Number(it.budget) : undefined,
      url: String(it.url || ''),
      createdAt: it.createdAt ? String(it.createdAt) : undefined,
    }));
    this.cache.set(key, normalized);
    return normalized;
  }
}










