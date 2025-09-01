import PQueue from 'p-queue';
import axios, { AxiosInstance, AxiosRequestConfig } from 'axios';
import { logger } from './logger';

export interface HttpClientOptions {
  concurrency?: number;
  intervalCap?: number;
  interval?: number;
  retry?: number;
  retryDelayMs?: number;
}

export class HttpClient {
  private axios: AxiosInstance;
  private queue: PQueue;
  private maxRetries: number;
  private retryDelayMs: number;

  constructor(baseURL: string, options: HttpClientOptions = {}) {
    this.axios = axios.create({ baseURL, timeout: 30000 });
    this.queue = new PQueue({
      concurrency: options.concurrency ?? 10,
      intervalCap: options.intervalCap ?? 10,
      interval: options.interval ?? 1000,
      carryoverConcurrencyCount: true,
    });
    this.maxRetries = options.retry ?? 3;
    this.retryDelayMs = options.retryDelayMs ?? 800;
  }

  async request<T = any>(config: AxiosRequestConfig): Promise<T> {
    return this.queue.add<T>(async () => {
      let attempt = 0;
      // eslint-disable-next-line no-constant-condition
      while (true) {
        try {
          const response = await this.axios.request<T>(config);
          return response.data as T;
        } catch (error: any) {
          const status = error?.response?.status;
          const isRetryable = status === 429 || (status >= 500 && status < 600);
          if (isRetryable && attempt < this.maxRetries) {
            attempt += 1;
            const delay = this.retryDelayMs * Math.pow(2, attempt - 1);
            logger.warn(`HTTP retry ${attempt} for ${config.url} (status ${status}). Waiting ${delay}ms`);
            await new Promise((r) => setTimeout(r, delay));
            continue;
          }
          logger.error(`HTTP error for ${config.url}`, { status, message: error?.message });
          throw error;
        }
      }
    });
  }
}


