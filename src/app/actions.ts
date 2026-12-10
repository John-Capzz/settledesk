"use server";

/**
 * Server actions: thin adapters from forms to feature services. No business logic here.
 * Every mutation goes through a service that validates, enforces roles and writes the audit trail.
 */
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DEMO_ACTORS } from "@/lib/actor";
import { ACTOR_COOKIE, currentActor } from "@/lib/actor-server";
import { db } from "@/lib/database/db";
import { DomainError } from "@/lib/errors";
import { changeWallet, createSupplier, registerWallet, updateSupplier } from "@/features/suppliers/service";
import { approveInvoice, cancelInvoice, createInvoice, rejectInvoice, submitForApproval } from "@/features/invoices/service";
import { attachTxHash, cancelAttempt, preparePayment, processAttempt, type PaymentPlan } from "@/features/payments/service";
import { aevumClient } from "@/lib/chain/client";
import { addExceptionNote, changeExceptionStatus, type ExceptionStatus } from "@/features/exceptions/service";
import { chainLogReader, scanSupplierTransfers } from "@/features/reconciliation/scanner";
import { loadDemoScenarios } from "@/features/demo/scenarios";

export interface ActionResult {
  error?: string;
  ok?: string;
}

const str = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" ? v : undefined;
};

async function run(fn: () => Promise<unknown>, ok?: string): Promise<ActionResult> {
  try {
    await fn();
    revalidatePath("/", "layout");
    return { ok };
  } catch (e) {
    if (e instanceof DomainError) return { error: e.message };
    console.error("[action] unexpected", e);
    return { error: "Something went wrong. Nothing was changed." };
  }
}

export async function setActor(form: FormData) {
  const id = str(form, "actorId");
  if (DEMO_ACTORS.some((a) => a.id === id)) (await cookies()).set(ACTOR_COOKIE, id!, { path: "/", sameSite: "lax" });
  revalidatePath("/", "layout");
}

export async function createSupplierAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  let id = "";
  const r = await run(async () => {
    const s = await createSupplier(await db(), await currentActor(), {
      name: str(f, "name"), reference: str(f, "reference"), contactName: str(f, "contactName"),
      contactEmail: str(f, "contactEmail"), country: str(f, "country"),
      walletAddress: str(f, "walletAddress"), walletNote: str(f, "walletNote"),
    });
    id = s.id;
  });
  if (r.error) return r;
  redirect(`/suppliers/${id}`);
}

export async function updateSupplierAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () =>
    updateSupplier(await db(), await currentActor(), str(f, "id") ?? "", {
      name: str(f, "name"), contactName: str(f, "contactName"), contactEmail: str(f, "contactEmail"), country: str(f, "country"),
    }), "Supplier details saved.");
}

export async function registerWalletAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => registerWallet(await db(), await currentActor(), str(f, "supplierId") ?? "", str(f, "address"), str(f, "note")),
    "Wallet registered as the approved payment destination.");
}

export async function changeWalletAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  let msg = "Wallet changed.";
  const r = await run(async () => {
    const res = await changeWallet(await db(), await currentActor(), str(f, "supplierId") ?? "", str(f, "address"), str(f, "reason") ?? "");
    if (res.reopenedInvoices.length) msg += ` Re-approval now required for: ${res.reopenedInvoices.join(", ")}.`;
  });
  return r.error ? r : { ok: msg };
}

export async function createInvoiceAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  let id = "";
  const r = await run(async () => {
    const inv = await createInvoice(await db(), await currentActor(), {
      supplierId: str(f, "supplierId"), reference: str(f, "reference"), description: str(f, "description"),
      amount: str(f, "amount"), dueDate: str(f, "dueDate"), documentName: str(f, "documentName"),
    });
    id = inv.id;
  });
  if (r.error) return r;
  redirect(`/invoices/${id}`);
}

export async function submitInvoiceAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => submitForApproval(await db(), await currentActor(), str(f, "id") ?? ""), "Submitted for approval.");
}

export async function approveInvoiceAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => approveInvoice(await db(), await currentActor(), str(f, "id") ?? "", str(f, "note")), "Approved for payment.");
}

export async function rejectInvoiceAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => rejectInvoice(await db(), await currentActor(), str(f, "id") ?? "", str(f, "note") ?? ""), "Returned to draft.");
}

export async function cancelInvoiceAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => cancelInvoice(await db(), await currentActor(), str(f, "id") ?? "", str(f, "reason") ?? ""), "Invoice cancelled.");
}

// ── Payments ────────────────────────────────────────────────────────────────

export async function preparePaymentAction(invoiceId: string, payer: string, amount?: string): Promise<{ plan?: PaymentPlan; error?: string }> {
  try {
    return { plan: await preparePayment(await db(), await currentActor(), invoiceId, { payer, amount }) };
  } catch (e) {
    if (e instanceof DomainError) return { error: e.message };
    console.error("[preparePayment]", e);
    return { error: "Could not start the payment. Nothing was sent." };
  }
}

export async function attachTxHashAction(attemptId: string, txHash: string): Promise<ActionResult> {
  return run(async () => attachTxHash(await db(), await currentActor(), attemptId, txHash));
}

export async function cancelAttemptAction(attemptId: string, reason: string): Promise<ActionResult> {
  return run(async () => cancelAttempt(await db(), await currentActor(), attemptId, reason));
}

export async function recheckAttemptAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  let msg = "";
  const r = await run(async () => {
    const res = await processAttempt(await db(), aevumClient(), str(f, "attemptId") ?? "");
    msg = `Checked on Aevum: ${res.status}${res.outcomes.length ? ` (${res.outcomes.join(", ")})` : ""}. ${res.explanation ?? ""}`;
  });
  return r.error ? r : { ok: msg };
}

// ── Exceptions ──────────────────────────────────────────────────────────────

export async function changeExceptionStatusAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const to = str(f, "to") as ExceptionStatus;
  return run(async () => changeExceptionStatus(await db(), await currentActor(), str(f, "id") ?? "", to, str(f, "note") ?? ""),
    `Status changed to ${to?.replace(/_/g, " ")}.`);
}

export async function addExceptionNoteAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => addExceptionNote(await db(), await currentActor(), str(f, "id") ?? "", str(f, "note") ?? ""), "Note added.");
}

/** Read-only chain scan: finds tUSD8 that reached supplier wallets but is not yet known to SettleDesk. */
export async function scanAevumAction(_: ActionResult): Promise<ActionResult> {
  let msg = "";
  const r = await run(async () => {
    const rep = await scanSupplierTransfers(await db(), chainLogReader(aevumClient()), { actor: await currentActor() });
    msg = rep.skipped
      ? `Nothing to scan: ${rep.skipped}`
      : `Scanned Aevum blocks ${rep.fromBlock}–${rep.toBlock}: ${rep.logs} transfer(s) into supplier wallets, ${rep.alreadyKnown} already known, ` +
        `${rep.attemptsFinalised} payment(s) finalised, ${rep.syncRecovered} recovered, ${rep.unmatched} unmatched.`;
  });
  return r.error ? r : { ok: msg };
}

/** Loads labelled DEMO fixtures for exception types that are hard to reproduce on testnet. Never touches the chain. */
export async function loadDemoScenariosAction(_: ActionResult): Promise<ActionResult> {
  let n = 0;
  const r = await run(async () => { n = (await loadDemoScenarios(await db())).length; });
  return r.error ? r : { ok: `Loaded ${n} labelled demo scenarios.` };
}
