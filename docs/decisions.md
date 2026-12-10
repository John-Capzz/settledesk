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

### D9. Demo identity switcher instead of authentication (Stage 3; superseded by D17)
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

### D13. UI redesign inspired by the Avvyren template (Stage 5)
The builder found the first UI hard to understand and test. The layout, type scale and palette are inspired by the free
Avvyren Framer template (dark rounded top nav with pill tabs, a "sky" hero, white cards on a light canvas, pill buttons).
It is original code and Tailwind tokens; no template files or assets are copied. Testing aids: a 9-step demo-journey card
on the Overview with the next step highlighted, a lifecycle stepper and "Next step" card on each invoice, and plain-language
help notes. The sidebar became a top nav; the identity switcher submits on change.

### D14. Chain scanner and labelled demo fixtures for exceptions (Stage 5)
`features/reconciliation/scanner.ts` reads tUSD8 `Transfer` logs into every registered supplier wallet (active or revoked)
in ≤1,000-block chunks, only up to blocks with MIN_CONFIRMATIONS, from a stored cursor. A known hash finishes its attempt
through the normal path; a hash-less attempt with the same payer, recipient and amount is **application sync failure**
(state recovered from chain evidence, exception kept open so the gap is visible); anything else is **unmatched**. Re-scans
create nothing new.
With about 5 faucet tUSD8, overpayment, duplicate, wrong recipient, sync failure and unmatched are hard to show live.
`features/demo/scenarios.ts` runs the **real** services against an in-process fixture chain and flags every record `is_demo`.
Fixture hashes and addresses are synthetic, rendered as plain text (never explorer links), and never described as Aevum evidence.
Resolving an exception records a human decision and never moves money. Blocking types (overpayment, duplicate, wrong
recipient, unmatched) need an approver and a written note.

### D15. Read-only assistant: rules engine by default, Claude optional (Stage 6)
`features/assistant/` defines one provider interface and seven READ-ONLY tools (overview, invoice, invoice list,
exception, exception list, suppliers, live transaction check). No tool can write; the tool list is asserted in tests.
- **Rules engine (default, no key):** recognises invoice/exception references, tx hashes and a few topics, calls the
  tools and answers from templates, built on a deterministic `diagnoseInvoice` (status, cause, next human step).
  It refuses action requests and says where a person does them.
- **Claude (optional, `ANTHROPIC_API_KEY`):** a manual tool loop on our server over the same tools (Messages API,
  `claude-opus-5-5`, strict tool schemas, effort `medium`, server-side refusal fallback `fallbacks: "default"`).
  Not Managed Agents: the tools must read this app's database in-process, and the loop is short.
  Any Claude failure or refusal falls back to the rules engine with a visible notice, so the assistant always answers.
- Answers show which records were read, link every invoice/exception they mention, and render as plain text (no model HTML).
- Synthetic demo hashes are never sent to the chain or described as Aevum evidence.

### D16. Groq as the default LLM provider (Stage 7)
The builder chose Groq (free tier) over Claude for cost. `features/assistant/groq.ts` calls Groq's OpenAI-compatible
chat completions with plain `fetch` (no new dependency), default model `openai/gpt-oss-120b`, over the same seven
read-only tools; tool arguments are parsed and validated by the same zod schemas. Selection: `GROQ_API_KEY` →
Groq, else `ANTHROPIC_API_KEY` → Claude, else rules. Rate limits (free tier: ~30 requests/min), timeouts (25 s) or
errors fall back to the rules engine with a visible notice.

### D17. Email + password accounts, role dashboards, demo entry (Stage 7 feedback)
Testing feedback: switching identities was confusing, and users expected to sign up and come back to their own view.
Chosen by the builder: built-in email + password (no third-party auth service, no emails, no new secrets).
- `features/auth/service.ts`: scrypt password hashes (Node built-in, random salt, constant-time compare); a random
  32-byte session token in an httpOnly cookie, stored only as SHA-256 with a 14-day expiry. `profiles` gained email,
  password hash, supplier link and `is_demo` (migration 0003). Services still take an `Actor`; only its source changed.
- Roles: operator and approver (chosen at sign-up) see payer pages and a role-specific dashboard work queue; a **supplier**
  account exists only through a one-time, 14-day invite link created on the supplier page, and sees a read-only portal of
  its own invoices (not drafts) and payments. Route groups `(payer)` / `(supplier)` / `(public)` enforce this in layouts;
  every server action requires a payer.
- **Try the demo** signs in as the seeded, password-less demo profiles; demo users can hop Maya ⇄ Daniel from the user
  menu so maker-checker can be shown with one browser. A real account is never replaced by a demo session.
- Known limits: no email verification, password reset or login throttling; anyone can self-select approver. Acceptable for
  a single shared testnet workspace; a production version needs org invites and verified email.

### D18. Serverless database connections (production hang fix)
Production froze for ~60 s at a time: every route (the layout queries the database) hung after the instance had been idle.
Cause: postgres.js kept pooled sockets open across Vercel instance suspension; they came back dead. Fix: `idle_timeout: 10`,
`max_lifetime: 300`, `connect_timeout: 10`, and `attachDatabasePool` from `@vercel/functions`. Pages now also have a loading
state and a friendly error page, so a slow load never looks like a frozen screen.
Follow-up after the accounts deploy: the dashboard and invoice pages still hung. Root cause: postgres.js 4 **pipelines**
queries onto busy connections once all `max` connections are in use (`max_pipeline` 100); through Supabase's transaction
pooler pipelined queries stalled until Postgres' statement timeout. The pages that run the most queries in parallel
(invoice detail: 7, dashboard: 8) hit it, which also explains the builder's original freeze on submit/approve. Fix:
`max_pipeline: 1`, `max: 10`, `queue_timeout`/`query_timeout` (a query fails instead of hanging), every transaction sets
`idle_in_transaction_session_timeout` and `lock_timeout`, migrations take a no-lock fast path when nothing is pending, and
a failed start closes its pool.

### D19. Invoice number series
New invoices are prefilled with the next `INV-<year>-NNN` (one past the highest existing number for the year; free-form
and DEMO references don't count) and a blank reference is assigned inside the creating transaction. The unique
constraint still rejects duplicates; the user can override the number to match the supplier's own.

### D20. Private workspaces
A new sign-up saw the shared demo data (Apex Imports, GlobalParts, the demo scenarios) on its dashboard. The builder chose
**a private workspace per sign-up**:
- Signing up without an invite creates a new, empty workspace (optionally named after the company). Teammates join it
  through a one-time **teammate invite** (Team page, More menu) with the role chosen by the inviter; suppliers join the
  workspace of the payer that invited them (read-only portal, unchanged).
- *Try the demo* (Maya, Daniel) works in the shared **demo workspace**. Migration `0004_workspaces` keeps every record that
  existed before workspaces in it, including the verified live GlobalParts payments; real accounts that already existed
  get their own empty workspace (their id doubles as the workspace id).
- `workspace_id` is stored on profiles, suppliers, invoices, payment attempts, reconciliation results and exceptions; a
  trigger fills it on insert from the parent record. Supplier and invoice references are unique per workspace, so every
  workspace starts at SUP-0001 and INV-<year>-001. Audit rows stay append-only: their workspace is derived from the
  entity they describe (`entity_workspace()`), never written back.
- Every read takes the workspace explicitly (`ws`, `null` only for system jobs and tests) and every mutation loads its
  record inside the actor's workspace, so ids from another workspace behave as "not found". The assistant's tools, the
  verify API and the chain scanner (own cursor per workspace) are scoped the same way. Demo scenarios load only in the
  demo workspace; invites are disabled there.
- The demo gets its own **demo guide**: a guided tour that opens on a browser's first demo visit and a dashboard card with
  six hands-on steps (create, submit, switch to Daniel and approve, pay, see verified payments, explore exceptions). Real
  workspaces get a *Getting started* checklist computed from their own records.
- Known limit: verified transfers are unique per chain transaction log. If two workspaces registered the same supplier
  wallet, a scan records an unknown inbound transfer only for the first workspace that sees it.

### D21. Payer attribution (final audit, P0)
Before this fix, verification passed every tUSD8 Transfer in the attached transaction that came *from the payer or went
into any of the supplier's wallets* to the reconciliation engine, and the engine checked token, chain, recipient and
amount but not the sender. A transaction containing another wallet's transfer to the supplier could therefore settle an
invoice for a payment attempt recorded from a different wallet (reproduced by `tests/unit/payer-attribution.test.ts`
case B: the invoice was marked Paid).
Now the engine requires the **ERC-20 Transfer event's `from`** to equal the payer recorded on the attempt, and its `to`
to equal the approved recipient snapshot. The transaction's top-level sender is never used (it can legitimately differ,
e.g. a relayer, and it must not make someone else's event count). Each Transfer log is evaluated on its own. A transfer
from a different payer is kept as verified evidence, applies nothing, and opens a high-severity `unmatched_transfer`
exception (approver-only resolution); the payer's own transfer to another wallet stays a `wrong_recipient` exception.
No migration was needed: the engine takes `expectedPayer`, and the attempt already stored `payer_address`.

### D22. Scanner recovery is time-bounded
Application-sync recovery matched an unsent attempt on workspace, payer, recipient and amount, so a cancelled attempt
from days earlier could absorb an unrelated later payment with the same three values. Recovery now also requires the
transfer's block timestamp to fall between 5 minutes before and 24 hours after the attempt was created. More than one
candidate still means "unmatched, ask a human": the scanner never guesses.

### D23. Approver invites
In a workspace that already has an approver, only an approver can invite another approver. Otherwise an operator could
invite a second identity of their own and approve their own invoices, defeating maker-checker. A new workspace's
operator can still invite its first approver. Identity is still self-asserted (no email verification): see Limitations.

### D24. Stalled RPC lookups
On 2026-12-10 the Aevum RPC was observed not answering `eth_getTransactionByHash` for an unknown hash (no reply within
30 s; `eth_getTransactionReceipt` answered `null` in ~1 s), and viem's retries stretched one check to ~87 s. The
"is it pending?" lookup is now capped at 12 s; a timeout is reported as `rpc_error` (status unknown), never failed.

