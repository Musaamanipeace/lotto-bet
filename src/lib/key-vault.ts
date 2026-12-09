import { VaultAIProvider } from '@/types';

export const MIN_PASSPHRASE_LENGTH = 12;
export const PBKDF2_ITERATIONS = 600_000;
export const IDLE_LOCK_MS = 30 * 60 * 1000;
export const MAX_CIPHERTEXT_BYTES = 4096;

export interface EncryptedKeyBlob {
  provider: VaultAIProvider;
  kdf: {
    alg: 'PBKDF2';
    hash: 'SHA-256';
    iterations: number;
    salt: string;
  };
  cipher: {
    alg: 'AES-GCM';
    iv: string;
  };
  ciphertext: string;
}

interface UnlockedEntry {
  provider: VaultAIProvider;
  apiKey: string;
  unlockedAt: number;
  lastActivityAt: number;
}

// Module-scoped memory ONLY. Never persisted to localStorage, sessionStorage, IndexedDB, cookies, or URLs.
let unlockedKeys: Map<VaultAIProvider, UnlockedEntry> = new Map();
let activeVaultProvider: VaultAIProvider | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;

function getSubtleCrypto(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c || !c.subtle) {
    throw new Error('WebCrypto subtle API is unavailable in this environment');
  }
  return c.subtle;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(u8: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(u8.byteLength);
  copy.set(u8);
  return copy.buffer;
}

async function deriveAesGcmKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  usage: 'encrypt' | 'decrypt'
): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const baseKey = await subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage]
  );
}

export function validatePassphrase(passphrase: string): { ok: true } | { ok: false; error: string } {
  if (typeof passphrase !== 'string' || passphrase.length < MIN_PASSPHRASE_LENGTH) {
    return {
      ok: false,
      error: `Passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters.`,
    };
  }
  return { ok: true };
}

export async function encryptKeyBlob(
  provider: VaultAIProvider,
  apiKey: string,
  passphrase: string,
  iterations: number = PBKDF2_ITERATIONS
): Promise<EncryptedKeyBlob> {
  const passCheck = validatePassphrase(passphrase);
  if (!passCheck.ok) {
    throw new Error(passCheck.error);
  }
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('API key is empty.');
  }
  if (iterations < PBKDF2_ITERATIONS) {
    throw new Error(`KDF iterations must be at least ${PBKDF2_ITERATIONS}.`);
  }

  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const aesKey = await deriveAesGcmKey(passphrase, salt, iterations, 'encrypt');

  const payload = JSON.stringify({ v: 1, provider, apiKey: cleanKey });
  const encryptedBuf = await getSubtleCrypto().encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    aesKey,
    new TextEncoder().encode(payload)
  );
  const ciphertext = bytesToBase64(new Uint8Array(encryptedBuf));
  if (ciphertext.length > MAX_CIPHERTEXT_BYTES) {
    throw new Error('Encrypted key blob exceeds 4 KB limit.');
  }

  return {
    provider,
    kdf: {
      alg: 'PBKDF2',
      hash: 'SHA-256',
      iterations,
      salt: bytesToBase64(salt),
    },
    cipher: {
      alg: 'AES-GCM',
      iv: bytesToBase64(iv),
    },
    ciphertext,
  };
}

export async function decryptKeyBlob(
  blob: EncryptedKeyBlob,
  passphrase: string
): Promise<string> {
  if (!blob || !blob.kdf || !blob.cipher || !blob.ciphertext) {
    throw new Error('Invalid encrypted key blob.');
  }
  if (blob.kdf.alg !== 'PBKDF2' || blob.kdf.hash !== 'SHA-256' || blob.kdf.iterations < PBKDF2_ITERATIONS) {
    throw new Error('Unsupported or weak KDF parameters.');
  }
  if (blob.cipher.alg !== 'AES-GCM') {
    throw new Error('Unsupported cipher.');
  }

  try {
    const salt = base64ToBytes(blob.kdf.salt);
    const iv = base64ToBytes(blob.cipher.iv);
    const cipherBytes = base64ToBytes(blob.ciphertext);
    const aesKey = await deriveAesGcmKey(passphrase, salt, blob.kdf.iterations, 'decrypt');
    const plainBuf = await getSubtleCrypto().decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      aesKey,
      toArrayBuffer(cipherBytes)
    );
    const decoded = new TextDecoder().decode(plainBuf);
    const parsed = JSON.parse(decoded) as { apiKey?: string; provider?: string };
    if (!parsed || typeof parsed.apiKey !== 'string' || !parsed.apiKey.trim()) {
      throw new Error('Decrypted payload missing API key.');
    }
    return parsed.apiKey.trim();
  } catch {
    // Intentionally return a safe error with zero passphrase or key details
    throw new Error('Could not unlock key: wrong passphrase or corrupted blob.');
  }
}

function scheduleIdleTimer() {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
  if (unlockedKeys.size === 0) return;
  idleTimer = setTimeout(() => {
    lockVault();
  }, IDLE_LOCK_MS);
  if (typeof idleTimer === 'object' && idleTimer && 'unref' in idleTimer) {
    (idleTimer as { unref: () => void }).unref();
  }
}

export function setUnlockedKeyInMemory(
  provider: VaultAIProvider,
  apiKey: string,
  nowMs: number = Date.now()
): void {
  const clean = apiKey.trim();
  if (!clean) return;
  unlockedKeys.set(provider, {
    provider,
    apiKey: clean,
    unlockedAt: nowMs,
    lastActivityAt: nowMs,
  });
  activeVaultProvider = provider;
  scheduleIdleTimer();
}

export async function unlockVault(
  blob: EncryptedKeyBlob,
  passphrase: string,
  nowMs: number = Date.now()
): Promise<VaultAIProvider> {
  const apiKey = await decryptKeyBlob(blob, passphrase);
  setUnlockedKeyInMemory(blob.provider, apiKey, nowMs);
  return blob.provider;
}

export function lockVault(provider?: VaultAIProvider): void {
  if (provider) {
    unlockedKeys.delete(provider);
    if (activeVaultProvider === provider) {
      const next = Array.from(unlockedKeys.keys())[0] || null;
      activeVaultProvider = next;
    }
  } else {
    unlockedKeys = new Map();
    activeVaultProvider = null;
  }
  if (unlockedKeys.size === 0 && idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

export function checkIdleLock(nowMs: number = Date.now()): boolean {
  let lockedAny = false;
  for (const [prov, entry] of Array.from(unlockedKeys.entries())) {
    if (nowMs - entry.lastActivityAt >= IDLE_LOCK_MS) {
      unlockedKeys.delete(prov);
      lockedAny = true;
    }
  }
  if (unlockedKeys.size === 0) {
    activeVaultProvider = null;
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  }
  return lockedAny;
}

export function getUnlockedKey(
  provider?: VaultAIProvider,
  nowMs: number = Date.now()
): string | null {
  checkIdleLock(nowMs);
  const target = provider || activeVaultProvider || 'gemini';
  const entry = unlockedKeys.get(target);
  if (!entry) return null;
  entry.lastActivityAt = nowMs;
  scheduleIdleTimer();
  return entry.apiKey;
}

export function isVaultUnlocked(
  provider?: VaultAIProvider,
  nowMs: number = Date.now()
): boolean {
  checkIdleLock(nowMs);
  if (provider) return unlockedKeys.has(provider);
  return unlockedKeys.size > 0;
}

export function getVaultUnlockedProviders(nowMs: number = Date.now()): VaultAIProvider[] {
  checkIdleLock(nowMs);
  return Array.from(unlockedKeys.keys());
}
