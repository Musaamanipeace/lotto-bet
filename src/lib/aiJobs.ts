import crypto from 'node:crypto';
import { formatDbError, hasDatabaseConfigured, queryDb } from './db';
import { containsBannedTerminology } from './terminology';
export { containsBannedTerminology };

export type AiJobKind = 'agent' | 'analyze' | 'extract_signals' | 'explain_picks';

export const AI_JOB_TTL_MS = 10 * 60 * 1000; // 10 minutes

export interface AiJobRecord {
  id: string;
  userId: string;
  kind: AiJobKind;
  promptHash: string;
  metadata: Record<string, unknown>;
  expiresAt: string;
  used: boolean;
  createdAt: string;
}

export interface AiJobStore {
  createJob(input: {
    userId: string;
    kind: AiJobKind;
    promptHash: string;
    metadata: Record<string, unknown>;
    expiresAt: Date;
  }): Promise<AiJobRecord>;
  getJobById(id: string): Promise<AiJobRecord | null>;
  consumeJob(
    id: string,
    userId: string,
    nowMs?: number
  ): Promise<
    | { ok: true; job: AiJobRecord }
    | { ok: false; status: 403 | 404 | 409 | 410; error: string }
  >;
}

export function createMemoryAiJobStore(): AiJobStore {
  const map = new Map<string, AiJobRecord>();
  return {
    async createJob(input) {
      const id = crypto.randomUUID();
      const rec: AiJobRecord = {
        id,
        userId: input.userId,
        kind: input.kind,
        promptHash: input.promptHash,
        metadata: input.metadata,
        expiresAt: input.expiresAt.toISOString(),
        used: false,
        createdAt: new Date().toISOString(),
      };
      map.set(id, rec);
      return rec;
    },
    async getJobById(id) {
      return map.get(id) || null;
    },
    async consumeJob(id, userId, nowMs = Date.now()) {
      const job = map.get(id);
      if (!job) return { ok: false, status: 404, error: 'AI job not found' };
      if (job.userId !== userId) {
        return { ok: false, status: 403, error: 'AI job does not belong to signed-in user' };
      }
      if (job.used) {
        return { ok: false, status: 409, error: 'AI job has already been consumed' };
      }
      if (new Date(job.expiresAt).getTime() <= nowMs) {
        return { ok: false, status: 410, error: 'AI job has expired' };
      }
      job.used = true;
      return { ok: true, job };
    },
  };
}

export function createPostgresAiJobStore(): AiJobStore {
  return {
    async createJob(input) {
      if (!hasDatabaseConfigured()) {
        throw new Error('Database not configured');
      }
      try {
        const res = await queryDb<{
          id: string;
          user_id: string;
          kind: AiJobKind;
          prompt_hash: string;
          metadata: Record<string, unknown>;
          expires_at: string;
          used: boolean;
          created_at: string;
        }>(
          `INSERT INTO ai_jobs (user_id, kind, prompt_hash, metadata, expires_at, used)
           VALUES ($1, $2, $3, $4::jsonb, $5, FALSE)
           RETURNING id, user_id, kind, prompt_hash, metadata, expires_at, used, created_at`,
          [
            input.userId,
            input.kind,
            input.promptHash,
            JSON.stringify(input.metadata || {}),
            input.expiresAt.toISOString(),
          ]
        );
        const r = res.rows[0];
        return {
          id: r.id,
          userId: r.user_id,
          kind: r.kind,
          promptHash: r.prompt_hash,
          metadata: r.metadata || {},
          expiresAt: new Date(r.expires_at).toISOString(),
          used: r.used,
          createdAt: new Date(r.created_at).toISOString(),
        };
      } catch (err) {
        throw new Error(formatDbError(err, '013_ai_jobs.sql'));
      }
    },
    async getJobById(id) {
      if (!hasDatabaseConfigured()) return null;
      const res = await queryDb<{
        id: string;
        user_id: string;
        kind: AiJobKind;
        prompt_hash: string;
        metadata: Record<string, unknown>;
        expires_at: string;
        used: boolean;
        created_at: string;
      }>(
        'SELECT id, user_id, kind, prompt_hash, metadata, expires_at, used, created_at FROM ai_jobs WHERE id = $1 LIMIT 1',
        [id]
      );
      const r = res.rows[0];
      if (!r) return null;
      return {
        id: r.id,
        userId: r.user_id,
        kind: r.kind,
        promptHash: r.prompt_hash,
        metadata: r.metadata || {},
        expiresAt: new Date(r.expires_at).toISOString(),
        used: r.used,
        createdAt: new Date(r.created_at).toISOString(),
      };
    },
    async consumeJob(id, userId, nowMs = Date.now()) {
      if (!hasDatabaseConfigured()) {
        return { ok: false, status: 403, error: 'Database not configured' };
      }
      // Atomic conditional update ensures single-use & ownership
      const atomic = await queryDb<{
        id: string;
        user_id: string;
        kind: AiJobKind;
        prompt_hash: string;
        metadata: Record<string, unknown>;
        expires_at: string;
        used: boolean;
        created_at: string;
      }>(
        `UPDATE ai_jobs
         SET used = TRUE
         WHERE id = $1 AND user_id = $2 AND used = FALSE AND expires_at > $3
         RETURNING id, user_id, kind, prompt_hash, metadata, expires_at, used, created_at`,
        [id, userId, new Date(nowMs).toISOString()]
      );
      if (atomic.rows.length > 0) {
        const r = atomic.rows[0];
        return {
          ok: true,
          job: {
            id: r.id,
            userId: r.user_id,
            kind: r.kind,
            promptHash: r.prompt_hash,
            metadata: r.metadata || {},
            expiresAt: new Date(r.expires_at).toISOString(),
            used: r.used,
            createdAt: new Date(r.created_at).toISOString(),
          },
        };
      }

      // Inspect why update affected 0 rows for precise status code
      const existing = await this.getJobById(id);
      if (!existing) return { ok: false, status: 404, error: 'AI job not found' };
      if (existing.userId !== userId) {
        return { ok: false, status: 403, error: 'AI job does not belong to signed-in user' };
      }
      if (existing.used) {
        return { ok: false, status: 409, error: 'AI job has already been consumed' };
      }
      return { ok: false, status: 410, error: 'AI job has expired' };
    },
  };
}

export function hashPromptPayload(systemInstruction: string, messages: unknown): string {
  return crypto
    .createHash('sha256')
    .update(systemInstruction)
    .update('\n')
    .update(JSON.stringify(messages))
    .digest('hex');
}

export function extractJsonFromModelText<T = unknown>(rawText: string): T | null {
  if (!rawText || typeof rawText !== 'string') return null;
  const fenced = rawText.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced && fenced[1]) {
    try {
      return JSON.parse(fenced[1]) as T;
    } catch {
      // fall through
    }
  }
  const trimmed = rawText.trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1)) as T;
    } catch {
      // ignore
    }
  }
  return null;
}

// containsBannedTerminology moved to ./terminology for client-safe imports

export interface FinishValidationResult {
  ok: boolean;
  error?: string;
  result?: Record<string, unknown>;
}

export interface FinishValidators {
  validateAgentOutput?: (
    parsed: Record<string, unknown>,
    metadata: Record<string, unknown>
  ) => FinishValidationResult;
  validateExtractSignalsOutput?: (
    parsed: Record<string, unknown>,
    metadata: Record<string, unknown>
  ) => FinishValidationResult;
}

export async function consumeAndValidateAiJob(
  store: AiJobStore,
  input: {
    jobId: string;
    userId: string;
    rawText: string;
    nowMs?: number;
    validators?: FinishValidators;
  }
): Promise<
  | { ok: true; kind: AiJobKind; data: Record<string, unknown> }
  | { ok: false; status: number; error: string }
> {
  const { jobId, userId, rawText, nowMs = Date.now(), validators } = input;
  if (!jobId || typeof jobId !== 'string') {
    return { ok: false, status: 400, error: 'jobId is required' };
  }
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { ok: false, status: 400, error: 'Model output (rawText) is empty' };
  }

  const claimed = await store.consumeJob(jobId, userId, nowMs);
  if (!claimed.ok) {
    return { ok: false, status: claimed.status, error: claimed.error };
  }
  const job = claimed.job;

  if (job.kind === 'analyze' || job.kind === 'explain_picks') {
    const parsed = extractJsonFromModelText<Record<string, unknown>>(rawText);
    if (job.kind === 'explain_picks') {
      if (!parsed || typeof parsed.explanation !== 'string' || !parsed.explanation.trim()) {
        return {
          ok: false,
          status: 400,
          error: 'Model output must be valid JSON containing a non-empty "explanation" string.',
        };
      }
      if (containsBannedTerminology(parsed.explanation)) {
        return {
          ok: false,
          status: 400,
          error: 'Model explanation used banned gambling-claim wording.',
        };
      }
      return { ok: true, kind: job.kind, data: { explanation: parsed.explanation.trim() } };
    }

    const analysisText =
      parsed && typeof parsed.analysis === 'string' ? parsed.analysis.trim() : rawText.trim();
    if (!analysisText) {
      return { ok: false, status: 400, error: 'Analysis output is empty.' };
    }
    return {
      ok: true,
      kind: job.kind,
      data: { analysis: analysisText },
    };
  }

  const parsed = extractJsonFromModelText<Record<string, unknown>>(rawText);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      status: 400,
      error: `Model output for ${job.kind} could not be parsed as a JSON object.`,
    };
  }

  if (job.kind === 'extract_signals') {
    if (validators?.validateExtractSignalsOutput) {
      const check = validators.validateExtractSignalsOutput(parsed, job.metadata);
      if (!check.ok) {
        return { ok: false, status: 400, error: check.error || 'Signal extraction validation failed' };
      }
      return { ok: true, kind: job.kind, data: check.result || parsed };
    }
    if (!Array.isArray(parsed.signals)) {
      return { ok: false, status: 400, error: 'Model output must contain a "signals" array.' };
    }
    return { ok: true, kind: job.kind, data: parsed };
  }

  // kind === 'agent'
  if (validators?.validateAgentOutput) {
    const check = validators.validateAgentOutput(parsed, job.metadata);
    if (!check.ok) {
      return { ok: false, status: 400, error: check.error || 'Agent output validation failed' };
    }
    return { ok: true, kind: job.kind, data: check.result || parsed };
  }

  const reply = typeof parsed.reply === 'string' ? parsed.reply : '';
  if (!reply && !Array.isArray(parsed.actions) && !parsed.action) {
    return {
      ok: false,
      status: 400,
      error: 'Agent response must include "reply" or valid "actions".',
    };
  }
  return { ok: true, kind: job.kind, data: parsed };
}
