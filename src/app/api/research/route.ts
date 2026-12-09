import { NextResponse } from 'next/server';
import { checkRateLimit, getRequestSession, verifySameOriginRequest } from '@/lib/auth';
import { formatDbError, hasDatabaseConfigured, queryDb } from '@/lib/db';
import {
  MAX_NOTES_PER_USER,
  MAX_NOTE_BODY_CHARS,
  MAX_TOTAL_NOTE_CHARS,
  ResearchNote,
  validateResearchNoteInput,
} from '@/lib/research';

export const dynamic = 'force-dynamic';

interface ResearchNoteRow {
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
}

function mapRow(r: ResearchNoteRow): ResearchNote {
  return {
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
  };
}

export async function GET(req: Request) {
  const session = await getRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Sign in required' }, { status: 401 });
  }

  const rl = checkRateLimit(`research:get:${session.userId}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  if (!hasDatabaseConfigured()) {
    return NextResponse.json({ success: false, error: 'Database not configured' }, { status: 503 });
  }

  try {
    const res = await queryDb<ResearchNoteRow>(
      `SELECT id, user_id, sport, title, body, tags, event_id, expires_on, created_at, updated_at
       FROM research_notes
       WHERE user_id = $1
       ORDER BY updated_at DESC`,
      [session.userId]
    );
    const notes = res.rows.map(mapRow);
    const totalChars = notes.reduce((s, n) => s + n.body.length, 0);

    return NextResponse.json({
      success: true,
      notes,
      limits: {
        maxNotes: MAX_NOTES_PER_USER,
        maxTotalChars: MAX_TOTAL_NOTE_CHARS,
        maxNoteBodyChars: MAX_NOTE_BODY_CHARS,
        usedNotes: notes.length,
        usedChars: totalChars,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: formatDbError(err, '012_research_notes.sql') },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  if (!verifySameOriginRequest(req)) {
    return NextResponse.json({ success: false, error: 'Cross-origin request rejected' }, { status: 403 });
  }

  const session = await getRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Sign in required' }, { status: 401 });
  }

  const rl = checkRateLimit(`research:post:${session.userId}`, 40, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  if (!hasDatabaseConfigured()) {
    return NextResponse.json({ success: false, error: 'Database not configured' }, { status: 503 });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const existingRes = await queryDb<ResearchNoteRow>(
      `SELECT id, user_id, sport, title, body, tags, event_id, expires_on, created_at, updated_at
       FROM research_notes WHERE user_id = $1`,
      [session.userId]
    );
    const existing = existingRes.rows.map(mapRow);
    const check = validateResearchNoteInput(body, existing);
    if (!check.ok) {
      return NextResponse.json({ success: false, error: check.error }, { status: 400 });
    }

    const inserted = await queryDb<ResearchNoteRow>(
      `INSERT INTO research_notes (user_id, sport, title, body, tags, event_id, expires_on)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
       RETURNING id, user_id, sport, title, body, tags, event_id, expires_on, created_at, updated_at`,
      [
        session.userId,
        check.clean.sport,
        check.clean.title,
        check.clean.body,
        JSON.stringify(check.clean.tags),
        check.clean.eventId,
        check.clean.expiresOn,
      ]
    );

    return NextResponse.json({ success: true, note: mapRow(inserted.rows[0]) }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: formatDbError(err, '012_research_notes.sql') },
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

  const rl = checkRateLimit(`research:put:${session.userId}`, 40, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  if (!hasDatabaseConfigured()) {
    return NextResponse.json({ success: false, error: 'Database not configured' }, { status: 503 });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const id = typeof body.id === 'string' ? body.id.trim() : '';
    if (!id) {
      return NextResponse.json({ success: false, error: 'Note id is required' }, { status: 400 });
    }

    const existingRes = await queryDb<ResearchNoteRow>(
      `SELECT id, user_id, sport, title, body, tags, event_id, expires_on, created_at, updated_at
       FROM research_notes WHERE user_id = $1`,
      [session.userId]
    );
    const existing = existingRes.rows.map(mapRow);
    if (!existing.some((n) => n.id === id)) {
      return NextResponse.json({ success: false, error: 'Research note not found' }, { status: 404 });
    }

    const check = validateResearchNoteInput(body, existing, id);
    if (!check.ok) {
      return NextResponse.json({ success: false, error: check.error }, { status: 400 });
    }

    const updated = await queryDb<ResearchNoteRow>(
      `UPDATE research_notes
       SET sport = $1, title = $2, body = $3, tags = $4::jsonb, event_id = $5, expires_on = $6, updated_at = NOW()
       WHERE id = $7 AND user_id = $8
       RETURNING id, user_id, sport, title, body, tags, event_id, expires_on, created_at, updated_at`,
      [
        check.clean.sport,
        check.clean.title,
        check.clean.body,
        JSON.stringify(check.clean.tags),
        check.clean.eventId,
        check.clean.expiresOn,
        id,
        session.userId,
      ]
    );

    if (updated.rows.length === 0) {
      return NextResponse.json({ success: false, error: 'Research note not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, note: mapRow(updated.rows[0]) });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: formatDbError(err, '012_research_notes.sql') },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  if (!verifySameOriginRequest(req)) {
    return NextResponse.json({ success: false, error: 'Cross-origin request rejected' }, { status: 403 });
  }

  const session = await getRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Sign in required' }, { status: 401 });
  }

  const rl = checkRateLimit(`research:del:${session.userId}`, 40, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  if (!hasDatabaseConfigured()) {
    return NextResponse.json({ success: false, error: 'Database not configured' }, { status: 503 });
  }

  const url = new URL(req.url);
  const id = url.searchParams.get('id')?.trim();
  if (!id) {
    return NextResponse.json({ success: false, error: 'id query param is required' }, { status: 400 });
  }

  try {
    const del = await queryDb(
      'DELETE FROM research_notes WHERE id = $1 AND user_id = $2 RETURNING id',
      [id, session.userId]
    );
    if (del.rows.length === 0) {
      return NextResponse.json({ success: false, error: 'Research note not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true, id });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: formatDbError(err, '012_research_notes.sql') },
      { status: 500 }
    );
  }
}
