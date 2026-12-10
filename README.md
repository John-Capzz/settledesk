# SettleDesk

**Supplier payments in stablecoins, independently verified and reconciled on QDay Aevum Testnet.**

Finance teams approve a supplier invoice, pay it in tUSD8 from their own wallet, and SettleDesk does the part that
usually happens in a spreadsheet: it reads the transaction from Aevum itself, matches the token transfer to the
invoice, updates the balance, and opens an exception for anything that doesn't add up (paid too little, too much,
twice, to the wrong wallet, or not at all).

> Testnet demonstration on QDay Aevum (chain 44005) with tUSD8 test tokens. No real money moves and there is no fiat
> settlement or remittance.

## At a glance

- **Problem:** a wallet returning a transaction hash does not tell finance whether the *invoice* is settled.
- **Product:** suppliers with approved wallets → invoices → maker-checker approval → pay tUSD8 from your own wallet →
  independent verification on Aevum → deterministic reconciliation → evidence-backed exceptions → read-only AI explanations.
- **Differentiator:** a payment counts only when SettleDesk itself reads a successful receipt with 3 confirmations and finds
  a tUSD8 `Transfer` event **from the payer recorded on the payment, to the approved wallet**. Everything else is kept as
  evidence and becomes an exception for a human.
- **Aevum integration:** chain 44005 over HTTPS RPC, tUSD8 `0x456569838f1d43009A91ebA4263147Afd7233483` (6 decimals),
  `eth_getLogs` in 1,000-block windows, explorer links for live transactions only.
- **Live evidence:** an exact (INV-2026-002) and a partial (INV-2026-003) payment made through the deployed app, verified
  on Aevum (table below).
- **Run it:** https://settledesk-five.vercel.app → *Try the demo*, or `npm install && npm run dev`.

## The problem

Stablecoin payouts are fast, but the back office still asks the same questions: *Did it actually arrive? Was it the
right amount to the right wallet? Is this invoice settled? Who approved it?* A wallet saying "sent" is not an answer.
SettleDesk treats every transaction hash as a claim and only trusts what the chain confirms.

## What it does

| | |
|---|---|
| **Payables workflow** | Suppliers with an approved Aevum wallet, invoices, maker-checker approval (the approver must be a different person), and re-approval if a supplier's wallet changes. |
| **Pay from your own wallet** | Review & pay runs eight pre-flight checks (network, token, approved recipient, amount, balance…) and asks the connected browser wallet to sign a plain `tUSD8.transfer`. SettleDesk never holds keys and never requests token allowances. |
| **Independent verification** | The server reads the receipt from Aevum over HTTPS: confirmed only after 3 confirmations and only from tUSD8 `Transfer` logs, not from `tx.from` or the wallet's word. A transfer counts only if the event's sender is the payer wallet recorded on the payment and its recipient is the approved wallet; any other transfer in the transaction is kept as evidence and opens an exception. Pending, not found or RPC errors are reported as *unknown*, never *failed*. |
| **Deterministic reconciliation** | Exact, partial, overpayment, duplicate, wrong recipient (including a supplier's revoked former wallet), wrong token, reverted. Idempotent: re-processing the same transfer changes nothing. There is no "mark as paid" button anywhere. |
| **Exception centre** | Every mismatch opens an exception with the chain evidence and a recommended action. Humans investigate, add notes and resolve with a written decision; overpayment, duplicate, wrong-recipient and unmatched exceptions can only be resolved by an approver. |
| **Chain scanner** | "Scan Aevum now" reads tUSD8 transfers into supplier wallets in 1,000-block windows. It recovers a payment whose hash never reached the app (application sync failure) only when exactly one unsent attempt matches the payer, recipient, amount and time window, and flags everything else as unmatched for a human. |
| **Read-only assistant** | Ask "Why isn't INV-2026-001 reconciled?" and get the cause and the next human step, with links to the records it read. A deterministic rules engine answers with no AI key; with `GROQ_API_KEY` (or `ANTHROPIC_API_KEY`) set, an LLM answers over the same read-only tools, falling back to the rules engine on any failure. It cannot pay, approve, change wallets or resolve anything. |
| **Audit trail** | Every action is logged; a database trigger rejects any update or delete of the log. |

## Evidence on Aevum

| What | Result |
|---|---|
| Network | Chain id 44005, tUSD8 at `0x456569838f1d43009A91ebA4263147Afd7233483` with 6 decimals, checked live over RPC. |
| Proof-of-life transfer signed by the builder's wallet | [`0x7d87f154…9704`](https://explorer-test.qday.info/tx/0x7d87f154183d032d9b3768dbf1294ff839c877ecdc2ca230fb855cb839719704), confirmed at block 5,335,802: 0.01 tUSD8, one `Transfer` log. Verified independently with `npm run verify-tx`. |
| Exact payment through the live app (INV-2026-002, 0.30 tUSD8) | [`0xcbf86475…3049`](https://explorer-test.qday.info/tx/0xcbf86475f0a292565ee705b1282f5eca37fe69ea333912d062e4b54988213049), confirmed at block 5,360,853: 0.30 tUSD8 payer → GlobalParts' approved wallet. SettleDesk reconciled it **Exact**; invoice **Paid**. Verified with `npm run verify-tx`. |
| Deliberate partial payment through the live app (INV-2026-003, 0.05 of 0.10 tUSD8) | [`0x8c76c488…71a4`](https://explorer-test.qday.info/tx/0x8c76c4881c6ea538e5616752550ba8605a2f9677e22d9c3b88ddc358510471a4), confirmed at block 5,361,111: 0.05 tUSD8. Reconciled **Partial**; invoice **Partially paid**, 0.05 tUSD8 still due. Verified with `npm run verify-tx`. |
| Full payment UI against Aevum's real tUSD8 contract | 14/14 browser steps on a local anvil fork of Aevum: exact payment, deliberate partial, wallet rejection, forced on-chain revert. |
| Scanner against live Aevum | Read-only scan of live blocks completed (no transactions sent). |

Every transaction in [docs/aevum-test.md](docs/aevum-test.md) was confirmed with the verifier before being recorded there.
Demo scenarios are labelled **Demo** everywhere; their hashes and addresses are synthetic and never linked to the explorer.

## Try it

Requirements: Node.js 22+. A browser wallet (e.g. MetaMask) on Aevum Testnet with test tUSD8 from the
[faucet](https://faucet.qday.info/en) is only needed to pay.

```bash
npm install
npm run dev          # http://localhost:3000 (embedded Postgres in ./.data, no setup)
```

Open the landing page and either **sign up** or click **Try the demo**.

- **Sign up** (email + password; operator or approver) gives you a **private workspace that starts empty**: only you and
  the teammates you invite (More → Team) see its suppliers, invoices and payments. A short tour and a *Getting started*
  checklist show the next step. Maker-checker needs a second person, so invite an approver from the Team page.
- **Try the demo** enters the shared demo workspace as Maya (operator), with no account. A **demo guide** opens on the first
  visit and the dashboard lists the steps: create an invoice for GlobalParts Ltd, submit it, switch to Daniel (approver,
  user menu top right), approve, pay, then see the verified payments and the exception centre.
Invoice numbers follow a series (INV-<year>-001, -002, …) and can be overridden. Suppliers get a read-only portal through a
one-time invite link created on their supplier page.

To see every exception type without spending test tokens: **Exceptions → Load demo scenarios**.
To add more labelled demo suppliers and invoices: `npm run db:seed` (stop the dev server first).

A step-by-step presenter script is in [docs/demo-script.md](docs/demo-script.md).

### Configuration

All optional for local use. See [.env.example](.env.example).

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string (Supabase in production). Unset = embedded PGlite in `./.data`. |
| `NEXT_PUBLIC_AEVUM_RPC_URL` | Aevum RPC (default `https://rpc-test.qday.info`). |
| `MIN_CONFIRMATIONS` | Confirmations before a payment counts (default 3). |
| `GROQ_API_KEY` | Enables Groq (default model `openai/gpt-oss-120b`) for the assistant. Server-side only. |
| `ANTHROPIC_API_KEY` | Enables Claude (default `claude-opus-5-5`) instead, if no Groq key is set. Server-side only. |
| `ASSISTANT_PROVIDER`, `ASSISTANT_MODEL` | Force `rules`, `groq` or `claude`; override the model. Unset keys = built-in rules engine. |

Deployment (Vercel + Supabase): [docs/deploy.md](docs/deploy.md).

## How it's built

Next.js 16 (App Router, server actions) · TypeScript · Tailwind CSS 4 · viem + wagmi (injected wallet only) ·
Postgres (PGlite locally, postgres.js + Supabase in production) · zod · Vitest + Playwright.

```
src/lib/chain                 Aevum config, RPC client, independent receipt verification
src/features/payments         payment attempts, pre-flight, verification orchestration
src/features/reconciliation   pure matching rules, idempotent ingestion, chain scanner
src/features/exceptions       exception workflow (open → investigating → resolved → closed)
src/features/assistant        read-only tools, rules engine, optional Claude provider
src/features/audit            append-only audit log
```

Design choices and trade-offs are recorded in [docs/decisions.md](docs/decisions.md); the payment lifecycle and trust
boundaries in [docs/architecture.md](docs/architecture.md).

Money is always integer base units (`bigint` in code, `NUMERIC(78,0)` in the database). Chain reads are HTTP polling
(Aevum has no WebSocket endpoint) and `eth_getLogs` is chunked at 1,000 blocks. No custom smart contract is needed:
payments are direct ERC-20 transfers, which keeps the trust surface to the token contract itself.

## Tests

| Command | What it covers | Type |
|---|---|---|
| `npm test` | 107 unit and service tests: money, verification, reconciliation engine, payer attribution, payment lifecycle, scanner, exception workflow, demo scenarios, assistant, accounts and workspace isolation | Simulated chain, in-memory Postgres |
| `npm run test:live` | Chain id, token metadata, independent verification of a real transfer (on Windows cmd: `set LIVE_AEVUM=1 && npx vitest run tests/live`) | Live Aevum, read-only |
| `npm run test:pg` | Concurrent cold-start migrations, full scenarios, append-only audit, and the workspace upgrade of a database with existing records, on real Postgres (needs `TEST_PG_URL`) | Real Postgres |
| `npm run test:e2e` | Browser journeys: accounts, private workspaces, demo guide, payables workflow, exception centre, assistant (needs a running server, `BASE=…`) | Local browser |
| `tests/e2e/stage4.ts` | Review & pay UI end to end on an anvil fork of Aevum (setup in [docs/aevum-test.md](docs/aevum-test.md)) | Local fork |
| `npm run verify-tx -- 0x…` | Verify any Aevum transaction from the command line | Live, read-only |

## Limitations

- **Testnet only.** tUSD8 is a test token; nothing here moves real value.
- **Simple accounts.** Email + password with server-side sessions; no email verification, password reset or login rate
  limiting yet. Each sign-up gets a private workspace; the founder picks their own role, teammates get the role in their
  invite, and maker-checker is enforced per person. Demo profiles (Maya, Daniel) and the demo workspace are shared by
  everyone who clicks *Try the demo*.
- Identity is self-asserted: anyone can create a workspace, and nothing stops one person from using two email addresses.
  Maker-checker is enforced per account, and once a workspace has an approver only approvers can invite approvers.
- If two workspaces register the same supplier wallet, an unknown inbound transfer found by a scan is recorded only in the
  first workspace that sees it.
- A registered wallet is an approved destination, not proof of the supplier's legal identity.
- Faucet limits (about 5 tUSD8) keep live invoices small; larger amounts appear only in labelled demo data.

## License

MIT. Chain constants and the 1,000-block log window are adapted from the MIT-licensed
[Aevum Starter Kit](https://github.com/qday-io/aevum-starter-kit); see [NOTICE.md](NOTICE.md).
