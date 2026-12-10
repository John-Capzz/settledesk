import { NextResponse } from "next/server";
import { db } from "@/lib/database/db";
import { aevumClient } from "@/lib/chain/client";
import { DomainError } from "@/lib/errors";
import { getAttempt, processAttempt } from "@/features/payments/service";
import { sessionUser } from "@/lib/actor-server";

/**
 * POST /api/payments/:id/verify : independently verify an attempt on Aevum and reconcile it.
 * Idempotent; the browser polls this after the wallet returns a hash.
 */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    // Only someone signed in to the attempt's workspace can trigger or read its verification.
    const actor = await sessionUser();
    if (!actor || actor.role === "supplier") return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    const d = await db();
    if (!(await getAttempt(d, id, actor.workspaceId ?? null))) throw new DomainError("Payment attempt not found.", "not_found");
    const r = await processAttempt(d, aevumClient(), id);
    return NextResponse.json(
      { status: r.status, outcomes: r.outcomes, explanation: r.explanation ?? null, evidence: r.evidence ?? null },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (e) {
    if (e instanceof DomainError) return NextResponse.json({ error: e.message }, { status: e.code === "not_found" ? 404 : 400 });
    console.error("[verify]", e);
    return NextResponse.json({ error: "Verification failed to run. Status unknown, not failed." }, { status: 500 });
  }
}
