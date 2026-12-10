/**
 * The guided demo for "Try the demo": a short, hands-on script through the shared demo workspace
 * (Apex Imports pays GlobalParts Ltd). Static by design: the shared workspace already holds verified
 * payments, so progress there says nothing about what this visitor has tried.
 */
export interface DemoGuideStep {
  key: string;
  who: "Maya" | "Daniel" | "Either";
  title: string;
  detail: string;
  href: string;
  cta: string;
}

export const DEMO_GUIDE: DemoGuideStep[] = [
  { key: "invoice", who: "Maya", title: "Create an invoice", detail: "Invoices → New invoice. Pick GlobalParts Ltd, enter 0.50 tUSD8 and leave the number blank: it gets the next one in the series.", href: "/invoices/new", cta: "New invoice" },
  { key: "submit", who: "Maya", title: "Submit it for approval", detail: "On the invoice page, choose Submit for approval. It now waits for someone else.", href: "/invoices?status=draft", cta: "Drafts" },
  { key: "approve", who: "Daniel", title: "Switch to Daniel and approve", detail: "Open the menu with your name (top right) and switch to Daniel, the approver. Maker-checker means Maya can't approve her own invoice.", href: "/dashboard", cta: "Approver queue" },
  { key: "pay", who: "Maya", title: "Pay it from a wallet (optional)", detail: "Switch back to Maya and choose Review & pay. You need a browser wallet on Aevum Testnet with test tUSD8. No wallet? Skip to the next step.", href: "/invoices?status=approved", cta: "Ready to pay" },
  { key: "verify", who: "Either", title: "See the verified payments", detail: "Payments lists every transfer SettleDesk confirmed on Aevum itself, with the block and a link to the explorer. A tx hash alone is never treated as proof.", href: "/payments", cta: "Payments" },
  { key: "exceptions", who: "Either", title: "Explore the exceptions", detail: "In the Exception centre, Load demo scenarios adds overpayment, duplicate, wrong-wallet and unmatched cases (tagged Demo). Open one to see the evidence and the recommended action.", href: "/exceptions", cta: "Exception centre" },
];
