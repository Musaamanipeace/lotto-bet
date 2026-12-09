# Security and Verification

This document describes the security boundaries, database tables, browser-side key architecture, and verification checks for Lotto Bet.

## 1. Browser-Side Encrypted AI Key Vault & Trade-Offs (P9)
- **Zero server exposure of user AI keys**: User LLM keys (`gemini`, `openrouter`, `mistral`, `anthropic`) are encrypted inside the browser with WebCrypto (`PBKDF2` with SHA-256 and at least `600,000` iterations + `AES-GCM` with random 12-byte IV, passphrase minimum 12 characters).
- **Ciphertext-only storage**: `/api/keys/blob` (`GET`, `PUT`, `DELETE`) stores only encrypted blobs in `user_key_blobs` (`ciphertext <= 4 KB`) and never sees or logs the plaintext API key or passphrase.
- **In-memory lifetime**: When unlocked, the plaintext key resides strictly in a module-scoped variable in `src/lib/key-vault.ts`, never written to `localStorage`, `sessionStorage`, IndexedDB, cookies, URL query params, error messages, or logs. It locks automatically after 30 minutes of inactivity and immediately upon sign-out.
- **Known trade-off**: While unlocked in browser memory, a malicious browser extension or XSS script running in the page context could read or call with the unlocked key. To minimize this risk, `next.config.js` configures:
  - Strict `Content-Security-Policy` (`script-src 'self'`, `connect-src 'self'` plus the single-source provider host allowlist from `src/lib/llm/providerHosts.json`, `object-src 'none'`, `frame-ancestors 'none'`)
  - `Referrer-Policy: no-referrer`
  - `X-Content-Type-Options: nosniff`
  - Strict ban on `dangerouslySetInnerHTML` across user/model outputs and research notes.
  - Clear spending-limit reminder in Settings.
- **No AI Studio `GEMINI_API_KEY` wiring**: Legacy server-side AI routes (`/api/ai-agent`, `/api/ai-analyze`) are permanently disabled (`410`), and no server route reads `process.env.GEMINI_API_KEY`.

## 2. Database Tables & Row-Level Security (Migrations `009` – `015`)
All Postgres tables live in Supabase (`DATABASE_URL` server-only). Row-Level Security (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY`) is enabled with no anonymous client policies so browser clients cannot bypass Next.js route checks:
- **`games` (`009_sports.sql`)**: SportyBet fixture catalog tagged by `sport` (`football | tennis | basketball`).
- **`fd_cache` (`010_fd_cache.sql`)**: Serverless Football-Data standings/matches cache avoiding Vercel cold-start filesystem loss and protecting free-tier API quotas.
- **`user_key_blobs` (`011_user_key_blobs.sql`)**: Per-user encrypted AI provider key blobs (unique `(user_id, provider)`), owner-scoped via signed HTTP-only session cookie.
- **`research_notes` (`012_research_notes.sql`)**: User research notes (`<= 20,000` chars/note, `<= 300` notes/user, `<= 200,000` total chars/user), rendered as plain text and injected into `extract_signals` strictly inside `<<<NOTE_DATA ... NOTE_DATA>>>` delimiters. Returned signal excerpts are verified verbatim (case/whitespace-normalized, `<= 25` words) and ownership-checked in `/api/ai/finish`.
- **`ai_jobs` (`013_ai_jobs.sql`)**: Server-prepared prompt/schema records (`prepare`/`finish` flow) with `10-minute` TTL (`expires_at`) and atomic single-use consumption (`used = TRUE`).
- **`pick_log` (`014_pick_log.sql`)**: Store-only telemetry table logging generated picks, strategy, score components with availability flags, fired strategy rules, note IDs, guardrail drop counts, and football market/model probabilities for future threshold calibration.
- **`user_settings.pick_guardrails` (`015_guardrails.sql`) & `user_settings.custom_templates`**: Versioned JSONB columns for user guardrails (12 rules) and saved custom filter templates (never overwriting unsynced local device copies or modifying the 5 built-in defaults).

## 3. Agent Typed Action Registry & Authentication (P12)
- Signed HTTP-only cookie sessions (`HMAC-SHA256`, `scrypt` password hashes, `timingSafeEqual`, `SameSite=None; Secure; Partitioned` over HTTPS) enforce user ownership across `/api/keys/blob`, `/api/research`, `/api/templates`, `/api/guardrails`, and `/api/ai/*`.
- AI agent outputs are validated in `/api/ai/finish` through `AGENT_ACTION_REGISTRY` (27 strictly typed actions).
- **Risk tiers**: Reversible & save actions execute through existing UI handlers/routes; destructive actions (`delete_filter_template`, `clear_slip`, `delete_slip`, `delete_research_note`) require explicit one-tap confirmation in chat; sensitive key/passphrase/password/account mutations are unconditionally blocked with manual Settings/Account instructions.

## 4. Verification Summary
- Automated test runner (`npm test`) uses TypeScript + Node built-in test runner covering P1–P13 (results cleanup, SportyBet-only enforcement, multi-sport parser rules, V2 filters, display filters, Poisson disparity & diagnostics, odds targeting, strategies & scorecards, encrypted browser key vault & `prepare`/`finish`, research signals & 12 guardrails, template persistence errors/fallbacks, 27-action registry & confirmations, and pick log validation).
- Type check (`npx tsc --noEmit`), production compile (`npm run build`), and ESLint (`npm run lint`) pass with 0 errors.
