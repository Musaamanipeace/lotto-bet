import { NextResponse } from 'next/server';
import {
  buildSessionCookieHeader,
  checkRateLimit,
  createSessionCookieValue,
  ensureAuthAndSettingsTables,
  hashPasswordServer,
  verifySameOriginRequest,
} from '@/lib/auth';
import { formatDbError, hasDatabaseConfigured, queryDb } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!verifySameOriginRequest(req)) {
    return NextResponse.json({ ok: false, error: 'Cross-origin request rejected' }, { status: 403 });
  }

  const rl = checkRateLimit('auth:register', 20, 60_000);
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

    if (!/^[a-z0-9_.-]{2,40}$/.test(username)) {
      return NextResponse.json(
        { ok: false, error: 'Username must be 2–40 chars (letters, numbers, _, ., -).' },
        { status: 400 }
      );
    }
    if (password.length < 4 || password.length > 200) {
      return NextResponse.json(
        { ok: false, error: 'Password must be between 4 and 200 characters.' },
        { status: 400 }
      );
    }

    const existing = await queryDb<{ id: string }>(
      'SELECT id FROM users WHERE username = $1 LIMIT 1',
      [username]
    );
    if (existing.rows.length > 0) {
      return NextResponse.json(
        { ok: false, error: 'Account already exists. Sign in instead.' },
        { status: 409 }
      );
    }

    const passwordHash = hashPasswordServer(password);
    const inserted = await queryDb<{ id: string; username: string; created_at: string }>(
      'INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id, username, created_at',
      [username, passwordHash]
    );
    const row = inserted.rows[0];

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
