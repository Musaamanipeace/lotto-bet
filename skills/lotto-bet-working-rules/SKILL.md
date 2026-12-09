---
name: lotto-bet-working-rules
description: Operating rules, architecture decisions, migration conventions, and R1/R2 response formatting for Lotto Bet.
---

# Lotto Bet Working Rules

Read this skill before starting any phase or workflow.

1. **Sequential Execution**: Execute phases P0–P13 in order; update `BUILD_PROGRESS.md` after each phase; document defaults and file mappings in `BUILD_NOTES.md`.
2. **Truthful Data**: Never invent fixtures, H2H, scores, or probabilities. Show explicit missing states (`Pending`, `Not configured`, `Not available`, `Not covered`, `Migration pending: <file>`).
3. **Browser-Side AI Only**: Never wire server environment Gemini keys into app runtime. Users unlock encrypted keys in browser memory (`src/lib/key-vault.ts`) and call providers directly (`src/lib/llm/providers.ts`) via `/api/ai/prepare` and `/api/ai/finish`.
4. **SportyBet Only**: Delete every `betPawa` reference. Keep SportyBet (`sportybet:ke`). Booking codes support football legs only; slips with tennis or basketball legs return `"Booking codes are not supported for these markets yet"`.
5. **SQL Migrations**: Place numbered SQL files in `db/migrations/` and list them in order in `MIGRATIONS_TO_RUN.md`. Handle missing tables/columns gracefully at runtime.
6. **Response Format**:
   - **R1**: Always structure workflow replies with `## Done`, `## Open questions`, `## Left out and why`.
   - **R2**: Provide exact UI menus, fields, and file paths for any manual user step.
