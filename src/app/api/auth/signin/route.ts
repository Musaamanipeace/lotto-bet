import { NextResponse } from 'next/server';
import {
  buildSessionCookieHeader,
  checkRateLimit,
  createSessionCookieValue,
  ensureAuthAndSettingsTables,
  verifyPasswordServer,
  verifySameOriginRequest,
} from '@/lib/auth';
import { formatDbError, hasDatabaseConfigured, queryDb } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!verifySameOriginRequest(req)) {
    return NextResponse.json({ ok: false, error: 'Cross-origin request rejected' }, { status: 403 });
  }

  const rl = checkRateLimit('auth:signin', 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: `Too many requests. Retry in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  if (!hasDatabaseConfigured()) {
    return NextResponse.json({ ok: false, error: 'Database not configured' }, { status: 503 });
  }

  const setup = await ensureAuthAndSettingsTables();
  if (!setup.ok) {
    return NextResponse.json({ ok: false, error: setup.error }, { status: 500 });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      username?: string;
      password?: string;
    };
    const username = String(body.username || '')
      .trim()
      .toLowerCase();
    const password = String(body.password || '');

    if (!username || !password) {
      return NextResponse.json(
        { ok: false, error: 'Username and password are required.' },
        { status: 400 }
      );
    }

    const found = await queryDb<{ id: string; username: string; password_hash: string; created_at: string }>(
      'SELECT id, username, password_hash, created_at FROM users WHERE username = $1 LIMIT 1',
      [username]
    );
    const row = found.rows[0];
    if (!row || !verifyPasswordServer(password, row.password_hash)) {
      return NextResponse.json(
        { ok: false, error: 'Invalid username or password.' },
        { status: 401 }
      );
    }

    await queryDb(
      'INSERT INTO user_settings (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING',
      [row.id]
    );

    const token = createSessionCookieValue(row.id, row.username);
    const res = NextResponse.json({
      ok: true,
      user: { id: row.id, username: row.username, createdAt: row.created_at },
    });
    res.headers.set('Set-Cookie', buildSessionCookieHeader(token, req));
    return res;
  } catch (err) {
    return NextResponse.json({ ok: false, error: formatDbError(err) }, { status: 500 });
  }
}
