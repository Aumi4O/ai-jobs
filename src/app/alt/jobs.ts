export interface JobPlatform {
  id: string;
  title: string;
  url: string;
  tags: string[];
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

export const JOB_PLATFORMS: JobPlatform[] = [
  { id: `jobs:${slugify('Resourceful Talent Group')}`, title: 'Resourceful Talent Group — Careers', url: 'https://resourcefultalentgroup.com', tags: ['jobs','ai','video','luxury','ny'] },
  { id: `jobs:${slugify('Wellfound')}`, title: 'Wellfound (AngelList) — AI Fashion Roles', url: 'https://wellfound.com', tags: ['jobs','startup','ai','fashion','remote'] },
  { id: `jobs:${slugify('Industrial Color / CoCreativ')}`, title: 'Industrial Color / CoCreativ Jobs (Workable)', url: 'https://jobs.workable.com', tags: ['jobs','ai','photo','video','ny'] },
  { id: `jobs:${slugify('AI Artist Jobs')}`, title: 'AI Artist Jobs — Board', url: 'https://aiartistjobs.co', tags: ['jobs','ai','artist','video','remote'] },
  { id: `jobs:${slugify('Mediabistro')}`, title: 'Mediabistro — Creative Jobs (AI/Design)', url: 'https://www.mediabistro.com', tags: ['jobs','creative','ai','design','ny'] },
  { id: `jobs:${slugify('Brkfst')}`, title: 'Brkfst.io — Creative/AI Roles', url: 'https://www.brkfst.io', tags: ['jobs','creative','ai'] },
  { id: `jobs:${slugify('Workable')}`, title: 'Workable — Hosted Job Listings', url: 'https://jobs.workable.com', tags: ['jobs','hosted','ai'] }
];



