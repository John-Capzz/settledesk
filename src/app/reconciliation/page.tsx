import { Pending } from "@/components/Pending";

export default function Page() {
  return <Pending title="Reconciliation" stage={5} what="Verified transfers matched against invoices." />;
}
