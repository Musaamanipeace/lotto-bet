import { VaultAIProvider } from '@/types';
import { getUnlockedKey } from '@/lib/key-vault';
import { callLlmFromBrowser } from '@/lib/llm/providers';
import type { AiJobKind } from '@/lib/aiJobs';

export interface RunPreparedJobInput {
  kind: AiJobKind;
  provider: VaultAIProvider;
  model?: string;
  prepareBody: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}

export type RunPreparedJobResult =
  | {
      ok: true;
      kind: AiJobKind;
      provider: VaultAIProvider;
      model: string;
      data: Record<string, unknown>;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Standard P9 client execution flow:
 * 1. Read unlocked key strictly from module-scoped vault memory.
 * 2. POST /api/ai/prepare (zero keys sent).
 * 3. Call LLM provider directly from browser with key in headers only.
 * 4. POST /api/ai/finish (zero keys sent) to validate output & consume job.
 */
export async function runPreparedBrowserAiJob(
  input: RunPreparedJobInput
): Promise<RunPreparedJobResult> {
  const fetchImpl = input.fetchImpl || fetch;
  const apiKey = getUnlockedKey(input.provider);
  if (!apiKey) {
    return {
      ok: false,
      error: `AI key vault is locked for ${input.provider}. Open Settings to unlock with your passphrase.`,
    };
  }

  const prepRes = await fetchImpl('/api/ai/prepare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kind: input.kind,
      ...input.prepareBody,
    }),
  });

  const prepJson = (await prepRes.json().catch(() => null)) as {
    success?: boolean;
    error?: string;
    jobId?: string;
    systemInstruction?: string;
    messages?: { role: 'user' | 'assistant' | 'system'; content: string }[];
    jsonSchema?: Record<string, unknown>;
    responseMimeType?: 'application/json' | 'text/plain';
    temperature?: number;
  } | null;

  if (!prepRes.ok || !prepJson?.success || !prepJson.jobId) {
    return {
      ok: false,
      error: prepJson?.error || `Failed to prepare AI job (${prepRes.status})`,
    };
  }

  const llmRes = await callLlmFromBrowser(
    {
      provider: input.provider,
      apiKey,
      model: input.model,
      systemInstruction: prepJson.systemInstruction || '',
      messages: prepJson.messages || [],
      temperature: prepJson.temperature,
      responseMimeType: prepJson.responseMimeType,
      jsonSchema: prepJson.jsonSchema,
    },
    fetchImpl
  );

  if (!llmRes.ok) {
    return { ok: false, error: llmRes.error };
  }

  const finishRes = await fetchImpl('/api/ai/finish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jobId: prepJson.jobId,
      rawText: llmRes.rawText,
    }),
  });

  const finishJson = (await finishRes.json().catch(() => null)) as {
    success?: boolean;
    error?: string;
    data?: Record<string, unknown>;
  } | null;

  if (!finishRes.ok || !finishJson?.success || !finishJson.data) {
    return {
      ok: false,
      error: finishJson?.error || `Validation failed on finish (${finishRes.status})`,
    };
  }

  return {
    ok: true,
    kind: input.kind,
    provider: llmRes.provider,
    model: llmRes.model,
    data: finishJson.data,
  };
}
