import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { db } from "@/lib/database/db";
import { payerActor } from "@/lib/actor-server";
import { TUSD8_ADDRESS, AEVUM_CHAIN_ID } from "@/lib/chain/aevum";
import { currentApproval, getInvoice, outstanding } from "@/features/invoices/service";
import { activeWallet } from "@/features/suppliers/service";
import { PayPanel } from "./PayPanel";

export default async function PayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const q = await db();
  const actor = await payerActor();
  const inv = await getInvoice(q, id, actor.workspaceId ?? null);
  if (!inv) notFound();
  const [approval, wallet] = await Promise.all([currentApproval(q, id), activeWallet(q, inv.supplier_id)]);
  const owed = outstanding(inv);
  const recipientMatches = Boolean(approval?.recipient_address && wallet && approval.wallet_id === wallet.id &&
    approval.recipient_address.toLowerCase() === wallet.address.toLowerCase());

  return (
    <>
      <PageHeader title={`Pay ${inv.reference}`} subtitle={<>Review the checks, then sign one tUSD8 transfer in your wallet.</>} />
      <PayPanel
        invoice={{
          id, reference: inv.reference, supplierName: inv.supplier_name, supplierCountry: "",
          status: inv.status, amount: inv.amount, settled: inv.settled_amount, outstanding: owed.toString(),
        }}
        recipient={wallet?.address ?? null}
        approvedRecipient={approval?.recipient_address ?? null}
        checks={{
          payableStatus: ["approved", "partially_paid"].includes(inv.status),
          tokenOk: inv.token_address.toLowerCase() === TUSD8_ADDRESS.toLowerCase() && inv.chain_id === AEVUM_CHAIN_ID,
          recipientMatches,
          notSettled: owed > 0n,
        }}
      />
    </>
  );
}
