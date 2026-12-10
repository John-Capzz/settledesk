import type { Metadata } from "next";
import Link from "next/link";
import { Inter } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";
import { Providers } from "./providers";
import { TopNav } from "@/components/TopNav";
import { ActorSwitcher } from "@/components/ActorSwitcher";
import { DEMO_ACTORS } from "@/lib/actor";
import { currentActor } from "@/lib/actor-server";
import { db } from "@/lib/database/db";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: "SettleDesk",
  description: "Supplier payment operations and stablecoin reconciliation on QDay Aevum Testnet",
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: ReactNode }) {
  const actor = await currentActor();
  const [counts] = await (await db()).query<{ open: number }>(
    `select count(*)::int as open from exceptions where status in ('open','investigating','awaiting_action')`);
  return (
    <html lang="en" className={inter.variable}>
      <head>
        {/* Switzer display face (Indian Type Foundry, free license via Fontshare). Falls back to Inter. */}
        <link rel="preconnect" href="https://api.fontshare.com" />
        <link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=switzer@400,500,600&display=swap" />
      </head>
      <body className="min-h-screen font-sans antialiased">
        <Providers>
          <header className="sticky top-0 z-30 px-4 pt-3">
            <div className="mx-auto flex max-w-[1360px] items-center gap-4 rounded-2xl bg-ink px-3 py-2 shadow-[0_10px_30px_rgb(0_0_0/0.18)]">
              <Link href="/" className="flex shrink-0 items-center gap-2.5 pl-1 pr-2">
                <span className="grid size-7 place-items-center rounded-lg bg-white font-display text-[15px] font-semibold text-ink">S</span>
                <span className="font-display text-[15px] font-semibold uppercase tracking-[0.08em] text-white">SettleDesk</span>
              </Link>
              <div className="flex min-w-0 flex-1 justify-center"><TopNav openExceptions={counts?.open ?? 0} /></div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="hidden items-center gap-1.5 rounded-full bg-white/[0.06] px-3 py-1.5 text-[12.5px] font-medium text-white/80 ring-1 ring-inset ring-white/10 xl:flex"
                  title="All settlement runs on QDay Aevum Testnet with tUSD8 test tokens. No real funds or fiat.">
                  <span className="pulse-dot size-1.5 rounded-full bg-[#09be67]" /> Aevum Testnet
                </span>
                <ActorSwitcher actors={DEMO_ACTORS} current={actor} />
              </div>
            </div>
          </header>
          <main className="mx-auto max-w-[1360px] px-4 pb-16 pt-8 sm:px-6">{children}</main>
          <footer className="mx-auto max-w-[1360px] px-6 pb-8 text-xs text-faint">
            SettleDesk · Testnet demonstration on QDay Aevum (chain 44005) with tUSD8 test tokens. No real funds move and no fiat settlement occurs.
            Identity switcher is for demonstration, not authentication.
          </footer>
        </Providers>
      </body>
    </html>
  );
}
