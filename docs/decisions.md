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
