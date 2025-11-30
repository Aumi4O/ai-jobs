import { HttpClient } from '../../../shared/http.js';
import { logger } from '../../../shared/logger.js';

export interface UpworkAuthConfig {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

export class UpworkAuth {
  private cfg: UpworkAuthConfig;
  private http: HttpClient;
  private accessToken: string | null = null;
  private accessTokenExpiresAt: number = 0;

  constructor(cfg: UpworkAuthConfig) {
    this.cfg = cfg;
    this.http = new HttpClient('https://www.upwork.com');
  }

  private isTokenValid(): boolean {
    return !!this.accessToken && Date.now() < this.accessTokenExpiresAt - 60_000;
  }

  async getAccessToken(): Promise<string> {
    if (this.isTokenValid()) return this.accessToken as string;
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: this.cfg.refreshToken,
    });
    const authHeader = Buffer.from(`${this.cfg.clientId}:${this.cfg.clientSecret}`).toString('base64');
    const data = await this.http.request<{ access_token: string; expires_in: number }>({
      url: '/ab/account-security/oauth2/token',
      method: 'POST',
      headers: {
        Authorization: `Basic ${authHeader}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      data: body.toString(),
    });
    this.accessToken = data.access_token;
    this.accessTokenExpiresAt = Date.now() + (data.expires_in * 1000);
    logger.info('Upwork access token refreshed');
    return this.accessToken as string;
  }
}



