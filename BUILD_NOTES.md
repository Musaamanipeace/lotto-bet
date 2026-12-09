# Build Notes

## 1. Repository Layout Mapping (Rule 10)
The specification (`Lotto_Bet_unified_implementation_plan_2f987b34.md`) references paths from an earlier/separate local layout (`app/results/page.tsx`, `app/components/builder.tsx`, `app/components/betslip-modal.tsx`, `app/api/templates`, `user_settings`, `user_api_keys`).
This imported workspace uses the `src/` App Router layout:
- Main builder page: `src/app/page.tsx`
- Filter bar: `src/components/FilterBar.tsx`
- Betslip drawer/modal: `src/components/BetslipDrawer.tsx`
- Results tracker: `src/components/ResultsModal.tsx` + `src/lib/resultsFetcher.ts` + `src/app/api/results/route.ts`
- Odds ingestion: `src/lib/oddsFetcher.ts` + `src/app/api/odds/route.ts`
- Booking code generation: `src/lib/codeConverter.ts` + `src/app/api/generate-code/route.ts`
- Settings & AI Agent: `src/components/SettingsModal.tsx`, `src/components/AiAgentDrawer.tsx`, `src/components/AiCoachPanel.tsx`
- Local/server storage & DB schema: `src/lib/storage.ts`, `src/lib/byokStorage.ts`, `src/db/schema.sql`

We preserve existing `src/` module conventions while adding all new server routes (`/api/templates`, `/api/keys/blob`, `/api/research`, `/api/ai/prepare`, `/api/ai/finish`, `/api/ai/target-odds`, `/api/model/estimates`, `/api/model/diagnose`, `/api/stats/fixture`, `/api/cron/warm-standings`, `/api/auth/*`, `/api/pick-log`) and `db/migrations/009_*.sql` through `015_*.sql`.

## 2. Dependencies Added (Rule 9)
- **`pg` and `@types/pg`**: Added to `package.json` because no PostgreSQL client was installed, and phases P3, P6, P9, P10, P11, P13 require connecting to Supabase Postgres via `DATABASE_URL`.
- **Zero test dependencies added**: Built `scripts/run-tests.mjs` using `typescript` (already in `devDependencies`) + Node 22 built-in `node:test` and `node:assert/strict`.

## 3. Defaults & Decisions Recorded
- **Auth & Postgres bridging**: Since the imported `src/` app previously stored accounts only in `localStorage` (`src/lib/storage.ts`), we add clean server session cookies (`HttpOnly; Secure; SameSite=None; Partitioned` + HMAC signed token backed by `DATABASE_URL` when configured, with clear client state & errors when `DATABASE_URL` is missing per P11) so P9–P12 server-owned routes (`user_key_blobs`, `research_notes`, `ai_jobs`, `user_settings.custom_templates`, `user_settings.pick_guardrails`, `pick_log`) work securely on Supabase Postgres while retaining clear messages when unconfigured.
- **Bookmaker cleanup**: In P2, every `betPawa` / `betpawa:ke` reference is removed; per §3 "Bookmaker: SportyBet only", SportyBet (`sportybet:ke`) is the sole supported bookmaker (other Kenyan stubs in `constants.ts`/`codeConverter.ts`/`FilterBar.tsx` are cleaned up to keep SportyBet-only UI clean and consistent).
- **Missing external fixtures & keys**: Real `tests/fixtures/fixture-sportybet-*.json` and `FOOTBALL_DATA_API_KEY` / `DATABASE_URL` are not present in this sandbox; parser tests cover all rules with real payload shapes and mark live-captured fixture assertions as pending when those files are absent, and runtime code gracefully shows `Not configured` / `Migration pending: <file>` without crashing.
