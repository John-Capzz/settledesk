# SettleDesk: agent notes

Supplier payment operations and tUSD8 reconciliation on **QDay Aevum Testnet** (chain 44005).
Read `docs/working-state.md` first; it is the source of truth for progress.

## Commands
- `npm run dev`: app on http://localhost:3000 (`/proof` = Stage 2 proof of life)
- `npm test`: unit tests (SIMULATED, no network)
- `npm run test:live`: read-only checks against the real Aevum RPC
- `npm run verify-tx -- 0x<hash>`: independently verify any Aevum tx
- `npm run test:pg` (with `TEST_PG_URL`): real-Postgres integration tests
- `npm run test:e2e` (with a running server and `BASE`): browser journeys; `tests/e2e/stage4.ts` needs the anvil fork (docs/aevum-test.md)
- `npx tsc --noEmit` and `npx next build` before claiming anything builds

## Rules
- Next.js 16 (Turbopack, async `params`). Read `node_modules/next/dist/docs/` before using unfamiliar APIs.
- Money is `bigint` base units (6 decimals). Never `Number`/float for amounts.
- A tx hash is not proof. Only `lib/chain/verify.ts` evidence (receipt success + tUSD8 Transfer logs) counts.
- Timeouts and RPC errors are *unknown*, never *failed*. Only a reverted receipt is failed.
- Business logic goes in `src/features/*`, not in page components.
- Audit log is append-only. No code path updates or deletes it.
- AI assistant tools are read-only. It must never pay, approve, change wallets, refund or mark paid.
- No private keys, seeds or `.env` contents in code, logs or docs.
- Contracts (if any) compile with `evm_version = "shanghai"`. `eth_getLogs`: chunk at ≤1,000 blocks. No WebSocket.
- Never write a tx hash into docs unless `verify-tx` confirmed it on-chain.
- Update `docs/working-state.md` at the end of each stage.
