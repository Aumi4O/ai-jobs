import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import puppeteer from 'puppeteer';

function readJson(p){ return JSON.parse(fs.readFileSync(p,'utf8')); }
function hostOf(u){ try{ return new URL(u).hostname; } catch { return ''; } }
function sleep(ms){ return new Promise(r=>setTimeout(r, ms)); }

// clickByTextOrHref already defined below; keep single definition

async function fillBasicFieldsInAnyFrame(page){
  const nameFull = 'Olga Vasilevsky';
  const firstName = 'Olga';
  const lastName = 'Vasilevsky';
  const email = process.env.PROFILE_EMAIL || '';
  const phone = process.env.PROFILE_PHONE || '';
  const website1 = process.env.PROFILE_WEBSITE || 'https://aifashionartists.com';
  const website2 = process.env.PROFILE_WEBSITE_2 || 'https://aumifour.com';
  const frames = page.frames();
  for (const frame of frames){
    try {
      // Name fields
      const first = await frame.$('input[name*="first" i], input[id*="first" i]');
      if (first) { await first.click({ clickCount: 3 }); await first.type(firstName, { delay: 3 }); }
      const last = await frame.$('input[name*="last" i], input[id*="last" i]');
      if (last) { await last.click({ clickCount: 3 }); await last.type(lastName, { delay: 3 }); }
      const full = await frame.$('input[type="text"][name*="name" i], input[type="text"][id*="name" i]');
      if (full && !(first && last)) { await full.click({ clickCount: 3 }); await full.type(nameFull, { delay: 3 }); }

      // Email
      const emailEl = await frame.$('input[type="email"], input[name*="email" i], input[id*="email" i]');
      if (emailEl && email) { await emailEl.click({ clickCount: 3 }); await emailEl.type(email, { delay: 3 }); }

      // Phone
      const phoneEl = await frame.$('input[type="tel"], input[name*="phone" i], input[id*="phone" i]');
      if (phoneEl && phone) { await phoneEl.click({ clickCount: 3 }); await phoneEl.type(phone, { delay: 3 }); }

      // Website/Portfolio
      const siteEl = await frame.$('input[name*="website" i], input[name*="portfolio" i], input[id*="website" i], input[id*="portfolio" i]');
      if (siteEl) { await siteEl.click({ clickCount: 3 }); await siteEl.type(website1, { delay: 3 }); }
      const siteEl2 = await frame.$('input[name*="website2" i], input[name*="portfolio2" i]');
      if (siteEl2) { await siteEl2.click({ clickCount: 3 }); await siteEl2.type(website2, { delay: 3 }); }

      // Consent checkboxes heuristics
      const checkboxes = await frame.$$('input[type="checkbox"]');
      for (const cb of checkboxes){
        try {
          const aria = await frame.evaluate(el=>el.getAttribute('aria-label')||'', cb);
          const nameAttr = await frame.evaluate(el=>el.getAttribute('name')||'', cb);
          const idAttr = await frame.evaluate(el=>el.getAttribute('id')||'', cb);
          const txt = `${aria} ${nameAttr} ${idAttr}`.toLowerCase();
          if (/consent|agree|terms|policy/.test(txt)) { await cb.click(); }
        } catch {}
      }
    } catch {}
  }
}

async function getActivePageAfterClick(page, words){
  const popupPromise = page.waitForEvent('popup').catch(()=>null);
  const didClick = await clickByTextOrHref(page, words);
  const popup = await Promise.race([popupPromise, sleep(1500)]);
  const activePage = popup || page;
  if (didClick){
    await Promise.race([
      activePage.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(()=>{}),
      sleep(1500)
    ]);
  }
  return activePage;
}

async function typeCoverLetterInAnyFrame(page, text){
  const frames = page.frames();
  const selectors = [
    'textarea[name*="cover"]', 'textarea[id*="cover"]', 'textarea[placeholder*="cover"]',
    'textarea[name*="letter"]', 'textarea[id*="letter"]', 'textarea[placeholder*="letter"]',
    'textarea', 'div[contenteditable="true"]'
  ];
  for (const frame of frames){
    for (const sel of selectors){
      const el = await frame.$(sel);
      if (el){
        try {
          await el.click({ clickCount: 3 });
          if (sel.startsWith('div[')) {
            await frame.evaluate((node, value)=>{ (node).textContent = value; }, el, text);
          } else {
            await el.type(text, { delay: 5 });
          }
          return true;
        } catch {}
      }
    }
  }
  return false;
}

async function uploadResumeInAnyFrame(page, resumePath){
  if (!resumePath) return false;
  const frames = page.frames();
  for (const frame of frames){
    const inputs = await frame.$$('input[type="file"]');
    if (inputs.length){
      try { await inputs[inputs.length-1].uploadFile(resumePath); return true; } catch {}
    }
  }
  return false;
}

async function clickByTextOrHref(page, words){
  const didClick = await page.evaluate((words)=>{
    const lower = words.map(w => (w||'').toLowerCase());
    const candidates = Array.from(document.querySelectorAll('a, button, [role="button"], input[type="submit"], div[role="button"]'));
    function isVisible(el){
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      return style && style.visibility !== 'hidden' && style.display !== 'none' && rect.width > 1 && rect.height > 1;
    }
    for (const el of candidates){
      if (!isVisible(el)) continue;
      const txt = (el.textContent || '').toLowerCase();
      if (txt && lower.some(w => txt.includes(w))){ el.click(); return true; }
      const href = el.getAttribute && el.getAttribute('href') ? el.getAttribute('href').toLowerCase() : '';
      if (href && lower.some(w => href.includes(w))){ el.click(); return true; }
      const aria = el.getAttribute && el.getAttribute('aria-label') ? el.getAttribute('aria-label').toLowerCase() : '';
      if (aria && lower.some(w => aria.includes(w))){ el.click(); return true; }
    }
    return false;
  }, words);
  return didClick;
}

function buildCoverLetter(title, company){
  const portfolio1 = process.env.PROFILE_WEBSITE || '';
  const portfolio2 = process.env.PROFILE_WEBSITE_2 || '';
  const portfolioLine = [portfolio1, portfolio2].filter(Boolean).join(' | ');
  const signature = `Olga — AI Fashion Artists\n${process.env.PROFILE_EMAIL || ''}${process.env.PROFILE_PHONE?` | ${process.env.PROFILE_PHONE}`:''}`;
  const header = portfolioLine ? `Portfolio: ${portfolioLine}\n\n` : '';
  const body = [
    `Cover Letter — ${title} at ${company}`,
    '',
    `Dear ${company} Team,`,
    '',
    `I create AI‑driven image and video that’s on‑brand, fast, and ready to ship to ads, lookbooks, PDP, and social. My pipeline is practical: brief → references → controlled prompts (styling, lighting, pose) → rapid iteration → QC → final files. The result: work that looks like your brand, not “AI.”`,
    '',
    `What you get:`,
    `• Consistency: color, lighting, framing built to your style guide`,
    `• Speed: same‑day drafts; reliable versioning and file naming`,
    `• Safety: prompt logs, clean licensing, and IP‑aware QC`,
    '',
    `If helpful, I’ll deliver a paid 1–2‑shot test tailored to ${company} to lock the look before full production. ${portfolioLine ? `Portfolio: ${portfolioLine}` : ''}`,
    '',
    `Thank you for your consideration.`,
    '',
    signature
  ].join('\n');
  return header + body;
}

function inferCompanyFromTitleOrUrl(title, url){
  const m = (title||'').match(/\bat\s+([A-Za-z0-9&.\- ]{2,})/i);
  if (m) return m[1].trim();
  const h = hostOf(url)||'';
  const base = h.replace(/^www\./,'').split('.')[0];
  return base.charAt(0).toUpperCase()+base.slice(1);
}

async function submitOne(page, offer, resumePath){
  const url = offer.url;
  const title = (offer.title||'').replace(/\s+\|.*$/,'').trim() || 'Role';
  const company = inferCompanyFromTitleOrUrl(offer.title||'', url);
  const cover = buildCoverLetter(title, company);

  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await sleep(1200);
  // Click Apply and follow if it opens in a new tab
  let activePage = await getActivePageAfterClick(page, [
    'apply now','apply','apply on company site','apply on workable','apply on mediabistro','continue to application','start application','begin application'
  ]);
  // Some pages use /apply-section or external ATS
  if (!/apply|greenhouse|lever|workable|recruitee|smartrecruiters|workday|ashby|bamboohr|jobvite|myworkdayjobs/i.test(activePage.url())){
    try{ await activePage.goto(url.replace(/\/?$/, '') + '/apply-section', { waitUntil: 'domcontentloaded' }); }catch{}
  }
  await sleep(1000);

  // Fill cover letter in any frame
  await typeCoverLetterInAnyFrame(activePage, cover);
  // Fill basic fields (name, email, phone, portfolio)
  await fillBasicFieldsInAnyFrame(activePage);

  // Upload resume in any frame
  await uploadResumeInAnyFrame(activePage, resumePath);

  // Click Submit Application heuristically
  const didClickSubmit = await clickByTextOrHref(activePage, ['submit application','submit','send application','finish','send']);
  if (didClickSubmit){ await sleep(2000); }
}

async function main(){
  const store = readJson('data/store.json');
  let offers = Object.values(store.offers||{}).filter(o => /mediabistro\.com/i.test(o.url||''));
  const limit = Math.max(1, Number(process.env.SUBMIT_LIMIT || '5')||5);
  const filterText = (process.env.SUBMIT_FILTER_TEXT||'').toLowerCase();
  if (filterText) {
    offers = offers.filter(o => ((o.title||'').toLowerCase().includes(filterText) || (o.url||'').toLowerCase().includes(filterText)));
  }
  const list = offers.slice(0, limit);
  const resumePath = process.env.PROFILE_RESUME_PATH || '';

  const userDataDir = process.env.CHROME_USER_DATA || `${process.env.HOME}/Library/Application Support/Google/Chrome`;
  const browser = await puppeteer.launch({ headless: false, args: [ `--user-data-dir=${userDataDir}`, '--no-sandbox' ] });
  const page = await browser.newPage();
  for (const o of list){
    console.log('Submitting:', o.title || o.url);
    try { await submitOne(page, o, resumePath); console.log('Submitted:', o.title || o.url); }
    catch(e){ console.log('Failed:', o.title || o.url, String(e?.message||e)); }
    await sleep(1500);
  }
  // keep browser open for verification
}

main().catch(e=>{ console.error(e); process.exit(1); });


