"use server";

/**
 * Server actions: thin adapters from forms to feature services. No business logic here.
 * Every mutation goes through a service that validates, enforces roles and writes the audit trail.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { payerActor, sessionUser, startSession, stopSession } from "@/lib/actor-server";
import { createSupplierInvite, demoProfile, logIn, signUp, createTeamInvite } from "@/features/auth/service";
import { db } from "@/lib/database/db";
import { DomainError } from "@/lib/errors";
import { changeWallet, createSupplier, registerWallet, updateSupplier } from "@/features/suppliers/service";
import { approveInvoice, cancelInvoice, createInvoice, rejectInvoice, submitForApproval } from "@/features/invoices/service";
import { attachTxHash, cancelAttempt, getAttempt, preparePayment, processAttempt, type PaymentPlan } from "@/features/payments/service";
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

// ── Accounts ────────────────────────────────────────────────────────────────

export async function signUpAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  let dest = "/dashboard";
  try {
    const a = await signUp(await db(), { name: str(f, "name"), email: str(f, "email"), password: str(f, "password"), role: str(f, "role"), invite: str(f, "invite"), company: str(f, "company") });
    await startSession(a.id);
    if (a.role === "supplier") dest = "/portal";
  } catch (e) {
    if (e instanceof DomainError) return { error: e.message };
    console.error("[signUp]", e);
    return { error: "Could not create the account. Please try again." };
  }
  redirect(dest);
}

export async function logInAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  let dest = "/dashboard";
  try {
    const a = await logIn(await db(), { email: str(f, "email"), password: str(f, "password") });
    await startSession(a.id);
    if (a.role === "supplier") dest = "/portal";
  } catch (e) {
    if (e instanceof DomainError) return { error: e.message };
    console.error("[logIn]", e);
    return { error: "Could not log in. Please try again." };
  }
  redirect(dest);
}

export async function logOutAction() {
  await stopSession();
  redirect("/");
}

/** "Try the demo": sign in as a seeded demo profile (no password). Demo users can hop between the two. */
export async function demoAction(f: FormData) {
  const role = str(f, "role") === "approver" ? "approver" : "operator";
  const me = await sessionUser();
  if (me && !me.isDemo) redirect("/dashboard"); // never replace a real account's session from here
  const back = str(f, "back");
  const p = await demoProfile(await db(), role);
  await stopSession();
  await startSession(p.id);
  revalidatePath("/", "layout");
  redirect(back && back.startsWith("/") && !back.startsWith("//") ? back : "/dashboard");
}

export async function createSupplierInviteAction(_: ActionResult & { link?: string }, f: FormData): Promise<ActionResult & { link?: string }> {
  try {
    const token = await createSupplierInvite(await db(), await payerActor(), str(f, "supplierId") ?? "");
    return { ok: "Invite link created. Copy it now; it is shown only once.", link: `/signup?invite=${token}` };
  } catch (e) {
    if (e instanceof DomainError) return { error: e.message };
    console.error("[invite]", e);
    return { error: "Could not create the invite." };
  }
}

export async function createTeamInviteAction(_: ActionResult & { link?: string }, f: FormData): Promise<ActionResult & { link?: string }> {
  try {
    const token = await createTeamInvite(await db(), await payerActor(), str(f, "role"));
    return { ok: "Invite link created. Copy it now; it is shown only once.", link: `/signup?invite=${token}` };
  } catch (e) {
    if (e instanceof DomainError) return { error: e.message };
    console.error("[team invite]", e);
    return { error: "Could not create the invite." };
  }
}

export async function createSupplierAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  let id = "";
  const r = await run(async () => {
    const s = await createSupplier(await db(), await payerActor(), {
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
    updateSupplier(await db(), await payerActor(), str(f, "id") ?? "", {
      name: str(f, "name"), contactName: str(f, "contactName"), contactEmail: str(f, "contactEmail"), country: str(f, "country"),
    }), "Supplier details saved.");
}

export async function registerWalletAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => registerWallet(await db(), await payerActor(), str(f, "supplierId") ?? "", str(f, "address"), str(f, "note")),
    "Wallet registered as the approved payment destination.");
}

export async function changeWalletAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  let msg = "Wallet changed.";
  const r = await run(async () => {
    const res = await changeWallet(await db(), await payerActor(), str(f, "supplierId") ?? "", str(f, "address"), str(f, "reason") ?? "");
    if (res.reopenedInvoices.length) msg += ` Re-approval now required for: ${res.reopenedInvoices.join(", ")}.`;
  });
  return r.error ? r : { ok: msg };
}

export async function createInvoiceAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  let id = "";
  const r = await run(async () => {
    const inv = await createInvoice(await db(), await payerActor(), {
      supplierId: str(f, "supplierId"), reference: str(f, "reference"), description: str(f, "description"),
      amount: str(f, "amount"), dueDate: str(f, "dueDate"), documentName: str(f, "documentName"),
    });
    id = inv.id;
  });
  if (r.error) return r;
  redirect(`/invoices/${id}`);
}

export async function submitInvoiceAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => submitForApproval(await db(), await payerActor(), str(f, "id") ?? ""), "Submitted for approval.");
}

export async function approveInvoiceAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => approveInvoice(await db(), await payerActor(), str(f, "id") ?? "", str(f, "note")), "Approved for payment.");
}

export async function rejectInvoiceAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => rejectInvoice(await db(), await payerActor(), str(f, "id") ?? "", str(f, "note") ?? ""), "Returned to draft.");
}

export async function cancelInvoiceAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => cancelInvoice(await db(), await payerActor(), str(f, "id") ?? "", str(f, "reason") ?? ""), "Invoice cancelled.");
}

// ── Payments ────────────────────────────────────────────────────────────────

export async function preparePaymentAction(invoiceId: string, payer: string, amount?: string): Promise<{ plan?: PaymentPlan; error?: string }> {
  try {
    return { plan: await preparePayment(await db(), await payerActor(), invoiceId, { payer, amount }) };
  } catch (e) {
    if (e instanceof DomainError) return { error: e.message };
    console.error("[preparePayment]", e);
    return { error: "Could not start the payment. Nothing was sent." };
  }
}

export async function attachTxHashAction(attemptId: string, txHash: string): Promise<ActionResult> {
  return run(async () => attachTxHash(await db(), await payerActor(), attemptId, txHash));
}

export async function cancelAttemptAction(attemptId: string, reason: string): Promise<ActionResult> {
  return run(async () => cancelAttempt(await db(), await payerActor(), attemptId, reason));
}

export async function recheckAttemptAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  let msg = "";
  const r = await run(async () => {
    const d = await db();
    const id = str(f, "attemptId") ?? "";
    if (!(await getAttempt(d, id, (await payerActor()).workspaceId ?? null))) throw new DomainError("Payment attempt not found.", "not_found");
    const res = await processAttempt(d, aevumClient(), id);
    msg = `Checked on Aevum: ${res.status}${res.outcomes.length ? ` (${res.outcomes.join(", ")})` : ""}. ${res.explanation ?? ""}`;
  });
  return r.error ? r : { ok: msg };
}

// ── Exceptions ──────────────────────────────────────────────────────────────

export async function changeExceptionStatusAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const to = str(f, "to") as ExceptionStatus;
  return run(async () => changeExceptionStatus(await db(), await payerActor(), str(f, "id") ?? "", to, str(f, "note") ?? ""),
    `Status changed to ${to?.replace(/_/g, " ")}.`);
}

export async function addExceptionNoteAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => addExceptionNote(await db(), await payerActor(), str(f, "id") ?? "", str(f, "note") ?? ""), "Note added.");
}

/** Read-only chain scan: finds tUSD8 that reached supplier wallets but is not yet known to SettleDesk. */
export async function scanAevumAction(_: ActionResult): Promise<ActionResult> {
  let msg = "";
  const r = await run(async () => {
    const actor = await payerActor();
    const rep = await scanSupplierTransfers(await db(), chainLogReader(aevumClient()), { actor, workspaceId: actor.workspaceId });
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
  const r = await run(async () => {
    if (!(await payerActor()).isDemo) throw new DomainError("Demo scenarios load only in the demo workspace (Try the demo).", "forbidden");
    n = (await loadDemoScenarios(await db())).length;
  });
  return r.error ? r : { ok: `Loaded ${n} labelled demo scenarios.` };
}
