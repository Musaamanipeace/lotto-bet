-- Migration 012: User research notes for untrusted text -> validated signal extraction

CREATE TABLE IF NOT EXISTS research_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sport VARCHAR(24) NOT NULL CHECK (sport IN ('football', 'tennis', 'basketball', 'general')),
  title VARCHAR(160) NOT NULL,
  body TEXT NOT NULL CHECK (char_length(body) <= 20000),
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  event_id VARCHAR(128),
  expires_on DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_research_notes_user_updated ON research_notes(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_research_notes_user_sport ON research_notes(user_id, sport);
CREATE INDEX IF NOT EXISTS idx_research_notes_user_event ON research_notes(user_id, event_id);

ALTER TABLE research_notes ENABLE ROW LEVEL SECURITY;
