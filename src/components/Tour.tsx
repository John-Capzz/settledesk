"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";

interface Step { target?: string; title: string; body: string }

function steps(role: string, name: string): Step[] {
  const first = name.split(" ")[0];
  const intro = role === "approver"
    ? "As an approver you check invoices that someone else prepared and approve them for payment. You can't approve your own."
    : "As an operator you register suppliers, prepare invoices and pay approved ones from your own wallet.";
  return [
    { title: `Welcome to SettleDesk, ${first}`, body: `SettleDesk pays supplier invoices in tUSD8 on QDay Aevum Testnet and proves each payment on-chain. ${intro} This quick tour shows where everything is.` },
    { target: "nav-dashboard", title: "Your dashboard", body: "Your work queue: what is waiting for you right now, plus totals and recent activity." },
    { target: "nav-suppliers", title: "1. Suppliers", body: "Start here. Register a supplier and the one Aevum wallet you are allowed to pay. Changing it later sends unpaid invoices back for approval." },
    { target: "nav-invoices", title: "2. Invoices", body: "Create an invoice (numbers follow a series, e.g. INV-2026-001) and submit it. A different person approves it: that's maker-checker." },
    { target: "nav-payments", title: "3. Pay and verify", body: "Open an approved invoice and choose Review & pay. You sign in your own wallet; SettleDesk never holds keys. It then confirms the transfer on Aevum itself." },
    { target: "nav-exceptions", title: "4. Exceptions", body: "Overpayments, partial payments, wrong wallets and missing confirmations land here with the evidence and a recommended action." },
    { target: "nav-more", title: "More tools", body: "Reconciliation shows how every transfer matched an invoice. The AI assistant answers questions about your data (it can't change anything). The audit log records every action." },
    { target: "user-menu", title: "Your account", body: "Log out, restart this tour, and in demo mode switch between Maya (operator) and Daniel (approver)." },
  ];
}

/** The guided demo for "Try the demo": tells the visitor what to do, in order, in the shared demo workspace. */
function demoSteps(role: string): Step[] {
  const me = role === "approver" ? "Daniel, the approver" : "Maya, the finance operator";
  return [
    { title: "Welcome to the SettleDesk demo", body: `You're ${me} at Apex Imports, paying the supplier GlobalParts Ltd in tUSD8 on QDay Aevum Testnet. This is a shared sandbox with test data. Here's a two-minute demo you can try yourself.` },
    { target: "nav-invoices", title: "1. Create an invoice as Maya", body: "Open Invoices, choose New invoice, pick GlobalParts Ltd and enter a small amount such as 0.50. Leave the number blank; it gets the next one in the series. Then choose Submit for approval." },
    { target: "user-menu", title: "2. Switch to Daniel and approve", body: "Open this menu and switch to Daniel (approver). His dashboard lists the invoice under 'Waiting for your approval'. Maker-checker: Maya can't approve her own invoice." },
    { target: "nav-payments", title: "3. Pay and verify", body: "Back as Maya, Review & pay sends tUSD8 from your own browser wallet on Aevum Testnet. SettleDesk then confirms the transfer on-chain itself. No wallet? Payments shows transfers that were already verified." },
    { target: "nav-exceptions", title: "4. See what goes wrong", body: "In the Exception centre, Load demo scenarios adds overpayment, duplicate, wrong-wallet and unmatched cases, tagged Demo, with the evidence and a recommended action." },
    { target: "nav-more", title: "5. Ask and audit", body: "The AI assistant answers questions such as \"Why isn't DEMO-PART-01 reconciled?\" and can't change anything. The audit log records every step you took." },
    { target: "user-menu", title: "Your own workspace", body: "The Demo guide on the dashboard repeats these steps. When you're ready, sign up: your own workspace starts empty and only your team can see it." },
  ];
}

const visible = (el: Element | null): el is HTMLElement => !!el && (el as HTMLElement).offsetParent !== null && el.getBoundingClientRect().width > 0;

export function Tour({ userId, role, name, autoStart, demo = false }: { userId: string; role: string; name: string; autoStart: boolean; demo?: boolean }) {
  // Demo visitors share Maya/Daniel, so the demo guide is remembered per browser rather than per profile.
  const key = demo ? "sd_demo_guide_v1" : `sd_tour_v1_${userId}`;
  const [i, setI] = useState<number | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const list = useMemo(() => (demo ? demoSteps(role) : steps(role, name)), [demo, role, name]);

  useEffect(() => {
    const start = () => setI(0);
    window.addEventListener("sd:tour", start);
    let t: ReturnType<typeof setTimeout> | undefined;
    if (autoStart && !localStorage.getItem(key)) t = setTimeout(start, 700);
    return () => { window.removeEventListener("sd:tour", start); if (t) clearTimeout(t); };
  }, [key, autoStart]);

  const close = useCallback(() => { localStorage.setItem(key, "done"); setI(null); }, [key]);

  const measure = useCallback(() => {
    if (i === null) return;
    const s = list[i]!;
    let el: Element | null = s.target ? document.querySelector(`[data-tour="${s.target}"]`) : null;
    if (s.target && !visible(el)) el = document.querySelector('[data-tour="nav-menu"]'); // small screens: point at the menu button
    setRect(visible(el) ? el.getBoundingClientRect() : null);
  }, [i, list]);

  useLayoutEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => { window.removeEventListener("resize", measure); window.removeEventListener("scroll", measure, true); };
  }, [measure]);

  useEffect(() => {
    if (i === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowRight") setI((n) => (n! < list.length - 1 ? n! + 1 : n));
      if (e.key === "ArrowLeft") setI((n) => (n! > 0 ? n! - 1 : n));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [i, close, list.length]);

  if (i === null) return null;
  const s = list[i]!;
  const last = i === list.length - 1;
  const pad = 6;
  const cardW = 340;
  let cardStyle: React.CSSProperties = { left: "50%", top: "50%", transform: "translate(-50%, -50%)", width: `min(${cardW}px, calc(100vw - 24px))` };
  if (rect) {
    const left = Math.min(Math.max(12, rect.left + rect.width / 2 - cardW / 2), window.innerWidth - Math.min(cardW, window.innerWidth - 24) - 12);
    cardStyle = { left, top: rect.bottom + 14, width: `min(${cardW}px, calc(100vw - 24px))` };
  }

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {rect ? (
        <div className="pointer-events-none absolute rounded-2xl ring-2 ring-action transition-all duration-200"
          style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2, boxShadow: "0 0 0 9999px rgb(4 8 20 / 0.55)" }} />
      ) : <div className="absolute inset-0 bg-[rgb(4_8_20/0.55)]" />}
      <div className="absolute rounded-2xl bg-white p-5 shadow-[0_24px_60px_rgb(0_0_0/0.35)]" style={cardStyle}>
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-action">Step {i + 1} of {list.length}</div>
        <h2 id="tour-title" className="font-display text-[19px] font-semibold text-ink">{s.title}</h2>
        <p className="mt-2 text-[14px] leading-relaxed text-muted">{s.body}</p>
        <div className="mt-4 flex items-center gap-1">
          {list.map((_, n) => <span key={n} className={`h-1.5 rounded-full transition-all ${n === i ? "w-5 bg-action" : "w-1.5 bg-line"}`} />)}
        </div>
        <div className="mt-4 flex items-center justify-between gap-2">
          <button type="button" onClick={close} className="rounded-full px-3 py-1.5 text-[13px] text-muted transition-colors hover:bg-canvas hover:text-ink">Skip tour</button>
          <div className="flex gap-2">
            {i > 0 && <button type="button" onClick={() => setI(i - 1)} className="rounded-full bg-black/[0.05] px-4 py-1.5 text-[13px] font-medium transition-colors hover:bg-black/[0.09]">Back</button>}
            <button type="button" autoFocus onClick={() => (last ? close() : setI(i + 1))}
              className="rounded-full bg-action px-4 py-1.5 text-[13px] font-medium text-white transition-all duration-150 hover:-translate-y-px hover:bg-[#2b7bff] hover:shadow-[0_6px_18px_rgb(6_102_235/0.4)]">
              {last ? "Get started" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
