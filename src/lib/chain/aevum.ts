/**
 * QDay Aevum testnet configuration.
 *
 * Adapted from qday-io/aevum-starter-kit (packages/aevum/src/chain.ts, contracts.ts),
 * MIT License, Copyright (c) 2026 PQA Labs. See NOTICE.md.
 *
 * Values verified 2026-12-10 against the QDay wiki and live RPC reads (see docs/aevum-test.md):
 *  - eth_chainId = 0xabe5 (44005)
 *  - tUSD8 decimals() = 6, symbol() = "tUSD8"
 *
 * Aevum differences from Ethereum:
 *  - Shanghai EVM (no MCOPY / TSTORE / blobs).
 *  - eth_getLogs: documented limit of 1,000 blocks per call. Always chunk.
 *  - No WebSocket RPC. Poll over HTTPS.
 */
import { defineChain, parseAbi, type Address } from "viem";

export const AEVUM_CHAIN_ID = 44005;
export const AEVUM_RPC_URL = process.env.NEXT_PUBLIC_AEVUM_RPC_URL || "https://rpc-test.qday.info";
export const AEVUM_EXPLORER_URL = "https://explorer-test.qday.info";

export const aevumTestnet = defineChain({
  id: AEVUM_CHAIN_ID,
  name: "QDay Aevum Testnet",
  nativeCurrency: { name: "Test QDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: { default: { http: [AEVUM_RPC_URL] } },
  blockExplorers: { default: { name: "Aevum Explorer", url: AEVUM_EXPLORER_URL } },
  contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
  testnet: true,
});

/** tUSD8: USDC-style (FiatTokenV2 behind a proxy), 6 decimals. */
export const TUSD8_ADDRESS: Address = "0x456569838f1d43009A91ebA4263147Afd7233483";
export const TUSD8_DECIMALS = 6;
export const TUSD8_SYMBOL = "tUSD8";

/** Largest block range for a single eth_getLogs call on Aevum (documented). */
export const MAX_LOG_RANGE = 1000n;

/**
 * Blocks on top of the receipt's block before we treat a transfer as confirmed.
 * Aevum produces a block roughly every 1.9 s (measured), so 3 is about 6 seconds.
 */
export const MIN_CONFIRMATIONS = BigInt(process.env.MIN_CONFIRMATIONS ?? "3");

export const erc20Abi = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address) view returns (uint256)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
]);

export const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef" as const;

export const links = {
  faucet: "https://faucet.qday.info/en",
  tx: (hash: string) => `${AEVUM_EXPLORER_URL}/tx/${hash}`,
  address: (addr: string) => `${AEVUM_EXPLORER_URL}/address/${addr}`,
};
