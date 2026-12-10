# Working state

_Last updated: 2026-12-10 ~07:15 UTC, end of Stage 5 (not yet committed)._
Deadline: 2026-12-11 08:00 UTC. Last commit: `5347f3f` (Stage 4).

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

## Tested
| Suite | Type | Result |
|---|---|---|
| unit: money, verify, engine (17), workflow (9), payments (11), scanner + exceptions (8), demo scenarios (3) | SIMULATED / LOCAL PGlite + fake chain | **61 passed** (4 live skipped by default) |
| e2e stage3 (9 steps) | LOCAL browser | **9/9** after redesign |
| e2e stage4 (14 steps), anvil fork of Aevum, real tUSD8 contract | LOCAL FORK browser | **14/14** after redesign |
| e2e stage5 (8 steps): load scenarios, list, evidence without explorer links, operator refused, approver resolves, invoice paid, audit | LOCAL browser | **8/8** |
| "Scan Aevum now" on the fork: 2 transfers found, 2 already known (adapter + idempotency) | LOCAL FORK | pass |
| "Scan Aevum now" against **live** Aevum RPC (read-only): blocks 5,337,227–5,337,439, 0 transfers | LIVE read-only | pass |
| `tsc`, `next build` | LOCAL | pass |

## Not done / known gaps
- **Live Aevum payment through the app UI**: needs the builder's wallet (exact payment, then a deliberate partial).
- AI assistant: Stage 6 (`/assistant` placeholder; Overview prompt posts `/assistant?q=`). Deploy, README, demo script: Stage 7.
- No real authentication (D9).
- `/reconciliation` page runs its own SQL query (should move into `features/`).

## Next concrete task
1. Builder: review the redesign on http://localhost:3123, then the live run (exact + partial).
2. Agent: Stage 6, AI assistant (read-only tools, provider interface, deterministic fallback).
