/**
 * Resilient Cloudflare Workers AI chat helper.
 * Replaces deprecated `@cf/meta/llama-3.1-8b-instruct-fp8` (deprecated 2026-11-20)
 * with an ordered chain of active Cloudflare Workers AI multilingual instruct models.
 */

export const WORKERS_AI_CHAT_MODELS = [
  '@cf/meta/llama-3.1-8b-instruct-fast',
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  '@cf/meta/llama-4-scout-17b-16e-instruct',
  '@cf/mistralai/mistral-small-3.1-24b-instruct'
] as const;

export function extractWorkersAiText(aiResponse: any): string {
  if (!aiResponse) return '';
  if (typeof aiResponse === 'string') return aiResponse;

  // Classic Cloudflare Workers AI format
  if (typeof aiResponse.response === 'string') return aiResponse.response;
  if (typeof aiResponse.result === 'string') return aiResponse.result;
  if (aiResponse.result && typeof aiResponse.result === 'object' && typeof aiResponse.result.text === 'string') {
    return aiResponse.result.text;
  }
  if (aiResponse.response && typeof aiResponse.response === 'object' && typeof aiResponse.response.text === 'string') {
    return aiResponse.response.text;
  }

  // OpenAI-compatible format returned by newer Llama 4 / Mistral Workers AI models
  const choiceContent = aiResponse.choices?.[0]?.message?.content;
  if (typeof choiceContent === 'string') return choiceContent;
  if (Array.isArray(choiceContent)) {
    return choiceContent
      .map((part: any) => (typeof part === 'string' ? part : (part?.text || '')))
      .join('');
  }

  return '';
}

export async function runWorkersAiChat(
  ai: any,
  payload: {
    messages: Array<{ role: string; content: string }>;
    max_tokens?: number;
    temperature?: number;
  }
): Promise<{ model: string; raw: any; text: string }> {
  if (!ai || typeof ai.run !== 'function') {
    throw new Error('Workers AI binding is not available.');
  }

  let lastError: any = null;
  for (const model of WORKERS_AI_CHAT_MODELS) {
    try {
      const raw = await ai.run(model, payload);
      const text = extractWorkersAiText(raw).trim();
      if (text) {
        return { model, raw, text };
      }
      lastError = new Error(`Model ${model} returned an empty response.`);
    } catch (err: any) {
      lastError = err;
      console.warn(`[WORKERS AI] Model ${model} failed (${err?.message || err}); trying next fallback model...`);
    }
  }

  throw lastError || new Error('All Cloudflare Workers AI fallback models failed.');
}
