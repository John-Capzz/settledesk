# Aevum integration evidence

Everything here was observed directly, not copied from docs, unless marked **(docs)**.
Test types: **SIMULATED** = fake chain reader, **LOCAL** = local build/server, **LIVE** = real Aevum testnet RPC.

## Network verification (LIVE, 2026-12-10)

| Check | Method | Result |
|---|---|---|
| Chain ID | `eth_chainId` on https://rpc-test.qday.info | `0xabe5` = **44005** ✓ |
| tUSD8 contract exists | `eth_getCode` at `0x4565…3483` | Proxy bytecode (upgradeable, `upgradeTo` selector present) ✓ |
| tUSD8 decimals | `decimals()` | **6** ✓ |
| tUSD8 symbol / name | `symbol()`, `name()` | `"tUSD8"` / `"tUSD8"` ✓ |
| tUSD8 total supply | `totalSupply()` | 3,226,000.000000 tUSD8 (at block ~5,335,000) |
| Gas price | `eth_gasPrice` | 1 gwei (base fee 7 wei) |
| Block time | timestamps 100 blocks apart | ~1.9 s per block |
| WebSocket | HTTP Upgrade to rpc-test.qday.info | HTTP 200, no upgrade → **no WebSocket**. Poll over HTTPS. |
| `eth_getLogs` range | 1,000- and 1,001-block windows | Both answered on 2026-12-10. Docs (starter kit) state a 1,000-block limit, so SettleDesk chunks at 1,000. |
| EVM version | (docs) starter kit README / foundry.toml | Shanghai. No Cancun opcodes. |

Official values cross-checked with the QDay wiki (network-configuration, tokens) and the
challenge page; no contradictions found.

## Independent verification of a real transfer (LIVE)

`npm run verify-tx -- 0x6d89545498979882f30ce9ab845cae7f922be79e3247526ce0c4e987e2852909`

A third-party transaction at block 5,334,032 (not ours). The verifier read the receipt,
reported `status: confirmed`, and parsed 9 tUSD8 `Transfer` events. The transaction's sender
(`0x4d67…5Ba2`) differs from several transfers' `from`, which is why reconciliation matches on
Transfer events and not on `tx.from`.

Automated: `npm run test:live` → 4/4 passed (chain id, token metadata, real transfer verified, unknown hash = `not_found`).

## SettleDesk's own payments (LIVE)

| # | Purpose | Tx hash | Verified status | Notes |
|---|---|---|---|---|
| 1 | Stage 2 proof-of-life transfer (builder's wallet, direct `tUSD8.transfer`) | [`0x7d87f154…9704`](https://explorer-test.qday.info/tx/0x7d87f154183d032d9b3768dbf1294ff839c877ecdc2ca230fb855cb839719704) | **confirmed** (block 5,335,802; 55 confirmations at check, 2026-12-10T04:59Z) | One Transfer log: `0x2E802a6216eE91624868F0C660156662ab223a14` → `0xDe862cE5e397c95D35d0aCb395538ee9b53f760C`, 10000 base units = 0.01 tUSD8. `tx.to` = tUSD8 contract. |

Nothing in this table is filled in until the transaction exists on-chain and `verify-tx` confirms it.

## Faucet limits (affects demo amounts)

- Discord `/faucet`: 1 tQDAY + 5 tUSD8, once per account/address **(docs)**.
- Web faucet https://faucet.qday.info/en **(docs)**.

So live demo invoices are sized in single-digit tUSD8 (e.g. 2.50 tUSD8), not 2,500.
The challenge scenario (Apex Imports pays GlobalParts Ltd, INV-2026-001) is not seeded: the builder creates it
in the app and pays a scaled amount live, so the full flow is proven on-chain.

## Local fork E2E (LOCAL FORK, not live evidence)

`tests/e2e/stage4.ts` drives the real "Review & pay" UI in Chromium against an anvil fork of Aevum
(`--fork-url https://rpc-test.qday.info --hardfork shanghai --chain-id 44005`), which runs the **real tUSD8
contract and state**. A mock EIP-1193 wallet forwards to the fork with anvil account impersonation; no private
key exists. A fork-only payer is funded by impersonating tUSD8's master minter (as the starter kit's `make deal`).

Result 2026-12-10: **14/14 steps pass**: not connected → blocked; wrong network (chain 1) → switch offered → switched;
exact payment confirmed → reconciled exact → invoice Paid; deliberate 1.00 of 2.50 → partial → Partially paid (1.50 due);
wallet rejection → attempt cancelled, nothing sent; forced on-chain revert (transfer amount above balance, fixed gas) →
receipt reverted → failed attempt recorded, invoice still payable; Reconciliation and Payments pages list all of it.

Fork transaction hashes are not Aevum testnet transactions and are never listed as evidence.

Re-run 2026-12-10 after the Stage 5 redesign: **14/14 pass** (the script now impersonates the fork payer itself).
On the same fork, the Stage 5 scanner read 2 tUSD8 transfers into supplier wallets, both already known (no duplicates created).

## Live read-only scan (Stage 5)
"Scan Aevum now" against https://rpc-test.qday.info: scanned blocks 5,337,227–5,337,439 (chunked `eth_getLogs`
on the tUSD8 Transfer event, filtered to registered supplier wallets), 0 transfers. Read-only; no transaction sent.

## Production deployment (LIVE, 2026-12-10)

https://settledesk-five.vercel.app (Vercel + Supabase Postgres, `GROQ_API_KEY` set).
`tests/e2e/smoke-prod.ts` → **12/12**: every page renders; `/api/verify` confirms the proof tx (block 5,335,802), returns
`not_found` for an unknown hash and 400 for a malformed one; "Scan Aevum now" completes against live Aevum; the assistant
answers via Groq (`openai/gpt-oss-120b`); action requests get the deterministic refusal; no client-side errors.
Labelled demo exception scenarios loaded once on production (Exceptions → Load demo scenarios).
Live in-app payments (LIVE, 2026-12-10, signed in the builder's browser wallet on https://settledesk-five.vercel.app).
Both confirmed independently with `npm run verify-tx` on 2026-12-10 19:18 UTC:

| Invoice | Tx | Block | Transfer (tUSD8 log) | SettleDesk result |
|---|---|---|---|---|
| INV-2026-002, 0.30 tUSD8 | `0xcbf86475f0a292565ee705b1282f5eca37fe69ea333912d062e4b54988213049` | 5,360,853 | 0.30 tUSD8, `0x2E80…3a14` → `0xDe86…760C` (approved wallet) | Exact; invoice Paid |
| INV-2026-003, 0.10 tUSD8 | `0x8c76c4881c6ea538e5616752550ba8605a2f9677e22d9c3b88ddc358510471a4` | 5,361,111 | 0.05 tUSD8, same payer → same wallet | Partial; invoice Partially paid, 0.05 due |

INV-2026-001 (created and submitted by the approver profile, so maker-checker blocked approval) was cancelled before these.

## Final-audit re-verification (LIVE, read-only, 2026-12-10 ~21:03 UTC)

`npm run verify-tx` on all three SettleDesk transactions, after the payer-attribution fix (D21):

| Tx | Status | Block | Confirmations at check | tUSD8 Transfer event (from → to, amount) | Event `from` = attempt payer |
|---|---|---|---|---|---|
| `0x7d87f154…9704` (proof of life) | confirmed | 5,335,802 | 28,477 | `0x2E80…3a14` → `0xDe86…760C`, 0.01 | n/a (not an app payment) |
| `0xcbf86475…3049` (INV-2026-002) | confirmed | 5,360,853 | 3,426 | `0x2E80…3a14` → `0xDe86…760C`, 0.30 | yes |
| `0x8c76c488…71a4` (INV-2026-003) | confirmed | 5,361,111 | 3,168 | `0x2E80…3a14` → `0xDe86…760C`, 0.05 | yes |

So both in-app payments still reconcile the same way under the stricter attribution rule.

`test:live`: first run 3/4: "not_found for an unknown hash" timed out because the RPC did not answer
`eth_getTransactionByHash` for that hash within 30 s (measured with curl; the receipt call answered `null` in ~1 s).
SettleDesk reported it as `rpc_error` (unknown) after ~87 s. The lookup is now capped at 12 s (D24). Re-run minutes later,
when the RPC answered normally again: **4/4 passed**.

Local fork re-run after the fix (LOCAL FORK, not live evidence): stage4 **14/14**.

