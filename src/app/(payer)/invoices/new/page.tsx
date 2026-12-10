import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { Card, Field, inputCls, PageHeader } from "@/components/ui";
import { createInvoiceAction } from "@/app/actions";
import { db } from "@/lib/database/db";
import { payerActor } from "@/lib/actor-server";
import { listSuppliers } from "@/features/suppliers/service";
import { nextInvoiceReference } from "@/features/invoices/service";

export default async function NewInvoicePage({ searchParams }: { searchParams: Promise<{ supplier?: string }> }) {
  const { supplier } = await searchParams;
  const q = await db();
  const ws = (await payerActor()).workspaceId ?? null;
  const [all, nextRef] = await Promise.all([listSuppliers(q, ws), nextInvoiceReference(q, ws)]);
  const suppliers = all.filter((s) => s.status === "active");
  if (!suppliers.length) {
    return (
      <>
        <PageHeader title="New invoice" />
        <Card><p className="text-sm">Register a supplier first. <Link className="underline" href="/suppliers/new">New supplier</Link></p></Card>
      </>
    );
  }
  return (
    <>
      <PageHeader eyebrow="Invoices" title="New invoice" subtitle="Created as a draft. It must be submitted and approved by a different person before payment." />
      <Card className="max-w-2xl">
        <ActionForm action={createInvoiceAction} submit="Create draft invoice">
          <Field label="Supplier">
            <select name="supplierId" defaultValue={supplier ?? ""} required className={inputCls}>
              <option value="" disabled>Choose a supplier…</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.reference}){s.wallet_address ? "" : " · no wallet yet"}</option>)}
            </select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Invoice number" name="reference" defaultValue={nextRef} placeholder={nextRef}
              hint="Next in your series. Change it to match the supplier's own number if you need to." />
            <Field label="Amount (tUSD8)" name="amount" required inputMode="decimal" placeholder="2.50" hint="Up to 6 decimal places." />
            <Field label="Due date" name="dueDate" type="date" />
            <Field label="Supporting document (filename)" name="documentName" placeholder="globalparts-inv-2026-001.pdf" hint="Reference only; file upload isn't in the MVP." />
          </div>
          <Field label="Description">
            <textarea name="description" rows={3} className={inputCls} placeholder="Brake assemblies, PO-778" />
          </Field>
        </ActionForm>
      </Card>
    </>
  );
}
