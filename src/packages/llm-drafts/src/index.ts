import OpenAI from 'openai';

export interface DraftsOutput {
  short: string;
  premium: string;
  screening: string[];
  clarifying: string[];
  cases: { title: string; url: string }[];
}

export class DraftGenerator {
  private client: OpenAI;
  constructor(apiKey: string) {
    this.client = new OpenAI({ apiKey });
  }
  async generate(input: { title: string; description: string; lang?: string }): Promise<DraftsOutput> {
    const model = process.env.OPENAI_MODEL || 'gpt-5.1';
    const sys = 'Write like Dior with Ogilvy structure; concrete, fashion-marketing tone.';
    const user = `Job title: ${input.title}\nDesc: ${input.description}\nReturn STRICT JSON with keys: short,premium,screening,clarifying,cases (cases is array of {title,url}).`;
    const maxTokens = Number(process.env.OPENAI_MAX_COMPLETIONS || process.env.OPENAI_MAX_OUTPUT_TOKENS || '800');
    const res: any = await (this.client as any).responses.create({
      model,
      temperature: 1,
      max_completion_tokens: maxTokens,
      response_format: { type: 'json_object' },
      input: `System: ${sys}\nUser: ${user}`,
    });
    const text = (res.output_text as string) || '{}';
    const parsed = JSON.parse(text);
    return {
      short: parsed.short || '',
      premium: parsed.premium || '',
      screening: parsed.screening || [],
      clarifying: parsed.clarifying || [],
      cases: parsed.cases || [],
    };
  }
}


