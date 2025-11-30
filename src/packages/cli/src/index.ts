import { Command } from 'commander';
// Upwork-specific imports removed for ALT-only mode
import { openUrl, copyText, readStore, writeStore } from '../../../shared/utils.js';
// Inbox/Notifier removed for ALT-only mode
import { scanExternal, loadLocalOffers, SimpleOffer } from '../../../app/ingestors/scan.js';
import { generateCoverLetter } from '../../../app/llm/coverletter.js';
import { buildMailtoLink } from '../../../shared/utils.js';
// Upwork scraping removed for ALT-only mode
import { scanWeb } from '../../web-scout/src/index.js';
import { scoreOffer, prioritizeOffer } from '../../scorer/src/index.js';
import { altScan, altApply, altScanPlatforms, altScanJobBoards } from '../../../app/alt/index.js';
import { NICHE_PLATFORMS } from '../../../app/alt/niche.js';
import { JOB_PLATFORMS } from '../../../app/alt/jobs.js';

export function buildCli() {
  const program = new Command();
  program.name('ai-leads').description('AI-Leads ALT (non-Upwork)');

  // Upwork commands removed in ALT-only mode

  // Inbox (Upwork) removed in ALT-only mode

  // External submissions pipeline (separate from Upwork)
  program.command('ext:scan').description('Scan external sources').action(async () => {
    const briefs = scanExternal();
    const store = readStore();
    store.external = store.external || {};
    for (const b of briefs) (store.external as any)[b.id] = b;
    writeStore(store);
    console.log(briefs);
  });

  program.command('ext:list').description('List stored external briefs').action(() => {
    const store = readStore();
    console.log(Object.values(store.external || {}));
  });

  program.command('ext:open')
    .argument('<id>')
    .description('Open external brief page (portal/platform)')
    .action(async (id: string) => {
      const store = readStore();
      const item = (store.external || ({} as any))[id];
      if (!item || !item.url) return console.log('No URL for this brief');
      await openUrl(item.url);
    });

  program.command('ext:send')
    .argument('<id>')
    .description('Prepare email draft for an email-mode outlet')
    .action(async (id: string) => {
      const store = readStore();
      const item = (store.external || ({} as any))[id];
      if (!item || item.mode !== 'email') return console.log('Not an email outlet');
      const letter = process.env.OPENAI_API_KEY
        ? await generateCoverLetter(process.env.OPENAI_API_KEY, item.name, item.tags)
        : `Subject: Submission — ${item.name}\n\nDear Editors, ...`;
      await copyText(letter);
      console.log('Draft copied to clipboard.');
    });

  // ALT pipeline (non-Upwork web)
  program.command('alt:scan')
    .description('Scan non-Upwork web for AI fashion image/video opportunities')
    .option('--q <query>', 'Comma-separated queries', 'ai fashion image brief,ai fashion video brief,ai ad campaign generative,creative ai rfp')
    .option('--min <n>', 'Minimum budget', '1000')
    .option('--num <n>', 'Max results per query', '10')
    .action(async (opts: { q: string; min: string; num: string }) => {
      const queries = opts.q.split(',').map(s => s.trim()).filter(Boolean);
      const min = Number(opts.min || '0') || 0;
      const num = Number(opts.num || '10') || 10;
      const saved = await altScan({ queries, min, num });
      console.log(saved);
    });

  program.command('alt:list').description('List alt offers').action(() => {
    const store = readStore();
    console.log(Object.values(store.offers || {}).filter((o: any)=> (o as any).id?.startsWith('offer:alt:') || (o as any).id?.startsWith('platform:') || (o as any).id?.startsWith('jobs:')));
  });

  program.command('alt:scan-platforms')
    .description('Scan curated niche platforms for relevant posts (via site: queries)')
    .option('--q <query>', 'Comma-separated terms', 'brief,open call,rfp,submission,contest,challenge')
    .option('--min <n>', 'Minimum budget', '0')
    .option('--num <n>', 'Max results per site term', '5')
    .action(async (opts: { q: string; min: string; num: string }) => {
      const terms = opts.q.split(',').map(s => s.trim()).filter(Boolean);
      const min = Number(opts.min || '0') || 0;
      const num = Number(opts.num || '5') || 5;
      const saved = await altScanPlatforms({ terms, min, num });
      console.log(saved);
    });

  program.command('alt:open')
    .argument('<id>')
    .description('Open an alt offer URL')
    .action(async (id: string) => {
      const store = readStore();
      const offer = (store.offers || ({} as any))[id];
      if (!offer?.url) return console.log('No URL');
      await openUrl(offer.url);
    });

  program.command('alt:seed-platforms')
    .description('Seed curated niche fashion/AI platforms as offers')
    .action(() => {
      const store = readStore();
      store.offers = store.offers || {};
      let imported = 0;
      for (const p of NICHE_PLATFORMS) {
        if (store.offers[p.id]) continue;
        (store.offers as any)[p.id] = { id: p.id, title: p.title, mode: 'portal', tags: p.tags, url: p.url, createdAt: new Date().toISOString() };
        imported++;
      }
      writeStore(store);
      console.log(`Seeded ${imported} niche platforms.`);
    });

  program.command('alt:seed-jobs')
    .description('Seed curated job boards as offers')
    .action(() => {
      const store = readStore();
      store.offers = store.offers || {};
      let imported = 0;
      for (const p of JOB_PLATFORMS) {
        if (store.offers[p.id]) continue;
        (store.offers as any)[p.id] = { id: p.id, title: p.title, mode: 'portal', tags: p.tags, url: p.url, createdAt: new Date().toISOString() };
        imported++;
      }
      writeStore(store);
      console.log(`Seeded ${imported} job platforms.`);
    });

  program.command('alt:signup')
    .description('Open sign-up pages for niche platforms and mark account status')
    .option('--platform <id>', 'Specific platform id (e.g., platform:ai-fashion-week)')
    .option('--mark <status>', 'Set account status (created|pending|skipped) for platform')
    .action(async (opts: { platform?: string; mark?: string }) => {
      const store = readStore();
      store.accounts = store.accounts || {};
      const openOne = async (pid: string) => {
        const p = NICHE_PLATFORMS.find(x => x.id === pid);
        if (!p) return console.log('Platform not found:', pid);
        const signupUrl = p.url;
        await openUrl(signupUrl);
        console.log('Opened sign-up:', p.title, signupUrl);
        if (opts.mark) {
          (store.accounts as any)[pid] = { status: opts.mark, updatedAt: new Date().toISOString() };
        }
      };
      if (opts.platform) {
        await openOne(opts.platform);
      } else {
        for (const p of NICHE_PLATFORMS) await openOne(p.id);
      }
      writeStore(store);
    });

  program.command('alt:accounts')
    .description('List account statuses for niche platforms')
    .action(() => {
      const store = readStore();
      const rows = NICHE_PLATFORMS.map(p => ({ id: p.id, title: p.title, status: (store.accounts as any)?.[p.id]?.status || 'unknown' }));
      console.log(rows);
    });

  program.command('alt:apply')
    .argument('<id>')
    .description('Generate company-specific cover letter and open the opportunity')
    .action(async (id: string) => {
      const res = await altApply(id);
      console.log('Draft copied to clipboard.');
      if (res.link) console.log('Opened:', res.link);
    });

  program.command('alt:apply-all')
    .description('Apply to multiple alt offers (non-Upwork) from the store')
    .option('--q <query>', 'Comma-separated keywords filter', '')
    .option('--min <n>', 'Minimum budget', '0')
    .option('--limit <n>', 'Max offers to apply', '10')
    .action(async (opts: { q?: string; min?: string; limit?: string }) => {
      const terms = (opts.q || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
      const minBudget = Number(opts.min || '0') || 0;
      const limit = Math.max(1, Number(opts.limit || '10') || 10);
      const store = readStore();
      const all = (Object.values(store.offers || {}) as any[])
        .filter(o => (o as any).id?.startsWith('offer:alt:') || (o as any).id?.startsWith('platform:'))
        .filter(o => {
          const hay = `${o.title || ''} ${(o.tags || []).join(' ')} ${(o.url || '')}`.toLowerCase();
          const hasTerm = terms.length === 0 || terms.some(t => hay.includes(t));
          const meetsBudget = (o.budget || 0) >= minBudget;
          return hasTerm && meetsBudget;
        })
        .sort((a, b) => {
          const ad = new Date(a.createdAt || a.date || 0).getTime();
          const bd = new Date(b.createdAt || b.date || 0).getTime();
          return bd - ad;
        })
        .slice(0, limit);
      let applied = 0;
      for (const o of all) {
        try {
          await altApply((o as any).id);
          applied++;
          await new Promise(r => setTimeout(r, 600));
        } catch (e) {
          console.log('Failed to apply to', (o as any).id, e);
        }
      }
      console.log(`Applied to ${applied}/${all.length} alt offers.`);
    });

  program.command('alt:scan-apply')
    .description('Scan the web for alt opportunities and apply immediately')
    .option('--q <query>', 'Comma-separated queries', 'ai fashion image brief,ai fashion video brief,ai ad campaign generative,creative ai rfp')
    .option('--min <n>', 'Minimum budget', '1000')
    .option('--num <n>', 'Max results per query', '10')
    .action(async (opts: { q: string; min: string; num: string }) => {
      const queries = opts.q.split(',').map(s => s.trim()).filter(Boolean);
      const min = Number(opts.min || '0') || 0;
      const num = Number(opts.num || '10') || 10;
      const saved = await altScan({ queries, min, num });
      let applied = 0;
      for (const it of saved) {
        try {
          await altApply((it as any).id);
          applied++;
          await new Promise(r => setTimeout(r, 600));
        } catch (e) {
          console.log('Failed to apply to', (it as any).id, e);
        }
      }
      console.log(`Scanned ${saved.length} and applied to ${applied}.`);
    });

  // Offers pipeline without external API
  program.command('offers:import')
    .description('Import offers from data/offers.json into the store')
    .action(() => {
      const offers = loadLocalOffers();
      const store = readStore();
      store.offers = store.offers || {};
      for (const o of offers) store.offers[o.id] = o as any;
      writeStore(store);
      console.log(`Imported ${offers.length} offers.`);
    });

  program.command('offers:list')
    .description('List imported offers')
    .action(() => {
      const store = readStore();
      console.log(Object.values(store.offers || {}));
    });

  program.command('offers:propose')
    .argument('<offerId>')
    .description('Create proposal for an offer and store mailto link')
    .action(async (offerId: string) => {
      const store = readStore();
      const offer = (store.offers || ({} as any))[offerId] as SimpleOffer | undefined;
      if (!offer) return console.log('Offer not found');
      const subject = `Proposal — ${offer.title}`;
      const body = process.env.OPENAI_API_KEY
        ? await generateCoverLetter(process.env.OPENAI_API_KEY, offer.title, offer.tags)
        : `Hello,\n\nI would love to contribute to ${offer.title}.\n\n— Your Name`;
      const proposal = {
        id: `proposal:${offer.id}`,
        offerId: offer.id,
        subject,
        body,
        link: offer.mode === 'email' && offer.to ? buildMailtoLink(offer.to, subject, body) : (offer.url || ''),
        createdAt: new Date().toISOString(),
      };
      store.proposals = store.proposals || {};
      store.proposals[proposal.id] = proposal as any;
      writeStore(store);
      await copyText(body);
      console.log('Proposal created and body copied to clipboard.');
      if (proposal.link) console.log('One-click link:', proposal.link);
    });

  program.command('offers:notify')
    .argument('<offerId>')
    .description('Print a one-click link and optionally open it')
    .option('--open', 'Open the link in default browser')
    .action(async (offerId: string, opts: { open?: boolean }) => {
      const store = readStore();
      const proposal = Object.values(store.proposals || {}).find((p: any) => (p as any).offerId === offerId) as any;
      if (!proposal) return console.log('No proposal found for this offer. Run offers:propose first.');
      console.log('One-click apply link:', proposal.link || '(none)');
      if (opts.open && proposal.link) await openUrl(proposal.link);
    });

  program.command('offers:filter')
    .description('Filter offers by keywords and min budget')
    .option('--q <query>', 'Comma-separated keywords', 'midjourney,midjornye,midjorney,ai image,ai avatar')
    .option('--min <n>', 'Minimum budget', '300')
    .action((opts: { q: string; min: string }) => {
      const terms = opts.q.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
      const minBudget = Number(opts.min || '0') || 0;
      const store = readStore();
      const list = Object.values(store.offers || {}) as any[];
      const results = list.filter(o => {
        const hay = `${o.title || ''} ${(o.tags || []).join(' ')} ${(o.url || '')}`.toLowerCase();
        const hasTerm = terms.some(t => hay.includes(t));
        const meetsBudget = (o.budget || 0) >= minBudget;
        return hasTerm && meetsBudget;
      });
      console.log(results);
    });

  program.command('offers:rank')
    .description('Rank offers by AI-fit, budget, and recency')
    .option('--top <n>', 'Show top N', '20')
    .action((opts: { top: string }) => {
      const store = readStore();
      const list = Object.values(store.offers || {}) as any[];
      const ranked = list.map(o => {
        const createdAt = o.createdAt || o.date || undefined;
        const text = `${o.title || ''} ${(o.tags||[]).join(' ')}`;
        const s = scoreOffer({ title: o.title, text, budget: o.budget, createdAt });
        return { ...o, _score: s.total, _reasons: s.reasons };
      }).sort((a,b)=> b._score - a._score);
      console.log(ranked.slice(0, Number(opts.top || '20')));
    });

  program.command('offers:prioritize')
    .description('Advanced prioritization: EV/ROI/retainer probability')
    .option('--top <n>', 'Show top N', '20')
    .action((opts: { top: string }) => {
      const store = readStore();
      const list = Object.values(store.offers || {}) as any[];
      const scored = list.map(o => {
        const text = `${o.title || ''} ${(o.snippet || '')}`;
        const p = prioritizeOffer({
          title: o.title,
          text,
          budget: o.budget,
          createdAt: o.createdAt,
          clientTotalSpendUsd: o.clientTotalSpendUsd,
          isHourly: o.isHourly,
          hourlyRate: o.hourlyRate,
          estHours: o.estHours,
          retainerHint: o.retainerHint,
        });
        return { ...o, _score: p.score, _evUsd: p.evUsd, _roi: p.roi, _retainProb: p.retainProb, _reasons: p.reasons };
      }).sort((a,b)=> b._score - a._score);
      console.log(scored.slice(0, Number(opts.top || '20')));
    });

  // Upwork scrape commands removed in ALT-only mode

  program.command('web:scan')
    .description('Search web (Serper + OpenAI) for AI image/video/ads opportunities')
    .option('--q <query>', 'Comma-separated queries', 'ai fashion jobs,ai image freelance,ai video freelance,generative video brief,brand ai campaign')
    .option('--min <n>', 'Minimum budget', '1000')
    .option('--num <n>', 'Max results per query', '10')
    .action(async (opts: { q: string; min: string; num: string }) => {
      const serper = process.env.SERPER_API_KEY || '';
      if (!serper) { console.log('Missing SERPER_API_KEY'); return; }
      const openai = process.env.OPENAI_API_KEY;
      const queries = opts.q.split(',').map(s => s.trim()).filter(Boolean);
      const minBudget = Number(opts.min || '0') || 0;
      const maxPerQuery = Number(opts.num || '10') || 10;
      const items = await scanWeb({ queries, maxPerQuery, minBudget, serperApiKey: serper, openaiApiKey: openai });
      const store = readStore();
      store.offers = store.offers || {};
      let imported = 0;
      for (const it of items) {
        const id = `offer:web:${it.id}`;
        if (store.offers[id]) continue;
        store.offers[id] = { id, title: it.title, mode: 'portal', tags: ['web','ai'], url: it.url, budget: it.budget } as any;
        imported++;
      }
      writeStore(store);
      console.log(items);
      console.log(`Imported ${imported} web opportunities.`);
    });

  // Email inbox commands (no Upwork API)
  // Email/IMAP features removed in ALT-only mode

  // Upwork reply removed in ALT-only mode

  program.command('top').description('Show top scored jobs').action(() => {
    const store = readStore();
    const list = Object.values(store.jobs) as any[];
    list.sort((a,b)=> (b as any).score - (a as any).score);
    console.log(list.slice(0,10));
  });

  program.command('open')
    .argument('<jobId>')
    .description('Open job in browser')
    .action(async (jobId: string) => {
      const store = readStore();
      const item = (store.jobs as any)[jobId];
      if (!item) return console.log('Job not found');
      await openUrl(item.job.url);
    });

  program.command('copy')
    .argument('<jobId>')
    .description('Copy short pitch placeholder to clipboard')
    .action(async (jobId: string) => {
      const store = readStore();
      const item = (store.jobs as any)[jobId];
      if (!item) return console.log('Job not found');
      await copyText(`[Pitch for ${item.job.title}]`);
      console.log('Copied.');
    });

  return program;
}


