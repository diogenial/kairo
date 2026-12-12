import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import OpenAI from "openai";
import type { ResponseCreateParamsNonStreaming } from "openai/resources/responses/responses";

// Pin the explicitly eligible snapshot: aliases can change without a deployment.
export const COMPLIMENTARY_MODEL = "gpt-5.4-mini-2026-03-17";
export const AI_BUDGET_MESSAGE = "Pulsuz AI istifadəsi hazırda bağlıdır və ya gündəlik təhlükəsiz limitə çatıb. Limit Bakı vaxtı ilə 04:05-də yenilənir. Saxlanmış dərslər və sınaqlar açıqdır.";

export class AIBudgetError extends Error {
  constructor() { super(AI_BUDGET_MESSAGE); this.name = "AIBudgetError"; }
}

export function isAIBudgetError(error: unknown): boolean {
  return error instanceof Error && error.message === AI_BUDGET_MESSAGE;
}

export function reservationSize(body: ResponseCreateParamsNonStreaming): number {
  const allowed = new Set(["model", "input", "reasoning", "max_output_tokens", "store", "text"]);
  if (Object.keys(body).some(key => !allowed.has(key)) || body.model !== COMPLIMENTARY_MODEL || body.store !== false) throw new AIBudgetError();
  const output = body.max_output_tokens;
  if (!Number.isSafeInteger(output) || !output || output < 1 || output > 16000) throw new AIBudgetError();

  const rawInput = body.input as unknown;
  const rawMessages: unknown[] = typeof rawInput === "string"
    ? [{ role: "user", content: rawInput }]
    : Array.isArray(rawInput) ? rawInput : [];
  if (!rawMessages.length || rawMessages.length > 30) throw new AIBudgetError();

  let imageCount = 0;
  const budgetMessages: Array<{ role: string; content: unknown }> = [];
  for (const raw of rawMessages) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new AIBudgetError();
    const item = raw as Record<string, unknown>;
    const role = item.role;
    const content = item.content;
    if (typeof role !== "string" || !["system", "developer", "user", "assistant"].includes(role) ||
      content === undefined || Object.keys(item).some(key => !["role", "content"].includes(key))) throw new AIBudgetError();
    if (typeof content === "string") {
      budgetMessages.push({ role, content });
      continue;
    }
    if (role !== "user" || !Array.isArray(content) || content.length > 3) throw new AIBudgetError();
    const safeParts: Array<{ type: string; text?: string }> = [];
    for (const rawPart of content) {
      if (!rawPart || typeof rawPart !== "object" || Array.isArray(rawPart)) throw new AIBudgetError();
      const part = rawPart as Record<string, unknown>;
      if (part.type === "input_text" && typeof part.text === "string" &&
        Object.keys(part).every(key => ["type", "text"].includes(key))) {
        safeParts.push({ type: "input_text", text: part.text });
      } else if (part.type === "input_image" && typeof part.image_url === "string" &&
        part.image_url.length <= 270000 &&
        part.image_url.startsWith("data:image/jpeg;base64,") && /^[A-Za-z0-9+/=]+$/.test(part.image_url.slice("data:image/jpeg;base64,".length)) &&
        (part.detail === undefined || ["auto", "low", "high"].includes(String(part.detail))) &&
        Object.keys(part).every(key => ["type", "image_url", "detail"].includes(key)) &&
        imageCount === 0) {
        imageCount++;
        safeParts.push({ type: "input_image", text: "[bounded 1200px JPEG image]" });
      } else {
        throw new AIBudgetError();
      }
    }
    budgetMessages.push({ role, content: safeParts });
  }
  // Image bytes are not tokens. Replace validated base64 with a fixed 50k-token
  // worst-case reserve; the client caps images to 1200px and 190 KB JPEG.
  const budgetBody = { ...body, input: budgetMessages };
  const reserved = Buffer.byteLength(JSON.stringify(budgetBody), "utf8") * 2 +
    imageCount * 50000 + 8192 + budgetMessages.length * 512 + output;
  if (reserved > 300000) throw new AIBudgetError();
  return reserved;
}

export function budgetedAI() {
  return { responses: { create: async (body: ResponseCreateParamsNonStreaming, options?: { signal?: AbortSignal }) => {
    const frozenBody = structuredClone(body);
    const tokens = reservationSize(frozenBody);
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    const secret = process.env.ACTIVITY_SERVER_SECRET;
    if (!url || !publishable || !secret || !process.env.OPENAI_API_KEY) throw new AIBudgetError();
    options?.signal?.throwIfAborted();
    const db = createClient(url, publishable, {
      global: { headers: { "x-kairo-audit": secret } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await db.rpc("reserve_ai_tokens", { request_id: randomUUID(), requested_model: frozenBody.model, token_reservation: tokens });
    if (error || data !== true) throw new AIBudgetError();
    options?.signal?.throwIfAborted();
    // Never retry automatically or fall back to a different, paid model.
    return new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 80000, maxRetries: 0 }).responses.create({ ...frozenBody, service_tier: "default" }, options);
  } } };
}
