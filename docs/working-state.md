# Working state

_Last updated: 2026-12-10, Stage 7: deployed; live in-app payment pending._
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

## Not done / known gaps
- **Live Aevum payment through the app UI**: needs the builder's wallet (exact payment, then a deliberate partial).
- Groq free tier ≈ 8K tokens/min: rapid consecutive questions fall back to the rules engine (with a notice).
- Claude assistant path untested against the live API (needs a key). `npm audit` shows dev-only advisories in vitest deps; production audit is clean.
- No real authentication (D9).

## Next concrete task
1. Builder: test on production (exact payment of INV-2026-001 + deliberate partial), send tx hashes.
2. Agent: verify hashes with verify-tx, record them in README + aevum-test; then the demo video/script.
