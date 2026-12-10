# Final audit (2026-12-10)

Scope: payment attribution, scanner recovery, access control, reconciliation and exceptions, assistant, production
check, documentation and demo readiness, ahead of the QDay Aevum Builder Challenge deadline (2026-12-11 08:00 UTC).
Work was done on branch `final-audit` (checkpoint: `03ad240`), then fast-forwarded to `main`.

## Findings

| # | Pri | Finding | Evidence | Fix | Files | Test | Status |
|---|---|---|---|---|---|---|---|
| 1 | **P0** | A transfer from a **different payer** in the attached transaction could settle the invoice. Verification passed every transfer *from the payer or into any supplier wallet* to the engine, which never checked the sender. | `payer-attribution.test.ts` case B failed before the fix: invoice **Paid** from wallet B's transfer; D and E2 failed too. | Engine requires the ERC-20 Transfer **event** `from` = attempt payer (not `tx.from`) and `to` = approved recipient; others keep evidence, apply nothing, open a high-severity exception (D21). | `reconciliation/engine.ts`, `reconciliation/service.ts`, `payments/service.ts`, `reconciliation/scanner.ts` | Cases A–H + E2, engine unit case | **Fixed** |
| 2 | **P0** | Scanner sync recovery could attach an unrelated later payment to a long-**cancelled** attempt with the same payer, recipient and amount. | Code review: no time condition in the candidate query. New test "cancelled attempt from long before" would have recovered. | Transfer block time must be between 5 min before and 24 h after the attempt was created; >1 candidate stays unmatched (D22). | `reconciliation/scanner.ts`, `demo/scenarios.ts` | Stale, too-early, ambiguous, unrelated-payer scanner tests | **Fixed** |
| 3 | **P0** | Demo script assumed **INV-2026-001** was unused; it exists (cancelled) on production. | `docs/aevum-test.md`; production invoice list. | Script rebuilt on the live INV-2026-002/003 evidence and auto-numbered fresh invoices; Plan A (live pay) / Plan B (recorded evidence). | `docs/demo-script.md` | n/a | **Fixed** |
| 4 | P1 | An operator could create an **approver** invite for a second identity they control and approve their own invoices. | Code review of `createTeamInvite`. | Once a workspace has an approver, only approvers invite approvers; Team page offers only permitted roles (D23). | `auth/service.ts`, `team/page.tsx`, `InviteTeammate.tsx` | `auth.test.ts` new case | **Fixed** |
| 5 | P1 | A stalled Aevum RPC (`eth_getTransactionByHash` for an unknown hash) made one check take **~87 s**, longer than a serverless request may run. | Measured with curl and `verify-tx` on 2026-12-10. | Pending lookup capped at 12 s → `rpc_error` (unknown), never failed (D24). | `lib/chain/verify.ts` | `verify.test.ts` stalled-RPC case | **Fixed** |
| 6 | P2 | `npm run test:live` uses POSIX env syntax; fails under Windows cmd. | Ran it on Windows. | Documented the Windows command in the README; works as-is on macOS/Linux. | `README.md` | n/a | Documented |
| 7 | P2 | Identity is self-asserted: no email verification, password reset or login rate limiting; one person can hold two accounts. | Design (D17). | Documented in README Limitations; maker-checker enforced per account. | `README.md` | n/a | Limitation |
| 8 | P2 | Same supplier wallet registered in two workspaces: an unknown inbound transfer is recorded only in the first workspace that scans it. | Design (D20). | Documented. | `README.md`, D20 | n/a | Limitation |

Confirmed unchanged and covered by tests (no fix needed): self-approval blocked (maker-checker); approval snapshots
recipient and amount; a wallet change sends approved-unpaid invoices back to approval; cross-workspace reads and
writes behave as "not found"; blocking exceptions need an approver and a ≥10-character note; audit log rejects
UPDATE/DELETE by trigger; assistant tools are read-only and action requests are refused; payment is a direct
`tUSD8.transfer` with no allowance; no keys or seed phrases are requested or stored; reverted receipts credit nothing;
RPC errors and not-found are *unknown*, never *failed*; re-processing and re-scanning are idempotent.

## A. What was fixed

1. **Payer attribution (P0, finding 1).** Only the recorded payer's own tUSD8 Transfer events to the approved wallet
   can settle a payment attempt; every log is judged on its own; other transfers keep their evidence and open an
   exception. No migration needed.
2. **Time-bounded scanner recovery (P0, finding 2).** No more matching stale cancelled attempts or transfers that happened
   before the attempt; ambiguous cases still go to a human.
3. **Demo script (P0, finding 3)** rewritten for ≈4:30 on live evidence; INV-2026-001 is never reused.
4. **Approver invites (P1, finding 4)** restricted to approvers once a workspace has one.
5. **Stalled RPC (P1, finding 5)** bounded to 12 s, reported as unknown.
6. Docs: README "At a glance", decisions D21–D24, evidence re-verification, submission checklist, this report.

## B. What was tested (all actually run on 2026-12-10)

| Layer | Command | Result |
|---|---|---|
| Type check | `npx tsc --noEmit` | pass |
| Unit (simulated chain, in-memory Postgres) | `npm test` | **107 passed**, 9 skipped (live/pg suites skip without their env) |
| Integration (real Postgres 17, embedded) | `TEST_PG_URL=… npx vitest run tests/integration` | **5/5** (concurrent migrations, scenarios, append-only audit, assistant, workspace upgrade) |
| Local fork (anvil fork of Aevum, real tUSD8 contract) | `tests/e2e/stage4.ts` | **14/14** (wrong network, exact, partial, rejection, revert) |
| Local browser, production build, fresh DB | `npm run test:e2e` suites | accounts **40/40**, stage3 **9/9**, stage5 **8/8**, stage6 **5/5** |
| Live Aevum, read-only | `LIVE_AEVUM=1 npx vitest run tests/live` | first run 3/4 (RPC stall, finding 5); re-run **4/4** |
| Live Aevum, read-only | `npm run verify-tx` × 3 | all **confirmed** (see C) |
| Production build | `npx next build` | pass |
| Dependencies | `npm audit --omit=dev` | **0 vulnerabilities** |
| Production browser | `tests/e2e/smoke-prod.ts` on the deployed app | **13/13** |
| Production records | browser check | INV-2026-002 **Paid** 0.30; INV-2026-003 **Partially paid** 0.05/0.10; explorer links present; assistant explains INV-2026-003 and refuses "mark as paid"; 0 client errors |

Not run: a new live wallet payment on production (it would spend test tokens and needs the builder's wallet; the
existing exact and partial payments, re-verified today, prove the flow), and the Claude assistant provider against the
real API (no key configured; Groq and the rules engine were exercised).

## C. Aevum evidence (LIVE, re-verified 2026-12-10 ~21:03 UTC)

| Tx | Block | Transfer event | Demonstrates |
|---|---|---|---|
| [`0x7d87f154…9704`](https://explorer-test.qday.info/tx/0x7d87f154183d032d9b3768dbf1294ff839c877ecdc2ca230fb855cb839719704) | 5,335,802 | 0.01 tUSD8 `0x2E80…3a14` → `0xDe86…760C` | Proof of life: wallet signs a direct tUSD8 transfer on Aevum |
| [`0xcbf86475…3049`](https://explorer-test.qday.info/tx/0xcbf86475f0a292565ee705b1282f5eca37fe69ea333912d062e4b54988213049) | 5,360,853 | 0.30 tUSD8, payer → approved wallet | Full in-app flow, reconciled **Exact**, INV-2026-002 **Paid** |
| [`0x8c76c488…71a4`](https://explorer-test.qday.info/tx/0x8c76c4881c6ea538e5616752550ba8605a2f9677e22d9c3b88ddc358510471a4) | 5,361,111 | 0.05 tUSD8, payer → approved wallet | Partial payment, INV-2026-003 **Partially paid**, 0.05 due, exception opened |

Both in-app transfers come from the payer recorded on their attempts, so they reconcile identically under the
stricter rule. Fork and demo-fixture hashes are not listed as evidence.

## D. Deployment

https://settledesk-five.vercel.app: `main` at `af0dcf5` (fixes `337a2b1`, `72c44e8`), Vercel status **success**,
smoke 13/13 after deploy. No production records were edited; the existing live records were read and are intact.

## E. Remaining limitations

- Identity is self-asserted (no email verification, password reset or login throttling). Not enterprise identity governance.
- The demo workspace is shared by every visitor, so it can contain other people's test records.
- Same supplier wallet in two workspaces: an unknown inbound transfer is recorded in the first workspace that scans it.
- Testnet only; faucet limits keep live amounts small; larger amounts appear only in labelled demo data.
- The Aevum RPC can stall intermittently; checks then report *unknown* and can be re-run.

## F. Hackathon readiness by criterion

| Criterion | Assessment | Risk |
|---|---|---|
| Innovation and originality (20) | Settlement tied to the business obligation through independent chain evidence and payer attribution, not a wallet's "sent". | Low |
| UX and presentation (15) | Role dashboards, demo guide, pre-flight checks, stepper, exception centre, mobile menu. | Low |
| Technical quality and platform integration (15) | Receipt + Transfer-log verification, 1,000-block log windows, deterministic engine; tested at every layer above. | Low |
| Real-world utility (15) | Accounts-payable workflow with approvals, partial/over/duplicate handling, audit. | Low |
| Safety, trust and controls (15) | Own-wallet signing, no allowances, payer attribution, maker-checker, approver-only resolution, append-only audit, read-only AI. Identity is self-asserted. | Medium-low |
| Clear demo (10) | Script ready on live evidence. **The video is not recorded yet.** | **Medium until recorded** |
| Documentation (10) | README at-a-glance, architecture, decisions D1–D24, evidence log, deploy, checklist, this audit. | Low |

## G. Submission readiness

**READY WITH DOCUMENTED LIMITATIONS.** The payer-attribution issue is fixed, tested and deployed. Remaining before
the deadline: record the demo video and submit on DoraHacks ([submission-checklist.md](submission-checklist.md)).
