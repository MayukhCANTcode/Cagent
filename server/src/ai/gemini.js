import { config } from '../config.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export class GeminiError extends Error {
  constructor(message, { status, retryable = false } = {}) {
    super(message);
    this.name = 'GeminiError';
    this.status = status;
    this.retryable = retryable;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Thin, dependency-free Gemini client.
 *
 * Deliberately low-level: structured output is enforced through
 * responseJsonSchema rather than by asking the model nicely in the prompt,
 * because "return only JSON" instructions fail a few percent of the time and
 * a few percent of a student's deadlines is not acceptable.
 */
export async function generateJson({
  systemInstruction,
  contents,
  schema,
  temperature = 0.15,
  maxOutputTokens = 2048,
  timeoutMs = 20000,
  attempts = 3,
  model = config.gemini.model,
}) {
  if (!config.gemini.enabled) {
    throw new GeminiError('GEMINI_API_KEY is not configured', { status: 503 });
  }

  const body = {
    systemInstruction: systemInstruction
      ? { role: 'system', parts: [{ text: systemInstruction }] }
      : undefined,
    contents,
    generationConfig: {
      temperature,
      topP: 0.9,
      maxOutputTokens,
      responseMimeType: 'application/json',
      responseSchema: schema,
      thinkingConfig: { thinkingBudget: 0 },
    },
    safetySettings: [
      'HARM_CATEGORY_HARASSMENT',
      'HARM_CATEGORY_HATE_SPEECH',
      'HARM_CATEGORY_SEXUALLY_EXPLICIT',
      'HARM_CATEGORY_DANGEROUS_CONTENT',
    ].map((category) => ({ category, threshold: 'BLOCK_ONLY_HIGH' })),
  };

  const candidateModels = [...new Set([model, 'gemini-2.5-flash-lite', 'gemini-2.0-flash'])];

  let lastError;
  for (const activeModel of candidateModels) {
    const reqBody = activeModel.includes('2.5')
      ? body
      : {
          ...body,
          generationConfig: {
            ...body.generationConfig,
            thinkingConfig: undefined,
          },
        };

    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(`${BASE}/${activeModel}:generateContent`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-goog-api-key': config.gemini.apiKey,
          },
          body: JSON.stringify(reqBody),
          signal: controller.signal,
        });

        if (!res.ok) {
          const text = await res.text().catch(() => '');
          // On 429 quota exceeded, immediately try the next fallback model instead of burning retries.
          const retryable = res.status >= 500;
          throw new GeminiError(`Gemini ${res.status}: ${text.slice(0, 400)}`, {
            status: res.status,
            retryable,
          });
        }

        const json = await res.json();
        const candidate = json.candidates?.[0];
        if (!candidate) throw new GeminiError('Gemini returned no candidates', { retryable: true });
        if (candidate.finishReason === 'MAX_TOKENS') {
          throw new GeminiError('Gemini response truncated', { retryable: true });
        }

        const text = (candidate.content?.parts || [])
          .map((p) => p.text || '')
          .join('')
          .trim();
        if (!text) throw new GeminiError('Gemini returned empty text', { retryable: true });

        return {
          data: parseJsonLoosely(text),
          raw: text,
          usage: json.usageMetadata || null,
          model: activeModel,
        };
      } catch (err) {
        lastError = err;
        const retryable =
          err.name === 'AbortError' || err.retryable || err instanceof SyntaxError;
        if (!retryable || attempt === attempts) break;
        await sleep(350 * 2 ** (attempt - 1) + Math.random() * 200);
      } finally {
        clearTimeout(timer);
      }
    }
  }
  throw lastError instanceof GeminiError
    ? lastError
    : new GeminiError(lastError?.message || 'Gemini request failed');
}

/**
 * responseSchema makes well-formed JSON overwhelmingly likely, but a model can
 * still wrap output in a fence under load. Strip the obvious wrappers before
 * giving up.
 */
export function parseJsonLoosely(text) {
  const cleaned = text
    .replace(/^﻿/, '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```$/, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const first = cleaned.indexOf('{');
    const last = cleaned.lastIndexOf('}');
    if (first !== -1 && last > first) {
      return JSON.parse(cleaned.slice(first, last + 1));
    }
    throw new SyntaxError(`Could not parse model output as JSON: ${cleaned.slice(0, 200)}`);
  }
}
