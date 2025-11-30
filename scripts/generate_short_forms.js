import 'dotenv/config';
import fs from 'fs';
import { hostOf } from './util_host.js';

function readJson(p){ return JSON.parse(fs.readFileSync(p,'utf8')); }
function writeJson(p, data){ fs.writeFileSync(p, JSON.stringify(data, null, 2)); }

const SUBJECT_TPL = (title, company) => `Application — ${title} at ${company}`;
const EMAIL_TPL = (title, company, portfolio, phone, email) => (
  `Hi ${company} Team,\n\n`+
  `I’m applying for ${title} at ${company}. I create AI image and video content (with a strong fashion focus) and can deliver brand‑accurate assets quickly. I’ve attached a brief cover letter and a compact portfolio. Happy to complete a small paid test to confirm fit.\n\n`+
  `Best,\nOlga — AI Fashion Artists\n${email}${phone?` | ${phone}`:''}\n${portfolio}`
);
const COVER_TPL = (title, company) => (
  `Cover Letter — ${title} at ${company}\n\n`+
  `Dear ${company} Team,\n\n`+
  `I’m applying for the ${title} role at ${company}. I specialize in AI‑driven image and video generation for fashion, product, and advertising—combining creative direction with an efficient pipeline (brief → references → controlled prompts → iteration → QC → delivery). My focus is brand accuracy, consistent lighting/color, and fast turnarounds for lookbooks, PDP, and social ads. I maintain prompt logs, versioning, and IP‑safe practices, and finish to spec for all channels. I’m glad to complete a small paid test to align with your guidelines.\n\n`+
  `Thank you for your consideration.`
);

export function generateShortForms(storePath='data/store.json', outPath='data/applications/forms_short.json'){
  const store = readJson(storePath);
  const offers = Object.values(store.offers || {});
  const portfolio = process.env.PROFILE_WEBSITE || '';
  const phone = process.env.PROFILE_PHONE || '';
  const email = process.env.PROFILE_EMAIL || '';
  const toCompany = (u,title) => {
    const h = (hostOf(u)||'').replace(/^www\./,'');
    // try to infer company from title segment like "at X"
    const m = (title||'').match(/\bat\s+([A-Za-z0-9&.\- ]{2,})/i);
    if (m) return m[1].trim();
    const base = h.split('.')[0];
    return base.charAt(0).toUpperCase()+base.slice(1);
  };
  const selected = offers.filter(o => /mediabistro\.com|jobs\.workable\.com/i.test(o.url||''));
  const out = selected.map(o => {
    const company = toCompany(o.url, o.title||'');
    const role = (o.title||'Role').replace(/\s+\|.*$/,'').trim();
    return {
      id: o.id||o.url,
      title: o.title||role,
      url: o.url,
      email_subject: SUBJECT_TPL(role, company),
      email_body: EMAIL_TPL(role, company, portfolio, phone, email),
      cover_letter: COVER_TPL(role, company)
    };
  });
  writeJson(outPath, out);
  return outPath;
}

if (process.argv[1] && process.argv[1].endsWith('generate_short_forms.js')){
  const storeIn = process.env.STORE_IN || 'data/store.json';
  const out = process.env.FORMS_OUT || 'data/applications/forms_short.json';
  const p = generateShortForms(storeIn, out);
  console.log('Wrote', p);
}


