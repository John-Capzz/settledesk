# Working state

_Last updated: 2026-12-10, final audit: payer attribution fixed (D21–D24), deployed `af0dcf5`; see docs/final-audit.md._
Deadline: 2026-12-11 08:00 UTC. Live: https://settledesk-five.vercel.app · Repo: https://github.com/John-Capzz/settledesk

## Completed
**Stages 1–3**: see git history and docs. Live proof-of-life tx `0x7d87…9704` verified.

**Stage 4: payment lifecycle**: engine, idempotent reconciliation, payment attempts, pay page, Payments and Reconciliation
pages (see `5347f3f`).

**Stage 5: exceptions, scanner, redesign**
- `features/reconciliation/scanner.ts`: chunked `getLogs` scan of tUSD8 into supplier wallets with a cursor;
  finalises known attempts, recovers **application sync failures**, records **unmatched transfers** (D14).
  `chainLogReader()` adapts viem (strict decoding).
- `features/exceptions/service.ts`: list/detail/notes, status workflow (`open → investigating / awaiting action → resolved → closed`),
  resolution needs a ≥10-char note, blocking types need an approver, invoice status recomputed, everything audited.
- `features/demo/scenarios.ts`: one-click **labelled demo** fixtures (overpayment, partial, duplicate, wrong recipient,
  reverted, sync failure, unmatched) through the real services on a fixture chain. Synthetic values are never linked to the explorer.
- UI: `/exceptions` (stats, filters, "Scan Aevum now", "Load demo scenarios"), `/exceptions/[id]` (what happened,
  recommended action, evidence, linked records, status form, notes, audit history); exceptions card on invoice pages.
- Redesign (D13): top nav, Overview with demo-journey checklist, invoice stepper and next-step card, new tokens and components.
  `Addr`/`TxLink` take `demo` and render synthetic values as plain text.

**Stage 6: read-only assistant** (D15)
- `features/assistant/`: `tools.ts` (7 read-only tools + `diagnoseInvoice`), `rules.ts` (deterministic provider),
  `claude.ts` (optional Claude tool loop), `index.ts` (provider choice, fallback, reference linking).
- `/assistant`: question box, example chips, answer with linked references and "Looked at" list, engine panel.
  The Overview hero question box posts here.
- `features/reconciliation/queries.ts`: reconciliation read model, now shared by the page and the assistant (closes the Stage 5 gap).
- Config: `ANTHROPIC_API_KEY`, `ASSISTANT_PROVIDER`, `ASSISTANT_MODEL` (see `.env.example`). Dependency: `@anthropic-ai/sdk`.

**Stage 7: QA and launch prep (in progress)**
- Deployment hardening: migrations serialised with `pg_advisory_xact_lock` (bootstrap included), failed DB connections
  are not cached, clear errors for missing `DATABASE_URL` on Vercel and non-UTF8 databases, RLS on `schema_migrations`,
  `maxDuration = 60` on `/exceptions` and `/assistant`.
- `tests/integration/postgres.test.ts` (`npm run test:pg`), `npm run test:e2e` runs stages 3, 5, 6.
- Docs: `README.md`, `docs/deploy.md`, `docs/demo-script.md`; stale claims fixed in aevum-test, architecture, NOTICE.
- **Production hang fixed (D18)**: idle pooled Postgres sockets died across Vercel suspension and froze every route;
  `idle_timeout`/`max_lifetime`/`connect_timeout` + `attachDatabasePool`. Deployed as `58b044d`.
- **Builder's testing feedback (D17, D19)**: landing page; email + password sign-up/login (operator or approver);
  role dashboards with work queues; supplier read-only portal via one-time invite; "Try the demo" with Maya ⇄ Daniel
  switch in the user menu; guided tour (auto for new accounts, restart from the menu); new header with "More" menu and
  a mobile hamburger; button hover states; logo, favicon, apple icon and link-preview image; invoice number series;
  maker-checker explained before clicking; loading skeleton, friendly error and 404 pages.

- **Private workspaces + demo guide (D20)**: every sign-up gets its own empty workspace; teammates join via a one-time
  invite from the new Team page; Try the demo keeps all existing data (incl. the verified live payments) in the shared
  demo workspace; demo guide tour + dashboard card for demo visitors, Getting started checklist for real accounts.
  Migration `0004_workspaces`; every read/mutation, the assistant, verify API and scanner are workspace-scoped.
- Back arrow on every payer page (in-app history, else one level up); live exact + partial payment evidence recorded.

## Tested
| Suite | Type | Result |
|---|---|---|
| unit: money, verify, engine (17), workflow (9), payments (11), scanner + exceptions (8), demo scenarios (3) | SIMULATED / LOCAL PGlite + fake chain | **61 passed** (4 live skipped by default) |
| e2e stage3 (9 steps) | LOCAL browser | **9/9** after redesign |
| e2e stage4 (14 steps), anvil fork of Aevum, real tUSD8 contract | LOCAL FORK browser | **14/14** after redesign |
| e2e stage5 (8 steps): load scenarios, list, evidence without explorer links, operator refused, approver resolves, invoice paid, audit | LOCAL browser | **8/8** |
| "Scan Aevum now" on the fork: 2 transfers found, 2 already known (adapter + idempotency) | LOCAL FORK | pass |
| "Scan Aevum now" against **live** Aevum RPC (read-only): blocks 5,337,227–5,337,439, 0 transfers | LIVE read-only | pass |
| unit: assistant (13): tool surface is read-only, invalid input, demo hashes never hit the chain, rules answers, action refusal, Claude loop + fallback + refusal + linking with a stubbed client | LOCAL + SIMULATED | pass; **full suite 74 passed** (4 live skipped), run twice |
| e2e stage6 (5 steps): hero question, link to invoice, example chip, action refused, live tx check of the proof tx | LOCAL browser + LIVE read-only | **5/5** (stage5 re-run 8/8 first) |
| Claude provider against the real Anthropic API | | **not run**: no key configured |
| test:pg on a real Postgres 17 (embedded-postgres, throwaway): 4 concurrent cold starts, demo scenarios, append-only audit, assistant | LOCAL real Postgres | **4/4** (before the lock fix, 2 of 4 cold starts failed: race found and fixed) |
| App on real Postgres via `DATABASE_URL`: e2e stage3 + stage5 + stage6 | LOCAL browser | **22/22** |
| Production smoke (`tests/e2e/smoke-prod.ts`) on https://settledesk-five.vercel.app | LIVE | **12/12** |
| Groq assistant on production, 4 questions on demo data | LIVE | grounded answers; rate limit → rules fallback observed and handled |
| Unit suite after Groq + guardrails | LOCAL | **80 passed** |
| `tsc`, `next build` | LOCAL | pass |
| Production idle probe after the hang fix: first request after 0–600 s idle | LIVE | all 200, 0.6–3.0 s (before: every route stalled ≥60 s) |
| unit after accounts work: + auth (9): hashing, sessions (hash-only, expiry), demo profiles, invites, number series, approver queue | LOCAL PGlite | **89 passed** |
| test:pg incl. migration 0003; auth + numbering + queues through postgres.js on real Postgres | LOCAL real Postgres | **4/4** + script pass |
| e2e accounts (26): landing, signup ×3 roles, tour, numbering, submit/approve without freeze, login, invite, portal isolation, demo switch, mobile menu | LOCAL browser, prod build | **26/26** (twice, fresh and populated DB) |
| e2e stage3 / stage5 / stage6 after the auth change | LOCAL browser, prod build | **9/9, 8/8, 5/5** |
| e2e stage4 payment UI on a fresh anvil fork | LOCAL FORK | **14/14** |
| Production after accounts deploy (`6aa6bf4`): dashboard/invoice pages hung (postgres.js pipelining via pooler) | LIVE | found; fixed in `ea56b3a` (D18) |
| Production after `ea56b3a`: dashboard, 3 invoice pages, lists ×3 rounds | LIVE | all 200 in 0.8–2.1 s |
| Production smoke (now includes landing + Try the demo) | LIVE | **13/13**, twice |
| unit after workspaces: + isolation (new account empty, cross-workspace ids not found, per-workspace numbering), team invites, demo invites off | LOCAL PGlite | **91 passed** |
| test:pg: + `upgrade.test.ts` (0004 on a database holding pre-workspace records: demo keeps everything, real account empty) | LOCAL real Postgres | **5/5** |
| e2e after workspaces, fresh DB: accounts (40: demo guide, clean sign-up shows no demo data, team invite, approver joins workspace, …), stage3, stage5, stage6 | LOCAL browser, prod build | **40/40, 9/9, 8/8, 5/5** |
| Production after `fbbcae5` (migration 0004 applied live): smoke incl. demo guide | LIVE | **13/13**; both live payments (INV-2026-002 exact, INV-2026-003 partial) still listed in the demo workspace |
| e2e stage4 (wallet payment on anvil fork) after workspaces | | **not re-run** (payment services covered by unit + test:pg scenarios) |

## Not done / known gaps
- Groq free tier ≈ 8K tokens/min: rapid consecutive questions fall back to the rules engine (with a notice).
- Claude assistant path untested against the live API (needs a key). `npm audit` shows dev-only advisories in vitest deps; production audit is clean.
- Accounts (D17): no email verification, password reset or login throttling; a workspace founder chooses their own role.
- Same supplier wallet in two workspaces: an unknown inbound transfer is recorded only in the first workspace to scan it (D20).

## Next concrete task
1. Record the demo video with docs/demo-script.md (Plan B needs no new transaction).
2. Submit on DoraHacks before 2026-12-11 08:00 UTC (docs/submission-checklist.md).
