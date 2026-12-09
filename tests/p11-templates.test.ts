import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultFilterStateV2 } from '../src/lib/filter-state';
import {
  mergeServerAndLocalTemplates,
  saveTemplateFlow,
  validateTemplateInput,
} from '../src/lib/templates';
import { GET as templatesGet, POST as templatesPost } from '../src/app/api/templates/route';

test('P11: signed-out save returns "Sign in to save templates" cleanly', async () => {
  const res = await saveTemplateFlow({
    user: null,
    name: 'Weekend Picks',
    filter: createDefaultFilterStateV2(),
  });
  assert.equal(res.ok, false);
  assert.equal(res.status, 'signed_out');
  assert.equal(res.message, 'Sign in to save templates');
});

test('P11: missing DATABASE_URL returns 503 with exact message (no silent in-memory fallback)', async () => {
  const prevDb = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const getRes = await templatesGet(new Request('http://localhost:3000/api/templates'));
    assert.equal(getRes.status, 200);
    const getJson = (await getRes.json()) as { user: unknown; dbConfigured: boolean; message: string };
    assert.equal(getJson.user, null);
    assert.equal(getJson.dbConfigured, false);
    assert.match(getJson.message, /database not configured/i);

    const postRes = await templatesPost(
      new Request('http://localhost:3000/api/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Lottery 2.0', filter: createDefaultFilterStateV2() }),
      })
    );
    assert.equal(postRes.status, 503);
    const postJson = (await postRes.json()) as { ok: boolean; error: string };
    assert.equal(postJson.ok, false);
    assert.equal(postJson.error, "Templates can't be saved: database not configured");

    // Client flow handles 503 cleanly without false "Saved"
    const flow = await saveTemplateFlow({
      user: { username: 'alice' },
      name: 'Lottery 2.0',
      filter: createDefaultFilterStateV2(),
      fetcher: async () =>
        new Response(JSON.stringify(postJson), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }),
    });
    assert.equal(flow.ok, false);
    assert.equal(flow.status, 'db_unconfigured');
    assert.equal(flow.message, "Templates can't be saved: database not configured");
  } finally {
    if (prevDb !== undefined) process.env.DATABASE_URL = prevDb;
  }
});

test('P11: server 401 and 500 show real failure and keep unsynced local copy clearly labelled', async () => {
  const flow401 = await saveTemplateFlow({
    user: { username: 'alice' },
    name: 'Local Fallback 401',
    filter: createDefaultFilterStateV2(),
    fetcher: async () =>
      new Response(JSON.stringify({ ok: false, error: 'Sign in to save templates' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
  });
  assert.equal(flow401.ok, false);
  assert.match(flow401.message, /Saved on this device only/i);
  assert.equal(flow401.template?.unsynced, true);
  assert.equal(flow401.template?.localOnly, true);

  const flow500 = await saveTemplateFlow({
    user: { username: 'alice' },
    name: 'DB Error 500',
    filter: createDefaultFilterStateV2(),
    fetcher: async () =>
      new Response(
        JSON.stringify({ ok: false, error: 'Failed to save template: relation "user_settings" does not exist' }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      ),
  });
  assert.equal(flow500.ok, false);
  assert.match(flow500.message, /Failed to save template:/);
  assert.match(flow500.message, /Saved on this device only/i);
  assert.equal(flow500.template?.unsynced, true);
});

test('P11: server 200 clears unsynced flag, returns "Saved", and reload merge never drops unsynced locals', async () => {
  const filter = createDefaultFilterStateV2();
  const serverTpl = {
    id: 'tpl_server_1',
    name: 'Server Saved Strategy',
    isDefault: false,
    filter,
    updatedAt: new Date().toISOString(),
  };

  const unsyncedLocal = {
    id: 'tpl_unsynced_local',
    name: 'Unsynced Offline Note Filter',
    isDefault: false,
    filter,
    localOnly: true,
    unsynced: true,
  };

  const flow200 = await saveTemplateFlow({
    user: { username: 'alice' },
    name: 'Server Saved Strategy',
    filter,
    existingLocal: [unsyncedLocal],
    fetcher: async () =>
      new Response(JSON.stringify({ ok: true, template: serverTpl, templates: [serverTpl] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  });

  assert.equal(flow200.ok, true);
  assert.equal(flow200.message, 'Saved');
  const merged = mergeServerAndLocalTemplates([serverTpl], flow200.templates || []);
  assert.equal(merged.length, 2);
  const synced = merged.find((t) => t.id === 'tpl_server_1');
  const localKept = merged.find((t) => t.id === 'tpl_unsynced_local');
  assert.equal(synced?.unsynced, false);
  assert.equal(synced?.localOnly, false);
  assert.equal(localKept?.unsynced, true);
  assert.equal(localKept?.localOnly, true);
});

test('P11: built-in default template names and IDs are protected from modification', () => {
  const nameCheck = validateTemplateInput({
    name: 'Safe Accumulator',
    filter: createDefaultFilterStateV2(),
  });
  assert.equal(nameCheck.ok, false);
  if (!nameCheck.ok) {
    assert.match(nameCheck.error, /built-in default/i);
  }

  const idCheck = validateTemplateInput({
    id: 'tpl_goal_feast',
    name: 'My Rename',
    filter: createDefaultFilterStateV2(),
  });
  assert.equal(idCheck.ok, false);
});
