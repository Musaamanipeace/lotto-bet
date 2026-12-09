-- Migration 009: Multi-sport support (football, tennis, basketball)
-- Safe to run multiple times (idempotent)

CREATE TABLE IF NOT EXISTS games (
  id VARCHAR(128) PRIMARY KEY,
  sport text NOT NULL DEFAULT 'football',
  home_team text NOT NULL,
  away_team text NOT NULL,
  league text NOT NULL,
  kickoff_time TIMESTAMPTZ NOT NULL,
  markets JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE games ADD COLUMN IF NOT EXISTS sport text NOT NULL DEFAULT 'football';

CREATE INDEX IF NOT EXISTS idx_games_sport ON games(sport);
