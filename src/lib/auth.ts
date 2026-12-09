import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { hasDatabaseConfigured, queryDb } from './db';

export const SESSION_COOKIE_NAME = 'lottobet_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export interface AuthSession {
  userId: string;
  username: string;
  exp: number;
}

// Ephemeral in-memory fallback ONLY if SESSION_SECRET env var isn't set (never hardcoded, never persisted)
const globalForAuth = globalThis as unknown as {
  __lottobetEphemeralSecret?: string;
  __lottobetRateMap?: Map<string, number[]>;
};

function getSessionSecret(): string {
  const configured = (
    process.env.SESSION_SECRET ||
    process.env.AUTH_SECRET ||
    process.env.CRON_SECRET ||
    ''
  ).trim();
  if (configured) return configured;
  if (!globalForAuth.__lottobetEphemeralSecret) {
    globalForAuth.__lottobetEphemeralSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalForAuth.__lottobetEphemeralSecret;
}

export function hashPasswordServer(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPasswordServer(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, hexHash] = parts;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hexHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function signSessionToken(session: AuthSession): string {
  const payload = Buffer.from(JSON.stringify(session), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): AuthSession | null {
  if (!token || typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!payload || !sig) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', getSessionSecret())
      .update(payload)
      .digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as AuthSession;
    if (!decoded || !decoded.userId || !decoded.username || typeof decoded.exp !== 'number') {
      return null;
    }
    if (Date.now() > decoded.exp) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function buildSessionCookieHeader(
  token: string,
  req: Request,
  clear: boolean = false
): string {
  const proto = req.headers.get('x-forwarded-proto') || (req.url.startsWith('https://') ? 'https' : 'http');
  const maxAge = clear ? 0 : SESSION_TTL_SECONDS;
  if (proto === 'https') {
    return `${SESSION_COOKIE_NAME}=${clear ? '' : token}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAge}`;
  }
  return `${SESSION_COOKIE_NAME}=${clear ? '' : token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}

export function createSessionCookieValue(userId: string, username: string): string {
  return signSessionToken({
    userId,
    username,
    exp: Date.now() + SESSION_TTL_SECONDS * 1000,
  });
}

export async function getRequestSession(req?: Request): Promise<AuthSession | null> {
  if (req) {
    const cookieHeader = req.headers.get('cookie') || '';
    const parts = cookieHeader.split(';');
    for (const part of parts) {
      const eq = part.indexOf('=');
      if (eq < 0) continue;
      const name = part.slice(0, eq).trim();
      if (name === SESSION_COOKIE_NAME) {
        const val = decodeURIComponent(part.slice(eq + 1).trim());
        return verifySessionToken(val);
      }
    }
  }
  try {
    const jar = cookies();
    const val = jar.get(SESSION_COOKIE_NAME)?.value;
    return verifySessionToken(val);
  } catch {
    return null;
  }
}

export function verifySameOriginRequest(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true; // Same-origin or non-browser client
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  if (!host) return true;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host === host;
  } catch {
    return false;
  }
}

export function checkRateLimit(
  bucketKey: string,
  maxRequests: number = 60,
  windowMs: number = 60_000
): { allowed: true } | { allowed: false; retryAfterSec: number } {
  if (!globalForAuth.__lottobetRateMap) {
    globalForAuth.__lottobetRateMap = new Map();
  }
  const map = globalForAuth.__lottobetRateMap;
  const now = Date.now();
  const prev = (map.get(bucketKey) || []).filter((ts) => now - ts < windowMs);
  if (prev.length >= maxRequests) {
    const oldest = prev[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    map.set(bucketKey, prev);
    return { allowed: false, retryAfterSec };
  }
  prev.push(now);
  map.set(bucketKey, prev);
  return { allowed: true };
}

/**
 * Safe idempotent table bootstrap for users & user_settings.
 * Never throws silently; returns structured failure if DB is unconfigured or unavailable.
 */
export async function ensureAuthAndSettingsTables(): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!hasDatabaseConfigured()) {
    return { ok: false, error: 'Database not configured' };
  }
  try {
    await queryDb(`
      CREATE TABLE IF NOT EXISTS users (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        username VARCHAR(50) UNIQUE NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await queryDb(`
      CREATE TABLE IF NOT EXISTS user_settings (
        user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        custom_templates JSONB NOT NULL DEFAULT '[]'::jsonb,
        pick_guardrails JSONB NOT NULL DEFAULT '{}'::jsonb,
        preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await queryDb(`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS custom_templates JSONB NOT NULL DEFAULT '[]'::jsonb;`);
    await queryDb(`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS pick_guardrails JSONB NOT NULL DEFAULT '{}'::jsonb;`);
    await queryDb(`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS preferences JSONB NOT NULL DEFAULT '{}'::jsonb;`);
    return { ok: true };
  } catch (err) {
    console.error('[auth] Table setup error:', err instanceof Error ? err.message : String(err));
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
