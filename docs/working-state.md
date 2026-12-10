# Working state

_Last updated: 2026-12-10 ~05:20 UTC, end of Stage 3._
Deadline: 2026-12-11 08:00 UTC.

## Completed
**Stage 1–2**
- Starter kit inspected (`e87bcff`, MIT); network and token verified on-chain (`docs/aevum-test.md`).
- Independent verifier (`src/lib/chain/verify.ts`), `/proof` page, `/api/verify`, `verify-tx` CLI.
- **Live proof of life:** builder signed tx `0x7d87f154…9704` (0.01 tUSD8). Verified confirmed via `verify-tx`.

**Stage 3**
- Postgres schema (`src/lib/database/migrations.ts`) covering the whole lifecycle: profiles, suppliers, supplier_wallets,
  invoices, invoice_approvals, payment_attempts, verified_transfers, reconciliation_results, exceptions,
  exception_notes, audit_logs, scan_cursors. NUMERIC(78,0) amounts, idempotency uniques, one active wallet per supplier,
  one in-flight attempt per invoice, append-only trigger on audit_logs, RLS enabled on every table.
- DB driver: PGlite locally (`./.data/pglite`), postgres.js when `DATABASE_URL` is set.
- Services: suppliers (create/update/register wallet/change wallet), invoices (create/submit/approve/reject/cancel),
  audit (append/list), overview. Roles and maker-checker are enforced in services. No "mark paid" path exists.
- UI: sidebar with 8 nav items, Overview (real figures), Suppliers list/new/detail, Invoices list (status filter)/new/detail,
  Audit trail. Payments/Reconciliation/Exceptions/Assistant are labelled placeholders.
- Demo seed (`npm run db:seed`): 3 suppliers, 3 invoices, all `is_demo` and tagged "Demo". GlobalParts is deliberately not seeded.
- Next 16.4.3 → 16.4.6 (security); npm overrides; zod 4. `npm audit --omit=dev`: 0 vulnerabilities.

## Tested
| Suite | Type | Result |
|---|---|---|
| unit: money, verify | SIMULATED | 13/13 |
| unit: workflow (supplier, wallet, invoice, approval, maker-checker, wallet change → re-approval, audit append-only, no mark-paid API) | LOCAL (in-memory PGlite) | 9/9 |
| live: chain id, token metadata, real tx verify, unknown hash | LIVE read-only | 4/4 (last run Stage 2) |
| e2e browser `tests/e2e/stage3.ts` (Playwright, isolated DB on :3124) | LOCAL | 9/9 steps |
| `tsc --noEmit`, `next build` | LOCAL | pass |
| All 12 routes render 200; unknown id 404 | LOCAL | pass |

## Works
Supplier → approved wallet → invoice → submit → approve (different person) → "Review & pay" offered.
Wallet change by approver with reason → old wallet revoked → invoice returns to awaiting approval → audited.

## Not done / known gaps
- `/invoices/[id]/pay` (linked from "Review & pay") does not exist yet → Stage 4.
- No real authentication (demo identity switcher, D9).
- Supporting documents: filename reference only, no upload.
- Not deployed; no Supabase project configured yet (needs the builder).
- No git commits yet (waiting for the builder's go-ahead).

## Next concrete task (Stage 4)
Payment service: pre-flight validation → create attempt → wallet `transfer` → attach hash → server verification polling →
ingest verified transfers (idempotent) → reconciliation engine → invoice status → Payments page.
