import fs from 'fs';
import { execSync } from 'child_process';
import path from 'path';

function sleep(ms){ return new Promise(r=>setTimeout(r, ms)); }

async function main() {
  const idxPath = 'data/applications/index.json';
  if (!fs.existsSync(idxPath)) { console.error('No applications index at', idxPath); process.exit(1); }
  const hostFilter = process.env.LETTER_HOST || '';
  let items = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
  const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./,''); } catch { return ''; } };
  if (hostFilter) items = items.filter(it => hostOf(it.url) === hostFilter);
  let applied = 0;
  for (const it of items) {
    const body = it.body || '';
    try {
      // Copy to clipboard
      execSync('pbcopy', { input: body, stdio: ['pipe','ignore','ignore'] });
    } catch {}
    try {
      if (it.url) execSync(`open "${it.url}"`);
    } catch {}
    applied++;
    console.log(`Opened and copied letter for: ${it.title || it.url}`);
    await sleep(1200);
  }
  console.log(`Processed ${applied} applications.`);
}

main().catch(e => { console.error(e); process.exit(1); });


