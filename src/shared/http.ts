import axios, { AxiosInstance, AxiosRequestConfig } from 'axios';

export interface HttpClientOptions {
  concurrency?: number;
  intervalCap?: number;
  interval?: number;
  retry?: number;
  retryDelayMs?: number;
  timeoutMs?: number;
}

export interface RequestOptions {
  url?: string;
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
  data?: any;
  timeoutMs?: number;
}

export class HttpClient {
  private baseUrl: string;
  private axios: AxiosInstance;
  private opts: HttpClientOptions;

  constructor(baseUrl: string, opts: HttpClientOptions = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.opts = { retry: 0, retryDelayMs: 500, timeoutMs: 15000, ...opts };
    this.axios = axios.create({ baseURL: this.baseUrl, timeout: this.opts.timeoutMs });
  }

  async request<T = any>(req: RequestOptions): Promise<T> {
    const maxRetries = Math.max(0, this.opts.retry || 0);
    const retryDelay = this.opts.retryDelayMs || 500;
    let lastErr: any;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const config: AxiosRequestConfig = {
          method: (req.method || 'GET') as any,
          url: req.url || '',
          headers: req.headers,
          data: req.data,
          timeout: req.timeoutMs || this.opts.timeoutMs,
          validateStatus: () => true,
        };
        const res = await this.axios.request(config);
        if (res.status >= 200 && res.status < 300) return res.data as T;
        lastErr = new Error(`HTTP ${res.status}`);
      } catch (e) {
        lastErr = e;
      }
      if (attempt < maxRetries) await new Promise(r => setTimeout(r, retryDelay));
    }
    throw lastErr;
  }
}





