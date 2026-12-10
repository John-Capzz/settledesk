/**
 * Supplier operations and approved payment destinations.
 *
 * Trust note: a registered wallet is an APPROVED PAYMENT DESTINATION, not proof of the supplier's
 * legal identity. Changing it is a privileged, audited action that also forces re-approval of any
 * approved-but-unpaid invoice, because those approvals were given for the old destination.
 */
import { z } from "zod";
import { canApprove, type Actor } from "@/lib/actor";
import type { Db, Queryable } from "@/lib/database/driver";
import { DomainError } from "@/lib/errors";
import { addressSchema, firstIssue, supplierInput } from "@/lib/validation";
import { AEVUM_CHAIN_ID } from "@/lib/chain/aevum";
import { recordAudit } from "@/features/audit/service";

export interface Supplier {
  id: string;
  reference: string;
  name: string;
  contact_name: string | null;
  contact_email: string | null;
  country: string;
  status: "active" | "suspended" | "archived";
  is_demo: boolean;
  workspace_id: string;
  created_at: string;
  updated_at: string;
}

export interface SupplierWallet {
  id: string;
  supplier_id: string;
  address: string;
  chain_id: number;
  network: string;
  status: "active" | "revoked";
  approval_note: string | null;
  approved_by_label: string | null;
  created_at: string;
  revoked_at: string | null;
  revoke_reason: string | null;
}

export interface SupplierListRow extends Supplier {
  wallet_address: string | null;
  open_invoices: number;
  outstanding: string; // base units
  settled: string; // base units
}

function parse<T extends z.ZodTypeAny>(schema: T, input: unknown): z.output<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new DomainError(firstIssue(r.error));
  return r.data;
}

/** ws: the workspace to read (null = every workspace, for system jobs and tests only). */
export async function listSuppliers(q: Queryable, ws: string | null): Promise<SupplierListRow[]> {
  return q.query<SupplierListRow>(`
    select s.*, w.address as wallet_address,
      (select count(*)::int from invoices i where i.supplier_id = s.id and i.status not in ('paid','cancelled')) as open_invoices,
      (select coalesce(sum(greatest(i.amount - i.settled_amount, 0)), 0)::text from invoices i
         where i.supplier_id = s.id and i.status not in ('cancelled','draft')) as outstanding,
      (select coalesce(sum(i.settled_amount), 0)::text from invoices i where i.supplier_id = s.id) as settled
    from suppliers s
    left join supplier_wallets w on w.supplier_id = s.id and w.status = 'active'
    where ($1::uuid is null or s.workspace_id = $1)
    order by s.created_at desc`, [ws]);
}

export async function getSupplier(q: Queryable, id: string, ws: string | null = null): Promise<Supplier | undefined> {
  if (!z.string().uuid().safeParse(id).success) return undefined;
  return (await q.query<Supplier>(`select * from suppliers where id = $1 and ($2::uuid is null or workspace_id = $2)`, [id, ws]))[0];
}

export async function listWallets(q: Queryable, supplierId: string): Promise<SupplierWallet[]> {
  return q.query<SupplierWallet>(
    `select w.*, p.display_name as approved_by_label from supplier_wallets w
     left join profiles p on p.id = w.approved_by
     where w.supplier_id = $1 order by w.created_at desc`,
    [supplierId],
  );
}

export async function activeWallet(q: Queryable, supplierId: string): Promise<SupplierWallet | undefined> {
  return (await q.query<SupplierWallet>(
    `select *, null as approved_by_label from supplier_wallets where supplier_id = $1 and status = 'active'`,
    [supplierId],
  ))[0];
}

async function nextSupplierRef(q: Queryable, ws: string): Promise<string> {
  const [r] = await q.query<{ n: number }>(`select count(*)::int + 1 as n from suppliers where workspace_id = $1`, [ws]);
  return `SUP-${String(r?.n ?? 1).padStart(4, "0")}`;
}

export async function createSupplier(db: Db, actor: Actor, raw: unknown, opts: { isDemo?: boolean; workspaceId?: string } = {}): Promise<Supplier> {
  const input = parse(supplierInput, raw);
  const wallet = input.walletAddress ? parse(addressSchema, input.walletAddress) : undefined;
  const ws = opts.workspaceId ?? actor.workspaceId;
  if (!ws) throw new DomainError("No workspace for this supplier.");
  return db.tx(async (q) => {
    const reference = input.reference ?? (await nextSupplierRef(q, ws));
    const dup = await q.query(`select 1 from suppliers where reference = $1 and workspace_id = $2`, [reference, ws]);
    if (dup.length) throw new DomainError(`Supplier reference ${reference} is already in use.`);
    const [s] = await q.query<Supplier>(
      `insert into suppliers (reference, name, contact_name, contact_email, country, is_demo, created_by, workspace_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8) returning *`,
      [reference, input.name, input.contactName ?? null, input.contactEmail ?? null, input.country, opts.isDemo ?? false, actor.id || null, ws],
    );
    await recordAudit(q, actor, {
      action: "supplier.created", entityType: "supplier", entityId: s!.id,
      summary: `Created supplier ${s!.name} (${reference}), ${input.country}`,
      data: { reference, country: input.country, is_demo: opts.isDemo ?? false },
    });
    if (wallet) await insertWallet(q, actor, s!, wallet, input.walletNote ?? "Registered at supplier creation", opts.isDemo);
    return s!;
  });
}

export async function updateSupplier(db: Db, actor: Actor, id: string, raw: unknown): Promise<Supplier> {
  const input = parse(supplierInput.omit({ walletAddress: true, walletNote: true }), raw);
  return db.tx(async (q) => {
    const before = await getSupplier(q, id, actor.workspaceId ?? null);
    if (!before) throw new DomainError("Supplier not found.", "not_found");
    const [after] = await q.query<Supplier>(
      `update suppliers set name=$2, contact_name=$3, contact_email=$4, country=$5, updated_at=now() where id=$1 returning *`,
      [id, input.name, input.contactName ?? null, input.contactEmail ?? null, input.country],
    );
    const changed = (["name", "contact_name", "contact_email", "country"] as const).filter((k) => before[k] !== after![k]);
    if (changed.length) {
      await recordAudit(q, actor, {
        action: "supplier.updated", entityType: "supplier", entityId: id,
        summary: `Updated ${changed.join(", ")} for ${after!.name}`,
        data: Object.fromEntries(changed.map((k) => [k, { from: before[k], to: after![k] }])),
      });
    }
    return after!;
  });
}

async function insertWallet(q: Queryable, actor: Actor, s: Supplier, address: string, note: string, isDemo?: boolean) {
  const [w] = await q.query<SupplierWallet>(
    `insert into supplier_wallets (supplier_id, address, chain_id, approval_note, approved_by)
     values ($1,$2,$3,$4,$5) returning *`,
    [s.id, address, AEVUM_CHAIN_ID, note, actor.id || null],
  );
  await recordAudit(q, actor, {
    action: "supplier.wallet_registered", entityType: "supplier", entityId: s.id,
    summary: `Registered approved Aevum wallet ${address} for ${s.name}`,
    data: { wallet_id: w!.id, address, chain_id: AEVUM_CHAIN_ID, note, is_demo: isDemo ?? false },
  });
  return w!;
}

/** First wallet for a supplier that has none. */
export async function registerWallet(db: Db, actor: Actor, supplierId: string, rawAddress: unknown, note?: string) {
  const address = parse(addressSchema, rawAddress);
  return db.tx(async (q) => {
    const s = await getSupplier(q, supplierId, actor.workspaceId ?? null);
    if (!s) throw new DomainError("Supplier not found.", "not_found");
    if (await activeWallet(q, supplierId)) {
      throw new DomainError("This supplier already has an approved wallet. Use 'Change wallet', which requires an approver.");
    }
    return insertWallet(q, actor, s, address, note || "Initial registration");
  });
}

/**
 * Replace the approved wallet. Requires an approver and a reason. Blocks while a payment is in flight.
 * Approved-but-unpaid invoices go back to awaiting approval.
 */
export async function changeWallet(db: Db, actor: Actor, supplierId: string, rawAddress: unknown, reason: string) {
  if (!canApprove(actor)) throw new DomainError("Only an approver can change a supplier's approved wallet.", "forbidden");
  if (!reason || reason.trim().length < 5) throw new DomainError("Give a reason for the wallet change (at least 5 characters).");
  const address = parse(addressSchema, rawAddress);
  return db.tx(async (q) => {
    const s = await getSupplier(q, supplierId, actor.workspaceId ?? null);
    if (!s) throw new DomainError("Supplier not found.", "not_found");
    const old = await activeWallet(q, supplierId);
    if (old && old.address.toLowerCase() === address.toLowerCase()) throw new DomainError("That is already the approved wallet.");
    const inflight = await q.query(
      `select 1 from payment_attempts where supplier_id = $1 and status in ('initiated','submitted','confirming')`, [supplierId]);
    if (inflight.length) throw new DomainError("A payment to this supplier is in progress. Wait for it to finish before changing the wallet.");
    if (old) {
      await q.query(
        `update supplier_wallets set status='revoked', revoked_at=now(), revoked_by=$2, revoke_reason=$3 where id=$1`,
        [old.id, actor.id || null, reason.trim()],
      );
    }
    const w = await insertWallet(q, actor, s, address, `Changed: ${reason.trim()}`);
    await recordAudit(q, actor, {
      action: "supplier.wallet_changed", entityType: "supplier", entityId: s.id,
      summary: `Changed approved wallet for ${s.name} from ${old?.address ?? "(none)"} to ${address}`,
      data: { from: old?.address ?? null, to: address, reason: reason.trim(), old_wallet_id: old?.id ?? null, new_wallet_id: w.id },
    });
    const reopened = await q.query<{ id: string; reference: string }>(
      `update invoices set status='awaiting_approval', updated_at=now()
       where supplier_id=$1 and status='approved' returning id, reference`, [supplierId]);
    for (const inv of reopened) {
      await recordAudit(q, actor, {
        action: "invoice.reapproval_required", entityType: "invoice", entityId: inv.id,
        summary: `${inv.reference} needs re-approval: the supplier's payment wallet changed`,
        data: { new_wallet: address },
      });
    }
    return { wallet: w, reopenedInvoices: reopened.map((r) => r.reference) };
  });
}
