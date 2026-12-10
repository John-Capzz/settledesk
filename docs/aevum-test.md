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
The 2,500 tUSD8 Apex Imports invoice exists as **labelled demo data**; a scaled live invoice
proves the same flow on-chain.
