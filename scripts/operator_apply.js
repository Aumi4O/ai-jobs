import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import OpenAI from 'openai';

function readFileIfExists(p) { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } }

async function main() {
  const jobUrl = process.env.JOB_URL || '';
  const coverLetter = process.env.COVER_LETTER || '';
  const cookiePath = process.env.COOKIE_PATH || path.join(process.cwd(), 'secrets', 'upwork_cookies.txt');
  const cookiesTxt = readFileIfExists(cookiePath);
  if (!process.env.OPENAI_API_KEY) throw new Error('Missing OPENAI_API_KEY');
  if (!jobUrl) throw new Error('Missing JOB_URL');
  if (!cookiesTxt) {
    console.error('No cookies found at', cookiePath);
    console.error('Export your Upwork cookies (Netscape format) and save to this path, then re-run.');
    process.exit(2);
  }

  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const model = process.env.OPENAI_OPERATOR_MODEL || process.env.OPENAI_MODEL || 'gpt-5-chat-latest';

  const system = [
    'You are a careful Computer-Using Agent that submits high-quality Upwork proposals.',
    'Use the computer tool to: open a fresh browser, import cookies for upwork.com, navigate to the job URL,',
    'click Submit a proposal, fill bid (if requested) and paste the provided cover letter, then submit.',
    'If a step fails, retry gently; keep actions humanlike; avoid rapid clicking; ensure fields are filled before submit.',
  ].join(' ');

  const user = [
    `JOB URL: ${jobUrl}`,
    `COVER LETTER:\n${coverLetter || '(generate a concise 120–180 word cover letter if empty)'}\n`,
    'COOKIES (Netscape format for upwork.com):\n' + cookiesTxt,
    '',
    'Instructions:',
    '1) Start a computer session, open a browser.',
    '2) Import the cookies into the browser for domain upwork.com (using a cookie import extension or devtools where needed).',
    '3) Open the JOB URL. If not signed in, verify cookies; otherwise continue.',
    '4) Click Submit a proposal / Apply. Fill bid with a reasonable default if required (e.g., 300).',
    '5) Paste the COVER LETTER (or generate one if missing) into the cover letter field.',
    '6) Answer any short required questions briefly and professionally.',
    '7) Review and click Submit/Send. Take a final screenshot of the confirmation.',
  ].join('\n');

  // Kick off Responses API with Computer Use tool
  const resp = await client.responses.create({
    model,
    // The Computer Use tool is enabled implicitly by the model; include a tool request via instructions.
    input: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  });

  // Log a minimal status line
  try {
    // @ts-ignore
    const text = resp.output_text || '';
    if (text) console.log(text.slice(0, 4000));
  } catch {}
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(e => { console.error(e); process.exit(1); });
}


