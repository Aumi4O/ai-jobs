export function scoreTags(tags: string[]): number {
  const boosts = new Set([
    'fashion', 'editorial', 'beauty', 'campaign', 'lookbook', 'film', 'photo', 'portrait', 'ai', 'generative'
  ]);
  let score = 0;
  for (const tag of tags) {
    if (boosts.has(tag)) score += 10;
  }
  if (score > 100) score = 100;
  return score;
}

