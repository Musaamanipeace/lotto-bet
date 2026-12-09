---
name: probability-display
description: Disparity sign convention (market minus model), provisional flag thresholds, Poisson model rules, and safe wording rules for betslip displays.
---

# Probability Display & Model vs Market Rules

Read this skill before touching probability math, Poisson estimation, `criteria.ts`, `data-state.ts`, or betslip disparity UI.

## Sign Convention
- **Disparity (gap)** = `market implied probability - model probability` in signed percentage points (e.g., `-3.2`).
- Minus (`-`) means market is below model; plus (`+`) means market is above model.

## Provisional Thresholds (`src/lib/criteria.ts`)
- When probability is between `15%` and `85%` (inclusive):
  - `Check` when `|gap| >= 5` percentage points.
  - `Check!` when `|gap| >= 10` percentage points.
- Outside `15%`–`85%`: compare chance of losing `(1 - p)`:
  - Let `r = max((1 - pMarket) / (1 - pModel), (1 - pModel) / (1 - pMarket))` (or when `p > 0.85`, ratio of small tail chances; when `p < 0.15`, compare `p` ratio / `(1 - p)` conservatively — specifically plan states: "Outside that range compare the chance of losing (1 minus probability): notice at 1.5 times, strong at 2 times").
  - `Check` at `>= 1.5x`, `Check!` at `>= 2.0x`.
- Always show text labels (`Check` / `Check!`), never color alone.

## Poisson Model & Missing States
- Shrinkage `s_adj = (n * s + k) / (n + k)` with `k = 6`, requiring at least `5` games in HOME and AWAY standings tables.
- Missing states must render explicit `data-state.ts` labels (`Not configured`, `Not covered`, `Not fetched`, `Not covered (team not found)`, `Too few matches`, `Not offered`).
- Tennis and basketball legs show margin-free implied % (or null if unpaired) and `"Model not available for this sport"`.

## Wording Rules
- **Never** write `"value bet"`, `"tip"`, `"edge"`, or `"likely to win"`.
- Use `"model vs market"`, `"gap"`, `"worth a closer look"`.
- Include `"Retirement settlement rules not verified"` on tennis picks.
