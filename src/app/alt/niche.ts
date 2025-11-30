export interface NichePlatform {
  id: string;
  title: string;
  url: string;
  tags: string[];
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

export const NICHE_PLATFORMS: NichePlatform[] = [
  {
    id: `platform:${slugify('AI Fashion Week')}`,
    title: 'AI Fashion Week (AIFW) — Open Calls & Community',
    url: 'https://fashionweek.ai',
    tags: ['fashion','ai','open-call','community','alt']
  },
  {
    id: `platform:${slugify('The Fabricant')}`,
    title: 'The Fabricant — Digital Fashion House & Community',
    url: 'https://thefabricant.com',
    tags: ['fashion','digital-fashion','community','alt']
  },
  {
    id: `platform:${slugify('DRESSX')}`,
    title: 'DRESSX — Digital Fashion Platform & Challenges',
    url: 'https://dressx.com',
    tags: ['fashion','digital-fashion','challenges','alt']
  },
  {
    id: `platform:${slugify('Not Just A Label')}`,
    title: 'Not Just A Label (NJAL) — Designer Platform',
    url: 'https://industry.notjustalabel.com',
    tags: ['fashion','designer','platform','alt']
  },
  {
    id: `platform:${slugify('OpenFashion')}`,
    title: 'OpenFashion — AI Fashion Challenge Hub',
    url: 'https://open-fashion.com',
    tags: ['fashion','ai','challenge','alt']
  }
];



