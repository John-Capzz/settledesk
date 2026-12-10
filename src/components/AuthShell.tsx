import Link from "next/link";
import type { ReactNode } from "react";
import { demoAction } from "@/app/actions";
import { Logo } from "./Logo";

/** Two-panel layout for login and sign-up: brand panel (hidden on small screens) and the form. */
export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle: ReactNode; children: ReactNode; footer: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.1fr]">
      <aside className="sky relative hidden flex-col justify-between p-10 text-white lg:flex">
        <Link href="/" aria-label="SettleDesk home"><Logo /></Link>
        <div>
          <p className="font-display text-[34px] font-medium leading-[1.08] tracking-[-0.03em]">Every supplier payment,<br /><span className="italic text-white/80">verified on-chain.</span></p>
          <ul className="mt-6 space-y-2.5 text-[14.5px] text-white/75">
            <li>✓ Maker-checker approvals with a full audit trail</li>
            <li>✓ Pay in tUSD8 from your own wallet, no custody</li>
            <li>✓ Independent verification and reconciliation on Aevum</li>
          </ul>
        </div>
        <p className="text-[12px] text-white/50">QDay Aevum Testnet · tUSD8 test tokens · no real funds</p>
      </aside>
      <main className="flex flex-col px-5 py-6 sm:px-10">
        <div className="lg:hidden"><Link href="/" className="inline-block rounded-xl bg-ink px-3 py-2" aria-label="SettleDesk home"><Logo size={24} /></Link></div>
        <div className="mx-auto flex w-full max-w-[420px] flex-1 flex-col justify-center py-10">
          <h1 className="font-display text-[30px] font-semibold tracking-[-0.02em] text-ink">{title}</h1>
          <p className="mt-1.5 text-[14.5px] text-muted">{subtitle}</p>
          <div className="mt-7">{children}</div>
          <div className="mt-6 text-[14px] text-muted">{footer}</div>
          <div className="mt-8 flex items-center gap-3 text-[12px] uppercase tracking-[0.08em] text-faint"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
          <form action={demoAction} className="mt-4">
            <input type="hidden" name="role" value="operator" />
            <button className="w-full rounded-full bg-white px-4 py-2.5 text-[14px] font-medium text-ink ring-1 ring-inset ring-black/10 transition-all duration-150 hover:-translate-y-px hover:bg-action-tint hover:text-action hover:ring-action/30">
              Try the demo without an account
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
