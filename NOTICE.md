# Third-party notices

SettleDesk is MIT licensed (see [LICENSE](LICENSE)).

## Code adapted from the Aevum Starter Kit

`src/lib/chain/aevum.ts` adapts the chain definition, tUSD8 constants, ERC-20 ABI and the
1,000-block `eth_getLogs` limit from [qday-io/aevum-starter-kit](https://github.com/qday-io/aevum-starter-kit)
(commit `e87bcff`, files `packages/aevum/src/chain.ts` and `contracts.ts`).

> MIT License. Copyright (c) 2026 PQA Labs.

The chunked log scan in `src/features/reconciliation/scanner.ts` follows the same kit's `logs.ts` (≤1,000-block windows).

## Dependencies

Installed from npm, each under its own license: next, react, react-dom, viem, wagmi,
@tanstack/react-query, zod, @electric-sql/pglite, postgres, @anthropic-ai/sdk, tailwindcss (all MIT or Apache-2.0).
Run `npx license-checker --summary` for the full list.
