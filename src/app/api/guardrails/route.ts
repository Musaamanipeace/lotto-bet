import { NextResponse } from 'next/server';
import {
  checkRateLimit,
  ensureAuthAndSettingsTables,
  getRequestSession,
  verifySameOriginRequest,
} from '@/lib/auth';
import { formatDbError, hasDatabaseConfigured, queryDb } from '@/lib/db';
import { DEFAULT_GUARDRAILS, normalizeGuardrails } from '@/lib/guardrails';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const session = await getRequestSession(req);
  if (!session) {
    return NextResponse.json({
      success: true,
      authenticated: false,
      guardrails: DEFAULT_GUARDRAILS,
    });
  }

  if (!hasDatabaseConfigured()) {
    return NextResponse.json(
      { success: false, error: 'Database not configured', guardrails: DEFAULT_GUARDRAILS },
      { status: 503 }
    );
  }

  const setup = await ensureAuthAndSettingsTables();
  if (!setup.ok) {
    return NextResponse.json({ success: false, error: setup.error }, { status: 500 });
  }

  try {
    const res = await queryDb<{ pick_guardrails: unknown }>(
      'SELECT pick_guardrails FROM user_settings WHERE user_id = $1 LIMIT 1',
      [session.userId]
    );
    const guardrails = normalizeGuardrails(res.rows[0]?.pick_guardrails);
    return NextResponse.json({ success: true, authenticated: true, guardrails });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: formatDbError(err, '015_guardrails.sql') },
      { status: 500 }
    );
  }
}

export async function PUT(req: Request) {
  if (!verifySameOriginRequest(req)) {
    return NextResponse.json({ success: false, error: 'Cross-origin request rejected' }, { status: 403 });
  }

  const session = await getRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Sign in required' }, { status: 401 });
  }

  const rl = checkRateLimit(`guardrails:put:${session.userId}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  if (!hasDatabaseConfigured()) {
    return NextResponse.json({ success: false, error: 'Database not configured' }, { status: 503 });
  }

  const setup = await ensureAuthAndSettingsTables();
  if (!setup.ok) {
    return NextResponse.json({ success: false, error: setup.error }, { status: 500 });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as { guardrails?: unknown };
    const normalized = normalizeGuardrails(body.guardrails ?? body);

    await queryDb(
      `INSERT INTO user_settings (user_id, pick_guardrails, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (user_id) DO UPDATE
       SET pick_guardrails = EXCLUDED.pick_guardrails,
           updated_at = NOW()`,
      [session.userId, JSON.stringify(normalized)]
    );

    return NextResponse.json({ success: true, guardrails: normalized });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: formatDbError(err, '015_guardrails.sql') },
      { status: 500 }
    );
  }
}
