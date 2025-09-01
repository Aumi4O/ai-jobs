import { HttpClient } from '../../../shared/http';
import { Cache } from '../../../shared/cache';
import { logger } from '../../../shared/logger';
import { UpworkAuth } from '../../upwork-auth/src';

interface GraphQLRequest {
  query: string;
  variables?: Record<string, any>;
  operationName?: string;
}

export class UpworkGraphQLClient {
  private http: HttpClient;
  private cache: Cache<string, any>;
  private tenantId: string;
  private auth: UpworkAuth;

  constructor(auth: UpworkAuth, tenantId: string) {
    this.auth = auth;
    this.tenantId = tenantId;
    this.http = new HttpClient('https://api.upwork.com/graphql', {
      concurrency: 10,
      intervalCap: 10,
      interval: 1000,
      retry: 4,
      retryDelayMs: 800,
    });
    this.cache = new Cache({ ttlMs: 24 * 60 * 60 * 1000, max: 2000 });
  }

  private cacheKey(req: GraphQLRequest): string {
    return JSON.stringify(req);
  }

  async request<T = any>(req: GraphQLRequest, useCache: boolean = false): Promise<T> {
    const key = this.cacheKey(req);
    if (useCache && this.cache.has(key)) {
      return this.cache.get(key) as T;
    }
    const token = await this.auth.getAccessToken();
    const data = await this.http.request<T>({
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'X-Upwork-API-TenantId': this.tenantId,
      },
      data: req,
    });
    if (useCache) this.cache.set(key, data);
    return data;
  }
}


