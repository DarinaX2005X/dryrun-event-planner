import "server-only";
import type { z } from "zod";

export interface LlmConfig {
  apiKey: string;
  model: string;
  timeoutMs: number;
  maxTokens: number;
}

export function llmConfigFromEnv(env: Record<string, string | undefined> = process.env): LlmConfig | null {
  const apiKey = env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) return null;
  return {
    apiKey,
    model: env.OPENROUTER_MODEL?.trim() || "google/gemini-3.5-flash-lite",
    timeoutMs: Number(env.LLM_TIMEOUT_MS) || 20_000,
    maxTokens: Number(env.LLM_MAX_TOKENS) || 1_800,
  };
}

/** Pulls the first JSON object out of a model reply, tolerating code fences. */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = (fenced ? fenced[1] : text).trim();
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("No JSON object in reply");
  return JSON.parse(body.slice(start, end + 1));
}

export type Fetcher = typeof fetch;

/**
 * Calls OpenRouter's chat completions endpoint and validates the JSON reply
 * with a zod schema. One retry on network, HTTP or validation errors; the
 * caller falls back to the rules engine if both attempts fail.
 */
export async function chatJson<T>(
  cfg: LlmConfig,
  system: string,
  user: string,
  schema: z.ZodType<T>,
  fetcher: Fetcher = fetch,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetcher("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.apiKey}`,
          "Content-Type": "application/json",
          "X-Title": "Dry Run event planner",
        },
        body: JSON.stringify({
          model: cfg.model,
          temperature: 0.3,
          max_tokens: cfg.maxTokens,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
        }),
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });
      if (!res.ok) throw new Error(`OpenRouter HTTP ${res.status}`);
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const content = data.choices?.[0]?.message?.content;
      if (!content) throw new Error("Empty reply");
      return schema.parse(extractJson(content));
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("LLM call failed");
}
