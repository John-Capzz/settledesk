# Decisions

Short records. Newest last.

### D1. Direct ERC-20 `transfer`, no custom contract (2026-12-10)
The payer's wallet calls `tUSD8.transfer(supplierWallet, amount)`. Invoice linkage lives in
SettleDesk (payment attempt ↔ tx hash), and reconciliation reads the receipt's Transfer events.
**Why:** one wallet signature, no approve step, no deployer key, no new contract to audit.
The challenge deadline is about a day away. The starter kit's `Checkout` pattern (on-chain order id plus duplicate
guard) is the upgrade path if on-chain invoice references become a requirement.
**Cost:** a transfer carries no invoice reference on-chain. Mitigated by recording the hash
before polling, and by scanning Transfer events into approved supplier wallets to catch
unmatched transfers and recover from synchronization failures.

### D2. Match on Transfer events, not on `tx.from` / `tx.to`
Verified live: one Aevum tx can contain many tUSD8 transfers with different senders.
Only Transfer logs emitted by the tUSD8 contract count, and only from receipts with status success.

### D3. Unknown is not failed
RPC timeouts and missing receipts produce `rpc_error` / `pending` / `not_found`, never `failed`.
Only a receipt with status `reverted` is a failed attempt.

### D4. Confirmation threshold = 3 blocks
About 6 s at Aevum's ~1.9 s block time. Configurable via `MIN_CONFIRMATIONS`.

### D5. Exact money
All amounts are integer base units (`bigint` in code, `NUMERIC(78,0)` in Postgres). No floats.

### D6. Database: Postgres, embedded locally, Supabase in deployment
Same SQL migrations run on PGlite (embedded Postgres, zero setup, `./.data`) and on Supabase
Postgres via `DATABASE_URL`. All DB access is server-side; RLS is enabled with no anon policies,
so the public Supabase API cannot read or write financial data.

### D7. Single package, not the starter kit's monorepo
One Next.js app. The few starter-kit pieces we need (chain config, ABIs, chunked logs) are
copied with attribution (NOTICE.md). No RainbowKit; wagmi's `injected` connector is enough.

### D8. Demo amounts are scaled to the faucet
The faucet gives about 5 tUSD8. Live invoices use small amounts. Demo seed data is labelled `demo`.

### D9. Demo identity switcher instead of authentication (Stage 3)
Two seeded profiles (operator, approver) and a sidebar switcher (cookie). This demonstrates the
role and maker-checker controls, which are enforced in services, not the UI. It is **not authentication**: anyone
with the URL can switch. The UI says so. Supabase Auth is the upgrade path; services already take an `Actor`.

### D10. Next.js 16.4.6, not the starter kit's 16.4.3
`next build` refused 16.4.3 (published advisories affecting 16.0.0–16.4.4). Moved to the 16.4.6 patch.
Remaining advisories came from unused wallet-SDK transitive deps (`ws`, `uuid`, `decode-uri-component`) and `zod@3`;
fixed with npm `overrides` and zod 4. `npm audit --omit=dev` reports 0 vulnerabilities.

### D11. Forms keep user input on validation errors
React 19 clears a form after any `action` submission. `ActionForm` submits via `onSubmit` + transition,
so input survives a server-side validation error. Found by the browser E2E test.

### D12. Wallet change forces re-approval
An approval snapshots the recipient. When the approved wallet changes, approved-but-unpaid invoices
return to `awaiting_approval`, because the approval was given for a different destination.
