import { request } from 'undici';
import OpenAI from 'openai';

function safeJsonParse(s){
  try { return JSON.parse(s); } catch {}
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(s.slice(start, end+1)); } catch {}
  }
  return null;
}

async function callMcpJson({ mcpUrl, model, temperature, maxTokens, system, userText, jsonSchema }){
  // Try a generic FastAPI MCP route that returns strict JSON according to schema
  const payload = {
    model: model || 'gpt-5.1',
    temperature: typeof temperature === 'number' ? temperature : 0.2,
    max_tokens: typeof maxTokens === 'number' ? maxTokens : 6000,
    system,
    prompt: userText,
    schema: jsonSchema?.schema || jsonSchema,
  };
  const candidates = [
    `${mcpUrl.replace(/\/$/,'')}/chat/json`,
    `${mcpUrl.replace(/\/$/,'')}/generate`,
  ];
  let lastErr;
  for (const url of candidates){
    try{
      const res = await request(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const text = await res.body.text();
      if (res.statusCode >= 400) { lastErr = new Error(`MCP ${res.statusCode}: ${text.slice(0,200)}`); continue; }
      const json = safeJsonParse(text);
      if (json) return json;
      lastErr = new Error('MCP returned non-JSON payload');
    }catch(e){ lastErr = e; }
  }
  throw lastErr || new Error('MCP request failed');
}

async function callOpenAiJson({ model, temperature, maxTokens, system, userText, jsonSchema }){
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY || '' });
  // Prefer Responses API with JSON schema
  try{
    const resp = await openai.responses.create({
      model: model || 'gpt-5.1',
      temperature: typeof temperature === 'number' ? temperature : 0.2,
      max_output_tokens: typeof maxTokens === 'number' ? maxTokens : 4000,
      response_format: { type: 'json_schema', json_schema: jsonSchema },
      input: [ { role: 'system', content: system }, { role: 'user', content: userText } ]
    });
    let txt = '';
    try {
      // @ts-ignore
      txt = resp.output_text || '';
      if (!txt) {
        // @ts-ignore
        const msg = resp.output?.[0]?.content?.find?.(c => c.type === 'output_text');
        // @ts-ignore
        txt = msg?.text || '';
      }
    } catch {}
    const json = safeJsonParse(txt);
    if (json) return json;
  } catch {}
  // Fallback to chat.completions JSON
  const resp2 = await openai.chat.completions.create({
    model: model || 'gpt-5.1',
    temperature: typeof temperature === 'number' ? temperature : 0.2,
    max_tokens: typeof maxTokens === 'number' ? maxTokens : 6000,
    response_format: { type: 'json_object' },
    messages: [ { role: 'system', content: system }, { role: 'user', content: userText } ]
  });
  const txt2 = resp2.choices?.[0]?.message?.content || '';
  const json2 = safeJsonParse(txt2);
  if (json2) return json2;
  throw new Error('OpenAI did not return valid JSON');
}

export async function generateJsonWithSchema({ backend, mcpUrl, model, temperature, maxTokens, system, userText, jsonSchema }){
  const useMcp = (backend === 'mcp') || (!!mcpUrl && backend !== 'openai');
  if (useMcp) return await callMcpJson({ mcpUrl: mcpUrl || 'http://localhost:8000', model, temperature, maxTokens, system, userText, jsonSchema });
  return await callOpenAiJson({ model, temperature, maxTokens, system, userText, jsonSchema });
}



