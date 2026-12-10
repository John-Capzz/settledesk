"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV = [
  { href: "/", label: "Overview" },
  { href: "/suppliers", label: "Suppliers" },
  { href: "/invoices", label: "Invoices" },
  { href: "/payments", label: "Payments" },
  { href: "/reconciliation", label: "Reconciliation" },
  { href: "/exceptions", label: "Exceptions" },
  { href: "/assistant", label: "AI Assistant" },
  { href: "/audit", label: "Audit Trail" },
];

export function Sidebar({ openExceptions }: { openExceptions: number }) {
  const path = usePathname();
  return (
    <nav className="flex flex-col gap-0.5">
      {NAV.map((n) => {
        const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
        return (
          <Link key={n.href} href={n.href}
            className={`flex items-center justify-between rounded-md px-3 py-1.5 text-sm ${active ? "bg-zinc-900 text-white" : "text-zinc-700 hover:bg-zinc-200/60"}`}>
            {n.label}
            {n.href === "/exceptions" && openExceptions > 0 && (
              <span className={`rounded-full px-1.5 text-xs font-semibold ${active ? "bg-white/20" : "bg-red-100 text-red-700"}`}>{openExceptions}</span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
