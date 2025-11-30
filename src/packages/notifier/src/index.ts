import axios from 'axios';
import Twilio from 'twilio';
import nodemailer from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport';

export interface NotifyPayload {
  title: string;
  score: number;
  tldr: string;
  link: string;
}

export class Notifier {
  private twilio?: ReturnType<typeof Twilio>;
  private twilioFrom?: string;
  private telegramToken?: string;
  private telegramChatId?: string;
  private webhookUrl?: string;
  private mailer?: ReturnType<typeof nodemailer.createTransport>;
  private mailFrom?: string;
  private mailTo?: string;

  constructor(opts: { twilio?: { sid: string; token: string; from: string }; telegram?: { token: string; chatId: string }; webhookUrl?: string; email?: { host: string; port: number; secure: boolean; user: string; pass: string; from: string; to: string } }) {
    if (opts.twilio) {
      this.twilio = Twilio(opts.twilio.sid, opts.twilio.token, {});
      this.twilioFrom = opts.twilio.from;
    }
    this.telegramToken = opts.telegram?.token;
    this.telegramChatId = opts.telegram?.chatId;
    this.webhookUrl = opts.webhookUrl;
    if (opts.email) {
      const transportOpts: SMTPTransport.Options = {
        host: opts.email.host,
        port: opts.email.port,
        secure: opts.email.secure,
        auth: { user: opts.email.user, pass: opts.email.pass },
      };
      this.mailer = nodemailer.createTransport(transportOpts);
      this.mailFrom = opts.email.from;
      this.mailTo = opts.email.to;
    }
  }

  async sms(to: string, payload: NotifyPayload): Promise<void> {
    if (!this.twilio) return;
    const from = this.twilioFrom || process.env.TWILIO_FROM || '';
    await this.twilio.messages.create({ to, from, body: `${payload.title} | ${payload.score}/100\n${payload.tldr}\n${payload.link}` });
  }

  async telegram(payload: NotifyPayload): Promise<void> {
    if (!this.telegramToken || !this.telegramChatId) return;
    const text = `*${payload.title}* — ${payload.score}/100\n${payload.tldr}\n[Open Upwork](${payload.link})`;
    await axios.post(`https://api.telegram.org/bot${this.telegramToken}/sendMessage`, { chat_id: this.telegramChatId, text, parse_mode: 'Markdown' });
  }

  async webhook(payload: any): Promise<void> {
    if (!this.webhookUrl) return;
    await axios.post(this.webhookUrl, payload, { timeout: 5000 });
  }

  async email(payload: NotifyPayload & { body?: string }): Promise<void> {
    if (!this.mailer || !this.mailFrom || !this.mailTo) return;
    const subject = `${payload.title} — ${payload.score}/100`;
    const text = `${payload.tldr}\n\nLink: ${payload.link}\n` + (payload.body ? `\nDraft:\n${payload.body}\n` : '');
    await this.mailer.sendMail({ from: this.mailFrom, to: this.mailTo, subject, text });
  }
}


