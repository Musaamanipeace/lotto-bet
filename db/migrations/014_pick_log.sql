-- P13: Pick log for generated picks, strategy rules, score components, notes & guardrails
CREATE TABLE IF NOT EXISTS pick_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  sport VARCHAR(20) NOT NULL CHECK (sport IN ('football', 'tennis', 'basketball')),
  strategy VARCHAR(32) NOT NULL,
  market TEXT NOT NULL,
  line NUMERIC NULL,
  odds NUMERIC NOT NULL,
  score_components JSONB NOT NULL DEFAULT '{}'::jsonb,
  fired_rules JSONB NOT NULL DEFAULT '[]'::jsonb,
  note_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  guardrails_dropped JSONB NOT NULL DEFAULT '{}'::jsonb,
  market_prob NUMERIC NULL,
  model_prob NUMERIC NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pick_log_created ON pick_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pick_log_sport_strategy ON pick_log(sport, strategy);
CREATE INDEX IF NOT EXISTS idx_pick_log_user ON pick_log(user_id);

-- Row-level security enabled with no client policies (server role only)
ALTER TABLE pick_log ENABLE ROW LEVEL SECURITY;
