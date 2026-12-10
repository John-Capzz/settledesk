import Link from "next/link";
import { demoAction } from "@/app/actions";
import { btn, Eyebrow } from "@/components/ui";
import { Logo } from "@/components/Logo";
import { sessionUser } from "@/lib/actor-server";

const FEATURES = [
  { n: "01", title: "Approved wallets only", body: "Each supplier has one approved Aevum wallet. Change it and every unpaid invoice goes back for approval." },
  { n: "02", title: "Maker-checker approvals", body: "The person who prepares an invoice can never approve it. Every decision is written to an append-only audit log." },
  { n: "03", title: "Pay from your own wallet", body: "Sign the tUSD8 transfer in your wallet. SettleDesk never holds keys and never asks for an unlimited allowance." },
  { n: "04", title: "Verified, not trusted", body: "A transaction hash isn't proof. SettleDesk reads the receipt and transfer logs on Aevum itself before anything counts as paid." },
  { n: "05", title: "Automatic reconciliation", body: "Exact, partial, over, duplicate or wrong-wallet: every transfer is matched to its invoice, and mismatches become exceptions." },
  { n: "06", title: "Ask, don't dig", body: "A read-only AI assistant explains why an invoice isn't reconciled, citing the records it looked at." },
];

export default async function LandingPage() {
  const me = await sessionUser();
  const home = me?.role === "supplier" ? "/portal" : "/dashboard";
  return (
    <div className="min-h-screen bg-canvas">
      <section className="sky relative overflow-hidden px-4 pb-20 pt-4 text-white sm:px-6">
        <nav className="mx-auto flex max-w-[1200px] items-center justify-between gap-3 py-3">
          <Link href="/" aria-label="SettleDesk home"><Logo /></Link>
          <div className="flex items-center gap-2">
            {me ? (
              <Link href={home} className={btn.light}>Go to dashboard →</Link>
            ) : (
              <>
                <Link href="/login" className={btn.ghostLight}>Log in</Link>
                <Link href="/signup" className={btn.light}>Sign up</Link>
              </>
            )}
          </div>
        </nav>

        <div className="mx-auto max-w-[1200px] pt-14 sm:pt-20">
          <Eyebrow tone="light">Supplier payments · QDay Aevum Testnet</Eyebrow>
          <h1 className="mt-5 max-w-4xl font-display text-[44px] font-medium leading-[1.02] tracking-[-0.035em] sm:text-[68px]">
            Pay suppliers in stablecoins.<br /><span className="italic text-white/80">Prove every payment on-chain.</span>
          </h1>
          <p className="mt-6 max-w-2xl text-[17px] leading-relaxed text-white/75">
            SettleDesk takes a supplier invoice from draft to approval to a tUSD8 payment from your own wallet, then independently
            verifies the transfer on Aevum and reconciles it. Anything that doesn&apos;t add up becomes an exception with the evidence attached.
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-3">
            {me ? (
              <Link href={home} className={`${btn.action} !px-6 !py-3 !text-[15px]`}>Open SettleDesk →</Link>
            ) : (
              <>
                <Link href="/signup" className={`${btn.action} !px-6 !py-3 !text-[15px]`}>Create your free account</Link>
                <form action={demoAction}>
                  <input type="hidden" name="role" value="operator" />
                  <button className={`${btn.ghostLight} !px-6 !py-3 !text-[15px]`}>Try the demo, no sign-up</button>
                </form>
              </>
            )}
          </div>
          <p className="mt-4 text-[13px] text-white/55">Testnet only: tUSD8 test tokens, no real funds, no fiat settlement.</p>
        </div>
      </section>

      <section className="mx-auto max-w-[1200px] px-4 py-16 sm:px-6">
        <Eyebrow>How it works</Eyebrow>
        <h2 className="mt-3 max-w-2xl font-display text-[32px] font-medium leading-tight tracking-[-0.02em] text-ink sm:text-[40px]">From invoice to verified settlement in four steps</h2>
        <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Register the supplier", "Add the supplier and the Aevum wallet you've confirmed with them."],
            ["Create and approve", "An operator prepares the invoice; a different approver signs it off."],
            ["Pay from your wallet", "Review the pre-flight checks and sign one tUSD8 transfer."],
            ["Verify and reconcile", "SettleDesk confirms it on Aevum and matches it to the invoice."],
          ].map(([t, b], i) => (
            <li key={t} className="rounded-2xl bg-white p-5 ring-1 ring-black/[0.05] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_30px_rgb(0_0_0/0.08)]">
              <span className="grid size-8 place-items-center rounded-full bg-action text-[13px] font-semibold text-white">{i + 1}</span>
              <div className="mt-4 font-display text-[17px] font-semibold text-ink">{t}</div>
              <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{b}</p>
            </li>
          ))}
        </ol>

        <div className="mt-16 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.n} className="border-t border-line pt-5">
              <div className="font-mono text-[12px] text-action">{f.n}</div>
              <div className="mt-2 font-display text-[18px] font-semibold text-ink">{f.title}</div>
              <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{f.body}</p>
            </div>
          ))}
        </div>

        <div className="mt-16 flex flex-col items-start justify-between gap-6 rounded-[28px] bg-ink p-8 text-white sm:flex-row sm:items-center sm:p-10">
          <div>
            <div className="font-display text-[26px] font-medium tracking-[-0.02em]">Ready to settle your first invoice?</div>
            <p className="mt-1 text-[14.5px] text-white/65">Operators and approvers sign up here. Suppliers join through an invite from their customer.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href={me ? home : "/signup"} className={`${btn.action} !px-5 !py-2.5`}>{me ? "Go to dashboard" : "Sign up"}</Link>
            {!me && <Link href="/login" className={`${btn.ghostLight} !px-5 !py-2.5`}>Log in</Link>}
          </div>
        </div>
      </section>

      <footer className="mx-auto max-w-[1200px] px-6 pb-10 text-xs text-faint">
        SettleDesk · Testnet demonstration on QDay Aevum (chain 44005) with tUSD8 test tokens. No real funds move and no fiat settlement occurs.
      </footer>
    </div>
  );
}
