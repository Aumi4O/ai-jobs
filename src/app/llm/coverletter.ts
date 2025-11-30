import OpenAI from 'openai';

export async function generateCoverLetter(apiKey: string, outlet: string, tags: string[]): Promise<string> {
  const client = new OpenAI({ apiKey });
  const model = process.env.OPENAI_MODEL || 'gpt-5.1';
  const maxTokens = Number(process.env.OPENAI_MAX_COMPLETIONS || process.env.OPENAI_MAX_OUTPUT_TOKENS || '600');
  const website = process.env.PROFILE_WEBSITE || '';
  const phone = process.env.PROFILE_PHONE || '';
  const email = process.env.PROFILE_EMAIL || '';
  const sys = 'You are a senior fashion copywriter. Keep it elegant, concrete, and brand-relevant.';
  const usr = `Outlet: ${outlet}\nTags: ${tags.join(', ')}\nPortfolio: ${website}\nContact: ${email}${phone?` | ${phone}`:''}\n\nWrite a concise 150-180 word email cover letter with:\n- 3-5 bullet points (wins, tools: Midjourney/Stable Diffusion/Runway/Pika/ComfyUI, business impact)\n- Close with availability this week\n- Signature with name and contact.`;
  // Prefer Responses API (GPT-5), fallback to Chat Completions if unavailable
  try {
    const res: any = await (client as any).responses.create({
      model,
      temperature: 0.7,
      max_completion_tokens: maxTokens,
      input: `System: ${sys}\nUser: ${usr}`,
    });
    const txt = (res as any)?.output_text;
    if (txt && typeof txt === 'string') return txt.trim();
  } catch {
    // noop, fallback below
  }
  try {
    const res = await (client as any).chat.completions.create({
      model,
      temperature: 0.7,
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: sys },
        { role: 'user', content: usr },
      ],
    });
    const txt = res?.choices?.[0]?.message?.content || '';
    return String(txt).trim();
  } catch {
    // Final minimal fallback
    return `Hello,\n\nI create brand-true AI imagery and video for fashion/beauty. Portfolio: ${website || '(on request)'}\n\n- Tools: Midjourney, Stable Diffusion, Runway, Pika, ComfyUI\n- Fast iteration; consistent art direction\n- Measurable lift across paid/organic\n- Comfortable with briefs, credits, stakeholder review\n\nAvailable this week to discuss ${outlet}.\n\nBest,\n${email}${phone?` | ${phone}`:''}`;
  }
}

