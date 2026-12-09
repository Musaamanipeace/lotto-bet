-- Migration 015: User settings and versioned pick_guardrails JSONB

CREATE TABLE IF NOT EXISTS user_settings (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  custom_templates JSONB NOT NULL DEFAULT '[]'::jsonb,
  pick_guardrails JSONB NOT NULL DEFAULT '{}'::jsonb,
  preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE user_settings
  ADD COLUMN IF NOT EXISTS pick_guardrails JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE user_settings ENABLE ROW LEVEL SECURITY;
