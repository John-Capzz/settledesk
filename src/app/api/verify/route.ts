import { NextResponse } from "next/server";
import { aevumClient } from "@/lib/chain/client";
import { TX_HASH_RE, verifyTransaction } from "@/lib/chain/verify";

/** GET /api/verify?hash=0x... : server-side, independent read of Aevum. Read-only. */
export async function GET(req: Request) {
  const hash = new URL(req.url).searchParams.get("hash") ?? "";
  if (!TX_HASH_RE.test(hash)) return NextResponse.json({ error: "Invalid transaction hash" }, { status: 400 });
  const evidence = await verifyTransaction(aevumClient(), hash);
  return NextResponse.json(evidence, { headers: { "cache-control": "no-store" } });
}
