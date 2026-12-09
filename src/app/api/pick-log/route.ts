import { NextResponse } from 'next/server';
import { checkRateLimit, getRequestSession, verifySameOriginRequest } from '@/lib/auth';
import { formatDbError, hasDatabaseConfigured, queryDb } from '@/lib/db';
import { validatePickLogEntries } from '@/lib/pickLog';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!verifySameOriginRequest(req)) {
    return NextResponse.json({ ok: false, error: 'Cross-origin request rejected' }, { status: 403 });
  }

  const session = await getRequestSession(req);
  const rlKey = session ? `picklog:${session.userId}` : 'picklog:anon';
  const rl = checkRateLimit(rlKey, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  if (!hasDatabaseConfigured()) {
    return NextResponse.json({ ok: false, error: 'Database not configured' }, { status: 503 });
  }

  const body = (await req.json().catch(() => ({}))) as { entries?: unknown };
  const check = validatePickLogEntries(body.entries);
  if (!check.ok) {
    return NextResponse.json({ ok: false, error: check.error }, { status: 400 });
  }

  try {
    let inserted = 0;
    for (const entry of check.entries) {
      await queryDb(
        `INSERT INTO pick_log (
           user_id, sport, strategy, market, line, odds,
           score_components, fired_rules, note_ids, guardrails_dropped,
           market_prob, model_prob
         ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10::jsonb, $11, $12)`,
        [
          session?.userId ?? null,
          entry.sport,
          entry.strategy,
          entry.market,
          entry.line,
          entry.odds,
          JSON.stringify(entry.scoreComponents),
          JSON.stringify(entry.firedRules),
          JSON.stringify(entry.noteIds),
          JSON.stringify(entry.guardrailsDropped),
          entry.marketProb,
          entry.modelProb,
        ]
      );
      inserted++;
    }
    return NextResponse.json({ ok: true, count: inserted });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: formatDbError(err, '014_pick_log.sql') },
      { status: 500 }
    );
  }
}
