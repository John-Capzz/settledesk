# Working state

_Last updated: 2026-12-10, end of Stage 6 (not yet committed)._
Deadline: 2026-12-11 08:00 UTC. Last commit: `e17d737` (Stage 5).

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
| `tsc`, `next build` | LOCAL | pass |

## Not done / known gaps
- **Live Aevum payment through the app UI**: needs the builder's wallet (exact payment, then a deliberate partial).
- Deploy, README, demo script: Stage 7.
- Claude assistant path untested against the live API (needs a key). `npm audit` shows dev-only advisories in vitest deps; production audit is clean.
- No real authentication (D9).

## Next concrete task
1. Builder: review the redesign on http://localhost:3123, then the live run (exact + partial).
2. Agent: Stage 7, QA, README, demo script, deploy (Vercel + Supabase need the builder's accounts).
