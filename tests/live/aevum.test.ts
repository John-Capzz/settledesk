/**
 * LIVE AEVUM: read-only checks against https://rpc-test.qday.info. Run with `npm run test:live`.
 * Skipped unless LIVE_AEVUM=1. Spends nothing.
 */
import { describe, expect, it } from "vitest";
import { aevumClient } from "@/lib/chain/client";
import { verifyTransaction } from "@/lib/chain/verify";
import { erc20Abi, TUSD8_ADDRESS } from "@/lib/chain/aevum";

// A real, third-party tUSD8 transfer observed on Aevum testnet at block 5,334,032 (found 2026-12-10).
const KNOWN_TX = "0x6d89545498979882f30ce9ab845cae7f922be79e3247526ce0c4e987e2852909";
const live = process.env.LIVE_AEVUM === "1";

describe.skipIf(!live)("live Aevum testnet", () => {
  it("chain id is 44005", async () => {
    expect(await aevumClient().getChainId()).toBe(44005);
  });
  it("tUSD8 metadata matches config", async () => {
    const c = aevumClient();
    expect(await c.readContract({ address: TUSD8_ADDRESS, abi: erc20Abi, functionName: "decimals" })).toBe(6);
    expect(await c.readContract({ address: TUSD8_ADDRESS, abi: erc20Abi, functionName: "symbol" })).toBe("tUSD8");
  });
  it("independently verifies a real tUSD8 transfer", async () => {
    const ev = await verifyTransaction(aevumClient(), KNOWN_TX);
    expect(ev.status).toBe("confirmed");
    expect(ev.transfers.length).toBeGreaterThan(0);
    expect(ev.transfers[0]!.from).toBe("0x96fbA1848827d089FC6586b461D083Ee4C9a6220");
  });
  it("reports not_found for a hash that does not exist", async () => {
    const ev = await verifyTransaction(aevumClient(), "0x" + "00".repeat(31) + "01");
    expect(ev.status).toBe("not_found");
  });
});
