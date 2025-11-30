import clipboard from 'clipboardy';
import { execa } from 'execa';
import fs from 'fs';
import path from 'path';

export async function openUrl(url: string): Promise<void> {
  try {
    await execa('open', [url]);
  } catch {
    // noop
  }
}

export async function copyText(text: string): Promise<void> {
  await clipboard.write(text);
}

const DATA_DIR = path.join(process.cwd(), 'data');
const STORE_FILE = path.join(DATA_DIR, 'store.json');

export interface StoreShape {
  jobs: Record<string, any>;
  external?: Record<string, any>;
  offers?: Record<string, any>;
  proposals?: Record<string, any>;
  accounts?: Record<string, any>;
}

export function ensureStore(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(STORE_FILE)) fs.writeFileSync(STORE_FILE, JSON.stringify({ jobs: {}, external: {}, offers: {}, proposals: {}, accounts: {} }, null, 2));
}

export function readStore(): StoreShape {
  ensureStore();
  const raw = fs.readFileSync(STORE_FILE, 'utf8');
  const parsed = JSON.parse(raw) as StoreShape;
  // Ensure keys exist for new features without clobbering existing data
  parsed.external = parsed.external || {};
  (parsed as any).offers = (parsed as any).offers || {};
  (parsed as any).proposals = (parsed as any).proposals || {};
  (parsed as any).accounts = (parsed as any).accounts || {};
  // If we had to add new keys, persist them back
  fs.writeFileSync(STORE_FILE, JSON.stringify(parsed, null, 2));
  return parsed;
}

export function writeStore(data: StoreShape): void {
  ensureStore();
  fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 2));
}

export function buildMailtoLink(to: string[], subject: string, body: string): string {
  const enc = (s: string) => encodeURIComponent(s).replace(/%20/g, '+');
  const mailto = `mailto:${to.join(',')}`;
  const qp = `subject=${enc(subject)}&body=${enc(body)}`;
  return `${mailto}?${qp}`;
}


