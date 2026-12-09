-- 010_fd_cache.sql
-- Serverless cache for Football-Data.org standings & team matches

CREATE TABLE IF NOT EXISTS fd_cache (
  cache_key TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_fd_cache_expires_at ON fd_cache(expires_at);
