"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { demoAction, logOutAction } from "@/app/actions";
import { Logo } from "./Logo";

export interface HeaderUser {
  name: string;
  roleTitle: string;
  role: string;
  email?: string | null;
  isDemo?: boolean;
}

interface NavItem { href: string; label: string; hint: string; tour?: string }

const PRIMARY: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", hint: "Your work queue", tour: "nav-dashboard" },
  { href: "/suppliers", label: "Suppliers", hint: "Supplier records and approved wallets", tour: "nav-suppliers" },
  { href: "/invoices", label: "Invoices", hint: "Create, approve and pay", tour: "nav-invoices" },
  { href: "/payments", label: "Payments", hint: "Every wallet payment and its verification", tour: "nav-payments" },
  { href: "/exceptions", label: "Exceptions", hint: "Mismatches that need a decision", tour: "nav-exceptions" },
];
const MORE: NavItem[] = [
  { href: "/reconciliation", label: "Reconciliation", hint: "How each transfer matched an invoice", tour: "nav-reconciliation" },
  { href: "/assistant", label: "AI assistant", hint: "Ask questions about your data (read-only)", tour: "nav-assistant" },
  { href: "/audit", label: "Audit log", hint: "Append-only history of every action", tour: "nav-audit" },
  { href: "/team", label: "Team", hint: "Your workspace members and teammate invites", tour: "nav-team" },
];
const SUPPLIER_NAV: NavItem[] = [{ href: "/portal", label: "My invoices", hint: "Invoices and payments received" }];

const isActive = (path: string, href: string) => path === href || path.startsWith(href + "/");

function useDismiss(open: boolean, close: () => void, ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const onClick = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && close();
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("mousedown", onClick); };
  }, [open, close, ref]);
}

export function AppHeader({ user, openExceptions = 0, variant = "payer" }: { user: HeaderUser; openExceptions?: number; variant?: "payer" | "supplier" }) {
  const path = usePathname();
  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [path]);
  useEffect(() => {
    document.body.style.overflow = menu ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [menu]);

  const primary = variant === "supplier" ? SUPPLIER_NAV : PRIMARY;
  const more = variant === "supplier" ? [] : MORE;
  const badge = (href: string) => href === "/exceptions" && openExceptions > 0 ? (
    <span className="rounded-full bg-[#e5484d] px-1.5 text-[11px] font-semibold tabular-nums text-white">{openExceptions}</span>
  ) : null;

  return (
    <header className="sticky top-0 z-40 px-3 pt-3 sm:px-4">
      <div className="mx-auto flex max-w-[1360px] items-center gap-3 rounded-2xl bg-ink px-3 py-2 shadow-[0_10px_30px_rgb(0_0_0/0.18)]">
        <Link href={variant === "supplier" ? "/portal" : "/dashboard"} className="shrink-0 rounded-lg py-0.5 pl-1 pr-2 transition-opacity hover:opacity-85" aria-label="SettleDesk home">
          <Logo />
        </Link>

        {/* Desktop navigation */}
        <nav aria-label="Main" className="hidden min-w-0 flex-1 items-center justify-center lg:flex">
          <div className="flex items-center gap-0.5 rounded-full bg-white/[0.06] p-1 ring-1 ring-inset ring-white/10">
            {primary.map((n) => (
              <NavLink key={n.href} item={n} active={isActive(path, n.href)}>{badge(n.href)}</NavLink>
            ))}
            {more.length > 0 && <MoreMenu items={more} path={path} />}
          </div>
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <span className="hidden items-center gap-1.5 rounded-full bg-white/[0.06] px-3 py-1.5 text-[12.5px] font-medium text-white/80 ring-1 ring-inset ring-white/10 2xl:flex"
            title="All settlement runs on QDay Aevum Testnet with tUSD8 test tokens. No real funds or fiat.">
            <span className="pulse-dot size-1.5 rounded-full bg-[#09be67]" /> Aevum Testnet
          </span>
          <div className="hidden lg:block"><UserMenu user={user} /></div>
          <button type="button" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-controls="mobile-menu" aria-label={menu ? "Close menu" : "Open menu"}
            data-tour="nav-menu"
            className="grid size-10 place-items-center rounded-xl text-white ring-1 ring-inset ring-white/15 transition-colors hover:bg-white/10 active:bg-white/15 lg:hidden">
            <Burger open={menu} />
          </button>
        </div>
      </div>

      {/* Mobile / tablet menu */}
      {menu && (
        <div id="mobile-menu" className="fixed inset-x-0 bottom-0 top-[68px] z-40 overflow-y-auto bg-black/30 px-3 pb-6 backdrop-blur-[2px] lg:hidden" onClick={() => setMenu(false)}>
          <div className="mx-auto max-w-[1360px] rounded-2xl bg-ink p-3 text-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <MobileGroup title={variant === "supplier" ? "Portal" : "Work"} items={primary} path={path} badge={badge} />
            {more.length > 0 && <MobileGroup title="Control & help" items={more} path={path} badge={badge} />}
            <div className="mt-3 border-t border-white/10 pt-3"><UserPanel user={user} /></div>
          </div>
        </div>
      )}
    </header>
  );
}

function NavLink({ item, active, children }: { item: NavItem; active: boolean; children?: ReactNode }) {
  return (
    <Link href={item.href} aria-current={active ? "page" : undefined} data-tour={item.tour} title={item.hint}
      className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13.5px] font-medium transition-all duration-150 ${
        active ? "bg-action text-white shadow-[0_0_18px_rgb(6_102_235/0.45)]" : "text-white/70 hover:bg-white/10 hover:text-white"}`}>
      {item.label}{children}
    </Link>
  );
}

function MoreMenu({ items, path }: { items: NavItem[]; path: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), ref);
  useEffect(() => setOpen(false), [path]);
  const active = items.some((i) => isActive(path, i.href));
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" data-tour="nav-more"
        className={`flex items-center gap-1 rounded-full px-3.5 py-1.5 text-[13.5px] font-medium transition-all duration-150 ${
          active ? "bg-action text-white" : "text-white/70 hover:bg-white/10 hover:text-white"}`}>
        More <span className={`text-[9px] transition-transform ${open ? "rotate-180" : ""}`}>▼</span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-[calc(100%+10px)] w-72 rounded-2xl bg-white p-1.5 shadow-[0_18px_50px_rgb(0_0_0/0.22)] ring-1 ring-black/5">
          {items.map((i) => (
            <Link key={i.href} role="menuitem" href={i.href} data-tour={i.tour}
              className={`block rounded-xl px-3 py-2.5 transition-colors hover:bg-action-tint ${isActive(path, i.href) ? "bg-canvas" : ""}`}>
              <div className="text-[13.5px] font-medium text-ink">{i.label}</div>
              <div className="text-[12px] text-muted">{i.hint}</div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function MobileGroup({ title, items, path, badge }: { title: string; items: NavItem[]; path: string; badge: (h: string) => ReactNode }) {
  return (
    <div className="mb-2">
      <div className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-white/45">{title}</div>
      {items.map((i) => {
        const active = isActive(path, i.href);
        return (
          <Link key={i.href} href={i.href} aria-current={active ? "page" : undefined}
            className={`flex items-center justify-between rounded-xl px-3 py-2.5 transition-colors ${active ? "bg-action" : "hover:bg-white/10 active:bg-white/15"}`}>
            <span><span className="block text-[15px] font-medium">{i.label}</span><span className={`block text-[12px] ${active ? "text-white/80" : "text-white/50"}`}>{i.hint}</span></span>
            {badge(i.href)}
          </Link>
        );
      })}
    </div>
  );
}

const initials = (n: string) => n.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();

function UserMenu({ user }: { user: HeaderUser }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), ref);
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" data-tour="user-menu"
        className="flex items-center gap-2 rounded-full bg-white py-1 pl-1 pr-3 text-[13px] font-medium text-ink transition-all duration-150 hover:bg-[#e6f0fd] hover:shadow-[0_0_0_3px_rgb(6_102_235/0.25)]">
        <span className="grid size-7 place-items-center rounded-full bg-ink text-[11px] font-semibold text-white">{initials(user.name)}</span>
        <span className="max-w-36 truncate">{user.name}</span>
        <span className="text-[10px] text-muted">{user.roleTitle.replace("Finance ", "")}</span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-[calc(100%+10px)] w-80 rounded-2xl bg-ink p-3 text-white shadow-[0_18px_50px_rgb(0_0_0/0.3)] ring-1 ring-white/10">
          <UserPanel user={user} onDone={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}

function UserPanel({ user, onDone }: { user: HeaderUser; onDone?: () => void }) {
  const path = usePathname();
  const other = user.role === "approver" ? "operator" : "approver";
  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-3 px-1">
        <span className="grid size-10 place-items-center rounded-full bg-white text-[13px] font-semibold text-ink">{initials(user.name)}</span>
        <div className="min-w-0">
          <div className="truncate text-[14px] font-semibold">{user.name}</div>
          <div className="truncate text-[12px] text-white/60">{user.roleTitle}{user.email ? ` · ${user.email}` : ""}{user.isDemo ? " · Demo" : ""}</div>
        </div>
      </div>
      {user.isDemo && user.role !== "supplier" && (
        <form action={demoAction} onSubmit={() => setTimeout(() => onDone?.(), 0)} className="rounded-xl bg-white/[0.06] p-3 ring-1 ring-inset ring-white/10">
          <input type="hidden" name="role" value={other} />
          <input type="hidden" name="back" value={path} />
          <p className="text-[12px] leading-relaxed text-white/65">
            Demo mode. Maker-checker needs two people: {other === "approver" ? "Daniel approves what Maya prepares." : "Maya prepares and pays what Daniel approves."}
          </p>
          <button className="mt-2 w-full rounded-full bg-action px-3 py-2 text-[13px] font-medium text-white transition-all duration-150 hover:bg-[#2b7bff] hover:shadow-[0_0_18px_rgb(6_102_235/0.5)] active:scale-[0.98]">
            Switch to {other === "approver" ? "Daniel (Approver)" : "Maya (Operator)"}
          </button>
        </form>
      )}
      {user.role !== "supplier" && (
        <button type="button" onClick={() => { onDone?.(); window.dispatchEvent(new Event("sd:tour")); }}
          className="rounded-xl px-3 py-2 text-left text-[13.5px] text-white/85 transition-colors hover:bg-white/10">
          {user.isDemo ? "Show the demo guide" : "Take the tour"}
        </button>
      )}
      <form action={logOutAction}>
        <button className="w-full rounded-xl px-3 py-2 text-left text-[13.5px] text-white/85 transition-colors hover:bg-white/10 hover:text-[#ff8a8e]">Log out</button>
      </form>
    </div>
  );
}

function Burger({ open }: { open: boolean }) {
  return (
    <span className="relative block h-3.5 w-5" aria-hidden="true">
      <span className={`absolute left-0 block h-0.5 w-5 rounded bg-current transition-all duration-200 ${open ? "top-1.5 rotate-45" : "top-0"}`} />
      <span className={`absolute left-0 top-1.5 block h-0.5 w-5 rounded bg-current transition-opacity duration-200 ${open ? "opacity-0" : ""}`} />
      <span className={`absolute left-0 block h-0.5 w-5 rounded bg-current transition-all duration-200 ${open ? "top-1.5 -rotate-45" : "top-3"}`} />
    </span>
  );
}
