import { createPublicClient, http, type PublicClient } from "viem";
import { aevumTestnet } from "./aevum";

/**
 * Server-side read client for Aevum. HTTP only (Aevum has no WebSocket RPC).
 * viem retries failed requests with exponential backoff (retryDelay * 2^attempt).
 */
let cached: PublicClient | undefined;

export function aevumClient(): PublicClient {
  cached ??= createPublicClient({
    chain: aevumTestnet,
    transport: http(undefined, { retryCount: 4, retryDelay: 400, timeout: 15_000 }),
  }) as PublicClient;
  return cached;
}
