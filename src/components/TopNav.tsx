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
  { href: "/assistant", label: "Assistant" },
  { href: "/audit", label: "Audit" },
];

export function TopNav({ openExceptions }: { openExceptions: number }) {
  const path = usePathname();
  return (
    <nav className="flex min-w-0 items-center gap-1 overflow-x-auto rounded-full bg-white/[0.06] p-1 ring-1 ring-inset ring-white/10 [scrollbar-width:none]">
      {NAV.map((n) => {
        const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
        return (
          <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined}
            className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13.5px] font-medium transition-colors ${
              active ? "bg-action text-white shadow-[0_0_18px_rgb(6_102_235/0.45)]" : "text-white/70 hover:bg-white/10 hover:text-white"}`}>
            {n.label}
            {n.href === "/exceptions" && openExceptions > 0 && (
              <span className={`rounded-full px-1.5 text-[11px] font-semibold tabular-nums ${active ? "bg-white/25" : "bg-[#e5484d] text-white"}`}>{openExceptions}</span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
