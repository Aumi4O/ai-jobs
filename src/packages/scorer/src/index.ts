export interface ScoreDetail {
  total: number;
  reasons: string[];
}

export function scoreJob(input: { title: string; description: string; budget?: number }): ScoreDetail {
  const reasons: string[] = [];
  let score = 0;
  const text = `${input.title}\n${input.description}`.toLowerCase();
  if (/fashion|beauty|luxury|lookbook|campaign/.test(text)) { score += 30; reasons.push('Niche match'); }
  if (/midjourney|kling|veo|ai/.test(text)) { score += 20; reasons.push('GenAI fit'); }
  if (input.budget && input.budget >= 300) { score += 20; reasons.push('Budget ok'); }
  if (/retainer|ongoing|monthly/.test(text)) { score += 15; reasons.push('Retainer potential'); }
  if (/red flag|unpaid|spec work|test without pay/.test(text)) { score -= 20; reasons.push('Possible risk'); }
  if (score < 0) score = 0;
  if (score > 100) score = 100;
  return { total: score, reasons };
}

export function scoreOffer(input: { title?: string; text?: string; budget?: number; createdAt?: string }): ScoreDetail {
  const reasons: string[] = [];
  let score = 0;
  const text = `${input.title || ''}\n${input.text || ''}`.toLowerCase();

  // Domain fit
  if (/fashion|beauty|luxury|lookbook|campaign|editorial/.test(text)) { score += 25; reasons.push('Fashion/beauty'); }
  // GenAI relevance
  if (/(midjourney|midjorney|midjornye|genai|ai image|ai video|stable diffusion|runway|sora|gen-3|luma|pika|comfyui|kling|veo)/.test(text)) { score += 25; reasons.push('GenAI match'); }

  // Budget tiers
  const b = input.budget || 0;
  if (b >= 300 && b < 1000) { score += 10; reasons.push('Budget ≥ $300'); }
  if (b >= 1000 && b < 3000) { score += 25; reasons.push('Budget ≥ $1k'); }
  if (b >= 3000) { score += 35; reasons.push('Budget ≥ $3k'); }

  // Recency boost (within last 3 days)
  if (input.createdAt) {
    const dt = new Date(input.createdAt).getTime();
    if (!Number.isNaN(dt)) {
      const days = (Date.now() - dt) / (1000 * 60 * 60 * 24);
      if (days <= 3) { score += 10; reasons.push('Fresh'); }
    }
  }

  // Risk heuristics
  if (/(unpaid|spec work|free test|$5|$10|cheap|low budget)/.test(text)) { score -= 20; reasons.push('Low budget risk'); }

  if (score < 0) score = 0;
  if (score > 100) score = 100;
  return { total: score, reasons };
}

export function prioritizeOffer(input: {
  title?: string;
  text?: string;
  budget?: number;
  createdAt?: string;
  clientTotalSpendUsd?: number;
  clientPaymentVerified?: boolean;
  clientHireRate?: number; // 0-100
  clientRating?: number;   // 0-5
  clientReviewsCount?: number;
  proposalsCount?: number;
  experienceLevel?: 'ENTRY'|'INTERMEDIATE'|'EXPERT';
  industry?: string;
  projectDurationTag?: 'short'|'medium'|'long';
  isHourly?: boolean;
  hourlyRate?: number;
  estHours?: number;
  retainerHint?: boolean;
}): { score: number; reasons: string[]; evUsd: number; roi: number; retainProb: number } {
  const base = scoreOffer({ title: input.title, text: input.text, budget: input.budget, createdAt: input.createdAt });
  const reasons = [...base.reasons];

  // Expected value (EV): choose budget or hourly * hours
  const oneOff = Math.max(0, input.budget || 0);
  const hourlyTotal = (input.isHourly ? (input.hourlyRate || 0) * (input.estHours || 0) : 0);
  const evUsd = Math.max(oneOff, hourlyTotal);

  // Client spend multiplier
  const spend = Math.max(0, input.clientTotalSpendUsd || 0);
  let spendBoost = 0;
  if (spend >= 10000 && spend < 50000) spendBoost = 5;
  if (spend >= 50000 && spend < 200000) spendBoost = 12;
  if (spend >= 200000) spendBoost = 20;
  if (spendBoost) reasons.push(`Client spend +${spendBoost}`);

  // Payment verification
  if (input.clientPaymentVerified === true) { reasons.push('Payment verified'); }
  const payBoost = input.clientPaymentVerified === true ? 8 : 0;

  // Hire rate
  let hireBoost = 0;
  const hr = input.clientHireRate ?? -1;
  if (hr >= 80) { hireBoost = 10; reasons.push('High hire rate'); }
  else if (hr >= 65) { hireBoost = 6; reasons.push('Good hire rate'); }
  else if (hr >= 0 && hr < 20) { hireBoost = -10; reasons.push('Very low hire rate'); }
  else if (hr >= 20 && hr < 40) { hireBoost = -5; reasons.push('Low hire rate'); }

  // Ratings
  let ratingBoost = 0;
  const rating = input.clientRating ?? -1;
  const reviews = input.clientReviewsCount ?? 0;
  if (rating >= 4.7 && reviews >= 10) { ratingBoost = 8; reasons.push('Top-rated client'); }
  else if (rating > 0 && rating <= 3.5 && reviews >= 5) { ratingBoost = -12; reasons.push('Poor client rating'); }

  // Proposals competition (fewer is better)
  let compBoost = 0;
  const pc = input.proposalsCount ?? -1;
  if (pc >= 0 && pc <= 5) { compBoost = 10; reasons.push('Low competition'); }
  else if (pc > 5 && pc <= 10) { compBoost = 6; reasons.push('Moderate competition'); }
  else if (pc > 20) { compBoost = -8; reasons.push('High competition'); }

  // Experience level fit
  let expBoost = 0;
  if (input.experienceLevel === 'EXPERT') { expBoost = 5; reasons.push('Expert-level'); }
  else if (input.experienceLevel === 'ENTRY') { expBoost = -2; reasons.push('Entry-level'); }

  // Industry/domain boost
  const industry = (input.industry || '').toLowerCase();
  if (/(fashion|beauty|luxury|advertising|media|retail)/.test(industry)) { reasons.push('Industry fit'); }
  const industryBoost = /(fashion|beauty|luxury|advertising|media|retail)/.test(industry) ? 8 : 0;

  // Project duration hint
  const durBoost = input.projectDurationTag === 'long' ? 10 : input.projectDurationTag === 'medium' ? 4 : 0;
  if (durBoost > 0) reasons.push('Longer duration');

  // Retainer probability
  let retainProb = 0.1;
  if (/(retainer|ongoing|monthly|campaign|content calendar|weekly)/.test((input.text || '').toLowerCase())) retainProb += 0.3;
  if (input.retainerHint) retainProb += 0.2;
  if (evUsd >= 3000) retainProb += 0.1;
  if (retainProb > 0.9) retainProb = 0.9;

  // ROI vs connects cost (assume 16 connects ~$2.56 per apply → round 3$)
  const connectsCost = 3;
  const roi = connectsCost > 0 ? (evUsd / connectsCost) : evUsd;

  const score = Math.min(
    100,
    base.total +
    spendBoost + payBoost + hireBoost + ratingBoost + compBoost + expBoost + industryBoost + durBoost +
    Math.min(20, Math.floor(evUsd / 1000)) +
    Math.floor(retainProb * 10)
  );
  return { score, reasons, evUsd, roi, retainProb };
}







