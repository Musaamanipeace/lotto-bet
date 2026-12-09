import { NextResponse } from 'next/server';
import { checkRateLimit, getRequestSession, verifySameOriginRequest } from '@/lib/auth';
import { formatDbError, hasDatabaseConfigured, queryDb } from '@/lib/db';
import { MAX_CIPHERTEXT_BYTES, PBKDF2_ITERATIONS } from '@/lib/key-vault';
import { VaultAIProvider } from '@/types';

export const dynamic = 'force-dynamic';

const VALID_PROVIDERS = new Set<VaultAIProvider>(['gemini', 'openrouter', 'mistral', 'anthropic']);

function isValidProvider(p: unknown): p is VaultAIProvider {
  return typeof p === 'string' && VALID_PROVIDERS.has(p as VaultAIProvider);
}

interface KeyBlobRow {
  id: string;
  provider: VaultAIProvider;
  kdf: { alg: string; hash: string; iterations: number; salt: string };
  cipher: { alg: string; iv: string };
  ciphertext: string;
  updated_at: string;
}

export async function GET(req: Request) {
  const session = await getRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Sign in required' }, { status: 401 });
  }

  const rl = checkRateLimit(`keys:get:${session.userId}`, 60, 60_000);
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
    const url = new URL(req.url);
    const providerParam = url.searchParams.get('provider');

    let rows: KeyBlobRow[] = [];
    if (providerParam) {
      if (!isValidProvider(providerParam)) {
        return NextResponse.json({ success: false, error: 'Invalid provider' }, { status: 400 });
      }
      const res = await queryDb<KeyBlobRow>(
        'SELECT id, provider, kdf, cipher, ciphertext, updated_at FROM user_key_blobs WHERE user_id = $1 AND provider = $2',
        [session.userId, providerParam]
      );
      rows = res.rows;
    } else {
      const res = await queryDb<KeyBlobRow>(
        'SELECT id, provider, kdf, cipher, ciphertext, updated_at FROM user_key_blobs WHERE user_id = $1 ORDER BY provider ASC',
        [session.userId]
      );
      rows = res.rows;
    }

    // Also inspect legacy user_api_keys table safely (read-only existence check, never return plaintext!)
    let hasLegacyServerKey = false;
    try {
      const legacy = await queryDb<{ exists: number }>(
        'SELECT 1 AS exists FROM user_api_keys WHERE user_id = $1 LIMIT 1',
        [session.userId]
      );
      hasLegacyServerKey = legacy.rows.length > 0;
    } catch {
      hasLegacyServerKey = false;
    }

    return NextResponse.json({
      success: true,
      blobs: rows,
      hasLegacyServerKey,
    });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: formatDbError(err, '011_user_key_blobs.sql') },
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

  const rl = checkRateLimit(`keys:put:${session.userId}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  if (!hasDatabaseConfigured()) {
    return NextResponse.json({ success: false, error: 'Database not configured' }, { status: 503 });
  }

  // Never log request body or ciphertext
  let body: {
    provider?: unknown;
    kdf?: { alg?: unknown; hash?: unknown; iterations?: unknown; salt?: unknown };
    cipher?: { alg?: unknown; iv?: unknown };
    ciphertext?: unknown;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON body' }, { status: 400 });
  }

  const provider = body?.provider;
  if (!isValidProvider(provider)) {
    return NextResponse.json({ success: false, error: 'Invalid provider' }, { status: 400 });
  }

  const kdf = body?.kdf;
  if (
    !kdf ||
    kdf.alg !== 'PBKDF2' ||
    kdf.hash !== 'SHA-256' ||
    typeof kdf.iterations !== 'number' ||
    kdf.iterations < PBKDF2_ITERATIONS ||
    typeof kdf.salt !== 'string' ||
    kdf.salt.length < 16 ||
    kdf.salt.length > 256
  ) {
    return NextResponse.json({ success: false, error: 'Invalid KDF parameters' }, { status: 400 });
  }

  const cipher = body?.cipher;
  if (
    !cipher ||
    cipher.alg !== 'AES-GCM' ||
    typeof cipher.iv !== 'string' ||
    cipher.iv.length < 12 ||
    cipher.iv.length > 128
  ) {
    return NextResponse.json({ success: false, error: 'Invalid cipher parameters' }, { status: 400 });
  }

  const ciphertext = body?.ciphertext;
  if (
    typeof ciphertext !== 'string' ||
    ciphertext.trim().length === 0 ||
    Buffer.byteLength(ciphertext, 'utf8') > MAX_CIPHERTEXT_BYTES
  ) {
    return NextResponse.json(
      { success: false, error: 'Invalid ciphertext or exceeds 4 KB limit' },
      { status: 400 }
    );
  }

  try {
    const cleanKdf = {
      alg: 'PBKDF2',
      hash: 'SHA-256',
      iterations: Math.floor(kdf.iterations),
      salt: kdf.salt,
    };
    const cleanCipher = {
      alg: 'AES-GCM',
      iv: cipher.iv,
    };

    const res = await queryDb<KeyBlobRow>(
      `INSERT INTO user_key_blobs (user_id, provider, kdf, cipher, ciphertext, updated_at)
       VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, NOW())
       ON CONFLICT (user_id, provider) DO UPDATE
       SET kdf = EXCLUDED.kdf,
           cipher = EXCLUDED.cipher,
           ciphertext = EXCLUDED.ciphertext,
           updated_at = NOW()
       RETURNING id, provider, kdf, cipher, ciphertext, updated_at`,
      [session.userId, provider, JSON.stringify(cleanKdf), JSON.stringify(cleanCipher), ciphertext]
    );

    return NextResponse.json({
      success: true,
      blob: res.rows[0],
    });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: formatDbError(err, '011_user_key_blobs.sql') },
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

  const rl = checkRateLimit(`keys:delete:${session.userId}`, 30, 60_000);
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
  const providerParam = url.searchParams.get('provider');
  if (!isValidProvider(providerParam)) {
    return NextResponse.json({ success: false, error: 'Valid provider query param required' }, { status: 400 });
  }

  try {
    await queryDb(
      'DELETE FROM user_key_blobs WHERE user_id = $1 AND provider = $2',
      [session.userId, providerParam]
    );
    return NextResponse.json({ success: true, provider: providerParam });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: formatDbError(err, '011_user_key_blobs.sql') },
      { status: 500 }
    );
  }
}
