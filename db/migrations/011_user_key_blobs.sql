-- Migration 011: Encrypted BYOK AI key blobs stored per user + provider
-- Server role only (RLS enabled with no client policies). Never store plaintext keys or hints.

CREATE TABLE IF NOT EXISTS user_key_blobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider VARCHAR(32) NOT NULL CHECK (provider IN ('gemini', 'openrouter', 'mistral', 'anthropic')),
  kdf JSONB NOT NULL,
  cipher JSONB NOT NULL,
  ciphertext TEXT NOT NULL CHECK (octet_length(ciphertext) <= 4096),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, provider)
);

CREATE INDEX IF NOT EXISTS idx_user_key_blobs_user_id ON user_key_blobs(user_id);

ALTER TABLE user_key_blobs ENABLE ROW LEVEL SECURITY;
