import { FilterStateV2, FilterTemplate, UserProfile } from '@/types';
import { DEFAULT_TEMPLATES, migrateFilterState } from './filter-state';

const LOCAL_TEMPLATES_PREFIX = 'lottobet_custom_templates_v2';
export const MAX_CUSTOM_TEMPLATES_PER_USER = 50;

export function isDefaultTemplateId(id: string): boolean {
  return DEFAULT_TEMPLATES.some((t) => t.id === id);
}

export function isDefaultTemplateName(name: string): boolean {
  const norm = name.trim().toLowerCase();
  return DEFAULT_TEMPLATES.some((t) => t.name.trim().toLowerCase() === norm);
}

export function validateTemplateInput(raw: {
  id?: unknown;
  name?: unknown;
  filter?: unknown;
}):
  | { ok: true; name: string; filter: FilterStateV2; requestedId?: string }
  | { ok: false; error: string } {
  const rawName = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!rawName) {
    return { ok: false, error: 'Template name is required.' };
  }
  if (rawName.length > 60) {
    return { ok: false, error: 'Template name must be 60 characters or fewer.' };
  }
  if (isDefaultTemplateName(rawName)) {
    return { ok: false, error: `"${rawName}" is a built-in default template name. Choose a different name.` };
  }
  const requestedId = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : undefined;
  if (requestedId && isDefaultTemplateId(requestedId)) {
    return { ok: false, error: 'Built-in default templates cannot be modified.' };
  }
  if (!raw.filter || typeof raw.filter !== 'object') {
    return { ok: false, error: 'Template filter payload is missing.' };
  }

  const migrated = migrateFilterState(raw.filter);
  return {
    ok: true,
    name: rawName,
    filter: migrated,
    requestedId,
  };
}

export function sanitizeStoredTemplates(rawList: unknown): FilterTemplate[] {
  if (!Array.isArray(rawList)) return [];
  const out: FilterTemplate[] = [];
  const seenIds = new Set<string>();
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<FilterTemplate>;
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!id || !name || isDefaultTemplateId(id) || seenIds.has(id)) continue;
    seenIds.add(id);
    out.push({
      id,
      name,
      isDefault: false,
      filter: migrateFilterState(obj.filter),
      updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : undefined,
      localOnly: Boolean(obj.localOnly),
      unsynced: Boolean(obj.unsynced),
    });
  }
  return out;
}

/**
 * Merges server custom templates (authoritative for synced records) with
 * local templates, NEVER discarding unsynced local templates absent from server.
 */
export function mergeServerAndLocalTemplates(
  serverTemplates: FilterTemplate[],
  localTemplates: FilterTemplate[]
): FilterTemplate[] {
  const syncedIds = new Set(serverTemplates.map((t) => t.id));
  const syncedNames = new Set(serverTemplates.map((t) => t.name.trim().toLowerCase()));

  const result: FilterTemplate[] = serverTemplates.map((t) => ({
    ...t,
    isDefault: false,
    localOnly: false,
    unsynced: false,
  }));

  for (const localTpl of localTemplates) {
    if (!localTpl.unsynced) continue;
    if (syncedIds.has(localTpl.id)) continue;
    if (syncedNames.has(localTpl.name.trim().toLowerCase())) continue;
    result.push({
      ...localTpl,
      isDefault: false,
      localOnly: true,
      unsynced: true,
    });
  }

  return result;
}

function localKey(username: string): string {
  return `${LOCAL_TEMPLATES_PREFIX}:${username.trim().toLowerCase()}`;
}

export function readLocalTemplates(username: string | null | undefined): FilterTemplate[] {
  if (typeof window === 'undefined' || !username) return [];
  try {
    const raw = window.localStorage.getItem(localKey(username));
    if (!raw) return [];
    return sanitizeStoredTemplates(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function writeLocalTemplates(
  username: string | null | undefined,
  templates: FilterTemplate[]
): void {
  if (typeof window === 'undefined' || !username) return;
  try {
    window.localStorage.setItem(localKey(username), JSON.stringify(templates));
  } catch {
    // ignore storage quota errors
  }
}

export interface SaveTemplateOutcome {
  ok: boolean;
  status: 'saved' | 'local_only' | 'signed_out' | 'db_unconfigured' | 'error';
  message: string;
  template?: FilterTemplate;
  templates?: FilterTemplate[];
}

export async function saveTemplateFlow(params: {
  user: Pick<UserProfile, 'username'> | null;
  name: string;
  filter: FilterStateV2;
  existingId?: string;
  existingLocal?: FilterTemplate[];
  fetcher?: typeof fetch;
}): Promise<SaveTemplateOutcome> {
  if (!params.user) {
    return {
      ok: false,
      status: 'signed_out',
      message: 'Sign in to save templates',
    };
  }

  const check = validateTemplateInput({
    id: params.existingId,
    name: params.name,
    filter: params.filter,
  });
  if (!check.ok) {
    return {
      ok: false,
      status: 'error',
      message: check.error,
    };
  }

  const fetcher = params.fetcher || fetch;
  const method = params.existingId ? 'PUT' : 'POST';
  const candidateId = params.existingId || `tpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  try {
    const res = await fetcher('/api/templates', {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: candidateId,
        name: check.name,
        filter: check.filter,
      }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      template?: FilterTemplate;
      templates?: FilterTemplate[];
    };

    if (res.status === 503) {
      const msg = data.error || "Templates can't be saved: database not configured";
      return {
        ok: false,
        status: 'db_unconfigured',
        message: msg,
      };
    }

    if (res.status === 401) {
      const unsyncedTpl: FilterTemplate = {
        id: candidateId,
        name: check.name,
        isDefault: false,
        filter: check.filter,
        updatedAt: new Date().toISOString(),
        localOnly: true,
        unsynced: true,
      };
      const nextLocal = upsertLocalTemplateList(params.existingLocal || [], unsyncedTpl);
      writeLocalTemplates(params.user.username, nextLocal);
      return {
        ok: false,
        status: 'local_only',
        message: `${data.error || 'Sign in to save templates'} — Saved on this device only`,
        template: unsyncedTpl,
        templates: nextLocal,
      };
    }

    if (!res.ok || !data.ok) {
      const unsyncedTpl: FilterTemplate = {
        id: candidateId,
        name: check.name,
        isDefault: false,
        filter: check.filter,
        updatedAt: new Date().toISOString(),
        localOnly: true,
        unsynced: true,
      };
      const nextLocal = upsertLocalTemplateList(params.existingLocal || [], unsyncedTpl);
      writeLocalTemplates(params.user.username, nextLocal);
      return {
        ok: false,
        status: 'error',
        message: `${data.error || 'Failed to save template'} (Saved on this device only)`,
        template: unsyncedTpl,
        templates: nextLocal,
      };
    }

    const serverTemplates = sanitizeStoredTemplates(data.templates || []);
    const remainingLocal = (params.existingLocal || []).filter(
      (t) => t.id !== candidateId && t.name.trim().toLowerCase() !== check.name.toLowerCase()
    );
    const merged = mergeServerAndLocalTemplates(serverTemplates, remainingLocal);
    writeLocalTemplates(params.user.username, merged);

    return {
      ok: true,
      status: 'saved',
      message: 'Saved',
      template: data.template,
      templates: merged,
    };
  } catch (err) {
    const unsyncedTpl: FilterTemplate = {
      id: candidateId,
      name: check.name,
      isDefault: false,
      filter: check.filter,
      updatedAt: new Date().toISOString(),
      localOnly: true,
      unsynced: true,
    };
    const nextLocal = upsertLocalTemplateList(params.existingLocal || [], unsyncedTpl);
    writeLocalTemplates(params.user.username, nextLocal);
    const errText = err instanceof Error ? err.message : 'Network error';
    return {
      ok: false,
      status: 'local_only',
      message: `Failed to save template: ${errText} — Saved on this device only`,
      template: unsyncedTpl,
      templates: nextLocal,
    };
  }
}

function upsertLocalTemplateList(list: FilterTemplate[], item: FilterTemplate): FilterTemplate[] {
  const idx = list.findIndex((t) => t.id === item.id || t.name.trim().toLowerCase() === item.name.trim().toLowerCase());
  if (idx >= 0) {
    const copy = [...list];
    copy[idx] = item;
    return copy;
  }
  return [...list, item];
}
