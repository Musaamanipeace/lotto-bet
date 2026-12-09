# Migrations to Run in Supabase SQL Editor

Run these SQL files from `db/migrations/` in exact numeric order in **Supabase Dashboard -> Project -> SQL Editor -> New query**:

Base tables (if not already created from `src/db/schema.sql`, ensure `users`, `saved_betslips`, `user_settings`, `games` exist; migrations below use `CREATE TABLE IF NOT EXISTS` / `ALTER TABLE IF EXISTS` safely):

1. `db/migrations/009_sports.sql` — Adds `sport` column (`'football' | 'tennis' | 'basketball'`) and index to `games`.
2. `db/migrations/010_fd_cache.sql` — Creates `fd_cache` table for serverless Football-Data standings/matches caching.
3. `db/migrations/011_user_key_blobs.sql` — Creates `user_key_blobs` table with RLS enabled (no client policies; server role only) for encrypted BYOK AI key blobs.
4. `db/migrations/012_research_notes.sql` — Creates `research_notes` table with RLS enabled and user/size indexes.
5. `db/migrations/013_ai_jobs.sql` — Creates `ai_jobs` table (`prepare`/`finish` flow with 10-minute expiry and single-use flag).
6. `db/migrations/014_pick_log.sql` — Creates `pick_log` table storing generated picks, scores, rules, notes, guardrails, and model probabilities.
7. `db/migrations/015_guardrails.sql` — Adds `pick_guardrails` JSONB column to `user_settings`.
