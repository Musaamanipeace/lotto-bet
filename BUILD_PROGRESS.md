# Lotto Bet Build Progress

Baseline checks at P0:
- `npx tsc --noEmit`: 0 errors
- `npm test`: 0 baseline test files in repo (Node 22 + TS runner initialized)

- [x] **P0**: Baseline and rules files (`AGENTS.md`, 4 `skills/*/SKILL.md`, `BUILD_PROGRESS.md`, `BUILD_NOTES.md`, `MIGRATIONS_TO_RUN.md`, `docs/SECURITY_AND_VERIFICATION.md`, `scripts/run-tests.mjs`, `.env.example`)
- [x] **P1**: Results tracker clean-up and mock data removal (6 tests passing)
- [x] **P2**: Remove betPawa leftovers (3 new tests, 9 total passing)
- [x] **P3**: Multi-sport SportyBet data layer (football, tennis, basketball) (13 passing, 1 live-fixture test skipped pending capture)
- [x] **P4**: Filter state v2 and per-sport collapsible panels (5 tests passing)
- [x] **P5**: Available Games dropdowns and odds range display filter (4 tests passing)
- [x] **P6**: Betslip market vs model disparity, Poisson model, `fd_cache`, diagnostics, info popover (5 tests passing)
- [x] **P7**: Targeted odds across all sports (`src/lib/targeting.ts`) (5 tests passing)
- [x] **P8**: Three pick strategies (Autonomous, Barbell, Best Pick per game) and sport scorecards (4 tests passing)
- [x] **P9**: Browser-side AI key vault (`user_key_blobs`) and `prepare`/`finish` flow (43 tests passing)
- [x] **P10**: Research notes, validated signals, and 12 guardrails (47 tests passing, 0 TS errors)
- [x] **P11**: Fix template saving (server persistence + visible error/device clarity) (52 tests passing)
- [x] **P12**: Agent typed action registry (27 typed actions, 57 tests passing, 0 TS errors)
- [x] **P13**: Pick log (`pick_log`), security hardening, full verification & R1/R2 report
