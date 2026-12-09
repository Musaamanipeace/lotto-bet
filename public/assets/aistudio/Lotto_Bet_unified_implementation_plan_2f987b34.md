# Lotto Bet: unified implementation plan

Dec 9, 2026

## 1. Purpose, scope and what changed

This is the single build spec for Lotto Bet: a SportyBet-only app for football, tennis and basketball, built by one builder (Google AI Studio) on the existing Next.js 14, Postgres (Supabase) and Vercel stack. It replaces every earlier plan, brief and chat decision. Nothing is on hold: every item is either "build now" or has a default.

**What the app must do when this plan is finished**

- Fetch football, tennis and basketball from SportyBet with the verified market ids, and show them in Available Games with per-sport and per-filter dropdowns and an odds range.
- Give each sport its own filter panel that can be switched on or off, with a separate odds range for every sub-selection (home win and away win each have their own range).
- Show, on every betslip leg, the implied probability and the signed gap against the model (football), with an info button explaining the model and how far to trust it.
- Make the AI obey odds instructions (a total of 20, a 2.0 game, a 1.5 game) instead of drifting to safe 1.02 picks.
- Offer three ways to build a slip: Barbell (high odds first, then high-probability fillers), Best Pick per game (strategy first, then choose N games), and Autonomous (the AI's own safe picks when given no instruction).
- Let the user paste their own research notes, which the AI reads to produce validated signals and score picks, with filterable guardrails on top.
- Let the AI perform any action a user can: save, delete or change filters and templates, open tabs, change settings.
- Fix template saving, remove all mock data, and clean up the results tracker.

**What is new compared with the master plan**

- Section 7 (P8) now defines the three pick strategies in full, including the football strategy rules you described (must-win double chance, high-goal-volume teams to Over 1.5, top-five home side against a mid-table side with nothing to play for).
- Section 8 (P10) adds the guardrails panel for research-note picks.
- Section 9 (P11) adds the template-save bug fix (silent failures, local storage overwritten by the server list).
- Phase numbering becomes P0 to P13 because the template fix is now its own phase.

**Conflicts between earlier material, and how they are settled**

| Topic | Earlier versions said | This plan |
| --- | --- | --- |
| Disparity sign | v2 plan: model minus market; later chat: market minus model | Market minus model. A minus means the market is below the model. |
| Booking codes | Agent plan: disable guard; master plan: return a message | Return "Booking codes are not supported for these markets yet" for slips with tennis or basketball legs. Football unchanged. |
| Results for tennis and basketball | No scores, stay Pending | Pending until settled by hand (Won, Lost, Void). Edit Score only when the real score is missing. |
| Separate model page vs inline | Separate page first, then inline | Inline on the betslip. No separate page. |
| betPawa | Dropped from scope | Delete every leftover (P2). |
| Template saving | Assumed to work | Known to fail silently; fixed in P11. |

**Not verified by me:** I have not seen your latest repo, only an older zip. File names below (for example `app/results/page.tsx`) may differ; the builder must locate the real files first.

## 2. Operating rules for the builder

You are the only builder. These rules apply for the whole run.

1. **Run phases P0 to P13 in order, in one continuous run.** Do not stop to ask questions. If something is not covered, pick the simplest option consistent with this document, record it in `BUILD_NOTES.md`, and continue.
2. **Keep `BUILD_PROGRESS.md`**: a checklist of P0 to P13 with a status each, updated after every phase. If output is cut off or a new session starts, read it and resume at the first unfinished phase. Never restart a finished phase.
3. **Every phase ends the same way:** implement; write tests; run `npm test` and `tsc --noEmit` if the environment allows (otherwise write "not run" in `BUILD_PROGRESS.md`); sync to GitHub; tick the phase.
4. **Missing external data never blocks you.** Build the slot, show a visible reason (Not configured, Not available, Not covered, Migration pending) and move on. **Never invent data, fixtures, scores or numbers.** Test fixtures are the real files in section 10. If one is missing, write the parser, mark its tests pending, and continue.
5. **Keep the stack.** Import the repo (github.com/Musaamanipeace/lotto-bet) with Import from GitHub. Keep Next.js 14 App Router, TypeScript, Postgres on Supabase, Vercel. Do not migrate to the default AI Studio template, another framework or another database. If the preview cannot run the app, rely on tests and type checks and say so in the final report.
6. **The AI Studio Gemini key is for building only.** Never wire it into the app. App users bring their own keys (P9).
7. **Do not let AI Studio move the app's model calls to the server.** P9 deliberately makes them from the browser.
8. **Migrations are SQL files only**, in `db/migrations/`, numbered in order and listed in `MIGRATIONS_TO_RUN.md`. You cannot run them; the user will. When a table or column is missing at runtime, show "Migration pending: \<file>" on that screen instead of crashing.
9. **Football behaviour must not change** and every existing test must pass. Add no dependency unless unavoidable; say why in `BUILD_NOTES.md`.
10. **Locate before assuming.** File names in this plan come from an older copy of the repo. Search for the real file before editing.
11. **Final report** after P13: what was built per phase; tests run and not run; migrations in order; defaults applied; inputs still needed from the user.

**Response rules (also written into `AGENTS.md`)**

- **R1:** every response about a workflow has three headed sections: "Done", "Open questions", "Left out and why".
- **R2:** whenever something cannot be done, say exactly what the user must do and exactly where to find each setting or file (screen, menu, field name or path). Leave nothing to guess.

## 3. Decisions already made (do not ask again)

| Topic | Decision |
| --- | --- |
| Bookmaker | SportyBet only. Delete every betPawa leftover. |
| Sports | Football, tennis, basketball. Mixed-sport slips are allowed. |
| Disparity | Market probability minus model probability, in percentage points, signed. Minus: market below model. Plus: market above model. |
| Flag thresholds (provisional, in `criteria.ts`) | Probability 15% to 85%: notice at 5 points, strong at 10. Outside that range compare the chance of losing (1 minus probability): notice at 1.5 times, strong at 2 times. |
| Odds ranges | One range per sub-selection (home win and away win separately; each Over and Under separately), for every sport, reusing the football mechanism. Plus an odds range on Available Games. |
| Per-sport panels | Each sport has its own filter panel with an on/off toggle. Off means its games and picks are excluded from Available Games and every AI pool. |
| Available Games dropdowns | Sport dropdown and Filter dropdown change only what is displayed, never the saved filters. |
| Results | No mock data anywhere. Football settles from real scores. Edit Score appears only when the real score is missing. Tennis and basketball legs stay Pending until settled by hand. |
| Results tracker look | Pick label in blue (for example "Home"). Remove the explanatory text under each outcome and keep only the Won, Lost, Void or Pending text. |
| Booking codes | Never emit a code for an unverified market. Tennis or basketball legs return the message "Booking codes are not supported for these markets yet". |
| Odds instructions | Always win over defaults. A per-game request (2.0, 1.5) returns the best pick at about that price; a total target (20) builds toward 20. With no instruction, the AI may use its safe picks. |
| Pick strategies | Three: Barbell, Best Pick per game, Autonomous (section 7). |
| Pick scoring | Implied probability is never a scoring input for tennis and basketball. Best Pick strategy is about reasons and fit, not highest probability. |
| Stats for tennis and basketball | No source chosen. Build a provider interface returning "Not configured". The scorecard excludes stats until a provider exists. |
| Research notes | On by default when at least one note exists. Picks use validated signals only. Filterable guardrails apply on top (P10). |
| AI model calls | From the browser, using the user's own key stored as an encrypted blob in Supabase. The server never sees the plain key and validates all model output (P9). |
| Agent powers | The AI can do any action a user can, except handling keys, passwords or account deletion (P12). |
| Tennis retirements | SportyBet's rule is unconfirmed. Show the fixed note "Retirement settlement rules not verified" on tennis picks. |
| Wording | Never "value bet", "tip", "edge" or "likely to win". Use "model vs market", "gap", "worth a closer look". |
| Vercel deployment | Works today, so do not "fix" things merely because the repo text says they need an East Africa IP. |

## 4. Verified SportyBet data (from your probe output, 22 Nov 2026)

The feed is `GET /api/ke/factsCenter/pcUpcomingEvents`. The `marketId` parameter is mandatory for every sport: without it SportyBet returns HTTP 422 with bizCode 19000. That explains why the first probe failed. Sport ids: football `sr:sport:1`, tennis `sr:sport:5`, basketball `sr:sport:2`. A page holds 30 events, so reuse the existing paging loop.

A market object has `id`, `desc`, `status`, `outcomes` and, where relevant, a `specifier` string of `key=value` pairs joined by `|`. Outcome ids: Over `12`, Under `13`; two-way winner Home `4`, Away `5`. **Never read lines or quarters from `desc`; use the id and the specifier.**

**Pickable markets**

| Sport | Id | Meaning | Kind | Period | Specifier keys |
| --- | --- | --- | --- | --- | --- |
| tennis | 186 | Winner | `match_winner` | `ft` | none |
| tennis | 189 | Total games | `over_under` | `ft` | `total` |
| basketball | 219 | Winner (incl. OT) | `match_winner` | `ft` | none |
| basketball | 225 | Total points (incl. OT) | `over_under` | `ft` | `total` |
| basketball | 236 | Quarter total | `over_under` | `q1` to `q4` from `quarternr` | `total`, `quarternr` |
| basketball | 68 | 1st half total | `over_under` | `h1` | `total` |
| basketball | 90 | 2nd half total | `over_under` | `h2` | `total` |

**Signal-only markets** (stored with `signalOnly: true`, never shown as pickable cards; used by the scorecard)

| Sport | Id | Meaning | Specifier | Outcomes |
| --- | --- | --- | --- | --- |
| basketball | 227 | Home team total | `total` | 12, 13 |
| basketball | 228 | Away team total | `total` | 12, 13 |
| basketball | 223 | Handicap incl. OT | `hcp` | `1714` home, `1715` away |
| tennis | 202 | Set winner | `setnr` | 4, 5 |
| tennis | 204 | Set total games | `setnr`, `total` | 12, 13 |

**`marketId` values to request:** tennis `186,189,202,204`; basketball `219,225,236,68,90,227,228,223`; football `1,10,18,29` (unchanged).

**Parsing rules**

1. Key the market map by **sport and id together**. Ids collide across sports (18, 68, 90, 60, 64 mean different things in football and basketball). Basketball 18 is unsupported because its meaning is unverified.
2. Any market not listed parses as `kind: null` with a reason. Never map by name.
3. Parse the specifier by splitting on `|`, then `=`. A total needs a finite `total` ending in `.5`. Reject whole-number lines (a push would void the leg) with the reason "whole-number line". Id 236 needs `quarternr` from 1 to 4.
4. Two-way markets must carry exactly outcome ids {4,5} or {12,13}; otherwise `kind: null`, reason "unexpected outcomes".
5. Group totals by (id, specifier) so Over and Under for a line form a pair; compute margin-free implied probability per pair; if a side is missing or suspended the value is `null`.
6. Store names as received (tennis singles `Surname, First`; doubles `A B/C D`). Doubles events can have a long id (`sr:match:` plus 15 digits); validation must accept it.
7. Set `sport` from the requested sport and cross-check the event's own sport field; on mismatch drop the event and count it.

**Not yet confirmed:** that all four quarters actually come back for id 236 in real data. The fixture run in section 10 settles this, and the parser must handle fewer than four quarters.

## 5. Phases P0 to P3: foundations

### P0. Baseline and rules files

1. Import the repo. Read `README.md`, `docs/SECURITY_AND_VERIFICATION.md`, `app/Newplan.md`, `package.json`, the migrations and the tests. Run the existing tests and record the pass count in `BUILD_PROGRESS.md`.
2. Create `AGENTS.md` at the repo root with rules from section 2, the decisions from section 3, and the response rules R1 and R2.
3. Create four skill folders, each with `SKILL.md` carrying `name` and `description` front matter:
   - `skills/lotto-bet-working-rules/` (sections 2 and 3, R1, R2)
   - `skills/sportybet-markets/` (section 4 and P3 parsing rules)
   - `skills/probability-display/` (sign convention, thresholds, wording rules, P6)
   - `skills/research-notes-safety/` (notes are untrusted text, verbatim-excerpt validation, P10)
4. `AGENTS.md` lists each skill with its path and says: read the matching skill before working in that area.
5. Create `BUILD_PROGRESS.md`, `BUILD_NOTES.md` and `MIGRATIONS_TO_RUN.md`.

**Acceptance:** files exist; baseline test count recorded.

### P1. Results tracker clean-up and mock data removal

Files (names may differ): `app/results/page.tsx`, `app/api/slips/results/route.ts`.

- **Delete mock data.** Remove the seeded sample slip ("Weekend Acca Tracker") and the function that makes up a score from team names, along with the `'default'` score source. A leg with no real score is **Pending**.
- **Outcome rows:** remove the explanatory text under each outcome. Keep only the Won, Lost, Void or Pending text.
- **Pick label in blue** on the left (for example "Home" or "Over 2.5"), as blue text with a blue border.
- **Edit Score** shows only when the real score is missing. For football it opens the existing score entry. For tennis and basketball it becomes "Settle manually" with Won, Lost, Void.
- **Fix the date bug.** The football results route asks API-Football only for today's finished matches, so yesterday's legs used to fall through to the made-up score. Fetch by the kickoff date of each pending leg: unique dates only, capped, respecting the API's daily quota.
- **Acceptance:** repo search finds no sample or generated score; a leg with no score shows Pending; Edit Score appears only then; tests cover each case.

### P2. betPawa leftovers

Search for `betpawa`, `betPawa`, `Pawa` and the `Bookmaker` type union. Delete parsers, code generation, filter and UI options, matching branches, tests, docs, the leftover check in the template save route, and environment examples. Keep every football behaviour for SportyBet.

**Acceptance:** search finds nothing; `tsc --noEmit` and tests pass.

### P3. Sports data layer

Implement section 4 exactly, plus:

1. Reuse the `over_under` kind; add one new kind, `match_winner`. Add `period` to markets (`ft | q1 | q2 | q3 | q4 | h1 | h2`; football uses `ft`). Add `type Sport = 'football' | 'tennis' | 'basketball'` and a `sport` field on games and picks. Football line allow-lists apply to football only.
2. **Isolation:** each sport has its own try/catch. A tennis or basketball failure never fails football. Store per-sport results in the fetch run record.
3. **Migration `009_sports.sql`:** `ALTER TABLE games ADD COLUMN sport text NOT NULL DEFAULT 'football'` and an index on `sport`.
4. Football-only code (criteria, stats provider, goals model, football AI generation) skips other sports explicitly. The booking code generator returns the "not supported" message for slips with tennis or basketball legs. Mixed-sport slips must not error. Unsupported ids stay `kind: null`.
5. Group leagues by sport in the leagues route and the league checklist.

**Tests** (from the real fixtures): winner and totals rows for both sports; quarter totals `q1` to `q4`; halves; collision tests (basketball 18 is `kind: null`; basketball 68 is `h1`; football 68 keeps its meaning); rejected whole-number lines, bad `quarternr` and bad outcome ids; implied pair sums to 1; isolation; long doubles id.

**Acceptance:** after a refresh the database holds all three sports with `sport` set; the football suite passes unchanged.

## 6. Phases P4 to P6: filters, Available Games, betslip model

### P4. Filter state v2 and per-sport panels

1. **State shape** (keep the existing bookmaker field if the latest code still has it):

```ts
type SubState = { enabled: boolean; low: number; high: number };   // one per sub-selection
type CardState = { subs: Record<string, SubState>; lineMin?: number; lineMax?: number };
type SportFilter = { enabled: boolean; cards: Record<string, CardState> };
type FilterState = { /* existing fields */ sports: Record<Sport, SportFilter>; filterVersion: 2 };
```

2. **One range per sub-selection, for every sport.** Before, a card used one range that fitted all its inner picks. Now home win and away win each have their own enabled flag and their own low and high. Find how the deployed football cards do this and reuse that exact mechanism; do not invent a second one.
3. A pick row passes a card when: its sport is on; its sub-selection is enabled; its odds are inside that sub-selection's own range; and, for totals cards, its line is inside the optional line range.
4. **Cards.** Tennis: Match winner (Player 1, Player 2); Total games (Over, Under, line range). Basketball: Moneyline incl. OT (Home, Away); Game total incl. OT (Over, Under, line range); 1st, 2nd, 3rd, 4th quarter total (Over, Under, line range each); 1st half and 2nd half total (Over, Under, line range each). Football keeps its existing cards.
5. **Sport panels.** Each sport has a collapsible panel with an on/off switch. Off excludes that sport from Available Games and every AI pool.
6. **Backward compatibility.** Write `filterVersion: 2` on every save. A migration function converts the old single `cards` shape into `sports.football.cards`. Old saved state and old templates convert with tennis and basketball **off**, so existing football templates do not suddenly include new sports. A fresh default state has all three sports on. `DEFAULT_TEMPLATES` and saved custom templates (`user_settings.custom_templates`) must keep loading.

**Tests:** ranges apply independently per sub-selection; the sport switch excludes rows; old-shape fixtures convert; templates round-trip.

### P5. Available Games dropdowns

In the Available Games panel (`app/components/builder.tsx` in the older code):

1. **Sport** dropdown: All, Football, Tennis, Basketball.
2. **Filter** dropdown: All active filters, then each active market card (for example "Basketball 1st quarter total") and each saved template.
3. **Odds range** control (minimum and maximum) applied to displayed picks.
4. All three change **only what is displayed**; none writes to saved filter state.
5. Show a sport label on each game card. A game can produce many totals rows: group them under the game and never cap or drop lines silently. Show a clear empty state when nothing matches.

**Acceptance:** each dropdown changes the list and nothing else; reloading restores the saved filters unchanged.

### P6. Betslip: market vs model (football), with info button

**What the user sees.** In `app/components/betslip-modal.tsx`, each leg's second line shows the implied probability and the signed gap, for example `implied 94.2% · gap -3.2`, where gap is **market minus model**. Flagged legs carry a text label ("Check" or "Check!"), never colour alone. Tapping a leg expands it to show the model's own percentage, its inputs, and the stats the app already fetches (form, home and away record, goals, rest days, rank). When the model is missing, show the reason from `data-state.ts` under the implied figure; silence is a bug. Tennis and basketball legs show the implied figure and "Model not available for this sport". The footer keeps "Combined implied probability" and adds "Combined model probability" (only when every active leg has a model figure) plus the number of flagged legs.

**Info button.** An info icon by the footer opens a popover (closes on Escape) explaining:

- **Implied probability:** the bookmaker's odds as a percentage with the margin removed.
- **The model:** an independent estimate from season-to-date goals scored and conceded, home and away, shrunk toward the league average early in the season.
- **Gap:** market minus model, in points. Minus: market below model. Plus: market above model.
- **How useful it is:** a second opinion, not a tip. It does not know about injuries, lineups, rotation or motivation, so a large gap usually means something the model cannot see. Covered football leagues only; others show "Not covered". Thresholds are provisional.

**Step A: does model code exist?** Search for `poisson`, `estimates`, `disparity`, `fd_cache` and a model route. If absent, build it. From the HOME and AWAY standings tables take the league's average home and away goals; per team compute attack and defence strengths relative to those averages, shrunk toward 1 with `s_adj = (n*s + k)/(n + k)`, `k = 6` (provisional). Then `lambda_home = H_avg * attH * defA` and `lambda_away = A_avg * attA * defH`; build an independent Poisson scoreline matrix for 0 to 10 goals; derive 1X2, double chance (reuse `doubleChanceSubOf`), over/under 0.5 to 5.5 and BTTS. Require at least 5 games in each relevant table.

**Step B: if it exists, find why the figure is missing.** Add `GET /api/model/diagnose?gameId=...`, protected with the same secret as the admin refresh route, reporting pass or fail and the value at each stage:

| Stage | Check | Typical failure | Label |
| --- | --- | --- | --- |
| 1 | `FOOTBALL_DATA_API_KEY` set in the deployed environment | missing key | Not configured |
| 2 | League maps to one of the 9 free competitions | league outside the 9, name mismatch | Not covered |
| 3 | Standings from cache or live fetch | empty cache with a zero wait budget returns "Not fetched" and never recovers (most likely culprit) | Not fetched |
| 4 | Both teams match football-data.org teams | names like "Man Utd" fail the similarity threshold | Not covered (team not found) |
| 5 | Enough games played | early season | Too few matches |
| 6 | Leg market, line and outcome map to a probability | double chance or unsupported line | Not offered |
| 7 | Client call and response mapping | wrong game id key, swallowed errors | log the error |
| 8 | UI renders success and missing states | missing state hidden | show the label |

**Supporting work:** table `fd_cache` (migration `010_fd_cache.sql`) and a `cache` option in the provider dependencies so standings and team matches persist across serverless instances (default stays in-memory so existing tests pass); warm standings for the 9 competitions in the daily cron (9 calls, under the 10 a minute limit); requests read the cache and never sleep on the rate limit; endpoints `POST /api/model/estimates` and `GET /api/stats/fixture?gameId=` (the server resolves the game and never trusts client-sent names); keep estimates in component state, not `localStorage`; log how many legs fail at each stage per refresh. Many SportyBet leagues sit outside the free 9, so "Not covered" for them is correct and not a bug.

**Tests and acceptance:** Poisson probabilities sum to 1; the sign convention and both threshold rules; each stage failure shows its own label; a Premier League fixture with the key set and standings cached shows market %, model % and signed gap; an uncovered league shows its reason.

## 7. Phases P7 and P8: targeted odds and the three pick strategies

### P7. Targeted odds (all sports)

**Why the AI ignores targets today** (from reading the older code, not run): target requests default to a Safe-only pool (`TARGET_TIER_POOL.lower`); candidates exist only inside `ODDS_BANDS` and a few markets; ranking weights implied probability (`impliedProbability: 0.25`) so near-certain legs rank first; and total legs are capped at `ACCUMULATOR.maxLegs = 50`. A target of 20 therefore multiplies roughly 1.02 to 1.16 legs into a total of 3 or 4.

**Required behaviour** (new `src/lib/targeting.ts`, pure functions over the usable pick rows of every sport):

| Situation | Behaviour |
| --- | --- |
| No odds instruction | Unchanged: safe picks for football, scorecard picks for tennis and basketball. |
| Total target ("20 odds") | Build a slip within 5% of the target using whatever legs reach it. Never silently return a safer slip. |
| Per-leg target ("a 2.0 game", "3 games around 1.5") | Return the best pick at about that price even if it fails the safe criteria. |
| Range ("1.4 to 1.6") | As per-leg, with the range as the window. |

An odds instruction always overrides tier defaults, and it applies inside every strategy in P8.

**Design.** Constants in `criteria.ts` (provisional): `legToleranceSteps: [0.08, 0.15, 0.30]`, `totalTolerance: 0.05`, `defaultLegRange: [2, 12]`, `preferredLegOdds: [1.4, 2.2]`.

- Per-leg: take picks within the window; if none, widen through the steps and say so ("nothing within 1.50 +/- 8%; showing 1.62"). Rank inside the window by fit score **without** the implied-probability bias; tie-break by criteria coverage, then gap (model above market first, where a model exists), then league priority.
- Total target T: choose a leg count N so that `T^(1/N)` lands in `preferredLegOdds` (or use the N the user gave); run a small beam search over the top candidates keeping the running product within tolerance; finish with a one-leg swap; one pick per game.
- If unreachable, say so plainly ("best reachable total is 14.2 using 12 legs") and offer the closest slip.
- Wire into `app/api/ai/target-odds/route.ts`, the agent's pick intent and the template AI. Parse intents such as "20 odds", "a 2 odds game", "3 games at 1.5", "between 1.4 and 1.6", "around 1.5".

**Tests** on a synthetic pool (test data for logic only, never shown to users) of many 1.02 to 1.2 picks and some 1.4 to 2.5 picks: target 20 lands within 5%; per-leg 2.0 returns about 1.85 to 2.15; per-leg 1.5 about 1.38 to 1.62; "pick a 1.5" never returns an Over 0.5 at 1.03; an empty window widens and says so; an unreachable target returns the closest slip with a message; with no instruction results are unchanged.

### P8. Three pick strategies and the scorecard

The user chooses a strategy with a selector in the AI picks area (and the agent can set it by action). The default is Autonomous.

| Strategy | Idea | Typical use |
| --- | --- | --- |
| Autonomous | No instruction: the AI adds its own safe picks (football) or best-scoring picks (tennis, basketball). | Quick, conservative slip. |
| Barbell | Find high-odds games first, then add high-probability games to fill the leg count, lift the bonus and multiply the total. | Lottery-style slips. |
| Best Pick per game | Look at every available game, find the single best pick in each by strategy, then choose N games from those picks. | Slow, selective slips. |

**Strategy 1: Autonomous.** Behaviour unchanged for football. Tennis and basketball use the scorecard below. If an odds instruction exists, P7 takes over.

**Strategy 2: Barbell.**

1. Inputs: number of legs N (or a total target T), number of anchors A (default `ceil(N/3)`, minimum 1), optional anchor window (default 1.8 to 3.5).
2. Select **anchors**: the best A picks inside the anchor window, ranked by the fit score (football strategy rules for football, scorecard for other sports). One pick per game.
3. Select **fillers**: N minus A picks with the highest probability, each with odds at or above `bonusMinLegOdds` (provisional default 1.20) and at or below `fillerMaxOdds` (default 1.60). Fillers use margin-free market probability, and the model probability where one exists. This is the **only** place where probability is an explicit input for tennis and basketball, and it is a deliberate user-chosen exception.
4. If a total target T is given, run the P7 beam search with anchors held fixed and fillers adjustable, so the product lands within 5% of T.
5. Output shows the anchor and filler split, total odds, combined implied probability and, when the model exists, combined model probability. The bonus line is labelled "estimated, if the SportyBet bonus applies"; the real bonus table and minimum odds per leg are **not verified**, so keep them in constants and say so in the UI.

**Strategy 3: Best Pick per game.**

1. Candidate universe: every game that passes the active sport switches and each sub-selection's own range.
2. For each game, evaluate every candidate pick with the strategy rules below and keep the single best one. "Best" is about reasons and fit, **not highest probability**.
3. Rank the games by their best pick's score, take the top N (or apply P7 if an odds instruction exists), one pick per game.
4. Each pick shows `reasons[]`, the data each reason used, and the unavailable components.

**Football strategy rules** (each is a pure function returning `fires`, `strength` 0 to 1, `reasons`, `dataUsed`; data comes from the standings the app already fetches, plus research notes; a rule with missing data returns "Not available" and adds nothing):

| Rule | Fires when | Suggested pick | Data |
| --- | --- | --- | --- |
| Must-win side | A team is in a title, European or relegation fight with a small points gap to the line and few games left, and the opponent is not | That team's win or double chance | Standings position, points gap, games left; notes |
| High goal volume | Both teams' goals scored plus conceded per game (home and away tables) are above a league-relative threshold | Over 1.5 (Over 2.5 when much higher) | Home and away goals for and against |
| Top side at home vs mid-table with nothing to play for | Home team ranked 1 to 5, opponent ranked 9 to 12 (configurable), opponent far from both the European and relegation lines, home side strong at home | Home win or home double chance | Rank, home win rate, points gaps; notes about focus on another competition |
| Strong home record | Home team wins at least a set share of home games | Home double chance | Home table |
| Low-scoring pairing | Both teams' goal totals are well below league average | Under 2.5 or Under 3.5 | Goals tables |

The thresholds are provisional constants in `criteria.ts`. Every one is a heuristic from common betting practice, not a proven edge: label them "strategy rules", log their inputs (P13) and let the pick log show over time which rules hit.

**Basketball scorecard** (also used in all strategies for that sport):

| Rule | Applies to | Data | Available now |
| --- | --- | --- | --- |
| Price quality: margin of the pair (sum of 1/odds minus 1), lower is better | all | odds | Yes |
| Line coherence: game total main line vs the sum of the four quarter main lines, the two half lines, and the sum of the two team totals | totals | signal-only markets | Yes (experimental) |
| Moneyline vs handicap coherence | winner | market 223 | Yes (experimental) |
| Pace, points scored and conceded, opponent adjusted, recent games weighted more | totals | stats provider | No |
| Rest days, back-to-backs, injuries to starters | all | stats provider or notes | Notes only |
| Home and away splits | all | stats provider | No |
| Quarter splits; lower weight for Q4 (blowouts, fouling) | quarter totals | stats provider | No |

**Tennis scorecard**

| Rule | Applies to | Data | Available now |
| --- | --- | --- | --- |
| Price quality | all | odds | Yes |
| Win probability vs total games line, compared with the day's other matches (a heavy favourite usually carries a lower line; flag unusual pairs) | total games | winner and total lines | Yes (experimental) |
| Surface rating, form, hold and break rates, fatigue, injuries | winner, totals | stats provider or notes | Notes only |
| Head-to-head (small weight) | winner | stats provider | No |

The "main line" of a market is the line where Over and Under margin-free probabilities are closest to 50%. Coherence rules are my own heuristics, not proven methods: label them experimental in the UI and log their inputs.

**Scoring:** `score = wMarket*marketScore + wContext*contextScore + wStats*statsScore`. Each component is 0 to 1 with an `available` flag; unavailable components are excluded, not counted as zero, and each pick shows which were used. `wStats` is 0 until a stats provider exists (the provider interface returns "Not configured"). Weights live in `criteria.ts`. If only market components exist, label the pick "Market-only, low information". Mixed-sport slips run each sport's engine and merge. Show the fixed tennis retirement note on tennis picks.

**Model call role.** The AI writes the explanation text and, when notes exist, extracts signals (P10). It never chooses a pick or edits a score directly.

**Tests:** each rule is a pure function tested on real fixtures or, for football rules, on standings tables built from real football-data.org responses supplied by the user (if none, mark pending); unavailable data is excluded not zeroed; Barbell returns the right anchor and filler split and respects `bonusMinLegOdds`; Best Pick returns one pick per game; an instruction for 1.5 or 2.0 never returns a near-certain pick in any strategy; a mixed-sport slip builds without errors.

## 8. Phases P9 and P10: browser-side AI key vault, research notes and guardrails

### P9. Model calls from the browser with an encrypted key vault

**Design.** The user's own AI key is stored in Supabase only as an **encrypted blob**. The browser decrypts it with the user's passphrase and calls the model provider directly. The server never sees the plain key or the passphrase and validates everything the model returns. If this is not what you meant by "blob keys client side", note it in `BUILD_NOTES.md` and still build it this way.

1. **Table `user_key_blobs`** (migration `011_user_key_blobs.sql`): `id`, `user_id`, `provider`, `kdf` (jsonb: PBKDF2, SHA-256, at least 600,000 iterations, base64 salt), `cipher` (jsonb: AES-GCM, base64 iv), `ciphertext` (base64), `created_at`, `updated_at`, unique on (`user_id`, `provider`). Row-level security on with no policies (server role only). Store no plaintext, no partial key, no key hint.
2. **API** `GET`, `PUT`, `DELETE /api/keys/blob?provider=...`: signed-in owner only; ciphertext limited to 4 KB; request bodies never logged; rate limited.
3. **Client module** `src/lib/key-vault.ts` (WebCrypto): encrypt, decrypt, lock, unlock. Passphrase of at least 12 characters. The unlocked key lives only in a module-scoped variable, locks after 30 minutes idle and on sign-out, and is **never** written to `localStorage`, `sessionStorage`, IndexedDB, cookies or URLs, never logged, never placed in an error message, and never sent to any of the app's own routes.
4. **UI** in Settings, "AI key" section: choose provider, paste key, choose passphrase, Save (encrypts in the browser, then uploads the blob); Unlock; Lock; Delete; Test connection (one tiny request). Warning text: "Your key is used in this browser. Use a key with a spending limit. Anyone using this browser session while it is unlocked can use your key."
5. **Provider adapters** in `src/lib/llm/providers.ts` must run in the browser (no Node-only APIs). Send keys in headers, never URLs (Gemini: `x-goog-api-key`; Anthropic needs `anthropic-dangerous-direct-browser-access: true`; verify each provider's current browser-call rules). If a provider blocks browser calls show "This provider does not allow calls from a browser. Choose Gemini or another provider that does." **Never fall back to sending the key to the server.** Default provider: Gemini.
6. **Prepare and finish flow** (migration `013_ai_jobs.sql`: `id`, `user_id`, `kind`, `prompt_hash`, `expires_at` (10 minutes), `used`). `POST /api/ai/prepare` builds the system prompt, user content, JSON schema and constraints from the app's own data, stores the job, and returns it with no key. The browser calls the provider. `POST /api/ai/finish` takes `{ jobId, rawText }`, checks the job belongs to the user and is unexpired and unused, validates the output against the schema and domain rules (P8, P10, P12) and returns the final result. Invalid output is shown as an error and never executed. Move the existing AI routes (agent, target-odds explanation, template AI, chat) onto this flow.
7. **Existing server-side keys:** keep the `user_api_keys` table and data untouched but stop using it for AI calls. Show the banner "Move your key to the new vault". Delete nothing automatically.
8. **Hardening:** a Content-Security-Policy in `next.config` where `connect-src` is `'self'` plus one configurable constant listing provider hosts, no remote scripts; `Referrer-Policy: no-referrer`; `X-Content-Type-Options: nosniff`; never `dangerouslySetInnerHTML` with user or model content.
9. **Tests:** encrypt and decrypt round trip; a wrong passphrase fails safely; a fetch spy proves the key never appears in any request to the app's own server; blob API ownership; idle lock; `finish` rejects expired, used and other-user jobs; invalid model output is rejected.

**Known risk:** while unlocked, a malicious browser extension or an injected script could use the key. The content security policy, idle lock and spending-limit warning reduce but do not remove this.

### P10. Research notes, validated signals and guardrails

**Purpose.** The user pastes or writes their own research (video summaries, transcript excerpts, observations) for any sport, and the AI reads it as context when making picks. The AI turns notes into **validated signals**, which feed the pick score and the strategies in P8. Notes do not change the Poisson probability and do not produce a made-up percentage; their output is a direction with a strength.

1. **Table `research_notes`** (migration `012_research_notes.sql`): `id`, `user_id`, `sport` (`football | tennis | basketball | general`), `title`, `body` (max 20,000 characters), `tags` (leagues, teams, players), optional `event_id`, optional `expires_on`, `created_at`, `updated_at`. Row-level security on, server role only; ownership enforced in the API with the existing session helper. Limits: 300 notes per user, 200,000 characters in total.
2. **API** `GET`, `POST`, `PUT`, `DELETE /api/research`: signed-in only, size validated, rate limited. Note bodies render as plain text only.
3. **UI:** a Research panel reachable from the AI picks area (list, search, filter by sport or tag, add, edit, delete, character counter); a quick action on a game card, "Add note for this match", prefilled with sport and team names and linked to that event; a "Use research notes" switch in the AI picks controls showing how many notes will be used; the notice "Notes are sent to the AI provider you configured when this is on".
4. **Selecting notes per game:** linked event first, then notes matching sport, league, team or player (reuse the existing name-similarity helper), newest first, skipping expired notes. Cap at about 6,000 characters per game and a budget per run.
5. **Extraction call** (through the P9 flow): input is the match identity, the selected excerpts inside clear delimiters **as data**, and a strict JSON schema. Each returned signal has `noteId`, `entity`, `topic` (`injury | rotation | motivation | form | style | schedule | coach | other`), `direction` (`supports_over | supports_under | supports_home | supports_away | caution`), `strength` (1 to 3) and `excerpt` (at most 25 words copied from the note).
6. **Validate on the server in `finish`; drop what fails and count it:** the note exists and belongs to the user; the excerpt appears verbatim in the note (ignoring case and whitespace); the entity is in this game; the direction fits the market.
7. **Use:** `contextScore` comes from validated signals only (strength times direction sign, capped). A `caution` signal shows a visible flag and does not exclude the pick unless a guardrail says so. Reasons read "Notes: \<title>: '\<excerpt>'". Confidence is shown as Low, Medium or High from the signal total, never as a percentage.
8. **Safety:** instruction-like text inside notes is ignored; the call has no tools or actions and must return the schema; note text is never passed to the action agent as instructions. With no notes, context is unavailable (not zero) and the pick is labelled accordingly. If the call fails, picks still use market components and the message says notes could not be used.

**Guardrails (filterable rules applied to note-based picks).** A Guardrails panel next to the Research panel, stored per user in `user_settings.pick_guardrails` (jsonb, migration `015_guardrails.sql`, versioned). Applied in the pool builder and re-checked in `finish`. Each is on/off with a value:

| Guardrail | Default | Effect |
| --- | --- | --- |
| Require at least one validated signal | Off | A pick without a signal is dropped. |
| Minimum signal strength | 1 | Drops picks whose strongest signal is weaker. |
| Exclude picks with a `caution` signal | Off (flag only) | Hard-drops flagged picks when on. |
| Minimum and maximum odds per leg | none | Drops outside the range. |
| Maximum legs per league | none | Limits concentration. |
| Maximum legs per team or player | 1 | Prevents correlated legs. |
| Excluded markets | none | For example Q4 totals. |
| Notes freshness | 14 days | Ignores older notes. |
| Notes linked to the match only | Off | Ignores general notes. |
| Maximum bookmaker margin per market | none | Drops expensive markets. |
| Kickoff window | next 48 hours | Drops games outside the window. |
| Require a model figure (football) | Off | Drops football picks with no model. |

Every dropped pick is counted and shown ("3 picks removed by guardrails") so the user can see what the rules did. The agent can read and change guardrails through the action registry (P12).

9. **Tests:** an invented quote is rejected; a note containing instructions does not change output; one user cannot read another's notes; limits are enforced; failure falls back to market-only; each guardrail drops the right picks and the count is reported.

## 9. Phases P11 to P13: templates, agent actions, pick log and final checks

### P11. Fix template saving

**What the older code does** (read, not run on your live app): five built-in templates exist (Safe Accumulator, Goal Feast, Tight Defense, BTTS GG, Home Fortress). Saving needs sign-in; it writes to browser local storage, then posts to the server, which stores it in `user_settings.custom_templates`. On a failed request the app swallows the error and still says "Saved template"; on the next load it replaces the local list with the server list, which holds only the built-ins, so saved templates look like they vanished. Without `DATABASE_URL` the server keeps data in memory that Vercel wipes between requests, and sign-in sessions can vanish the same way. If the first-request table setup throws, every save returns 500 and the swallowed error hides it.

**Fix (all of it, whichever cause turns out to be real):**

1. Show a visible error when a save fails. Say "Saved" only when the server confirmed it. If it reached only local storage, say "Saved on this device only".
2. When signed out, pressing Save shows "Sign in to save templates" instead of doing nothing.
3. For signed-in users the server list is the source of truth. Keep local copies only as a clearly labelled fallback and never overwrite unsynced local templates with a server list that lacks them.
4. If `DATABASE_URL` is missing, show "Templates can't be saved: database not configured" instead of using the in-memory fallback on Vercel.
5. Log the real database error on the server and return its message to signed-in users.
6. Remove the leftover betPawa check in the template route (also P2).
7. Make the first-request table setup safe to repeat and surface its failure.
8. **Tests** for each case: signed-out save, server 401, server 500, missing database, server success followed by reload, unsynced local template preserved.

**Acceptance:** save a template, reload, and it is still in the dropdown; every failure path shows its own message.

### P12. Agent can do any user action

Today the agent has only `add_picks` and `propose_swap`. Build a typed **action registry**: each action has a name, a strictly validated argument schema, a risk level and an executor. Actions use the same routes and helpers as the UI, so authentication and limits are identical and the agent has no extra permissions. The model's action JSON returns through the P9 flow and is validated in `finish` before the client runs it.

| Risk | Behaviour | Examples |
| --- | --- | --- |
| Reversible | Run immediately; chat shows a line with Undo where possible | set a filter, toggle a sport, apply a template, add or remove a leg, grey or lock a leg, open a tab or modal, rename a slip, choose a pick strategy |
| Writes saved data | Run immediately when the user's message asked for it | save or update a template, save a slip, change a non-secret setting, change guardrails, add or update a research note |
| Destructive | One-tap confirm in chat first | delete a template, delete a slip, clear the slip, delete a note, sign out |
| Never allowed | Refuse and tell the user exactly where to do it by hand | view or change API keys or the vault passphrase, change password, delete account |

**Actions:** `set_filters`, `toggle_sport`, `reset_filters`, `save_filter_template`, `update_filter_template`, `delete_filter_template`, `apply_template`, `set_strategy`, `set_guardrails`, `add_picks`, `remove_leg`, `clear_slip`, `grey_leg`, `lock_leg`, `swap_leg`, `save_slip`, `rename_slip`, `delete_slip`, `generate_book_code` (returns the not-supported message for tennis and basketball legs), `share_slip`, `navigate` (allowlist of routes), `open_modal` (betslip, settings, account), `scroll_to`, `change_setting` (non-secret preferences only), `add_research_note`, `update_research_note`, `delete_research_note`. Template saving reuses the validation in `POST /api/templates` (default templates protected). The chat logs every executed action, for example "Saved template 'Lottery 2.0'".

**Tests:** each action rejects malformed arguments; a dispatcher test with fake hooks; end to end, "save these filters as 'Lottery 2.0'" creates a template that appears in the dropdown after reload; "delete it" asks for confirmation first; a guard test proves no action can read or write keys, passwords or account deletion; guests get a clear sign-in message.

### P13. Pick log, hardening and final verification

1. **Table `pick_log`** (migration `014_pick_log.sql`): for each generated pick store sport, strategy used, market, line, odds, each score component with its availability, the strategy rules that fired, the note ids used, the guardrails that dropped picks, the market and model probabilities for football, and the time. Version 1 stores only; there is no screen for it.
2. Update `docs/SECURITY_AND_VERIFICATION.md` with the new tables (`fd_cache`, `user_key_blobs`, `research_notes`, `ai_jobs`, `pick_log`) and a plain statement of the client-side key trade-off.
3. Run the whole suite and `tsc --noEmit`. Search the repo for leftover mock data, betPawa references, key leaks (logs, URLs, storage) and `dangerouslySetInnerHTML`. Confirm `AGENTS.md` and the four skill folders exist.
4. Produce the final report in the exact shape of rule R1: **Done** (per phase, with tests run and not run), **Open questions**, **Left out and why**. List migrations 009 to 015 in order and any inputs still needed from the user.

**Migration order:** `009_sports.sql`, `010_fd_cache.sql`, `011_user_key_blobs.sql`, `012_research_notes.sql`, `013_ai_jobs.sql`, `014_pick_log.sql`, `015_guardrails.sql`.

## 10. What you do, inputs needed, and what is still open

**Before the build starts**

1. **Capture fixtures.** In the project folder run `node scripts/probe-markets-v2.mjs --fixtures-only` (use the updated v2 file, not the old `probe-markets.mjs`). Copy the three `probe-output/fixture-sportybet-*.json` files into `tests/fixtures/` and check the console shows whether all four quarters came back for id 236. Do not commit `probe-output/`.
2. **Push the latest code** to GitHub `main`. Import from GitHub only brings what has been pushed.
3. **Vercel environment variables.** Dashboard, your project, Settings, Environment Variables. Confirm `FOOTBALL_DATA_API_KEY`, `API_FOOTBALL_KEY`, `CRON_SECRET` and `DATABASE_URL` (Production), then redeploy.
4. **AI Studio setup.** Open Build, use the + (Add files) menu in the prompt box, choose Import from GitHub. For two-way sync open Settings, GitHub tab. Do not put the app's provider keys in the AI Studio Secrets panel.

**After the build**

1. **Run migrations 009 to 015.** Supabase dashboard, your project, SQL Editor, New query. Paste each file from `db/migrations/` in the order in `MIGRATIONS_TO_RUN.md` and click Run.
2. **Confirm the daily cron.** Vercel dashboard, your project, Settings, Cron Jobs; the daily route defined in `vercel.json` should be listed.
3. **Add your AI key in the app.** Sign in, Settings, AI key section: choose the provider, paste the key, choose a passphrase of at least 12 characters, press Save. Use a key with a spending limit.
4. **Check template saving if it still fails.** Sign in, open `https://YOUR-DOMAIN/api/templates` and read the `user` field (null means the server does not see your sign-in, usually a missing `DATABASE_URL`). Then press F12, open the Network tab, save a template, click the `templates` request and read its Response: 200 with `"ok":true` saved; 401 not signed in on the server; 500 read the text after "Failed to save template". Finally open Supabase, Table Editor, `user_settings`, and look at `custom_templates` on your row.

Menu names differ slightly between product versions; if one does not match, look for the closest item.

**Open questions (each has a default, so nothing waits)**

- The three strategies: I read Autonomous, Barbell and Best Pick per game as the three models. If you meant a different third option, say so and P8 changes.
- Bonus rules: SportyBet's multi-bet bonus table and minimum odds per leg are not verified. Defaults are constants (`bonusMinLegOdds` 1.20, `fillerMaxOdds` 1.60) you can change.
- Database access: I assumed a direct `DATABASE_URL` connection as in the older code; the builder will check.
- Default AI provider: Gemini.
- Mixed tennis or basketball slips: no booking code, by decision.

**Left out and why**

- **A stats source for tennis and basketball.** I have not researched free options and will not name one without checking. The plan builds a slot showing "Not configured".
- **A results source for those sports.** None chosen; you settle those legs by hand.
- **betPawa.** Removed by your decision; no data was ever captured.
- **A screen for the pick log.** It stores data only for now.
- **Calibration of the thresholds.** The 5 and 10 point gap rules, the strategy-rule thresholds and the scorecard weights are provisional. A calibration script against Football-Data.co.uk CSVs would test them; it is not part of this build.
- **Things I could not confirm:** that AI Studio reads `AGENTS.md` (so the skill folders are given explicit paths); that its preview can run Next.js; each provider's current browser-call rules; and whether your latest repo differs from the zip I read.

**Sources:** your probe output (SportyBet, 22 Nov 2026), the attached master build plan, and the earlier chat decisions. No outside web sources were used.
