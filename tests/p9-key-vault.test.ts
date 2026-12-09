import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  IDLE_LOCK_MS,
  PBKDF2_ITERATIONS,
  checkIdleLock,
  decryptKeyBlob,
  encryptKeyBlob,
  getUnlockedKey,
  isVaultUnlocked,
  lockVault,
  setUnlockedKeyInMemory,
  unlockVault,
} from '../src/lib/key-vault';
import { BROWSER_BLOCKED_MESSAGE, callLlmFromBrowser } from '../src/lib/llm/providers';
import { runPreparedBrowserAiJob } from '../src/lib/llm/browserJobRunner';
import {
  consumeAndValidateAiJob,
  createMemoryAiJobStore,
  hashPromptPayload,
} from '../src/lib/aiJobs';

test('P9: encrypt and decrypt round trip with >= 600k PBKDF2 and AES-GCM', async () => {
  const secretKey = 'AIzaSyTestBrowserVaultSecretKey123456';
  const passphrase = 'correct-horse-battery-staple';
  const blob = await encryptKeyBlob('gemini', secretKey, passphrase);

  assert.equal(blob.provider, 'gemini');
  assert.equal(blob.kdf.alg, 'PBKDF2');
  assert.equal(blob.kdf.hash, 'SHA-256');
  assert.equal(blob.kdf.iterations >= PBKDF2_ITERATIONS, true);
  assert.equal(blob.cipher.alg, 'AES-GCM');
  assert.equal(Buffer.byteLength(blob.ciphertext, 'utf8') <= 4096, true);

  const decrypted = await decryptKeyBlob(blob, passphrase);
  assert.equal(decrypted, secretKey);
});

test('P9: wrong passphrase fails safely and rejects short passphrases', async () => {
  const secretKey = 'AIzaSySecretKeyNeverLeakInErrors99';
  const passphrase = 'long-valid-passphrase-12';

  await assert.rejects(
    () => encryptKeyBlob('gemini', secretKey, 'too-short'),
    /at least 12 characters/
  );

  const blob = await encryptKeyBlob('gemini', secretKey, passphrase);
  await assert.rejects(
    () => decryptKeyBlob(blob, 'wrong-passphrase-12345'),
    (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      assert.equal(msg.includes(secretKey), false);
      assert.equal(msg.includes('wrong-passphrase'), false);
      return /wrong passphrase or corrupted blob/i.test(msg);
    }
  );
});

test('P9: idle lock after 30 minutes and sign-out lock', async () => {
  lockVault();
  const blob = await encryptKeyBlob('gemini', 'AIzaSyIdleLockTest123456', 'passphrase-twelve-chars');
  const t0 = 1_700_000_000_000;
  await unlockVault(blob, 'passphrase-twelve-chars', t0);
  assert.equal(isVaultUnlocked('gemini', t0), true);
  assert.equal(getUnlockedKey('gemini', t0 + 1000), 'AIzaSyIdleLockTest123456');

  // After 30 minutes of inactivity from t0 + 1000, vault locks automatically
  assert.equal(checkIdleLock(t0 + 1000 + IDLE_LOCK_MS), true);
  assert.equal(isVaultUnlocked('gemini', t0 + 1000 + IDLE_LOCK_MS), false);

  // Explicit lock on sign-out
  await unlockVault(blob, 'passphrase-twelve-chars', t0);
  assert.equal(isVaultUnlocked('gemini', t0), true);
  lockVault();
  assert.equal(isVaultUnlocked('gemini', t0), false);
});

test('P9: fetch spy proves API key never hits app server routes and stays out of URLs', async () => {
  lockVault();
  const secretKey = 'AIzaSyBrowserOnlyHeaderSecretXYZ';
  setUnlockedKeyInMemory('gemini', secretKey);

  const calls: { url: string; headers: Record<string, string>; body: string }[] = [];
  const spyFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const headers: Record<string, string> = {};
    if (init?.headers && typeof init.headers === 'object' && !Array.isArray(init.headers)) {
      for (const [k, v] of Object.entries(init.headers as Record<string, string>)) {
        headers[k.toLowerCase()] = String(v);
      }
    }
    const body = typeof init?.body === 'string' ? init.body : '';
    calls.push({ url, headers, body });

    if (url === '/api/ai/prepare') {
      return new Response(
        JSON.stringify({
          success: true,
          jobId: 'job-123',
          systemInstruction: 'Explain picks concisely.',
          messages: [{ role: 'user', content: 'Explain' }],
          responseMimeType: 'application/json',
          temperature: 0.2,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.startsWith('https://generativelanguage.googleapis.com/')) {
      return new Response(
        JSON.stringify({
          candidates: [
            { content: { parts: [{ text: JSON.stringify({ explanation: 'Tight defensive match.' }) }] } },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url === '/api/ai/finish') {
      return new Response(
        JSON.stringify({
          success: true,
          kind: 'explain_picks',
          data: { explanation: 'Tight defensive match.' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const result = await runPreparedBrowserAiJob({
    kind: 'explain_picks',
    provider: 'gemini',
    prepareBody: { activeSlip: [] },
    fetchImpl: spyFetch,
  });

  lockVault();
  assert.equal(result.ok, true);
  assert.equal(calls.length, 3);

  // App server calls (/api/ai/prepare and /api/ai/finish) never contain secretKey anywhere
  const serverCalls = calls.filter((c) => c.url.startsWith('/api/'));
  assert.equal(serverCalls.length, 2);
  for (const sc of serverCalls) {
    assert.equal(sc.url.includes(secretKey), false);
    assert.equal(sc.body.includes(secretKey), false);
    assert.equal(JSON.stringify(sc.headers).includes(secretKey), false);
  }

  // Provider call puts secretKey ONLY in x-goog-api-key header, NEVER in URL
  const providerCall = calls.find((c) => c.url.startsWith('https://generativelanguage.googleapis.com/'));
  assert.ok(providerCall);
  assert.equal(providerCall.url.includes(secretKey), false);
  assert.equal(providerCall.headers['x-goog-api-key'], secretKey);
});

test('P9: browser CORS/network block surfaces clear browser-call error without server fallback', async () => {
  const blockedFetch: typeof fetch = async () => {
    throw new TypeError('Failed to fetch');
  };
  const res = await callLlmFromBrowser(
    {
      provider: 'anthropic',
      apiKey: 'sk-ant-test-key',
      systemInstruction: 'Hi',
      messages: [{ role: 'user', content: 'Hi' }],
    },
    blockedFetch
  );
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.code, 'CORS_BLOCKED');
    assert.equal(res.error, BROWSER_BLOCKED_MESSAGE);
  }
});

test('P9: finish rejects expired, already used, other-user jobs, and malformed model JSON', async () => {
  const store = createMemoryAiJobStore();
  const t0 = 1_700_000_000_000;
  const hash = hashPromptPayload('sys', [{ role: 'user', content: 'hi' }]);

  const expiredJob = await store.createJob({
    userId: 'user-a',
    kind: 'explain_picks',
    promptHash: hash,
    metadata: {},
    expiresAt: new Date(t0 - 1000),
  });
  const expiredRes = await consumeAndValidateAiJob(store, {
    jobId: expiredJob.id,
    userId: 'user-a',
    rawText: '{"explanation":"ok"}',
    nowMs: t0,
  });
  assert.equal(expiredRes.ok, false);
  if (!expiredRes.ok) assert.equal(expiredRes.status, 410);

  const validJob = await store.createJob({
    userId: 'user-a',
    kind: 'explain_picks',
    promptHash: hash,
    metadata: {},
    expiresAt: new Date(t0 + 60_000),
  });

  // Wrong owner rejected (403)
  const wrongOwner = await consumeAndValidateAiJob(store, {
    jobId: validJob.id,
    userId: 'user-b',
    rawText: '{"explanation":"ok"}',
    nowMs: t0,
  });
  assert.equal(wrongOwner.ok, false);
  if (!wrongOwner.ok) assert.equal(wrongOwner.status, 403);

  // Consume once with valid JSON succeeds
  const firstUse = await consumeAndValidateAiJob(store, {
    jobId: validJob.id,
    userId: 'user-a',
    rawText: '{"explanation":"Model and market align well."}',
    nowMs: t0,
  });
  assert.equal(firstUse.ok, true);

  // Reuse rejected (409)
  const secondUse = await consumeAndValidateAiJob(store, {
    jobId: validJob.id,
    userId: 'user-a',
    rawText: '{"explanation":"Replay"}',
    nowMs: t0,
  });
  assert.equal(secondUse.ok, false);
  if (!secondUse.ok) assert.equal(secondUse.status, 409);

  // Invalid model output rejected (400)
  const badJsonJob = await store.createJob({
    userId: 'user-a',
    kind: 'agent',
    promptHash: hash,
    metadata: {},
    expiresAt: new Date(t0 + 60_000),
  });
  const badJsonRes = await consumeAndValidateAiJob(store, {
    jobId: badJsonJob.id,
    userId: 'user-a',
    rawText: 'not valid json at all',
    nowMs: t0,
  });
  assert.equal(badJsonRes.ok, false);
  if (!badJsonRes.ok) assert.equal(badJsonRes.status, 400);
});

test('P9: server code never references process.env.GEMINI_API_KEY', () => {
  const aiRouter = fs.readFileSync(path.join(process.cwd(), 'src/lib/aiRouter.ts'), 'utf8');
  assert.equal(/process\.env\.GEMINI_API_KEY/.test(aiRouter), false);
});
