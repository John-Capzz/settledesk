/**
 * READ-ONLY assistant tools. Every tool only reads application records or the chain; none can pay, approve,
 * change wallets, resolve exceptions, refund or mark anything paid. Both providers (rules and Claude) use these.
 * Amounts are returned already formatted as tUSD8 so no model has to do base-unit arithmetic.
 */
import { z } from "zod";
import type { Queryable } from "@/lib/database/driver";
import { formatToken } from "@/lib/money";
import { MIN_CONFIRMATIONS } from "@/lib/chain/aevum";
import { TX_HASH_RE, verifyTransaction, type ChainReader } from "@/lib/chain/verify";
import { getOverview } from "@/features/overview/service";
import { findInvoiceByReference, listApprovals, listInvoices, outstanding, type Invoice } from "@/features/invoices/service";
import { listAttempts, type PaymentAttemptRow } from "@/features/payments/queries";
import { getException, listExceptions, listNotes, type ExceptionRow } from "@/features/exceptions/service";
import { listReconciliation } from "@/features/reconciliation/queries";
import { listSuppliers } from "@/features/suppliers/service";
import { BLOCKING_EXCEPTIONS } from "@/features/reconciliation/engine";

export interface ToolContext {
  q: Queryable;
  /** The asker's workspace: every tool reads only this workspace (null = all, tests only). */
  ws: string | null;
  /** Chain reader for verify_transaction. Absent in tests that never touch the chain. */
  chain?: ChainReader;
}

export interface AssistantTool<I = unknown> {
  name: string;
  description: string;
  /** JSON Schema for the input (strict-compatible: additionalProperties false, all properties required). */
  inputSchema: { type: "object"; properties: Record<string, unknown>; required: string[]; additionalProperties: false };
  parse: (input: unknown) => I;
  run: (ctx: ToolContext, input: I) => Promise<unknown>;
}

const OPEN = ["open", "investigating", "awaiting_action"];
const tok = (v: string | bigint | null | undefined) => (v === null || v === undefined ? null : formatToken(v));
const OPEN_INVOICE_STATUSES = ["draft", "awaiting_approval", "approved", "awaiting_payment", "partially_paid", "exception"];

/** Deterministic explanation of where an invoice stands and what a human should do next. */
export function diagnoseInvoice(inv: Invoice, attempts: PaymentAttemptRow[], exceptions: ExceptionRow[], approvalsCount: number): { summary: string; nextStep: string } {
  const owed = outstanding(inv);
  const latest = attempts[0];
  const openExc = exceptions.filter((e) => OPEN.includes(e.status));
  const blocking = openExc.filter((e) => BLOCKING_EXCEPTIONS.includes(e.type));
  switch (inv.status) {
    case "draft":
      return { summary: `${inv.reference} is a draft. It has not been submitted for approval, so it cannot be paid or reconciled yet.`, nextStep: "An operator submits it for approval from the invoice page." };
    case "awaiting_approval":
      return {
        summary: approvalsCount > 0
          ? `${inv.reference} is awaiting approval again. It was approved before, but the supplier's approved wallet changed, so the earlier approval no longer applies.`
          : `${inv.reference} is awaiting approval. Nothing can be paid until an approver (a different person from the creator) approves it.`,
        nextStep: "An approver reviews and approves or rejects it on the invoice page.",
      };
    case "cancelled":
      return { summary: `${inv.reference} was cancelled. It will not be paid or reconciled.`, nextStep: "None." };
    case "paid":
      return {
        summary: `${inv.reference} is paid: ${formatToken(inv.settled_amount)} has been verified on Aevum and reconciled against ${formatToken(inv.amount)}.${exceptions.length ? ` It had ${exceptions.length} exception(s), all resolved or closed.` : ""}`,
        nextStep: "None. The verified transaction is listed on the invoice page.",
      };
    case "partially_paid":
      return {
        summary: `${inv.reference} is partially paid: ${formatToken(inv.settled_amount)} verified of ${formatToken(inv.amount)}; ${formatToken(owed)} is still outstanding.`,
        nextStep: "Confirm with the payer whether the shortfall is intentional. If not, pay the remaining amount from the invoice's Review & pay page.",
      };
    case "exception":
      return {
        summary: `${inv.reference} is not counted as paid because ${blocking.length || openExc.length} exception(s) need a human decision: ${(blocking.length ? blocking : openExc).map((e) => `${e.reference} (${e.type.replace(/_/g, " ")})`).join(", ")}. Verified so far: ${formatToken(inv.settled_amount)} of ${formatToken(inv.amount)}.`,
        nextStep: blocking.length ? "An approver reviews the evidence in the Exception centre and resolves it with a written note." : "Review the exception in the Exception centre.",
      };
    case "awaiting_payment":
    case "approved": {
      if (!latest || latest.status === "cancelled") {
        return {
          summary: inv.status === "approved"
            ? `${inv.reference} is approved but no payment has been sent${latest ? " (the last attempt was cancelled before anything was signed)" : ""}. ${formatToken(owed)} is outstanding.`
            : `${inv.reference} is waiting for payment verification.`,
          nextStep: "An operator uses Review & pay on the invoice to send tUSD8 from their own wallet.",
        };
      }
      const s = latest.status;
      const hash = latest.tx_hash ? ` (tx ${latest.tx_hash})` : "";
      if (s === "initiated") return { summary: `A payment of ${formatToken(latest.amount)} was started for ${inv.reference}, but SettleDesk never received a transaction hash from the wallet. It is not confirmed.`, nextStep: "If the wallet actually sent it, run 'Scan Aevum now' in the Exception centre: it recovers the payment from chain evidence. Otherwise cancel and pay again." };
      if (s === "submitted" || s === "confirming") return { summary: `A payment of ${formatToken(latest.amount)}${hash} was sent and is waiting for ${MIN_CONFIRMATIONS} confirmations on Aevum. It is not reconciled until then. Pending is not failed.`, nextStep: "Wait a few seconds and use Re-check on the Payments page." };
      if (s === "not_found") return { summary: `The transaction${hash} for ${inv.reference} cannot be found on Aevum yet. Its status is unknown, not failed: it may still be pending or may never have been broadcast.`, nextStep: "Re-check it on the Payments page. Do not pay again until you are sure it was not broadcast, or you risk a duplicate payment." };
      if (s === "reverted") return { summary: `The last payment${hash} for ${inv.reference} reverted on-chain, so no tUSD8 moved. ${formatToken(owed)} is still outstanding.`, nextStep: "Check the payer's tUSD8 balance and gas, then start a new payment from the invoice." };
      if (s === "rpc_error") return { summary: `SettleDesk could not reach Aevum reliably when checking${hash}. The status is unknown, not failed.`, nextStep: "Re-check it on the Payments page." };
      return { summary: `${inv.reference} is ${inv.status.replace(/_/g, " ")}; latest payment attempt is ${s.replace(/_/g, " ")}${hash}.`, nextStep: "Open the invoice page for details." };
    }
  }
}

function invoiceSummary(inv: Invoice) {
  return {
    reference: inv.reference, supplier: inv.supplier_name, status: inv.status, amount: tok(inv.amount), verified_settled: tok(inv.settled_amount),
    outstanding: tok(outstanding(inv)), due_date: inv.due_date, demo: inv.is_demo, link: `/invoices/${inv.id}`,
  };
}

function exceptionSummary(e: ExceptionRow) {
  return {
    reference: e.reference, type: e.type, severity: e.severity, status: e.status, title: e.title, description: e.description,
    recommended_action: e.recommended_action, invoice: e.invoice_reference, supplier: e.supplier_name,
    needs_approver_to_resolve: BLOCKING_EXCEPTIONS.includes(e.type), resolution: e.resolution_notes, demo: e.is_demo, link: `/exceptions/${e.reference}`,
  };
}

const empty = z.object({}).strict();
const NO_INPUT = { type: "object" as const, properties: {}, required: [], additionalProperties: false as const };

export const TOOLS: AssistantTool<any>[] = [
  {
    name: "get_overview",
    description: "Totals across all invoices and payments: outstanding payable, verified settled, invoices awaiting approval, payments awaiting confirmation, failed and unknown payments, reconciliation outcome counts, open exceptions, and how many records are demo data.",
    inputSchema: NO_INPUT,
    parse: (i) => empty.parse(i ?? {}),
    async run({ q, ws }) {
      const o = await getOverview(q, ws);
      return { ...o, payable: tok(o.payable), settled: tok(o.settled), note: o.demoRecords ? `${o.demoRecords} invoice(s) are labelled demo data and included in totals.` : undefined };
    },
  },
  {
    name: "get_invoice",
    description: "Everything about one invoice by its reference (e.g. INV-2026-001): status, amounts, approvals, payment attempts with chain status and tx hashes, reconciliation results, exceptions, and a deterministic diagnosis with the next human step. Use this to answer 'why isn't X paid/reconciled'.",
    inputSchema: { type: "object", properties: { reference: { type: "string", description: "Invoice reference, case-insensitive" } }, required: ["reference"], additionalProperties: false },
    parse: (i) => z.object({ reference: z.string().min(1).max(80) }).strict().parse(i),
    async run({ q, ws }, { reference }: { reference: string }) {
      const inv = await findInvoiceByReference(q, reference, ws);
      if (!inv) return { found: false, reference, message: `No invoice with reference ${reference}.` };
      const [approvals, attempts, results, exceptions] = await Promise.all([
        listApprovals(q, inv.id), listAttempts(q, ws, { invoiceId: inv.id }), listReconciliation(q, ws, { invoiceId: inv.id }), listExceptions(q, ws, { invoiceId: inv.id }),
      ]);
      return {
        found: true,
        invoice: invoiceSummary(inv),
        diagnosis: diagnoseInvoice(inv, attempts, exceptions, approvals.length),
        approvals: approvals.map((a) => ({ decision: a.decision, by: a.approver_label, recipient: a.recipient_address, amount: tok(a.amount), note: a.note, at: a.created_at })),
        payment_attempts: attempts.map((a) => ({ status: a.status, amount: tok(a.amount), payer: a.payer_address, recipient: a.recipient_address, tx_hash: a.tx_hash, reconciliation: a.outcome, error: a.error, at: a.created_at })),
        reconciliation: results.map((r) => ({ outcome: r.outcome, received: tok(r.received_amount), applied: tok(r.applied_amount), excess: tok(r.excess_amount), tx_hash: r.tx_hash, explanation: r.explanation })),
        exceptions: exceptions.map(exceptionSummary),
      };
    },
  },
  {
    name: "list_invoices",
    description: "List invoices, optionally filtered to one status. Use status 'open' for every invoice not yet paid or cancelled. Statuses: draft, awaiting_approval, approved, awaiting_payment, partially_paid, paid, exception, cancelled.",
    inputSchema: { type: "object", properties: { status: { type: "string", enum: ["open", "all", "draft", "awaiting_approval", "approved", "awaiting_payment", "partially_paid", "paid", "exception", "cancelled"] } }, required: ["status"], additionalProperties: false },
    parse: (i) => z.object({ status: z.string() }).strict().parse(i),
    async run({ q, ws }, { status }: { status: string }) {
      let rows = await listInvoices(q, ws, ["open", "all"].includes(status) ? {} : { status });
      if (status === "open") rows = rows.filter((r) => OPEN_INVOICE_STATUSES.includes(r.status));
      return { count: rows.length, invoices: rows.slice(0, 50).map((i) => { const { link: _link, ...r } = invoiceSummary(i); return r; }), truncated: rows.length > 50 };
    },
  },
  {
    name: "list_exceptions",
    description: "List payment exceptions (overpayment, partial payment, duplicate, wrong recipient, failed transaction, missing confirmation, sync failure, unmatched transfer), most severe first. status 'open' = still needs a human decision.",
    inputSchema: { type: "object", properties: { status: { type: "string", enum: ["open", "all", "resolved", "closed"] } }, required: ["status"], additionalProperties: false },
    parse: (i) => z.object({ status: z.enum(["open", "all", "resolved", "closed"]) }).strict().parse(i),
    async run({ q, ws }, { status }: { status: string }) {
      const rows = await listExceptions(q, ws, status === "open" ? { open: true } : status === "all" ? {} : { status });
      // Compact rows: full detail is one get_exception call away (keeps free-tier LLM token budgets in reach).
      return { count: rows.length, exceptions: rows.slice(0, 40).map((e) => ({ reference: e.reference, type: e.type, severity: e.severity, status: e.status, title: e.title, invoice: e.invoice_reference, needs_approver_to_resolve: BLOCKING_EXCEPTIONS.includes(e.type), demo: e.is_demo })) };
    },
  },
  {
    name: "get_exception",
    description: "One exception by reference (e.g. EXC-0004): what happened, evidence captured from the chain, recommended action, notes and decisions so far, and whether an approver is needed to resolve it.",
    inputSchema: { type: "object", properties: { reference: { type: "string" } }, required: ["reference"], additionalProperties: false },
    parse: (i) => z.object({ reference: z.string().min(1).max(40) }).strict().parse(i),
    async run({ q, ws }, { reference }: { reference: string }) {
      const e = await getException(q, reference, ws);
      if (!e) return { found: false, reference };
      const notes = await listNotes(q, e.id);
      return { found: true, exception: exceptionSummary(e), evidence: e.evidence, notes: notes.map((n) => ({ by: n.author_label, note: n.body, from: n.status_from, to: n.status_to, at: n.created_at })) };
    },
  },
  {
    name: "list_suppliers",
    description: "Suppliers with their approved Aevum wallet, number of open invoices, outstanding and verified-settled amounts.",
    inputSchema: NO_INPUT,
    parse: (i) => empty.parse(i ?? {}),
    async run({ q, ws }) {
      const rows = await listSuppliers(q, ws);
      return rows.map((s) => ({ name: s.name, country: s.country, wallet: s.wallet_address, open_invoices: s.open_invoices, outstanding: tok(s.outstanding), settled: tok(s.settled), demo: s.is_demo, link: `/suppliers/${s.id}` }));
    },
  },
  {
    name: "verify_transaction",
    description: "Independently read one transaction from Aevum Testnet (chain 44005): receipt status, confirmations and tUSD8 Transfer logs. Also says whether SettleDesk has a payment attempt with this hash. Read-only. Pending or not found is UNKNOWN, never failed.",
    inputSchema: { type: "object", properties: { tx_hash: { type: "string", description: "0x-prefixed 32-byte transaction hash" } }, required: ["tx_hash"], additionalProperties: false },
    parse: (i) => z.object({ tx_hash: z.string().regex(TX_HASH_RE, "Not a transaction hash") }).strict().parse(i),
    async run({ q, ws, chain }, { tx_hash }: { tx_hash: string }) {
      const [known] = await q.query<{ status: string; reference: string; is_demo: boolean }>(
        `select a.status, i.reference, a.is_demo from payment_attempts a join invoices i on i.id = a.invoice_id
         where lower(a.tx_hash) = lower($1) and ($2::uuid is null or a.workspace_id = $2)`, [tx_hash, ws]);
      if (known?.is_demo) return { tx_hash, settledesk: { invoice: known.reference, attempt_status: known.status, demo: true }, chain: "Not checked: this is a synthetic demo fixture hash, not an Aevum transaction." };
      if (!chain) return { tx_hash, settledesk: known ?? null, chain: "Chain reader unavailable." };
      const ev = await verifyTransaction(chain, tx_hash);
      return {
        tx_hash,
        settledesk: known ? { invoice: known.reference, attempt_status: known.status } : "No payment attempt in SettleDesk uses this hash.",
        chain: { status: ev.status, block: ev.blockNumber, confirmations: ev.confirmations, from: ev.txFrom, error: ev.error,
          tusd8_transfers: ev.transfers.map((t) => ({ from: t.from, to: t.to, amount: tok(t.value) })) },
      };
    },
  },
];

export function findTool(name: string) {
  return TOOLS.find((t) => t.name === name);
}

/** Runs a tool with validated input. Errors come back as data, never thrown to the model loop. */
export async function runTool(ctx: ToolContext, name: string, input: unknown): Promise<{ ok: boolean; result: unknown }> {
  const tool = findTool(name);
  if (!tool) return { ok: false, result: { error: `Unknown tool ${name}` } };
  let parsed: unknown;
  try {
    parsed = tool.parse(input);
  } catch (e) {
    return { ok: false, result: { error: `Invalid input: ${e instanceof Error ? e.message : String(e)}` } };
  }
  try {
    return { ok: true, result: await tool.run(ctx, parsed) };
  } catch (e) {
    console.error("[assistant] tool failed", name, e);
    return { ok: false, result: { error: "The lookup failed. No data was changed." } };
  }
}
