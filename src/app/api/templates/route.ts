import { NextResponse } from 'next/server';
import {
  checkRateLimit,
  ensureAuthAndSettingsTables,
  getRequestSession,
  verifySameOriginRequest,
} from '@/lib/auth';
import { hasDatabaseConfigured, queryDb } from '@/lib/db';
import { DEFAULT_TEMPLATES } from '@/lib/filter-state';
import {
  isDefaultTemplateId,
  MAX_CUSTOM_TEMPLATES_PER_USER,
  sanitizeStoredTemplates,
  validateTemplateInput,
} from '@/lib/templates';
import { FilterTemplate } from '@/types';

export const dynamic = 'force-dynamic';

async function loadUserCustomTemplates(userId: string): Promise<FilterTemplate[]> {
  const res = await queryDb<{ custom_templates: unknown }>(
    `SELECT custom_templates FROM user_settings WHERE user_id = $1 LIMIT 1`,
    [userId]
  );
  if (res.rows.length === 0) return [];
  return sanitizeStoredTemplates(res.rows[0].custom_templates);
}

async function persistUserCustomTemplates(userId: string, templates: FilterTemplate[]): Promise<void> {
  await queryDb(
    `INSERT INTO user_settings (user_id, custom_templates, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (user_id)
     DO UPDATE SET custom_templates = EXCLUDED.custom_templates, updated_at = NOW()`,
    [userId, JSON.stringify(templates)]
  );
}

export async function GET(req: Request) {
  const session = await getRequestSession(req);
  const dbConfigured = hasDatabaseConfigured();

  if (!dbConfigured) {
    return NextResponse.json({
      ok: true,
      dbConfigured: false,
      user: null,
      templates: [],
      defaults: DEFAULT_TEMPLATES,
      message: "Templates can't be saved: database not configured",
    });
  }

  if (!session) {
    return NextResponse.json({
      ok: true,
      dbConfigured: true,
      user: null,
      templates: [],
      defaults: DEFAULT_TEMPLATES,
    });
  }

  const setup = await ensureAuthAndSettingsTables();
  if (!setup.ok) {
    console.error('[templates][GET] Table setup failed:', setup.error);
    return NextResponse.json(
      {
        ok: false,
        dbConfigured: true,
        user: { id: session.userId, username: session.username },
        error: `Failed to load templates: ${setup.error}`,
        templates: [],
        defaults: DEFAULT_TEMPLATES,
      },
      { status: 500 }
    );
  }

  try {
    const templates = await loadUserCustomTemplates(session.userId);
    return NextResponse.json({
      ok: true,
      dbConfigured: true,
      user: { id: session.userId, username: session.username },
      templates,
      defaults: DEFAULT_TEMPLATES,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[templates][GET] Query error:', msg);
    return NextResponse.json(
      {
        ok: false,
        dbConfigured: true,
        user: { id: session.userId, username: session.username },
        error: `Failed to load templates: ${msg}`,
        templates: [],
        defaults: DEFAULT_TEMPLATES,
      },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  if (!verifySameOriginRequest(req)) {
    return NextResponse.json({ ok: false, error: 'Cross-origin request rejected' }, { status: 403 });
  }

  if (!hasDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Templates can't be saved: database not configured" },
      { status: 503 }
    );
  }

  const session = await getRequestSession(req);
  if (!session) {
    return NextResponse.json({ ok: false, error: 'Sign in to save templates' }, { status: 401 });
  }

  const rl = checkRateLimit(`templates:write:${session.userId}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const setup = await ensureAuthAndSettingsTables();
  if (!setup.ok) {
    console.error('[templates][POST] Table setup failed:', setup.error);
    return NextResponse.json(
      { ok: false, error: `Failed to save template: ${setup.error}` },
      { status: 500 }
    );
  }

  const body = (await req.json().catch(() => ({}))) as {
    id?: unknown;
    name?: unknown;
    filter?: unknown;
  };
  const check = validateTemplateInput(body);
  if (!check.ok) {
    return NextResponse.json({ ok: false, error: check.error }, { status: 400 });
  }

  try {
    const current = await loadUserCustomTemplates(session.userId);
    const now = new Date().toISOString();
    const existingIdx = current.findIndex(
      (t) =>
        (check.requestedId && t.id === check.requestedId) ||
        t.name.trim().toLowerCase() === check.name.toLowerCase()
    );

    if (existingIdx < 0 && current.length >= MAX_CUSTOM_TEMPLATES_PER_USER) {
      return NextResponse.json(
        { ok: false, error: `Maximum of ${MAX_CUSTOM_TEMPLATES_PER_USER} custom templates reached.` },
        { status: 400 }
      );
    }

    const template: FilterTemplate = {
      id:
        existingIdx >= 0
          ? current[existingIdx].id
          : check.requestedId || `tpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: check.name,
      isDefault: false,
      filter: check.filter,
      updatedAt: now,
    };

    const next = [...current];
    if (existingIdx >= 0) {
      next[existingIdx] = template;
    } else {
      next.push(template);
    }

    await persistUserCustomTemplates(session.userId, next);
    return NextResponse.json({ ok: true, template, templates: next });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[templates][POST] Save error:', msg);
    return NextResponse.json({ ok: false, error: `Failed to save template: ${msg}` }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  if (!verifySameOriginRequest(req)) {
    return NextResponse.json({ ok: false, error: 'Cross-origin request rejected' }, { status: 403 });
  }

  if (!hasDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Templates can't be saved: database not configured" },
      { status: 503 }
    );
  }

  const session = await getRequestSession(req);
  if (!session) {
    return NextResponse.json({ ok: false, error: 'Sign in to save templates' }, { status: 401 });
  }

  const setup = await ensureAuthAndSettingsTables();
  if (!setup.ok) {
    console.error('[templates][PUT] Table setup failed:', setup.error);
    return NextResponse.json(
      { ok: false, error: `Failed to save template: ${setup.error}` },
      { status: 500 }
    );
  }

  const body = (await req.json().catch(() => ({}))) as {
    id?: unknown;
    name?: unknown;
    filter?: unknown;
  };
  const check = validateTemplateInput(body);
  if (!check.ok) {
    return NextResponse.json({ ok: false, error: check.error }, { status: 400 });
  }

  try {
    const current = await loadUserCustomTemplates(session.userId);
    const idx = current.findIndex(
      (t) =>
        (check.requestedId && t.id === check.requestedId) ||
        t.name.trim().toLowerCase() === check.name.toLowerCase()
    );
    if (idx < 0) {
      return NextResponse.json({ ok: false, error: 'Template not found.' }, { status: 404 });
    }

    const updated: FilterTemplate = {
      id: current[idx].id,
      name: check.name,
      isDefault: false,
      filter: check.filter,
      updatedAt: new Date().toISOString(),
    };
    const next = [...current];
    next[idx] = updated;
    await persistUserCustomTemplates(session.userId, next);
    return NextResponse.json({ ok: true, template: updated, templates: next });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[templates][PUT] Update error:', msg);
    return NextResponse.json({ ok: false, error: `Failed to save template: ${msg}` }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  if (!verifySameOriginRequest(req)) {
    return NextResponse.json({ ok: false, error: 'Cross-origin request rejected' }, { status: 403 });
  }

  if (!hasDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Templates can't be deleted: database not configured" },
      { status: 503 }
    );
  }

  const session = await getRequestSession(req);
  if (!session) {
    return NextResponse.json({ ok: false, error: 'Sign in to delete templates' }, { status: 401 });
  }

  const setup = await ensureAuthAndSettingsTables();
  if (!setup.ok) {
    console.error('[templates][DELETE] Table setup failed:', setup.error);
    return NextResponse.json(
      { ok: false, error: `Failed to delete template: ${setup.error}` },
      { status: 500 }
    );
  }

  const url = new URL(req.url);
  const id = (url.searchParams.get('id') || '').trim();
  const name = (url.searchParams.get('name') || '').trim();
  if (!id && !name) {
    return NextResponse.json({ ok: false, error: 'Template id or name is required.' }, { status: 400 });
  }
  if ((id && isDefaultTemplateId(id)) || DEFAULT_TEMPLATES.some((d) => d.name.toLowerCase() === name.toLowerCase())) {
    return NextResponse.json({ ok: false, error: 'Built-in default templates cannot be deleted.' }, { status: 400 });
  }

  try {
    const current = await loadUserCustomTemplates(session.userId);
    const next = current.filter(
      (t) => !(id ? t.id === id : t.name.trim().toLowerCase() === name.toLowerCase())
    );
    if (next.length === current.length) {
      return NextResponse.json({ ok: false, error: 'Template not found.' }, { status: 404 });
    }
    await persistUserCustomTemplates(session.userId, next);
    return NextResponse.json({ ok: true, templates: next });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[templates][DELETE] Delete error:', msg);
    return NextResponse.json({ ok: false, error: `Failed to delete template: ${msg}` }, { status: 500 });
  }
}
