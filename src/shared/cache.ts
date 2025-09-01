import { LRUCache } from 'lru-cache';

export interface CacheOptions<K extends string | number, V extends object> {
  max?: number;
  ttlMs?: number;
}

export class Cache<K extends string | number, V extends object> {
  private cache: LRUCache<K, V>;

  constructor(options: CacheOptions<K, V> = {}) {
    this.cache = new LRUCache<K, V>({
      max: options.max ?? 1000,
      ttl: options.ttlMs ?? 24 * 60 * 60 * 1000,
      updateAgeOnGet: false,
      updateAgeOnHas: false,
    });
  }

  get(key: K): V | undefined {
    return this.cache.get(key);
  }

  set(key: K, value: V): void {
    this.cache.set(key, value);
  }

  has(key: K): boolean {
    return this.cache.has(key);
  }
}


