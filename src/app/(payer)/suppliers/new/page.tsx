import { ActionForm } from "@/components/ActionForm";
import { Card, Field, PageHeader } from "@/components/ui";
import { createSupplierAction } from "@/app/actions";

export default function NewSupplierPage() {
  return (
    <>
      <PageHeader eyebrow="Suppliers" title="Register a supplier" subtitle="Business details plus the approved payment destination." />
      <Card className="max-w-2xl">
        <ActionForm action={createSupplierAction} submit="Register supplier">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Business name" name="name" required placeholder="GlobalParts Ltd" />
            <Field label="Internal reference" name="reference" placeholder="Auto: SUP-0001" hint="Leave blank to auto-assign." />
            <Field label="Contact name" name="contactName" />
            <Field label="Contact email" name="contactEmail" type="email" />
            <Field label="Country" name="country" required placeholder="Germany" />
          </div>
          <div className="rounded-md border border-line bg-canvas p-4">
            <div className="mb-3 text-sm font-medium">Approved payment wallet (optional now)</div>
            <div className="grid gap-4">
              <Field label="Aevum wallet address" name="walletAddress" placeholder="0x…" className="w-full rounded-md border border-black/10 bg-white px-2.5 py-1.5 font-mono text-sm" />
              <Field label="How was this wallet confirmed?" name="walletNote" placeholder="e.g. Confirmed by phone with supplier AP team, 2026-12-10" />
            </div>
            <p className="mt-3 text-xs text-muted">
              A registered wallet is an <b>approved payment destination</b>. It does not prove the supplier&apos;s legal identity.
              Network: QDay Aevum Testnet (chain 44005).
            </p>
          </div>
        </ActionForm>
      </Card>
    </>
  );
}
