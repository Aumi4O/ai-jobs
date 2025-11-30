import { UpworkGraphQLClient } from '../../upwork-graphql/src/index.js';
import { DraftGenerator } from '../../llm-drafts/src/index.js';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';

export class InboxService {
  private gql: UpworkGraphQLClient;
  private allowSend: boolean;
  constructor(gql: UpworkGraphQLClient, allowSend: boolean = false) {
    this.gql = gql;
    this.allowSend = allowSend;
  }
  async pollRooms(): Promise<string[]> {
    const data = await this.gql.request<any>({
      operationName: 'roomList',
      query: `query roomList{ roomList{ id title } }`,
    }, true);
    return (data?.roomList || []).map((r: any)=>String(r.id));
  }

  async draftReply(roomId: string, openaiKey?: string): Promise<string> {
    if (!openaiKey) {
      return `Thanks for the message—happy to help with your project. Could you share timeline, budget, and creative references?`;
    }
    const gen = new DraftGenerator(openaiKey);
    const out = await gen.generate({ title: `Reply to room ${roomId}`, description: 'Create a concise, professional reply that asks 2-3 smart questions.' });
    return out.short || out.premium || 'Thanks for the message—happy to help. Could you share timeline and budget?';
  }
}



export interface EmailInboxConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  mailbox?: string;
}

export interface EmailThreadItem {
  id: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
  link?: string;
  roomId?: string;
}

export class EmailInboxService {
  private cfg: EmailInboxConfig;
  constructor(cfg: EmailInboxConfig) {
    this.cfg = { mailbox: 'INBOX', ...cfg };
  }
  async fetchUpworkNotifications(sinceDays: number = 7, limit: number = 50): Promise<EmailThreadItem[]> {
    const client = new ImapFlow({
      host: this.cfg.host,
      port: this.cfg.port,
      secure: this.cfg.secure,
      auth: { user: this.cfg.user, pass: this.cfg.pass },
    });
    const items: EmailThreadItem[] = [];
    await client.connect();
    try {
      await client.mailboxOpen(this.cfg.mailbox || 'INBOX');
      const since = new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000);
      const uids = await client.search({ since, from: 'no-reply@upwork.com' });
      const slice = uids.slice(-limit);
      for (const uid of slice) {
        const dl = await client.download(uid);
        const parsed = await simpleParser(dl.content);
        const subject = parsed.subject || '';
        const from = parsed.from?.text || '';
        const date = (parsed.date || new Date()).toISOString();
        const text = parsed.text || '';
        const html = parsed.html ? String(parsed.html) : '';
        const bodyForLink = html || text;
        const match = bodyForLink.match(/https?:\/\/www\.upwork\.com\/ab\/messages\/rooms\/[A-Za-z0-9_-]+/);
        const link = match ? match[0] : undefined;
        const roomId = link ? (link.split('/').pop() || '') : undefined;
        const snippet = (text || '').replace(/\s+/g, ' ').slice(0, 220);
        items.push({ id: String(uid), subject, from, date, snippet, link, roomId });
      }
      return items;
    } finally {
      await client.logout().catch(() => {});
    }
  }

  async fetchOldJobPosts(sinceDays: number = 90, limit: number = 200): Promise<EmailThreadItem[]> {
    const client = new ImapFlow({
      host: this.cfg.host,
      port: this.cfg.port,
      secure: this.cfg.secure,
      auth: { user: this.cfg.user, pass: this.cfg.pass },
    });
    const items: EmailThreadItem[] = [];
    await client.connect();
    try {
      await client.mailboxOpen(this.cfg.mailbox || 'INBOX');
      const since = new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000);
      // Broader filter for job digests or alerts
      const uids = await client.search({ since, or: [ ['FROM', 'no-reply@upwork.com'], ['SUBJECT', 'job'], ['SUBJECT', 'hiring'], ['SUBJECT', 'proposal'] ] as any });
      const slice = uids.slice(-limit);
      for (const uid of slice) {
        const dl = await client.download(uid);
        const parsed = await simpleParser(dl.content);
        const subject = parsed.subject || '';
        const from = parsed.from?.text || '';
        const date = (parsed.date || new Date()).toISOString();
        const text = parsed.text || '';
        const html = parsed.html ? String(parsed.html) : '';
        const body = html || text;
        // Try to pick primary job link if present
        const jobLinkMatch = body.match(/https?:\/\/www\.upwork\.com\/[A-Za-z0-9_\-\/\?=&%]+/);
        const link = jobLinkMatch ? jobLinkMatch[0] : undefined;
        const snippet = (text || '').replace(/\s+/g, ' ').slice(0, 220);
        items.push({ id: String(uid), subject, from, date, snippet, link });
      }
      return items;
    } finally {
      await client.logout().catch(() => {});
    }
  }
}

