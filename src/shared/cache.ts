import { LRUCache } from 'lru-cache';

export interface CacheOptions {
  max?: number;
  ttlMs?: number;
}

export class Cache {
  private cache: LRUCache<string, any>;

  constructor(options: CacheOptions = {}) {
    this.cache = new LRUCache<string, any>({
      max: options.max ?? 1000,
      ttl: options.ttlMs ?? 24 * 60 * 60 * 1000,
      updateAgeOnGet: false,
      updateAgeOnHas: false,
    });
  }

  get<T = unknown>(key: string): T | undefined {
    return this.cache.get(key) as T | undefined;
  }

  set(key: string, value: any): void {
    this.cache.set(key, value);
  }

  has(key: string): boolean {
    return this.cache.has(key);
  }
}


