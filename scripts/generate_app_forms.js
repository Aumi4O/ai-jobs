import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import OpenAI from 'openai';

function fileExists(p){ try{ fs.accessSync(p); return true; } catch { return false; } }
function readJson(p){ return JSON.parse(fs.readFileSync(p,'utf8')); }
function hostOf(u){ try{ return new URL(u).hostname.replace(/^www\./,''); } catch { return ''; } }
function slugify(s){ return String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,80); }

async function main(){
  const listPath = 'data/offers_ai_jobs.json';
  const storePath = 'data/store.json';
  const outDir = 'data/applications';
  if (!fileExists(outDir)) fs.mkdirSync(outDir, { recursive: true });
  const list = fileExists(listPath) ? readJson(listPath) : Object.values((readJson(storePath).offers||{}));
  const hostFilter = process.env.LETTER_HOST || '';
  const limit = Math.max(1, Number(process.env.LETTER_LIMIT || '20') || 20);
  let offers = list.filter(o => o && o.url);
  if (hostFilter) offers = offers.filter(o => hostOf(o.url) === hostFilter);
  offers = offers.slice(0, limit);

  const profile = {
    name: process.env.PROFILE_NAME || 'Applicant',
    email: process.env.PROFILE_EMAIL || '',
    phone: process.env.PROFILE_PHONE || '',
    website: process.env.PROFILE_WEBSITE || '',
  };

  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY || '' });
  const model = process.env.OPENAI_MODEL || 'gpt-5.1';
  const maxTokens = Number(process.env.OPENAI_MAX_COMPLETIONS || process.env.OPENAI_MAX_OUTPUT_TOKENS || '800');

  const forms = [];
  for (const o of offers){
    const desc = `${o.title||''}\n${o.summary||''}\nURL: ${o.url||''}`;
    const sys = 'You are a senior recruiter creating concise job application packs.';
    const user = `ROLE:\n${desc}\n\nCANDIDATE:\nName: ${profile.name}\nEmail: ${profile.email}\nPhone: ${profile.phone}\nPortfolio: ${profile.website}\n\nReturn STRICT JSON with keys: email_subject, email_body, answers. answers should include: summary (<=60 words), skills (array), tools (array), availability, rate_expectation, location, work_auth, links (array), phone, email.`;
    let out = null;
    try{
      const res = await client.responses.create({ model, temperature: 0.5, max_completion_tokens: maxTokens, response_format: { type: 'json_object' }, input: `System: ${sys}\nUser: ${user}` });
      out = JSON.parse(res.output_text || '{}');
    }catch{
      out = {
        email_subject: `Application — ${o.title||hostOf(o.url)}`,
        email_body: `Hello,\n\n${profile.name} here — AI image/video creative. Portfolio: ${profile.website}.\n- Tools: Midjourney, Stable Diffusion, Runway, Pika, ComfyUI\n- Fast iteration; brand-true results\n- Fashion/beauty lookbooks, campaigns, reels\n\nAvailable this week to discuss.\n\nBest,\n${profile.name}\n${profile.email}${profile.phone?` | ${profile.phone}`:''}`,
        answers: {
          summary: 'AI image/video creative delivering brand-true campaigns and reels.',
          skills: ['AI imagery','video','art direction','prompting','post'],
          tools: ['Midjourney','Stable Diffusion','Runway','Pika','ComfyUI'],
          availability: 'Immediate, 10–20 hrs/week or full-time',
          rate_expectation: 'Open; project or retainer',
          location: 'Remote (Tel Aviv time) — flexible',
          work_auth: 'Eligible to contract globally',
          links: [profile.website].filter(Boolean),
          phone: profile.phone,
          email: profile.email
        }
      };
    }
    const fileBase = `${slugify(o.title || hostOf(o.url))}-${slugify(hostOf(o.url))}-application`;
    const rec = { id: o.id||o.url, title: o.title, url: o.url, ...out };
    forms.push(rec);
    fs.writeFileSync(path.join(outDir, `${fileBase}.json`), JSON.stringify(rec, null, 2));
  }
  fs.writeFileSync(path.join(outDir, 'forms.json'), JSON.stringify(forms, null, 2));
  console.log(`Generated ${forms.length} application packs → ${outDir}`);
  if (forms[0]){
    fs.writeFileSync(path.join(outDir, 'latest_application.txt'), `Subject: ${forms[0].email_subject}\n\n${forms[0].email_body}`);
  }
}

main().catch(e=>{ console.error(e); process.exit(1); });



