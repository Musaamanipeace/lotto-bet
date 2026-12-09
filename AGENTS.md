# Lotto Bet — Agent Operating Rules & Architecture

Read this file at the start of every task. Read the matching skill in `skills/` before working in that area.

## Skills Index
- **Working rules & responses**: `skills/lotto-bet-working-rules/SKILL.md`
- **SportyBet markets & multi-sport parsing**: `skills/sportybet-markets/SKILL.md`
- **Probability display, Poisson model & disparity**: `skills/probability-display/SKILL.md`
- **Research notes safety & guardrails**: `skills/research-notes-safety/SKILL.md`

## Core Operating Rules
1. Run phases P0 to P13 in order in one continuous run. Pick the simplest sensible default for anything unspecified and record it in `BUILD_NOTES.md`.
2. Keep `BUILD_PROGRESS.md` updated after every phase. Never restart a finished phase.
3. End every phase by writing tests, running `npm test` and `npx tsc --noEmit`, and updating `BUILD_PROGRESS.md`.
4. Never invent fixtures, scores, H2H records, or percentages. Missing external data renders an explicit label (`Not configured`, `Not available`, `Not covered`, `Migration pending: <file>`).
5. Stack: Next.js 14 App Router, TypeScript, Postgres (`DATABASE_URL` on Supabase), Vercel. Do not add dependencies unless unavoidable (record reason in `BUILD_NOTES.md`).
6. Never wire AI Studio's `GEMINI_API_KEY` into the app. App users bring their own key via the encrypted browser vault (P9).
7. App AI model calls run from the browser (P9), never proxied through the app server.
8. Database migrations are SQL files in `db/migrations/`, numbered in order, listed in `MIGRATIONS_TO_RUN.md`. Never crash if a table/column is missing; render `"Migration pending: <file>"`.
9. Preserve existing football behaviour.
10. Locate real files in `src/` before editing.

## Decisions Already Made
- **Bookmaker**: SportyBet only (`sportybet:ke`). No `betPawa` leftovers.
- **Sports**: `football`, `tennis`, `basketball`. Mixed-sport slips are allowed.
- **Disparity**: `market probability - model probability` in signed percentage points. Minus = market below model; Plus = market above model.
- **Flag thresholds**: 15%–85% probability: `Check` at 5 pts, `Check!` at 10 pts. Outside 15%–85%: compare chance of losing `(1 - p)` ratio `>= 1.5` (`Check`) and `>= 2.0` (`Check!`).
- **Booking codes**: Reject slips containing tennis or basketball legs with `"Booking codes are not supported for these markets yet"`.
- **Results**: Real scores only; no synthetic/mock scores or H2H. `Edit Score` / `Settle manually` only when real score is missing.
- **Pick scoring**: Implied probability is never a scoring input for tennis/basketball (except explicit Barbell filler selection).
- **Wording**: Never use `"value bet"`, `"tip"`, `"edge"`, or `"likely to win"`. Use `"model vs market"`, `"gap"`, `"worth a closer look"`.
- **Tennis retirement note**: Fixed note `"Retirement settlement rules not verified"` on tennis picks.

## Response Rules
- **R1**: Every response about a workflow must have three headed sections: `## Done`, `## Open questions`, `## Left out and why`.
- **R2**: Whenever something cannot be done automatically, state exact step-by-step instructions naming exact screens, menus, fields, and file paths.
