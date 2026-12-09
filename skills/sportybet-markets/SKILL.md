---
name: sportybet-markets
description: SportyBet multi-sport API endpoints, verified market IDs, specifier parsing, margin-free probabilities, and booking code guards for football, tennis, and basketball.
---

# SportyBet Markets (Football, Tennis, Basketball)

Read this skill before modifying odds fetching, market parsing, filtering, or booking code generation.

## Verified Endpoint & Sport IDs
- `GET https://www.sportybet.com/api/ke/factsCenter/pcUpcomingEvents`
- `marketId` query parameter is mandatory (HTTP 422 bizCode 19000 if omitted).
- Sport IDs: Football `sr:sport:1` (`1,10,18,29`), Tennis `sr:sport:5` (`186,189,202,204`), Basketball `sr:sport:2` (`219,225,236,68,90,227,228,223`).

## Pickable Markets
- **Tennis**: `186` Winner (`match_winner`, `ft`), `189` Total games (`over_under`, `ft`, `total`).
- **Basketball**: `219` Winner incl. OT (`match_winner`, `ft`), `225` Total points incl. OT (`over_under`, `ft`, `total`), `236` Quarter total (`over_under`, `q1`–`q4` via `quarternr`, `total`), `68` 1st half total (`over_under`, `h1`, `total`), `90` 2nd half total (`over_under`, `h2`, `total`).
- **Football**: `1` 1X2, `10` Double Chance, `18` Over/Under, `29` BTTS (`ft`).

## Signal-Only Markets (`signalOnly: true`, never pickable cards)
- Basketball: `227` Home team total (`total`, 12/13), `228` Away team total (`total`, 12/13), `223` Handicap incl. OT (`hcp`, 1714/1715).
- Tennis: `202` Set winner (`setnr`, 4/5), `204` Set total games (`setnr`, `total`, 12/13).

## Strict Parsing Rules
1. Key market lookup by `(sport, id)` together — never by market name; IDs collide across sports (`18`, `68`, `90`, `60`, `64`). Basketball `18` is unsupported (`kind: null`).
2. Unknown markets parse as `kind: null` with a reason.
3. Split specifier on `|`, then `=`. Totals require finite `total` ending in `.5`; reject whole-number lines with reason `"whole-number line"`. ID `236` requires `quarternr` in `1..4`.
4. Two-way markets require exact outcome IDs `{4, 5}` or `{12, 13}`; otherwise `kind: null`, `"unexpected outcomes"`.
5. Group totals by `(id, specifier)` to pair Over and Under and compute margin-free implied probability; if one side is missing/suspended, implied probability is `null`.
6. Accept long `sr:match:` IDs (15+ digits for doubles) and store names verbatim.
7. Cross-check event's sport field with requested sport; drop and count mismatches.
8. Wrap each sport fetch in its own `try/catch` so tennis/basketball errors never fail football.
