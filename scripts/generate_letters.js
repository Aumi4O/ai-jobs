import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import OpenAI from 'openai';

function fileExists(p) {
  try { fs.accessSync(p); return true; } catch { return false; }
}

function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }

function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } }

function slugify(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}

async function main() {
  const outDir = 'data/applications';
  if (!fileExists(outDir)) fs.mkdirSync(outDir, { recursive: true });

  const storePath = 'data/store.json';
  const aiJobsPath = 'data/offers_ai_jobs.json';
  const list = fileExists(aiJobsPath)
    ? readJson(aiJobsPath)
    : Object.values((readJson(storePath).offers || {}));

  const jobHosts = new Set([
    'aiartistjobs.co','mediabistro.com','jobs.workable.com','workable.com','wellfound.com','linkedin.com','indeed.com','greenhouse.io','boards.greenhouse.io','lever.co','getonbrd.com','vollna.com','himalayas.app','levels.fyi','job.zip','freelancer.com','resourcefultalentgroup.com','recruitee.com','popcorngrowth.recruitee.com','icon.com'
  ]);

  const hostFilter = process.env.LETTER_HOST || '';
  const limit = Math.max(1, Number(process.env.LETTER_LIMIT || '20') || 20);
  let offers = list.filter(o => o && o.url && jobHosts.has(hostOf(o.url)));
  if (hostFilter) offers = offers.filter(o => hostOf(o.url) === hostFilter);
  offers = offers.slice(0, limit);

  const profile = {
    name: process.env.PROFILE_NAME || 'Applicant',
    email: process.env.PROFILE_EMAIL || '',
    phone: process.env.PROFILE_PHONE || '',
    website: process.env.PROFILE_WEBSITE || '',
  };

  const hasOpenAI = !!process.env.OPENAI_API_KEY;
  const portfolio1 = process.env.PROFILE_WEBSITE || '';
  const portfolio2 = process.env.PROFILE_WEBSITE_2 || '';
  const portfolioLine = [portfolio1, portfolio2].filter(Boolean).join(' | ');
  const client = hasOpenAI ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }) : null;
  const model = process.env.OPENAI_MODEL || 'gpt-5.1';
  const maxTokens = Number(process.env.OPENAI_MAX_COMPLETIONS || process.env.OPENAI_MAX_OUTPUT_TOKENS || '700');

  const results = [];
  const records = [];
  for (const o of offers) {
    const subject = `Application — ${o.title || hostOf(o.url)}`;
    const desc = `${o.title || ''}\n${o.summary || ''}\nURL: ${o.url || ''}`;
    const sys = 'You are a senior creative recruiter and fashion copywriter. Return STRICT JSON only.';
    const me = `Name: ${profile.name}\nEmail: ${profile.email}\nPhone: ${profile.phone}\nWebsite: ${profile.website || '(n/a)'}\nCredits: AI fashion imagery, video, lookbooks, campaigns.`;
    const prompt = `ROLE/BRIEF:\n${desc}\n\nCANDIDATE:\n${me}\n\nReturn JSON with keys: email_subject, email_body. email_body is 150-180 words, brand-relevant, with 3-5 bullet points (wins, tools: Midjourney/Veo/GPT, impact), and a clear call to discuss this week. DO NOT start with \'Hi/Hello, I am\' or \'[name] here\'. Start with a one-line value proposition tied to the role/title. Sign as ${profile.name} with phone and email.`;
    let body = '';
    let email_subject = subject;
    if (hasOpenAI && client) {
      try {
        const res = await client.responses.create({ model, temperature: 0.6, max_completion_tokens: maxTokens, response_format: { type: 'json_object' }, input: `System: ${sys}\nUser: ${prompt}` });
        const parsed = JSON.parse(res.output_text || '{}');
        if (parsed && typeof parsed === 'object') {
          if (parsed.email_body) body = String(parsed.email_body);
          if (parsed.email_subject) email_subject = String(parsed.email_subject);
        }
      } catch {}
    }
    if (!body) {
      // Fallback template
      body = [
        `Hello,`,
        ``,
        `For ${o.title || 'this role'}, I deliver brand-true AI imagery and video that ships fast and performs across channels.`,
        ``,
        `Highlights:`,
        `- Tools: Midjourney, Veo, GPT`,
        `- Fast iteration from brief to finals; strong art direction`,
        `- Measurable lift: CTR/engagement on paid and organic`,
        `- Collaboration-ready with stylists/ADs and post teams`,
        ``,
        `Available this week for a quick call to align on scope, timelines, and deliverables.`,
        ``,
        `Best,`,
        `${profile.name}\n${profile.email}${profile.phone ? ` | ${profile.phone}` : ''}`
      ].join('\n');
    }
    const fileBase = `${slugify(o.title || hostOf(o.url))}-${slugify(hostOf(o.url))}`;
    const header = portfolioLine ? `Portfolio: ${portfolioLine}\n\n` : '';
    const txt = `Subject: ${email_subject}\n\n${header}${body}\n\nLink: ${o.url}`;
    fs.writeFileSync(path.join(outDir, `${fileBase}.txt`), txt);
    const rec = { id: o.id || o.url, title: o.title, url: o.url, host: hostOf(o.url), email_subject, email_body: (header + body) };
    results.push({ id: o.id || o.url, title: o.title, url: o.url, subject: email_subject, body });
    records.push(rec);
  }
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(results, null, 2));
  fs.writeFileSync(path.join(outDir, 'letters.json'), JSON.stringify(records, null, 2));
  if (results[0]) {
    fs.writeFileSync(path.join(outDir, 'latest.txt'), `Subject: ${results[0].subject}\n\n${results[0].body}\n\nLink: ${results[0].url}`);
  }
  console.log(`Generated ${results.length} personalized letters → ${outDir}`);
}

main().catch(err => { console.error(err); process.exit(1); });


