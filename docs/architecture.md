# Architecture

A modular monolith: one Next.js (App Router) app with server-side services and a Postgres database.
The browser wallet signs; the server never holds keys.

```
Browser                               Server (Next.js route handlers / server actions)          External
───────                               ───────────────────────────────────────────────          ────────
Pages (UI only) ──calls──▶ features/*/service.ts ──▶ lib/database (Postgres: PGlite | Supabase)
wagmi + injected wallet               features/payments    ──▶ lib/chain/verify ──HTTP poll──▶ Aevum RPC
  └─ tUSD8.transfer() ──────────────────────────────────────────────────────────────────────▶ Aevum
                                      features/reconciliation (pure rules engine)
                                      features/exceptions
                                      features/assistant (read-only tools; rules engine | Claude) ─▶ Anthropic API (optional)
                                      features/audit (append-only)
```

## Payment lifecycle

1. **Supplier** registered, **approved wallet** recorded (audit entry; wallet changes require an explicit action plus a reason).
2. **Invoice** created (amount in base units), submitted, then **approved** by a human (approval record).
3. **Pre-flight** (client and server): chain id 44005, token = tUSD8, recipient = supplier's current approved wallet,
   amount ≤ outstanding, invoice not already settled, wallet balance sufficient.
4. Server creates a **payment attempt** (`initiated`) *before* the wallet prompt.
5. Wallet signs `tUSD8.transfer(recipient, amount)`. The hash is attached to the attempt (`submitted`).
6. **Verifier** (`lib/chain/verify.ts`) polls the receipt independently: `pending | confirming | confirmed | reverted | not_found | rpc_error`.
7. On `confirmed`, the Transfer events are stored as **verified transfers** (unique `(chain_id, tx_hash, log_index)`, so idempotent).
8. **Reconciliation** (pure function) compares verified transfers with the invoice and prior settled amounts and returns
   `exact | partial | overpayment | duplicate | wrong_recipient | wrong_token | reverted | unmatched`.
9. Invoice status and balance are derived from reconciled amounts; **exceptions** are opened for anything that isn't exact.
10. Every step writes an **audit log** row.

## Sync recovery and unmatched transfers

A **scanner** reads tUSD8 Transfer logs into approved supplier wallets (chunked at 1,000 blocks).
- A transfer whose tx hash belongs to an attempt the app never finalised (for example, the browser closed) → state recovered
  from chain evidence, plus an `application_sync_failure` exception for the record.
- A transfer with no attempt at all → `unmatched_transfer` exception for manual review.

## Modules

| Path | Responsibility |
|---|---|
| `src/lib/chain` | Aevum config, RPC client (retry/backoff), receipt verification, chunked log scanning |
| `src/lib/database` | Connection (PGlite or `DATABASE_URL`), migrations |
| `src/lib/money.ts` | Exact base-unit conversion and formatting |
| `src/features/suppliers` | Supplier and approved-wallet services |
| `src/features/invoices` | Invoices, approvals, derived balances |
| `src/features/payments` | Payment attempts, pre-flight validation, verification orchestration |
| `src/features/reconciliation` | Deterministic matching rules (pure, unit-tested), idempotent ingestion, chain scanner (sync recovery, unmatched) |
| `src/features/demo` | Labelled demo exception scenarios run through the real services on a fixture chain |
| `src/features/overview` | Dashboard figures and the guided demo journey |
| `src/features/exceptions` | Exception creation, status workflow, notes |
| `src/features/audit` | Append-only audit log |
| `src/features/assistant` | Seven read-only tools, a deterministic rules provider, and an optional Claude provider (falls back to rules) |

## Trust boundaries

- The wallet's tx hash is a claim; only the RPC receipt is evidence.
- A registered wallet is an approved destination, not proof of legal identity.
- The AI has read-only tools. It cannot pay, approve, change wallets, refund or override reconciliation.
- Audit logs: no UPDATE/DELETE paths in the app; a DB trigger rejects updates and deletes.
