import { NextResponse } from 'next/server';
import { checkRateLimit, getRequestSession, verifySameOriginRequest } from '@/lib/auth';
import { hasDatabaseConfigured, queryDb } from '@/lib/db';
import { consumeAndValidateAiJob, createPostgresAiJobStore } from '@/lib/aiJobs';
import {
  ResearchNote,
  summarizeSignalsForPick,
  validateExtractedSignals,
} from '@/lib/research';
import { validateAgentResponsePayload } from '@/lib/agentActions';
import { DEFAULT_GUARDRAILS, normalizeGuardrails, PickGuardrails } from '@/lib/guardrails';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!verifySameOriginRequest(req)) {
    return NextResponse.json({ success: false, error: 'Cross-origin request rejected' }, { status: 403 });
  }

  const session = await getRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Sign in required' }, { status: 401 });
  }

  const rl = checkRateLimit(`ai:finish:${session.userId}`, 40, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  if (!hasDatabaseConfigured()) {
    return NextResponse.json({ success: false, error: 'Database not configured' }, { status: 503 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    jobId?: string;
    rawText?: string;
  };

  try {
    // Load user's authoritative research notes from DB for verbatim excerpt + ownership verification
    let userNotesById = new Map<string, ResearchNote>();
    try {
      const notesRes = await queryDb<{
        id: string;
        user_id: string;
        sport: ResearchNote['sport'];
        title: string;
        body: string;
        tags: string[];
        event_id: string | null;
        expires_on: string | null;
        created_at: string;
        updated_at: string;
      }>(
        `SELECT id, user_id, sport, title, body, tags, event_id, expires_on, created_at, updated_at
         FROM research_notes WHERE user_id = $1`,
        [session.userId]
      );
      for (const r of notesRes.rows) {
        userNotesById.set(r.id, {
          id: r.id,
          userId: r.user_id,
          sport: r.sport,
          title: r.title,
          body: r.body,
          tags: Array.isArray(r.tags) ? r.tags : [],
          eventId: r.event_id,
          expiresOn: r.expires_on ? String(r.expires_on).slice(0, 10) : null,
          createdAt: new Date(r.created_at).toISOString(),
          updatedAt: new Date(r.updated_at).toISOString(),
        });
      }
    } catch {
      userNotesById = new Map();
    }

    let userGuardrails: PickGuardrails = DEFAULT_GUARDRAILS;
    try {
      const gRes = await queryDb<{ pick_guardrails: unknown }>(
        `SELECT pick_guardrails FROM user_settings WHERE user_id = $1 LIMIT 1`,
        [session.userId]
      );
      if (gRes.rows.length > 0 && gRes.rows[0].pick_guardrails) {
        userGuardrails = normalizeGuardrails(gRes.rows[0].pick_guardrails);
      }
    } catch {
      userGuardrails = DEFAULT_GUARDRAILS;
    }

    const store = createPostgresAiJobStore();
    const result = await consumeAndValidateAiJob(store, {
      jobId: String(body.jobId || ''),
      userId: session.userId,
      rawText: String(body.rawText || ''),
      validators: {
        validateExtractSignalsOutput: (parsed, metadata) => {
          if (!Array.isArray(parsed.signals)) {
            return { ok: false, error: 'Signal extraction JSON missing "signals" array.' };
          }
          const matchIdentity = (metadata.matchIdentity || {
            homeTeam: '',
            awayTeam: '',
          }) as {
            homeTeam: string;
            awayTeam: string;
            league?: string;
            candidateMarkets?: string[];
          };
          const validated = validateExtractedSignals(parsed.signals, {
            userId: session.userId,
            notesById: userNotesById,
            game: {
              homeTeam: matchIdentity.homeTeam || '',
              awayTeam: matchIdentity.awayTeam || '',
              league: matchIdentity.league,
            },
            candidateMarket: matchIdentity.candidateMarkets?.[0],
          });
          const summary = summarizeSignalsForPick(
            validated.validSignals,
            validated.droppedCount,
            userNotesById
          );
          return {
            ok: true,
            result: {
              signals: validated.validSignals,
              droppedCount: validated.droppedCount,
              summary,
            },
          };
        },
        validateAgentOutput: (parsed, metadata) => {
          const availableGameIds = Array.isArray(metadata.availableGameIds)
            ? (metadata.availableGameIds as string[])
            : undefined;
          const activeGuardrails = metadata.guardrails
            ? normalizeGuardrails(metadata.guardrails)
            : userGuardrails;
          return validateAgentResponsePayload(parsed, {
            availableGameIds,
            guardrails: activeGuardrails,
          });
        },
      },
    });

    if (!result.ok) {
      return NextResponse.json(
        { success: false, error: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json({
      success: true,
      kind: result.kind,
      data: result.data,
    });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed to finish AI job' },
      { status: 500 }
    );
  }
}
