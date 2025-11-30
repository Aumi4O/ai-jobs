import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import OpenAI from 'openai';
import { generateJsonWithSchema } from './lib/llm_client.js';

function readJson(p){ return JSON.parse(fs.readFileSync(p,'utf8')); }
function writeJson(p, data){ fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(data, null, 2)); }

function filterRemote(items){
  const only = String(process.env.REMOTE_ONLY || 'true').toLowerCase() === 'true';
  if (!only) return items;
  const keep = [];
  for (const it of items){
    const t = `${it.title||''} ${it.summary||''}`.toLowerCase();
    if (/remote|hybrid|anywhere|global/.test(t)) keep.push(it);
  }
  return keep;
}

function shortTemplate({ title, company }){
  return {
    email_subject: `Application — ${title} at ${company}`,
    email_body: [
      `Hi ${company} Team,`,
      '',
      `You want creative that stops the scroll and lifts results. I build on‑brand AI image + video for fashion/product ads and socials—fast.`,
      '',
      `Why it works`,
      `• Brand‑true looks guided by references & controls`,
      `• Speed: ideas → deliverables in hours, not weeks`,
      `• Clean handoff: specs, versions, prompt logs, license‑safe`,
      '',
      `I can produce a paid 1–2‑shot test for ${company} within 24 hours. Portfolio and reel below. May I send two ${company}‑styled samples today?`,
      '',
      `Olga Vasilevsky`,
      `Portfolio: ${process.env.PROFILE_WEBSITE || 'https://aifashionartists.com'}`,
      `Reel/Work: ${process.env.PROFILE_WEBSITE_2 || 'https://aumifour.com'}`,
      `${process.env.PROFILE_EMAIL || ''}${process.env.PROFILE_PHONE?` · ${process.env.PROFILE_PHONE}`:''}`
    ].join('\n')
  };
}

function inferCompanyFromTitle(title=''){ const m = title.match(/\bat\s+([A-Za-z0-9&.\- ]{2,})/i); return m ? m[1].replace(/\s+Job.*$/i,'').trim() : 'Company'; }

function safeJsonParse(s){
  try { return JSON.parse(s); } catch {}
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(s.slice(start, end+1)); } catch {}
  }
  return null;
}

async function generateForOne(openai, it){
  const company = inferCompanyFromTitle(it.title||'');
  const base = shortTemplate({ title: it.title||'Role', company });
  if (!process.env.OPENAI_API_KEY) return { id: it.id, url: it.url, title: it.title, ...base, approach: 'Email + ATS + LinkedIn DM to Creative Director and Recruiting Partner with 2 spec frames.' };
  const sys = 'You are an expert creative producer who writes concise, high-impact outreach for AI image/video roles at fashion/beauty/consumer brands. Avoid self-intro like "Hello, [Name] here". Start with value. Always output STRICT JSON only.';
  const userText = `Create STRICT JSON with keys: email_subject, email_body, cover_letter, approach. Context: Title: ${it.title}; Company: ${company}; URL: ${it.url}; Summary: ${(it.summary||'').slice(0, 1800)}. Constraints: remote/hybrid only; 180-220 words cover letter; keep email short (use my short template tone); approach = exact steps across ATS/email/LinkedIn with a 2-spec-samples plan. Output ONLY JSON.`;

  const jsonSchema = {
    name: 'brand_pitch',
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        email_subject: { type: 'string' },
        email_body: { type: 'string' },
        cover_letter: { type: 'string' },
        approach: { type: 'string' }
      },
      required: ['email_subject','email_body','cover_letter','approach']
    },
    strict: true
  };

  // Prefer MCP if configured
  try{
    const backend = process.env.LLM_BACKEND || 'mcp';
    const mcpUrl = process.env.MCP_URL || 'http://localhost:8000';
    const json = await generateJsonWithSchema({ backend, mcpUrl, model: 'gpt-5.1', temperature: 0.2, maxTokens: 6000, system: sys, userText, jsonSchema });
    if (json) return { id: it.id, url: it.url, title: it.title, ...base, ...json };
  } catch {}

  // Fallback to OpenAI direct
  try{
    const json = await generateJsonWithSchema({ backend: 'openai', model: 'gpt-5.1', temperature: 0.2, maxTokens: 6000, system: sys, userText, jsonSchema });
    if (json) return { id: it.id, url: it.url, title: it.title, ...base, ...json };
  } catch {}

  return { id: it.id, url: it.url, title: it.title, ...base, approach: 'Email + ATS + LinkedIn DM to Creative Director and Recruiting Partner with 2 spec frames.' };
}

async function main(){
  const openai = process.env.OPENAI_API_KEY ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }) : null;
  const src = process.env.SOURCE_JSON || 'data/best_offers.json';
  const out = process.env.OUT_JSON || 'data/applications/brand_pitches.json';
  const limit = Math.max(1, Number(process.env.LIMIT || '10')||10);
  let items = readJson(src);
  items = filterRemote(items).slice(0, limit);
  const res = [];
  for (const it of items){
    const one = await generateForOne(openai, it);
    res.push(one);
  }
  writeJson(out, res);
  console.log(`Saved ${res.length} pitches to ${out}`);
}

main().catch(e=>{ console.error(e); process.exit(1); });


