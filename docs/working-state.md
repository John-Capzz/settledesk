# Working state

_Last updated: 2026-12-10 ~05:45 UTC, end of Stage 4 (built and tested on a local fork; live run pending)._
Deadline: 2026-12-11 08:00 UTC. Last commit: `40fe586` (Stages 1–3).

## Completed
**Stages 1–3**: see git history and docs. Live proof-of-life tx `0x7d87…9704` verified.

**Stage 4: payment lifecycle**
- `features/reconciliation/engine.ts`: pure, deterministic rules: exact, partial, overpayment, duplicate,
  wrong_recipient (flags revoked former wallets), wrong_token/chain, reverted; `deriveInvoiceStatus`.
- `features/reconciliation/service.ts`: idempotent ingestion (unique transfer log → unique result → exception dedupe key),
  invoice row lock, settled_amount updated only here, status recompute.
- `features/payments/service.ts`: `preparePayment` (validates the approval snapshot against the active wallet, chain, token,
  outstanding, one in-flight attempt) → `attachTxHash` → `processAttempt` (verify → reconcile) → `cancelAttempt`.
  Unknown states (RPC error, not yet visible) never become failed. Not found after 10 min → missing_confirmation exception;
  if it confirms later, that exception is system-resolved and the transfer is still reconciled (duplicate if already paid).
- `features/exceptions/service.ts`: idempotent `openException`, recorded `systemResolve`.
- UI: `/invoices/[id]/pay` (payment review, 8 pre-flight checks, optional different amount with exception warning,
  wallet signing, hash recording with retry, verification polling), `/payments` (status legend, Re-check), `/reconciliation`.
- API: `POST /api/payments/[id]/verify`.
- Migration 0002: attempt-level results unique per attempt.

## Tested
| Suite | Type | Result |
|---|---|---|
| unit: money, verify, reconciliation engine (17) | SIMULATED | all pass |
| workflow (9), payments lifecycle (11: exact, settled refusal, idempotent reprocess, partial→complete, overpayment, wrong recipient, reverted, RPC down→recovers, missing→late→duplicate, one in-flight, hash reuse) | LOCAL PGlite + fake chain | all pass |
| **Total `npm test`** | | **50 passed** (4 live skipped by default) |
| e2e stage3 (9 steps) | LOCAL browser | pass (last run Stage 3) |
| e2e stage4 (14 steps) on anvil fork of Aevum, real tUSD8 contract | LOCAL FORK browser | **14/14, run twice** |
| `tsc`, `next build` | LOCAL | pass |

## Works
Full journey supplier → wallet → invoice → approval → pay → independent verification → reconciliation → invoice status,
on a fork of Aevum with the real tUSD8 contract.

## Not done / known gaps
- **Live Aevum run through the app UI**: needs the builder's wallet (next step).
- Exception centre UI (list/detail/resolve): Stage 5. Exceptions are created but only counted in the sidebar.
- Chain scanner for unmatched transfers and sync-failure recovery: Stage 5.
- AI assistant: Stage 6. Deployment and README: Stage 7.
- No real authentication (D9).

## Next concrete task
1. Builder: live run on http://localhost:3123 (exact payment, then a deliberate partial).
2. Agent: Stage 5: exception centre plus the scanner (unmatched transfer, application sync failure).
