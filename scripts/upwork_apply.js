import 'dotenv/config';
import puppeteer from 'puppeteer';

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function clickByText(page, words) {
  const did = await page.evaluate((wordsIn) => {
    const words = wordsIn.map(w => (w || '').toLowerCase());
    const candidates = Array.from(document.querySelectorAll('a, button, [role="button"], input[type="submit"], div[role="button"], span'));
    function isVisible(el) {
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      return style && style.visibility !== 'hidden' && style.display !== 'none' && rect.width > 2 && rect.height > 2;
    }
    for (const el of candidates) {
      if (!isVisible(el)) continue;
      const txt = (el.textContent || '').trim().toLowerCase();
      const aria = (el.getAttribute('aria-label') || '').toLowerCase();
      const title = (el.getAttribute('title') || '').toLowerCase();
      if ([txt, aria, title].some(t => words.some(w => t.includes(w)))) {
        el.click();
        return true;
      }
    }
    return false;
  }, words);
  return did;
}

async function typeIntoFirstTextarea(page, text) {
  const areas = await page.$$('textarea, div[contenteditable="true"]');
  for (const el of areas) {
    try {
      await el.click({ clickCount: 3 });
      const tag = await page.evaluate(e => e.tagName.toLowerCase(), el);
      if (tag === 'div') {
        await page.evaluate((node, value) => { node.textContent = value; }, el, text);
      } else {
        await el.type(text, { delay: 4 });
      }
      return true;
    } catch {}
  }
  return false;
}

async function fillNumericInputs(page, value) {
  const inputs = await page.$$('input[type="number"], input[inputmode="numeric"], input');
  let filled = 0;
  for (const el of inputs) {
    try {
      const type = (await page.evaluate(e => e.getAttribute('type') || '', el)).toLowerCase();
      const name = (await page.evaluate(e => e.getAttribute('name') || '', el)).toLowerCase();
      const aria = (await page.evaluate(e => e.getAttribute('aria-label') || '', el)).toLowerCase();
      const placeholder = (await page.evaluate(e => e.getAttribute('placeholder') || '', el)).toLowerCase();
      const hint = `${type} ${name} ${aria} ${placeholder}`;
      if (/hour|bid|budget|rate|price|amount/.test(hint)) {
        await el.click({ clickCount: 3 });
        await el.type(String(value), { delay: 3 });
        filled++;
        if (filled >= 2) break;
      }
    } catch {}
  }
  return filled > 0;
}

async function toggleConsent(page) {
  const checks = await page.$$('input[type="checkbox"]');
  for (const cb of checks) {
    try {
      const aria = await page.evaluate(e => e.getAttribute('aria-label') || '', cb);
      const name = await page.evaluate(e => e.getAttribute('name') || '', cb);
      const id = await page.evaluate(e => e.getAttribute('id') || '', cb);
      const txt = `${aria} ${name} ${id}`.toLowerCase();
      if (/consent|agree|terms|policy|confirm/.test(txt)) { await cb.click(); }
    } catch {}
  }
}

export async function applyToUpwork({ url, coverLetter, bidAmount = 0, chromeUserData, chromeExecPath }) {
  const args = [];
  if (chromeUserData) args.push(`--user-data-dir=${chromeUserData}`);
  const browser = await puppeteer.launch({
    headless: false,
    args: ['--no-sandbox', '--disable-blink-features=AutomationControlled', ...args],
    executablePath: chromeExecPath || undefined,
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await sleep(1200);

    // Sometimes Upwork lands on a preview; look for propose/apply buttons
    await clickByText(page, ['submit a proposal', 'apply', 'apply now']);
    await Promise.race([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {}),
      sleep(1500),
    ]);

    // Fill bid/price if present
    if (bidAmount > 0) {
      await fillNumericInputs(page, bidAmount);
      await sleep(400);
    }

    // Type cover letter
    if (coverLetter) {
      await typeIntoFirstTextarea(page, coverLetter);
      await sleep(400);
    }

    // Heuristic: agree/consent
    await toggleConsent(page);
    await sleep(300);

    // Move to next/submit
    const progressed = await clickByText(page, ['submit', 'next', 'continue', 'send']);
    if (!progressed) {
      // Try again after small scroll
      await page.evaluate(() => window.scrollBy(0, 600));
      await sleep(500);
      await clickByText(page, ['submit', 'next', 'continue', 'send']);
    }

    // Give time to process
    await sleep(2500);
  } finally {
    const keepOpen = String(process.env.KEEP_OPEN || '').trim() === '1';
    const waitMs = Math.max(0, Number(process.env.WAIT_BEFORE_CLOSE_MS || '0') || 0);
    if (keepOpen) {
      // Keep browser open until user closes it manually or kills the process
      // eslint-disable-next-line no-constant-condition
      while (true) { // keep Node alive
        await sleep(1000 * 60);
      }
    } else if (waitMs > 0) {
      await sleep(waitMs);
      await browser.close().catch(() => {});
    } else {
      await browser.close().catch(() => {});
    }
  }
}

// CLI usage
if (process.argv[1] && process.argv[1].endsWith('upwork_apply.js')) {
  const url = process.env.JOB_URL || '';
  const bid = Number(process.env.BID || '0') || 0;
  const chromeUserData = process.env.CHROME_USER_DATA || '';
  const chromeExecPath = process.env.CHROME_EXEC_PATH || '';
  const coverLetter = process.env.COVER_LETTER || 'Hello — I can help. Can you share timeline, budget, and references?';
  if (!url) {
    console.error('Missing JOB_URL');
    process.exit(1);
  }
  applyToUpwork({ url, coverLetter, bidAmount: bid, chromeUserData, chromeExecPath })
    .then(() => { console.log('Apply attempted for', url); })
    .catch(e => { console.error(e); process.exit(1); });
}


